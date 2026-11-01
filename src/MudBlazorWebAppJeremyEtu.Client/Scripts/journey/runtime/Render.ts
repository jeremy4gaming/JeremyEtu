// WebGPU renderer + bloom pipeline, sizing, adaptive pixel ratio and the RAF
// loop that drives the fixed 120 Hz simulation and every per-frame system.
// The pipeline warm-up lives in ./render/warmup.ts.
import { createFramePacer, paceFrame } from '../../shared/FramePacer.ts';
import { showGpuLostNotice } from '../../shared/GpuLoss.ts';
import { blendPose, captureBeforeStep, restorePose } from '../../shared/Interpolation.ts';
import * as THREE from 'three/webgpu';
import { pass, saturation, uniform, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { createRenderQuality, maximumPixelRatio, measureRenderQuality, resolveEffectsTier } from '../RenderQuality.ts';
import { step } from './Simulation.ts';
import { createCamera, followRider, frustumViewHeight } from './Camera.ts';
import { animateWorld, updateEnvironment } from './World.ts';
import { updateWildlife } from './Wildlife.ts';
import { updateFeedback } from './Feedback.ts';
import { updateRemotes, broadcast } from './Network.ts';
import { updateAmbient, updateMusic } from './Audio.ts';
import { updateHud } from './Hud.ts';
import type { JourneyState } from './State.ts';
import {
    qualityOf,
    required,
    sameScene,
    warmupOf,
    weatherParticlesOf,
    wildlifeOf,
    type StagedQuality,
} from './render/support.ts';
import { beginWarmupFrame, endWarmupFrame, startPipelineWarmup } from './render/warmup.ts';
import type { PipelineWarmup } from './render/warmup.ts';

export type { PipelineWarmup } from './render/warmup.ts';
export type { StagedQuality } from './render/support.ts';

const FIXED_STEP = 1 / 120;

// Frames that ran 0, 1, 2 and 3+ simulation steps while playing (exposed by the ?debug snapshot).
const stepsPerFrame = [0, 0, 0, 0];

// `?debug` only: per-frame [time, camera x, camera y, rider x, rider y] of the last 1200 frames, to measure
// how evenly the picture moves (window.__JOURNEY_QUALITY__.motion()).
const MOTION_FRAMES = 1200;
const motionLog = new Float64Array(MOTION_FRAMES * 5);
let motionCount = 0;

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
            const quality = state.performance;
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
                memory: memoryStats(state.renderer?.info.memory),
            };
        },
    };
}

type RendererMemory = THREE.WebGPURenderer['info']['memory'] | undefined;

function memoryStats(memory: RendererMemory) {
    return {
        total: memory?.total,
        texturesSize: memory?.texturesSize,
        textures: memory?.textures,
        geometries: memory?.geometries,
        programs: memory?.programs,
        uniformBuffers: memory?.uniformBuffers,
        attributesSize: memory?.attributesSize,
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
        const simulationTime = advanceSimulation(state);
        reportRunEnds(state);
        // Show the rider between the last two fixed steps; the simulated pose is restored right after the draw.
        if (!noInterpolation) blendPose(state.interpolation, state, state.accumulator / FIXED_STEP);
        if (state.level) updateLevelFrame(state, delta, simulationTime, timestamp);
        if (motionEnabled) recordMotion(state, timestamp);
        updateEnvironment(state, delta);
        updateWildlife(state, delta);
        const warmup = warmupOf(state);
        const warmFrame = isWarmFrame(state, warmup);
        if (warmFrame) beginWarmupFrame(state, warmup);
        drawFrame(state);
        if (warmFrame) endWarmupFrame(state, warmup);
        // Once per level, after selectLevel resolved (levelReady; the scene pass
        // has rendered the level by then), so it never competes with loading.
        if (warmupDue(state, warmup)) startPipelineWarmup(state);
    };
    render();
}

// The warm-up is still building for this renderer, so the frame carries its batch.
function isWarmFrame(state: JourneyState, warmup: PipelineWarmup | null | undefined): warmup is PipelineWarmup {
    return warmup !== undefined && warmup !== null && !warmup.done && warmup.renderer === state.renderer;
}

function warmupDue(state: JourneyState, warmup: PipelineWarmup | null | undefined): boolean {
    return !!(
        state.levelReady &&
        state.level &&
        state.landingPulse &&
        (!warmup || ((warmup.done || warmup.renderer !== state.renderer) && !sameScene(warmup.level, state.level)))
    );
}

// Runs the fixed steps owed this frame; returns the simulated time advanced.
function advanceSimulation(state: JourneyState): number {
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
    return simulationTime;
}

// Run ends are reported to the orchestrator, never decided here.
function reportRunEnds(state: JourneyState) {
    // Voyage: the final chapter's arrival ends the run (orchestrator endRun('arrival')).
    if (state.voyageArrived && state.playing) state.onArrival?.();
    // Flow V3: Libre ends when the storm catches the rider (orchestrator endRun('storm')).
    // V4: after the sand engulf (Feedback/StormFx set state.stormHold on storm:caught, ≤ 0.8 s).
    if (state.storm?.caught && state.playing && !(state.stormHold > 0)) state.onStormCaught?.();
}

function updateLevelFrame(state: JourneyState, delta: number, simulationTime: number, timestamp: number) {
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

function recordMotion(state: JourneyState, timestamp: number) {
    const camera = state.camera,
        rider = state.rider;
    if (!rider || !camera) return;
    const at = (motionCount++ % MOTION_FRAMES) * 5;
    motionLog[at] = timestamp;
    motionLog[at + 1] = camera.position.x;
    motionLog[at + 2] = camera.position.y;
    motionLog[at + 3] = rider.position.x;
    motionLog[at + 4] = rider.position.y;
}

// The scene pass, then the frame's render counters as deltas (see below).
function drawFrame(state: JourneyState) {
    const renderer = required(state.renderer, 'renderer');
    const beforeCalls = renderer.info.render.calls;
    const beforeDraws = renderer.info.render.drawCalls ?? 0;
    const beforeTriangles = renderer.info.render.triangles;
    required(state.pipeline, 'pipeline').render();
    restorePose(state.interpolation, state);
    // RenderPipeline may leave renderer.info cumulative across frames. Publish
    // frame deltas so diagnostics remain meaningful even after a long session.
    state.lastRenderCalls = Math.max(0, renderer.info.render.calls - beforeCalls);
    state.lastRenderTriangles = Math.max(0, renderer.info.render.triangles - beforeTriangles);
    state.lastDrawCalls = Math.max(0, (renderer.info.render.drawCalls ?? 0) - beforeDraws);
}

export function disposeRenderer(state: JourneyState) {
    if (typeof window !== 'undefined') delete window.__JOURNEY_QUALITY__;
    state.pipeline?.dispose();
    state.pipeline = null;
    void state.renderer?.dispose().catch((error) => console.warn('Journey renderer dispose failed:', error));
    state.renderer?.domElement.remove();
}
