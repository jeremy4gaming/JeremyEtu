// @ts-check
// WebGPU renderer + bloom pipeline, sizing, adaptive pixel ratio and the RAF
// loop that drives the fixed 120 Hz simulation and every per-frame system.
import * as THREE from 'three/webgpu';
import { pass, saturation, uniform, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { createRenderQuality, maximumPixelRatio, measureRenderQuality, resolveEffectsTier, hasDrawRange } from '../RenderQuality.js';
import { step } from './Simulation.js';
import { createCamera, followRider, frustumViewHeight } from './Camera.js';
import { animateWorld, updateEnvironment, createPipelineKeepers } from './World.js';
import { updateWildlife } from './Wildlife.js';
import { updateFeedback } from './Feedback.js';
import { updateRemotes, broadcast } from './Network.js';
import { updateAmbient, updateMusic } from './Audio.js';
import { updateHud } from './Hud.js';

const FIXED_STEP = 1 / 120;

/**
 * @typedef {import('./State.js').JourneyState} JourneyState
 * @typedef {import('three/webgpu').Object3D} Object3D
 * @typedef {object} PipelineWarmup
 * @property {import('./State.js').JourneyLevel | null} level
 * @property {import('three/webgpu').WebGPURenderer} renderer
 * @property {boolean} done
 * @property {boolean} compiling
 * @property {string | null} error
 * @property {number} started
 * @property {number} compileMs
 * @property {number} ms
 * @property {number} programs
 * @property {import('three/webgpu').Group | null} keepers
 * @property {Object3D[]} keeperMeshes
 * @property {Object3D[]} queue
 * @property {number} cursor
 * @property {number} batchEnd
 * @property {boolean[]} saved
 * @property {import('three/webgpu').RenderTarget | null} target
 * @property {import('three/webgpu').MRTNode | null} mrt
 * @property {import('three/webgpu').RenderTarget | null} previousTarget
 * @property {import('three/webgpu').MRTNode | null} previousMRT
 * @typedef {ReturnType<typeof pass>} ScenePass
 * @typedef {import('three/webgpu').Mesh | import('three/webgpu').InstancedMesh} WarmMesh
 * @typedef {import('./State.js').JourneyState['performance'] & { stageWidth?: number }} StagedQuality
 * @typedef {import('./Wildlife.js').WildlifeSystem} WildlifeSystem
 */

/** @param {JourneyState} state @returns {PipelineWarmup | null} */
const warmupOf = state => /** @type {PipelineWarmup | null} */ (state.pipelineWarmup);
/** @param {JourneyState} state @returns {ScenePass | null} */
const scenePassOf = state => /** @type {ScenePass | null} */ (state.scenePass);
/** @param {JourneyState} state @returns {StagedQuality} */
const qualityOf = state => state.performance;
/** @param {JourneyState} state @returns {WildlifeSystem | null} */
const wildlifeOf = state => /** @type {WildlifeSystem | null} */ (state.wildlife);
/** @param {JourneyState} state @returns {ReturnType<typeof import('../Particles.js').createWeatherParticles> | null} */
const weatherParticlesOf = state => /** @type {ReturnType<typeof import('../Particles.js').createWeatherParticles> | null} */ (state.weatherParticles);
/** @param {JourneyState} state @returns {{ wall: Object3D, streaks: Object3D } | null} */
const stormWallOf = state => /** @type {{ wall: Object3D, streaks: Object3D } | null} */ (state.stormWall);
/** @param {JourneyState} state @returns {{ rails: Object3D, thermals: Object3D, hazards: Object3D } | null} */
const featureMeshesOf = state => /** @type {{ rails: Object3D, thermals: Object3D, hazards: Object3D } | null} */ (state.featureMeshes);
/** @param {JourneyState} state @returns {{ piers: { mesh: Object3D } | null } | null} */
const chunkInstancesOf = state => /** @type {{ piers: { mesh: Object3D } | null } | null} */ (state.chunkInstances);
/** @param {JourneyState} state @returns {{ mesh: Object3D } | null} */
const sparkPoolOf = state => /** @type {{ mesh: Object3D } | null} */ (state.sparkPool);

/**
 * A runtime-state slot that must be set by the time the render loop runs.
 * @template T
 * @param {T | null | undefined} value
 * @param {string} what
 * @returns {T}
 */
function required(value, what) {
    if (value === null || value === undefined) throw new TypeError(`Journey ${what} is not ready`);
    return value;
}

/**
 * @param {JourneyState} state
 * @param {HTMLElement} stage
 */
export async function createRenderer(state, stage) {
    state.scene = new THREE.Scene();
    state.camera = createCamera();
    state.renderer = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance' });
    state.renderer.outputColorSpace = THREE.SRGBColorSpace;
    state.renderer.toneMapping = THREE.AgXToneMapping;
    state.renderer.toneMappingExposure = 1.6;
    state.renderer.shadowMap.enabled = true;
    state.renderer.shadowMap.type = THREE.PCFShadowMap;
    await state.renderer.init();
    state.pipeline = new THREE.RenderPipeline(state.renderer);
    const sceneColor = pass(state.scene, state.camera);
    // Kept for the pipeline warm-up: node materials read the current render
    // target while they build, so it compiles against this pass's target.
    state.scenePass = sceneColor;
    // Only luminous highlights bloom; the landscape retains its texture and contrast.
    const graded = saturation(sceneColor.add(bloom(sceneColor, 0.28, 0.35, 1.15)), 1.08);
    // Photo-mode grades (UiAgent, PhotoMode.js): extra saturation and a linear tint
    // before tone mapping, rgb only. The defaults (1, white) reproduce the output above.
    const grade = { saturation: uniform(1), tint: uniform(new THREE.Vector3(1, 1, 1)) };
    state.grade = grade;
    // three's typings declare saturation() as vec3, but it returns the vec4 it is given.
    const gradedColor = /** @type {import('three/webgpu').Node<'vec4'>} */ (/** @type {unknown} */ (graded));
    state.pipeline.outputNode = vec4(saturation(gradedColor.rgb, grade.saturation).mul(grade.tint), gradedColor.a);
    /** @type {StagedQuality} */
    const quality = createRenderQuality();
    state.performance = quality;
    quality.pixelRatio = maximumPixelRatio(stage.clientWidth, stage.clientHeight,
        window.devicePixelRatio, stage.clientWidth < 700);
    state.renderer.setPixelRatio(quality.pixelRatio);
    quality.stageWidth = stage.clientWidth;
    resolveEffectsTier(quality, state.settings, stage.clientWidth);
    installQualityDebug(state);
}

// `/journey?debug` only: effects tier and three's own memory accounting
// (window.__JOURNEY_QUALITY__.snapshot(); QA / performance scripts).
/** @param {JourneyState} state */
function installQualityDebug(state) {
    if (typeof window === 'undefined' || !new URLSearchParams(window.location?.search ?? '').has('debug')) return;
    window.__JOURNEY_QUALITY__ = {
        snapshot: () => {
            const quality = state.performance, memory = state.renderer?.info.memory;
            return { mode: quality.tierMode, tier: quality.tier.name, reducedEffects: quality.tier.reducedEffects,
                reason: quality.tierReason, lowFps: quality.lowFps, fps: quality.fps, pixelRatio: quality.pixelRatio,
                limits: { ...quality.tier }, surfaceSize: state.environment?.surfaceSize ?? null,
                weatherLimits: weatherParticlesOf(state)?.limits ?? null, wildlifeDensity: wildlifeOf(state)?.density ?? null,
                visibility: state.weather?.visibility ?? null,
                memory: { total: memory?.total, texturesSize: memory?.texturesSize, textures: memory?.textures,
                    geometries: memory?.geometries, programs: memory?.programs, uniformBuffers: memory?.uniformBuffers,
                    attributesSize: memory?.attributesSize } };
        }
    };
}

/** @param {JourneyState} state */
export function resize(state) {
    if (!state.stage || !state.renderer || !state.camera) return;
    const width = Math.max(state.stage.clientWidth, 1), height = Math.max(state.stage.clientHeight, 1);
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
    state.camera.left = -viewHeight * aspect / 2;
    state.camera.right = viewHeight * aspect / 2;
    state.camera.top = viewHeight / 2;
    state.camera.bottom = -viewHeight / 2;
    state.camera.updateProjectionMatrix();
    state.renderer.setSize(width, height);
    state.environment?.resize(width, height);
}

/**
 * @param {JourneyState} state
 * @param {number} deltaTime
 * @param {number} timestamp
 */
function adjustRenderingQuality(state, deltaTime, timestamp) {
    if (state.paused || !state.playing) return;
    const stage = required(state.stage, 'stage');
    const maximum = maximumPixelRatio(stage.clientWidth, stage.clientHeight,
        window.devicePixelRatio, stage.clientWidth < 700);
    const target = measureRenderQuality(state.performance, deltaTime, timestamp, maximum);
    if (target === null) return;
    required(state.renderer, 'renderer').setPixelRatio(target);
    resize(state);
}

// Starts the RAF loop (one closure per initialize; nothing allocated per frame).
/** @param {JourneyState} state */
export function startRenderLoop(state) {
    const render = (timestamp = 0) => {
        if (state.disposed || !state.renderer) return;
        state.frame = requestAnimationFrame(render);
        const clock = required(state.clock, 'clock');
        clock.update(timestamp);
        const actualDelta = state.lastFrameTime ? Math.min((timestamp - state.lastFrameTime) / 1000, 0.2) : 1 / 60;
        state.lastFrameTime = timestamp;
        const delta = Math.min(clock.getDelta(), 0.05);
        adjustRenderingQuality(state, actualDelta, timestamp);
        // Settings key `graphics` and the low-FPS latch (no allocation when unchanged).
        resolveEffectsTier(state.performance, state.settings, qualityOf(state).stageWidth ?? 1280);
        state.accumulator = Math.min(0.1, state.accumulator + (state.paused ? 0 : delta));
        let simulationTime = 0;
        while (state.accumulator >= FIXED_STEP) {
            step(state, FIXED_STEP);
            simulationTime += FIXED_STEP;
            state.accumulator -= FIXED_STEP;
        }
        // Voyage: the final chapter's arrival ends the run (orchestrator endRun('arrival')).
        if (state.voyageArrived && state.playing) state.onArrival?.();
        // Flow V3: Libre ends when the storm catches the rider (orchestrator endRun('storm')).
        // V4: after the sand engulf (Feedback/StormFx set state.stormHold on storm:caught, ≤ 0.8 s).
        if (state.storm?.caught && state.playing && !(state.stormHold > 0)) state.onStormCaught?.();
        if (state.level) {
            followRider(state, delta, simulationTime);
            animateWorld(state, delta);
            updateFeedback(state, delta, timestamp);
            updateRemotes(state, delta);
            if (state.playing && !state.paused) {
                updateMusic(state);
                if (timestamp - state.lastHud > 210) updateAmbient(state);
                if (timestamp - state.lastBroadcast > 120) { broadcast(state); state.lastBroadcast = timestamp; }
            }
            if (timestamp - state.lastHud > 210 || (state.finished && !state.hudFinished)) {
                updateHud(state); state.lastHud = timestamp; state.hudFinished = state.finished;
            }
        }
        updateEnvironment(state, delta);
        updateWildlife(state, delta);
        const warmup = warmupOf(state);
        const warmFrame = warmup !== undefined && warmup !== null && !warmup.done && warmup.renderer === state.renderer;
        if (warmFrame) beginWarmupFrame(state, warmup);
        const beforeCalls = state.renderer.info.render.calls;
        const beforeDraws = state.renderer.info.render.drawCalls ?? 0;
        const beforeTriangles = state.renderer.info.render.triangles;
        if (warmFrame && warmup.compiling) {
            state.renderer.setRenderTarget(warmup.previousTarget);
            state.renderer.setMRT(warmup.previousMRT);
        }
        required(state.pipeline, 'pipeline').render();
        if (warmFrame && warmup.compiling) {
            state.renderer.setRenderTarget(warmup.target);
            state.renderer.setMRT(warmup.mrt);
        }
        // RenderPipeline may leave renderer.info cumulative across frames. Publish
        // frame deltas so diagnostics remain meaningful even after a long session.
        state.lastRenderCalls = Math.max(0, state.renderer.info.render.calls - beforeCalls);
        state.lastRenderTriangles = Math.max(0, state.renderer.info.render.triangles - beforeTriangles);
        state.lastDrawCalls = Math.max(0, (state.renderer.info.render.drawCalls ?? 0) - beforeDraws);
        if (warmFrame) endWarmupFrame(state, warmup);
        // Once per level, after selectLevel resolved (levelReady; the scene pass
        // has rendered the level by then), so it never competes with loading.
        if (state.levelReady && state.level && state.landingPulse && (!warmup || ((warmup.done || warmup.renderer !== state.renderer)
            && !sameScene(warmup.level, state.level)))) startPipelineWarmup(state);
    };
    render();
}

// Flow V2: start() swaps state.level for the run's seeded copy of the same
// authored level (Terrain.seededLevel: same scene, materials and assets), so
// the warm-up keys on the authored level and is not redone at every Start.
/**
 * @param {import('./State.js').JourneyLevel | null | undefined} a
 * @param {import('./State.js').JourneyLevel | null | undefined} b
 * @returns {boolean}
 */
function sameScene(a, b) {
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
//     Pipelines are created asynchronously (no GPU stall). Node materials read
//     renderer.getRenderTarget() while they build, so the scene pass's target
//     stays set between frames and is swapped out only around the real render.
//  2. frames: WARMUP_BATCH items per frame join the real frame (keepers in the
//     scene, transients shown at their parked off-screen spots, zero opacity or
//     zero instances): their node state is built in the frame's own render
//     context and the keepers then hold pipeline, programs and node state for
//     the level, so chunk streaming and the Start rebuild reuse them. Nothing
//     visible is drawn: keepers are zero-area, transients are off-screen.
// Keepers are disposed by World.clearScene.
const WARMUP_BATCH = 4;

/** @param {JourneyState} state */
function startPipelineWarmup(state) {
    const renderer = required(state.renderer, 'renderer'), scene = required(state.scene, 'scene');
    const camera = required(state.camera, 'camera'), level = state.level, scenePass = scenePassOf(state);
    /** @type {PipelineWarmup} */
    const warmup = {
        level, renderer, done: false, compiling: false, error: null, started: performance.now(),
        compileMs: 0, ms: 0, programs: 0, keepers: null, keeperMeshes: [], queue: [], cursor: 0, batchEnd: 0, saved: [],
        target: scenePass?.renderTarget ?? null, mrt: scenePass?.getMRT?.() ?? null,
        previousTarget: renderer.getRenderTarget(), previousMRT: renderer.getMRT()
    };
    state.pipelineWarmup = warmup;
    const programsBefore = renderer.info.memory.programs ?? 0;
    const keepers = createPipelineKeepers(state);
    warmup.keepers = keepers;
    const featureMeshes = featureMeshesOf(state), stormWall = stormWallOf(state);
    /** @type {(Object3D | null | undefined)[]} */
    const candidates = [state.landingPulse, state.pickupConfirmation, state.trailPool?.mesh,
        chunkInstancesOf(state)?.piers?.mesh, featureMeshes?.rails, featureMeshes?.thermals,
        featureMeshes?.hazards,
        sparkPoolOf(state)?.mesh, stormWall?.wall, stormWall?.streaks, state.memoryRelics?.bells, state.memoryRelics?.halos, ...(wildlifeOf(state)?.meshes ?? []), ...(weatherParticlesOf(state)?.meshes ?? []),
        // V5: parked ghost rider + record flag (Ghost.prepareGhostWarmup), so the first record-seed run does not compile them.
        ...(state.ghostWarm ?? []),
        ...state.speedStreaks];
    const transients = /** @type {Object3D[]} */ (candidates.filter(Boolean));
    const roots = [keepers, ...transients];
    // compileAsync only projects objects that are visible and in the frustum,
    // and does so synchronously before its first await: force, call, restore.
    /** @type {boolean[]} */
    const saved = [];
    for (const root of roots) {
        saved.push(root.visible);
        root.visible = true;
        root.traverse(object => { saved.push(object.frustumCulled); object.frustumCulled = false; });
    }
    /** @type {Promise<unknown>} */
    let compile;
    try {
        renderer.setRenderTarget(warmup.target);
        renderer.setMRT(warmup.mrt);
        warmup.compiling = true;
        compile = Promise.all(roots.map(root => renderer.compileAsync(root, camera, scene)));
    } catch (error) {
        compile = Promise.reject(error);
    } finally {
        let cursor = 0;
        for (const root of roots) {
            root.visible = saved[cursor++];
            root.traverse(object => { object.frustumCulled = saved[cursor++]; });
        }
    }
    warmup.keeperMeshes = [...keepers.children];
    warmup.queue = [...warmup.keeperMeshes, ...transients];
    keepers.clear();
    compile.catch(error => { warmup.error = String(error?.message ?? error); }).then(() => {
        warmup.compiling = false;
        renderer.setRenderTarget(warmup.previousTarget);
        renderer.setMRT(warmup.previousMRT);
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

/**
 * @param {JourneyState} state
 * @param {PipelineWarmup} warmup
 */
function beginWarmupFrame(state, warmup) {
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
        if (item.userData.pipelineKeeper) { warmup.keepers.add(item); continue; }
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

/**
 * @param {JourneyState} state
 * @param {PipelineWarmup} warmup
 */
function endWarmupFrame(state, warmup) {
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

/**
 * @param {JourneyState} state
 * @param {PipelineWarmup} warmup
 */
function finishWarmup(state, warmup) {
    // Keepers leave the scene but stay alive (holding their RenderObjects).
    warmup.keepers?.parent?.remove(warmup.keepers);
    warmup.ms = performance.now() - warmup.started;
    warmup.queue = [];
    warmup.done = true;
}

/** @param {Object3D[]} objects */
function releaseWarmupObjects(objects) {
    for (const root of objects) {
        root.traverse(object => {
            try {
                object.dispatchEvent({ type: 'dispose' });
                const geometry = /** @type {{ geometry?: import('three/webgpu').BufferGeometry }} */ (object).geometry;
                if (geometry?.userData.pipelineKeeper) geometry.dispose();
            } catch { /* renderer already disposed */ }
        });
    }
}
/** @param {JourneyState} state */
export function disposeRenderer(state) {
    if (typeof window !== 'undefined') delete window.__JOURNEY_QUALITY__;
    state.pipeline?.dispose();
    state.pipeline = null;
    state.renderer?.dispose();
    state.renderer?.domElement.remove();
}
