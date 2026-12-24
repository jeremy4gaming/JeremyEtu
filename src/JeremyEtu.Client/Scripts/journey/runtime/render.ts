// WebGPU renderer + bloom pipeline, sizing, adaptive pixel ratio and the animation
// loop that drives the fixed 120 Hz simulation and every per-frame system.
// The pipeline warm-up lives in ./render/warmup.ts.
import { createFramePacer, paceFrame } from '../../shared/frame-pacer.ts';
import { watchGpuLoss } from '../../shared/gpu-loss.ts';
import { blendPose, captureBeforeStep, restorePose } from '../../shared/interpolation.ts';
import { createRenderQuality, fitRatio, maximumPixelRatio, measureRenderQuality } from '../../shared/render-quality.ts';
import { required } from '../../shared/required.ts';
import * as THREE from 'three/webgpu';
import { pass, saturation, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { chooseEffects, createEffects } from '../effects-tier.ts';
import { step } from './simulation.ts';
import { createCamera, followRider, frustumViewHeight } from './camera.ts';
import { animateWorld, updateEnvironment } from './world.ts';
import { updateWildlife } from './wildlife.ts';
import { updateFeedback } from './feedback.ts';
import { updateGhost } from './ghost.ts';
import { updateRemotes, broadcast } from './network.ts';
import { updateAmbient, updateMusic } from './audio.ts';
import { updateHud } from './hud.ts';
import { createGrade } from './photo-mode/grade.ts';
import type { JourneyState } from './state.ts';
import { beginWarmupFrame, endWarmupFrame, isWarmFrame, startPipelineWarmup, warmupDue } from './render/warmup.ts';
import { STEP } from '../world-sequence.ts';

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
    watchGpuLoss(state.renderer, stage);
    await state.renderer.init();
    state.pipeline = new THREE.RenderPipeline(state.renderer);
    state.grade = createGrade();
    const quality = createRenderQuality();
    state.performance = quality;
    readSize(state, stage);
    fitRatio(quality, finestPixelRatio(state));
    state.renderer.setPixelRatio(quality.pixelRatio);
    state.effects = createEffects();
    compose(state, chooseEffects(state).finish);
    installQualityDebug(state);
}

/** What the pipeline draws: the scene, the glow of its lights, then the grade of the photo mode, neutral out of it. */
function compose(state: JourneyState, finish: boolean) {
    const pipeline = required(state.pipeline, 'pipeline'),
        grade = required(state.grade, 'grade');
    const scene = pass(required(state.scene, 'scene'), required(state.camera, 'camera'), finish ? {} : { samples: 0 });
    // Only luminous highlights bloom; the landscape retains its texture and contrast.
    const glow = finish ? bloom(scene, 0.28, 0.35, 1.15) : null;
    // three's typings declare saturation() as vec3, but it returns the vec4 it is given.
    const color = saturation(glow ? scene.add(glow) : scene, 1.08) as unknown as THREE.Node<'vec4'>;
    pipeline.outputNode = vec4(saturation(color.rgb, grade.saturation).mul(grade.tint), color.a);
    pipeline.needsUpdate = true;
    state.composition?.dispose();
    state.composition = {
        finish,
        dispose() {
            scene.dispose();
            glow?.dispose();
        },
    };
}

function readSize(state: JourneyState, stage: HTMLElement) {
    state.size = { width: Math.max(stage.clientWidth, 1), height: Math.max(stage.clientHeight, 1) };
}

const finestPixelRatio = ({ size: { width, height } }: JourneyState) =>
    maximumPixelRatio(width, height, window.devicePixelRatio, width < 700 ? 1.5 : 2);

// `/journey?nointerp` turns the between-steps rider interpolation off, to compare how the game feels.
function interpolationDisabled() {
    return typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('nointerp');
}

