// WebGPU renderer + bloom pipeline, sizing, adaptive pixel ratio and the RAF
// loop that drives the fixed 120 Hz simulation and every per-frame system.
import { createFramePacer, paceFrame } from '../../shared/FramePacer.ts';
import { showGpuLostNotice } from '../../shared/GpuLoss.ts';
import { blendPose, captureBeforeStep, restorePose } from '../../shared/Interpolation.ts';
import * as THREE from 'three/webgpu';
import { pass, saturation, uniform, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import {
    createRenderQuality,
    maximumPixelRatio,
    measureRenderQuality,
    resolveEffectsTier,
    hasDrawRange,
} from '../RenderQuality.ts';
import { step } from './Simulation.ts';
import { createCamera, followRider, frustumViewHeight } from './Camera.ts';
import { animateWorld, updateEnvironment, createPipelineKeepers } from './World.ts';
import { updateWildlife } from './Wildlife.ts';
import { updateFeedback } from './Feedback.ts';
import { updateRemotes, broadcast } from './Network.ts';
import { updateAmbient, updateMusic } from './Audio.ts';
import { updateHud } from './Hud.ts';
import type { JourneyLevel, JourneyState } from './State.ts';

const FIXED_STEP = 1 / 120;

export interface PipelineWarmup {
    level: JourneyLevel | null;
    renderer: THREE.WebGPURenderer;
    done: boolean;
    compiling: boolean;
    error: string | null;
    started: number;
    compileMs: number;
    ms: number;
    programs: number;
    keepers: THREE.Group | null;
    keeperMeshes: THREE.Mesh[];
    queue: THREE.Object3D[];
    cursor: number;
    batchEnd: number;
    saved: boolean[];
}
export type StagedQuality = JourneyState['performance'] & { stageWidth?: number };

// Frames that ran 0, 1, 2 and 3+ simulation steps while playing (exposed by the ?debug snapshot).
const stepsPerFrame = [0, 0, 0, 0];

// `?debug` only: per-frame [time, camera x, camera y, rider x, rider y] of the last 1200 frames, to measure
// how evenly the picture moves (window.__JOURNEY_QUALITY__.motion()).
const MOTION_FRAMES = 1200;
const motionLog = new Float64Array(MOTION_FRAMES * 5);
let motionCount = 0;

const warmupOf = (state: JourneyState) => state.pipelineWarmup;
const qualityOf = (state: JourneyState): StagedQuality => state.performance;
const wildlifeOf = (state: JourneyState) => state.wildlife;
const weatherParticlesOf = (state: JourneyState) => state.weatherParticles;
const stormWallOf = (state: JourneyState) => state.stormWall;
const featureMeshesOf = (state: JourneyState) => state.featureMeshes;
const chunkInstancesOf = (state: JourneyState) => state.chunkInstances;
const sparkPoolOf = (state: JourneyState) => state.sparkPool;

// A runtime-state slot that must be set by the time the render loop runs.
function required<T>(value: T | null | undefined, what: string): T {
    if (value === null || value === undefined) throw new TypeError(`Journey ${what} is not ready`);
    return value;
}

export async function createRenderer(state: JourneyState, stage: HTMLElement) {
    state.scene = new THREE.Scene();
    state.camera = createCamera();
    state.renderer = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance' });
    state.renderer.outputColorSpace = THREE.SRGBColorSpace;
    state.renderer.toneMapping = THREE.AgXToneMapping;
    state.renderer.toneMappingExposure = 1.6;
    state.renderer.shadowMap.enabled = true;
    state.renderer.shadowMap.type = THREE.PCFShadowMap;
    await state.renderer.init();
    watchGpuLoss(state, stage);
    state.pipeline = new THREE.RenderPipeline(state.renderer);
    const sceneColor = pass(state.scene, state.camera);
    // Only luminous highlights bloom; the landscape retains its texture and contrast.
    const graded = saturation(sceneColor.add(bloom(sceneColor, 0.28, 0.35, 1.15)), 1.08);
    // Photo-mode grades (UiAgent, PhotoMode.js): extra saturation and a linear tint
    // before tone mapping, rgb only. The defaults (1, white) reproduce the output above.
    const grade = { saturation: uniform(1), tint: uniform(new THREE.Vector3(1, 1, 1)) };
    state.grade = grade;
    // three's typings declare saturation() as vec3, but it returns the vec4 it is given.
    const gradedColor = graded as unknown as THREE.Node<'vec4'>;
    state.pipeline.outputNode = vec4(saturation(gradedColor.rgb, grade.saturation).mul(grade.tint), gradedColor.a);
    const quality: StagedQuality = createRenderQuality();
    state.performance = quality;
    quality.pixelRatio = maximumPixelRatio(
        stage.clientWidth,
        stage.clientHeight,
        window.devicePixelRatio,
        stage.clientWidth < 700
    );
    state.renderer.setPixelRatio(quality.pixelRatio);
    quality.stageWidth = stage.clientWidth;
    resolveEffectsTier(quality, state.settings, stage.clientWidth);
    installQualityDebug(state);
}

// `/journey?nointerp` turns the between-steps rider interpolation off, to compare how the game feels.
function interpolationDisabled() {
    return typeof window !== 'undefined' && new URLSearchParams(window.location?.search ?? '').has('nointerp');
}

// A lost GPU device or WebGL context (sleep, driver reset, tab discard on mobile) leaves a black canvas.
// three cannot rebuild the node pipeline in place, so the loop stops and the player can reload the scene.
function watchGpuLoss(state: JourneyState, stage: HTMLElement) {
    const renderer = required(state.renderer, 'renderer');
    let reported = false;
    const report = () => {
        if (reported || state.disposed) return;
        reported = true;
        if (state.frame) cancelAnimationFrame(state.frame);
        showGpuLostNotice(stage);
    };
    renderer.domElement.addEventListener('webglcontextlost', (event) => {
        event.preventDefault();
        report();
    });
    const device = (renderer.backend as { device?: { lost?: Promise<unknown> } } | undefined)?.device;
    void device?.lost?.then(report);
}

// `/journey?debug` only: effects tier and three's own memory accounting
// (window.__JOURNEY_QUALITY__.snapshot(); QA / performance scripts).
function installQualityDebug(state: JourneyState) {
    if (typeof window === 'undefined' || !new URLSearchParams(window.location?.search ?? '').has('debug')) return;
    window.__JOURNEY_QUALITY__ = {
        motion: () => {
            const count = Math.min(motionCount, MOTION_FRAMES),
                first = motionCount > MOTION_FRAMES ? motionCount % MOTION_FRAMES : 0;
            const frames: number[][] = [];
            for (let index = 0; index < count; index++) {
                const at = ((first + index) % MOTION_FRAMES) * 5;
                frames.push([
                    motionLog[at],
                    motionLog[at + 1],
                    motionLog[at + 2],
                    motionLog[at + 3],
                    motionLog[at + 4],
                ]);
            }
            return frames;
        },
        snapshot: () => {
            const quality = state.performance,
                memory = state.renderer?.info.memory;
            return {
                stepsPerFrame: [...stepsPerFrame],
                mode: quality.tierMode,
                tier: quality.tier.name,
                reducedEffects: quality.tier.reducedEffects,
                reason: quality.tierReason,
                lowFps: quality.lowFps,
                fps: quality.fps,
                pixelRatio: quality.pixelRatio,
                limits: { ...quality.tier },
                surfaceSize: state.environment?.surfaceSize ?? null,
                weatherLimits: weatherParticlesOf(state)?.limits ?? null,
                wildlifeDensity: wildlifeOf(state)?.density ?? null,
                visibility: state.weather?.visibility ?? null,
                memory: {
                    total: memory?.total,
                    texturesSize: memory?.texturesSize,
                    textures: memory?.textures,
                    geometries: memory?.geometries,
                    programs: memory?.programs,
                    uniformBuffers: memory?.uniformBuffers,
                    attributesSize: memory?.attributesSize,
                },
            };
        },
    };
}

export function resize(state: JourneyState) {
    if (!state.stage || !state.renderer || !state.camera) return;
    const width = Math.max(state.stage.clientWidth, 1),
        height = Math.max(state.stage.clientHeight, 1);
    qualityOf(state).stageWidth = width;
    resolveEffectsTier(state.performance, state.settings, width);
    const maximum = maximumPixelRatio(width, height, window.devicePixelRatio, width < 700);
    if (state.performance.pixelRatio > maximum) {
        state.performance.pixelRatio = maximum;
        state.renderer.setPixelRatio(maximum);
    }
    // Frustum at zoom 1 (the resting view height). Camera.js zooms out from it
    // (speed look-ahead, big airs: up to VIEW_HEIGHTS.max) through camera.zoom,
    // and Environment refits the sky plane to the zoomed frustum every frame.
    const viewHeight = frustumViewHeight(width);
    const aspect = width / height;
    state.camera.left = (-viewHeight * aspect) / 2;
    state.camera.right = (viewHeight * aspect) / 2;
    state.camera.top = viewHeight / 2;
    state.camera.bottom = -viewHeight / 2;
    state.camera.updateProjectionMatrix();
    state.renderer.setSize(width, height);
    state.environment?.resize(width, height);
}

function adjustRenderingQuality(state: JourneyState, deltaTime: number, timestamp: number) {
    if (state.paused || !state.playing) return;
    const stage = required(state.stage, 'stage');
    const maximum = maximumPixelRatio(
        stage.clientWidth,
        stage.clientHeight,
        window.devicePixelRatio,
        stage.clientWidth < 700
    );
    const target = measureRenderQuality(state.performance, deltaTime, timestamp, maximum);
    if (target === null) return;
    required(state.renderer, 'renderer').setPixelRatio(target);
    resize(state);
}

// Starts the RAF loop (one closure per initialize; nothing allocated per frame).
export function startRenderLoop(state: JourneyState) {
    const noInterpolation = interpolationDisabled();
    const pacer = createFramePacer();
    const motionEnabled = typeof window !== 'undefined' && window.__JOURNEY_QUALITY__ !== undefined;
    const render = (timestamp = 0) => {
        if (state.disposed || !state.renderer) return;
        state.frame = requestAnimationFrame(render);
        // Recovers the simulated pose if the previous frame threw between blend and restore.
        restorePose(state.interpolation, state);
        const clock = required(state.clock, 'clock');
        clock.update(timestamp);
        const actualDelta = state.lastFrameTime ? Math.min((timestamp - state.lastFrameTime) / 1000, 0.2) : 1 / 60;
        state.lastFrameTime = timestamp;
        const delta = Math.min(paceFrame(pacer, clock.getDelta()), 0.05);
        adjustRenderingQuality(state, actualDelta, timestamp);
        // Settings key `graphics` and the low-FPS latch (no allocation when unchanged).
        resolveEffectsTier(state.performance, state.settings, qualityOf(state).stageWidth ?? 1280);
        state.accumulator = Math.min(0.1, state.accumulator + (state.paused ? 0 : delta));
        let simulationTime = 0,
            steps = 0;
        while (state.accumulator >= FIXED_STEP) {
            captureBeforeStep(state.interpolation, state);
            step(state, FIXED_STEP);
            simulationTime += FIXED_STEP;
            state.accumulator -= FIXED_STEP;
            steps++;
        }
        if (state.playing && !state.paused) stepsPerFrame[Math.min(steps, 3)]++;
        // Voyage: the final chapter's arrival ends the run (orchestrator endRun('arrival')).
        if (state.voyageArrived && state.playing) state.onArrival?.();
        // Flow V3: Libre ends when the storm catches the rider (orchestrator endRun('storm')).
        // V4: after the sand engulf (Feedback/StormFx set state.stormHold on storm:caught, ≤ 0.8 s).
        if (state.storm?.caught && state.playing && !(state.stormHold > 0)) state.onStormCaught?.();
        // Show the rider between the last two fixed steps; the simulated pose is restored right after the draw.
        if (!noInterpolation) blendPose(state.interpolation, state, state.accumulator / FIXED_STEP);
        if (state.level) {
            followRider(state, delta, simulationTime);
            animateWorld(state, delta);
            updateFeedback(state, delta, timestamp);
            updateRemotes(state, delta);
            if (state.playing && !state.paused) {
                updateMusic(state);
                if (timestamp - state.lastHud > 210) updateAmbient(state);
                if (timestamp - state.lastBroadcast > 120) {
                    broadcast(state);
                    state.lastBroadcast = timestamp;
                }
            }
            if (timestamp - state.lastHud > 210 || (state.finished && !state.hudFinished)) {
                updateHud(state);
                state.lastHud = timestamp;
                state.hudFinished = state.finished;
            }
        }
        if (motionEnabled && state.rider && state.camera) {
            const at = (motionCount++ % MOTION_FRAMES) * 5;
            motionLog[at] = timestamp;
            motionLog[at + 1] = state.camera.position.x;
            motionLog[at + 2] = state.camera.position.y;
            motionLog[at + 3] = state.rider.position.x;
            motionLog[at + 4] = state.rider.position.y;
        }
        updateEnvironment(state, delta);
        updateWildlife(state, delta);
        const warmup = warmupOf(state);
        const warmFrame = warmup !== undefined && warmup !== null && !warmup.done && warmup.renderer === state.renderer;
        if (warmFrame) beginWarmupFrame(state, warmup);
        const beforeCalls = state.renderer.info.render.calls;
        const beforeDraws = state.renderer.info.render.drawCalls ?? 0;
        const beforeTriangles = state.renderer.info.render.triangles;
        required(state.pipeline, 'pipeline').render();
        restorePose(state.interpolation, state);
        // RenderPipeline may leave renderer.info cumulative across frames. Publish
        // frame deltas so diagnostics remain meaningful even after a long session.
        state.lastRenderCalls = Math.max(0, state.renderer.info.render.calls - beforeCalls);
        state.lastRenderTriangles = Math.max(0, state.renderer.info.render.triangles - beforeTriangles);
        state.lastDrawCalls = Math.max(0, (state.renderer.info.render.drawCalls ?? 0) - beforeDraws);
        if (warmFrame) endWarmupFrame(state, warmup);
        // Once per level, after selectLevel resolved (levelReady; the scene pass
        // has rendered the level by then), so it never competes with loading.
        if (
            state.levelReady &&
            state.level &&
            state.landingPulse &&
            (!warmup || ((warmup.done || warmup.renderer !== state.renderer) && !sameScene(warmup.level, state.level)))
        )
            startPipelineWarmup(state);
    };
    render();
}

// Flow V2: start() swaps state.level for the run's seeded copy of the same
// authored level (Terrain.seededLevel: same scene, materials and assets), so
// the warm-up keys on the authored level and is not redone at every Start.
function sameScene(a: JourneyLevel | null | undefined, b: JourneyLevel | null | undefined): boolean {
    return (a?.base ?? a) === (b?.base ?? b);
}

// H2-006 shader/pipeline warm-up, once per level, never awaited by selectLevel
// (Start readiness is untouched; state.pipelineWarmup records the cost).
// Without it, three r186 compiles on first use: the landing/pickup rings, speed
// streaks and trail on their first appearance, and every chunk material again
// after Simulation.resetPlayer's chunk rebuild at Start (a pipeline, its
// programs and node state are released as soon as no RenderObject uses them).
//  1. compile: renderer.compileAsync() on the transient effects plus per-level
//     "keepers" (World.createPipelineKeepers: one degenerate 3-vertex mesh per
//     chunk material/attribute layout, including GLB props of later acts).
//     Pipelines are created asynchronously (no GPU stall). three r187 shares the
//     shaders built by compileAsync() with the scene pass of the render pipeline
//     (RenderContext.stateKey), so the renderer's own target is left untouched:
//     forcing the pass target here made the pass read and write the "output"
//     texture in the same render pass (WebGPU validation errors every frame).
//  2. frames: WARMUP_BATCH items per frame join the real frame (keepers in the
//     scene, transients shown at their parked off-screen spots, zero opacity or
//     zero instances): their node state is built in the frame's own render
//     context and the keepers then hold pipeline, programs and node state for
//     the level, so chunk streaming and the Start rebuild reuse them. Nothing
//     visible is drawn: keepers are zero-area, transients are off-screen.
// Keepers are disposed by World.clearScene.
const WARMUP_BATCH = 4;

function startPipelineWarmup(state: JourneyState) {
    const renderer = required(state.renderer, 'renderer'),
        scene = required(state.scene, 'scene');
    const camera = required(state.camera, 'camera'),
        level = state.level;
    const warmup: PipelineWarmup = {
        level,
        renderer,
        done: false,
        compiling: false,
        error: null,
        started: performance.now(),
        compileMs: 0,
        ms: 0,
        programs: 0,
        keepers: null,
        keeperMeshes: [],
        queue: [],
        cursor: 0,
        batchEnd: 0,
        saved: [],
    };
    state.pipelineWarmup = warmup;
    const programsBefore = renderer.info.memory.programs ?? 0;
    const keepers = createPipelineKeepers(state);
    warmup.keepers = keepers;
    const featureMeshes = featureMeshesOf(state),
        stormWall = stormWallOf(state);
    const candidates: (THREE.Object3D | null | undefined)[] = [
        state.landingPulse,
        state.pickupConfirmation,
        state.trailPool?.mesh,
        chunkInstancesOf(state)?.piers?.mesh,
        featureMeshes?.rails,
        featureMeshes?.thermals,
        featureMeshes?.hazards,
        sparkPoolOf(state)?.mesh,
        stormWall?.wall,
        stormWall?.streaks,
        state.memoryRelics?.bells,
        state.memoryRelics?.halos,
        ...(wildlifeOf(state)?.meshes ?? []),
        ...(weatherParticlesOf(state)?.meshes ?? []),
        // V5: parked ghost rider + record flag (Ghost.prepareGhostWarmup), so the first record-seed run does not compile them.
        ...(state.ghostWarm ?? []),
        ...state.speedStreaks,
    ];
    const transients = candidates.filter((object): object is THREE.Object3D => Boolean(object));
    const roots = [keepers, ...transients];
    // compileAsync only projects objects that are visible and in the frustum,
    // and does so synchronously before its first await: force, call, restore.
    const saved: boolean[] = [];
    for (const root of roots) {
        saved.push(root.visible);
        root.visible = true;
        root.traverse((object) => {
            saved.push(object.frustumCulled);
            object.frustumCulled = false;
        });
    }
    let compile: Promise<unknown>;
    try {
        warmup.compiling = true;
        compile = Promise.all(roots.map((root) => renderer.compileAsync(root, camera, scene)));
    } catch (error) {
        compile = Promise.reject(error);
    } finally {
        let cursor = 0;
        for (const root of roots) {
            root.visible = saved[cursor++];
            root.traverse((object) => {
                object.frustumCulled = saved[cursor++];
            });
        }
    }
    warmup.keeperMeshes = [...keepers.children] as THREE.Mesh[];
    warmup.queue = [...warmup.keeperMeshes, ...transients];
    keepers.clear();
    void compile
        .catch((error) => {
            warmup.error = String(error?.message ?? error);
        })
        .then(() => {
            warmup.compiling = false;
            warmup.compileMs = performance.now() - warmup.started;
            warmup.programs = (renderer.info.memory.programs ?? programsBefore) - programsBefore;
            if (!sameScene(state.level, level) || state.renderer !== renderer || warmup.error) {
                // Level switch or dispose meanwhile: clearScene already released these
                // objects, but compileAsync may have re-created renderer data since.
                releaseWarmupObjects(warmup.queue);
                finishWarmup(state, warmup);
            }
        });
}

function beginWarmupFrame(state: JourneyState, warmup: PipelineWarmup) {
    if (warmup.compiling) return;
    if (!sameScene(state.level, warmup.level) || state.renderer !== warmup.renderer || !warmup.keepers) {
        finishWarmup(state, warmup);
        return;
    }
    if (warmup.cursor === 0 && !warmup.keepers.parent) required(state.scene, 'scene').add(warmup.keepers);
    const saved = warmup.saved;
    saved.length = 0;
    const end = Math.min(warmup.queue.length, warmup.cursor + WARMUP_BATCH);
    for (let index = warmup.cursor; index < end; index++) {
        const item = warmup.queue[index];
        if (item.userData.pipelineKeeper) {
            warmup.keepers.add(item);
            continue;
        }
        saved.push(item.visible, item.frustumCulled);
        // ISS-032: an idle mesh with an empty draw range (weather streaks / banks
        // in clear weather) would issue a zero-index draw. Its pipeline is held by
        // its keeper (World.createPipelineKeepers) and was compiled above.
        if (!hasDrawRange(item)) continue;
        item.visible = true;
        item.frustumCulled = false;
    }
    warmup.batchEnd = end;
}

function endWarmupFrame(state: JourneyState, warmup: PipelineWarmup) {
    if (warmup.compiling || warmup.done) return;
    const saved = warmup.saved;
    let cursor = 0;
    for (let index = warmup.cursor; index < warmup.batchEnd; index++) {
        const item = warmup.queue[index];
        if (item.userData.pipelineKeeper) continue;
        item.visible = saved[cursor++];
        item.frustumCulled = saved[cursor++];
    }
    warmup.cursor = warmup.batchEnd;
    if (warmup.cursor >= warmup.queue.length) finishWarmup(state, warmup);
}

function finishWarmup(state: JourneyState, warmup: PipelineWarmup) {
    // Keepers leave the scene but stay alive (holding their RenderObjects).
    warmup.keepers?.parent?.remove(warmup.keepers);
    warmup.ms = performance.now() - warmup.started;
    warmup.queue = [];
    warmup.done = true;
}

function releaseWarmupObjects(objects: THREE.Object3D[]) {
    for (const root of objects) {
        root.traverse((object) => {
            try {
                object.dispatchEvent({ type: 'dispose' });
                const geometry = (object as { geometry?: THREE.BufferGeometry }).geometry;
                if (geometry?.userData.pipelineKeeper) geometry.dispose();
            } catch {
                /* renderer already disposed */
            }
        });
    }
}
export function disposeRenderer(state: JourneyState) {
    if (typeof window !== 'undefined') delete window.__JOURNEY_QUALITY__;
    state.pipeline?.dispose();
    state.pipeline = null;
    void state.renderer?.dispose().catch((error) => console.warn('Journey renderer dispose failed:', error));
    state.renderer?.domElement.remove();
}
