// WebGPU renderer + bloom pipeline, sizing, adaptive pixel ratio and the RAF
// loop that drives the fixed 120 Hz simulation and every per-frame system.
import * as THREE from 'three/webgpu';
import { pass, saturation, uniform, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { createRenderQuality, maximumPixelRatio, measureRenderQuality, resolveEffectsTier, hasDrawRange } from '../RenderQuality.js?v=5f9b35e5';
import { step } from './Simulation.js?v=359613bd';
import { createCamera, followRider, frustumViewHeight } from './Camera.js?v=ad5365c8';
import { animateWorld, updateEnvironment, createPipelineKeepers } from './World.js?v=d7b7044f';
import { updateWildlife } from './Wildlife.js?v=37abd339';
import { updateFeedback } from './Feedback.js?v=983ea4e7';
import { updateRemotes, broadcast } from './Network.js?v=e25e025d';
import { updateAmbient, updateMusic } from './Audio.js?v=60376ffa';
import { updateHud } from './Hud.js?v=56cb8146';

const FIXED_STEP = 1 / 120;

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
    state.grade = { saturation: uniform(1), tint: uniform(new THREE.Vector3(1, 1, 1)) };
    state.pipeline.outputNode = vec4(saturation(graded.rgb, state.grade.saturation).mul(state.grade.tint), graded.a);
    state.performance = createRenderQuality();
    state.performance.pixelRatio = maximumPixelRatio(stage.clientWidth, stage.clientHeight,
        window.devicePixelRatio, stage.clientWidth < 700);
    state.renderer.setPixelRatio(state.performance.pixelRatio);
    state.performance.stageWidth = stage.clientWidth;
    resolveEffectsTier(state.performance, state.settings, stage.clientWidth);
    installQualityDebug(state);
}

// `/journey?debug` only: effects tier and three's own memory accounting
// (window.__JOURNEY_QUALITY__.snapshot(); QA / performance scripts).
function installQualityDebug(state) {
    if (typeof window === 'undefined' || !new URLSearchParams(window.location?.search ?? '').has('debug')) return;
    window.__JOURNEY_QUALITY__ = {
        snapshot: () => {
            const quality = state.performance, memory = state.renderer?.info.memory ?? {};
            return { mode: quality.tierMode, tier: quality.tier.name, reducedEffects: quality.tier.reducedEffects,
                reason: quality.tierReason, lowFps: quality.lowFps, fps: quality.fps, pixelRatio: quality.pixelRatio,
                limits: { ...quality.tier }, surfaceSize: state.environment?.surfaceSize ?? null,
                weatherLimits: state.weatherParticles?.limits ?? null, wildlifeDensity: state.wildlife?.density ?? null,
                visibility: state.weather?.visibility ?? null,
                memory: { total: memory.total, texturesSize: memory.texturesSize, textures: memory.textures,
                    geometries: memory.geometries, programs: memory.programs, uniformBuffers: memory.uniformBuffers,
                    attributesSize: memory.attributesSize } };
        }
    };
}

export function resize(state) {
    if (!state.stage || !state.renderer || !state.camera) return;
    const width = Math.max(state.stage.clientWidth, 1), height = Math.max(state.stage.clientHeight, 1);
    state.performance.stageWidth = width;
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

function adjustRenderingQuality(state, deltaTime, timestamp) {
    if (state.paused || !state.playing) return;
    const maximum = maximumPixelRatio(state.stage.clientWidth, state.stage.clientHeight,
        window.devicePixelRatio, state.stage.clientWidth < 700);
    const target = measureRenderQuality(state.performance, deltaTime, timestamp, maximum);
    if (target === null) return;
    state.renderer.setPixelRatio(target);
    resize(state);
}

// Starts the RAF loop (one closure per initialize; nothing allocated per frame).
export function startRenderLoop(state) {
    const render = (timestamp = 0) => {
        if (state.disposed || !state.renderer) return;
        state.frame = requestAnimationFrame(render);
        state.clock.update(timestamp);
        const actualDelta = state.lastFrameTime ? Math.min((timestamp - state.lastFrameTime) / 1000, 0.2) : 1 / 60;
        state.lastFrameTime = timestamp;
        const delta = Math.min(state.clock.getDelta(), 0.05);
        adjustRenderingQuality(state, actualDelta, timestamp);
        // Settings key `graphics` and the low-FPS latch (no allocation when unchanged).
        resolveEffectsTier(state.performance, state.settings, state.performance.stageWidth ?? 1280);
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
        const warmup = state.pipelineWarmup;
        const warmFrame = warmup !== undefined && warmup !== null && !warmup.done && warmup.renderer === state.renderer;
        if (warmFrame) beginWarmupFrame(state, warmup);
        const beforeCalls = state.renderer.info.render.calls;
        const beforeDraws = state.renderer.info.render.drawCalls ?? 0;
        const beforeTriangles = state.renderer.info.render.triangles;
        if (warmFrame && warmup.compiling) {
            state.renderer.setRenderTarget(warmup.previousTarget);
            state.renderer.setMRT(warmup.previousMRT);
        }
        state.pipeline.render();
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

function startPipelineWarmup(state) {
    const { renderer, scene, camera, level, scenePass } = state;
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
    const transients = [state.landingPulse, state.pickupConfirmation, state.trailPool?.mesh,
        state.chunkInstances?.piers?.mesh, state.featureMeshes?.rails, state.featureMeshes?.thermals,
        state.featureMeshes?.hazards,
        state.sparkPool?.mesh, state.stormWall?.wall, state.stormWall?.streaks, state.memoryRelics?.bells, state.memoryRelics?.halos, ...(state.wildlife?.meshes ?? []), ...(state.weatherParticles?.meshes ?? []),
        // V5: parked ghost rider + record flag (Ghost.prepareGhostWarmup), so the first record-seed run does not compile them.
        ...(state.ghostWarm ?? []),
        ...state.speedStreaks].filter(Boolean);
    const roots = [keepers, ...transients];
    // compileAsync only projects objects that are visible and in the frustum,
    // and does so synchronously before its first await: force, call, restore.
    const saved = [];
    for (const root of roots) {
        saved.push(root.visible);
        root.visible = true;
        root.traverse(object => { saved.push(object.frustumCulled); object.frustumCulled = false; });
    }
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

function beginWarmupFrame(state, warmup) {
    if (warmup.compiling) return;
    if (!sameScene(state.level, warmup.level) || state.renderer !== warmup.renderer || !warmup.keepers) {
        finishWarmup(state, warmup);
        return;
    }
    if (warmup.cursor === 0 && !warmup.keepers.parent) state.scene.add(warmup.keepers);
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

function finishWarmup(state, warmup) {
    // Keepers leave the scene but stay alive (holding their RenderObjects).
    warmup.keepers?.parent?.remove(warmup.keepers);
    warmup.ms = performance.now() - warmup.started;
    warmup.queue = [];
    warmup.done = true;
}

function releaseWarmupObjects(objects) {
    for (const root of objects) {
        root.traverse(object => {
            try {
                object.dispatchEvent({ type: 'dispose' });
                if (object.geometry?.userData.pipelineKeeper) object.geometry.dispose();
            } catch { /* renderer already disposed */ }
        });
    }
}
export function disposeRenderer(state) {
    if (typeof window !== 'undefined') delete window.__JOURNEY_QUALITY__;
    state.pipeline?.dispose();
    state.pipeline = null;
    state.renderer?.dispose();
    state.renderer?.domElement.remove();
}