// `/journey?debug` only: effects tier and three's own memory accounting
// (window.__JOURNEY_QUALITY__.snapshot(); QA / performance scripts).
function installQualityDebug(state: JourneyState) {
    if (typeof window === 'undefined' || !new URLSearchParams(window.location.search).has('debug')) return;
    window.__JOURNEY_QUALITY__ = {
        motion: () => {
            const count = Math.min(motionCount, MOTION_FRAMES),
                first = motionCount > MOTION_FRAMES ? motionCount % MOTION_FRAMES : 0;
            const frames: number[][] = [];
            for (let index = 0; index < count; index++) {
                const at = ((first + index) % MOTION_FRAMES) * 5;
                frames.push(Array.from(motionLog.subarray(at, at + 5)));
            }
            return frames;
        },
        snapshot: () => {
            const { performance: quality, effects } = state;
            return {
                stepsPerFrame: [...stepsPerFrame],
                mode: effects.chosenFor?.mode ?? null,
                tier: effects.tier.name,
                strain: quality.strain,
                fps: quality.fps,
                pixelRatio: quality.pixelRatio,
                limits: { ...effects.tier },
                surfaceSize: state.environment?.surfaceSize ?? null,
                weatherLimits: state.weatherParticles?.limits ?? null,
                wildlifeDensity: state.wildlife?.density ?? null,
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
    readSize(state, state.stage);
    const { width, height } = state.size;
    fitRatio(state.performance, finestPixelRatio(state));
    state.renderer.setPixelRatio(state.performance.pixelRatio);
    // Frustum at zoom 1 (the resting view height). camera.ts zooms out from it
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

function adjustRenderingQuality(state: JourneyState, deltaTime: number) {
    const { performance: quality } = state;
    // A window that goes to a display of another density keeps its size: no event tells it.
    if (finestPixelRatio(state) !== quality.maximum) resize(state);
    // Some browsers go on asking for an image per second when the page is hidden.
    if (!state.levelReady || document.hidden) return;
    if (measureRenderQuality(quality, deltaTime, state.playing && !state.paused))
        required(state.renderer, 'renderer').setPixelRatio(quality.pixelRatio);
}

/** Builds the shaders of a scene before its first image, a few at a time. */
export async function compileScene(state: JourneyState) {
    try {
        const renderer = required(state.renderer, 'renderer');
        await renderer.compileAsync(required(state.scene, 'scene'), required(state.camera, 'camera'));
    } catch (error) {
        // The first image builds what is missing. A page that is left takes the renderer away.
        if (!state.disposed) console.warn('[horizons] shaders:', error);
    }
}

// Starts the animation loop (one closure per initialize; nothing allocated per frame).
export async function startRenderLoop(state: JourneyState) {
    const noInterpolation = interpolationDisabled();
    const pacer = createFramePacer();
    const motionEnabled = typeof window !== 'undefined' && window.__JOURNEY_QUALITY__ !== undefined;
    const render = (timestamp: number) => {
        if (state.disposed || !state.renderer || state.building) return;
        // Recovers the simulated pose if the previous frame threw between blend and restore.
        restorePose(state.interpolation, state);
        const clock = required(state.clock, 'clock');
        clock.update(timestamp);
        const actualDelta = state.lastFrameTime ? (timestamp - state.lastFrameTime) / 1000 : 1 / 60;
        state.lastFrameTime = timestamp;
        const delta = Math.min(paceFrame(pacer, clock.getDelta()), 0.05);
        adjustRenderingQuality(state, actualDelta);
        const { finish } = chooseEffects(state);
        if (finish !== state.composition?.finish) compose(state, finish);
        state.accumulator = Math.min(0.1, state.accumulator + (state.paused ? 0 : delta));
        const simulationTime = advanceSimulation(state);
        reportRunEnds(state);
        // Show the rider between the last two fixed steps; the simulated pose is restored right after the draw.
        if (!noInterpolation) blendPose(state.interpolation, state, state.accumulator / STEP);
        if (state.level) updateLevelFrame(state, delta, simulationTime, timestamp);
        if (motionEnabled) recordMotion(state, timestamp);
        updateEnvironment(state, delta);
        updateWildlife(state, delta);
        const warmup = state.pipelineWarmup;
        const warmFrame = isWarmFrame(state, warmup);
        if (warmFrame) beginWarmupFrame(state, warmup);
        drawFrame(state);
        state.frame++;
        if (warmFrame) endWarmupFrame(state, warmup);
        if (warmupDue(state, warmup)) startPipelineWarmup(state);
    };
    await required(state.renderer, 'renderer').setAnimationLoop(render);
}

// Runs the fixed steps owed this frame; returns the simulated time advanced.
function advanceSimulation(state: JourneyState): number {
    let simulationTime = 0,
        steps = 0;
    while (state.accumulator >= STEP) {
        captureBeforeStep(state.interpolation, state);
        step(state, STEP);
        simulationTime += STEP;
        state.accumulator -= STEP;
        steps++;
    }
    if (state.playing && !state.paused) {
        const bucket = Math.min(steps, 3);
        stepsPerFrame[bucket] = required(stepsPerFrame[bucket], 'stepsPerFrame[bucket]') + 1;
    }
    return simulationTime;
}

/** The Voyage is over at the end of its last chapter; Libre, once the sand of the storm has covered the rider. */
function reportRunEnds(state: JourneyState) {
    const over = state.voyageArrived || (state.storm.caught && state.stormHold <= 0);
    if (over && state.playing) state.onRunOver?.();
}

function updateLevelFrame(state: JourneyState, delta: number, simulationTime: number, timestamp: number) {
    followRider(state, delta, simulationTime);
    animateWorld(state, delta);
    updateFeedback(state, delta, timestamp);
    updateRemotes(state, delta);
    updateGhost(state);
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
    const beforeDraws = renderer.info.render.drawCalls;
    const beforeTriangles = renderer.info.render.triangles;
    required(state.pipeline, 'pipeline').render();
    restorePose(state.interpolation, state);
    // RenderPipeline may leave renderer.info cumulative across frames. Publish
    // frame deltas so diagnostics remain meaningful even after a long session.
    state.lastRenderCalls = Math.max(0, renderer.info.render.calls - beforeCalls);
    state.lastRenderTriangles = Math.max(0, renderer.info.render.triangles - beforeTriangles);
    state.lastDrawCalls = Math.max(0, renderer.info.render.drawCalls - beforeDraws);
}

export function disposeRenderer(state: JourneyState) {
    if (typeof window !== 'undefined') delete window.__JOURNEY_QUALITY__;
    state.composition?.dispose();
    state.composition = null;
    state.pipeline?.dispose();
    state.pipeline = null;
    void state.renderer?.dispose().catch((error) => console.warn('Journey renderer dispose failed:', error));
    state.renderer?.domElement.remove();
}
