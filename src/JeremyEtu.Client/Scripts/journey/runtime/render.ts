// WebGPU renderer + bloom pipeline, sizing, adaptive pixel ratio and the animation
// loop that drives the fixed 120 Hz simulation and every per-frame system.
// The pipeline warm-up lives in ./render/warmup.ts.
import { createFramePacer, paceFrame } from '../../shared/frame-pacer.ts';
import { watchGpuLoss } from '../../shared/gpu-loss.ts';
import { blendPose, captureBeforeStep, restorePose } from '../../shared/interpolation.ts';
import { createRenderQuality, fitRatio, maximumPixelRatio, measureRenderQuality } from '../../shared/render-quality.ts';
import { isMesh } from '../../shared/meshes.ts';
import { nextFrame } from '../../shared/next-frame.ts';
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

const MIDDLE_GREY = 0.18;
const CONTRAST = 1.35;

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
}

/** What the pipeline draws: the scene, the glow of its lights, then the grade of the photo mode, neutral out of it. */
function compose(state: JourneyState, finish: boolean) {
    const pipeline = required(state.pipeline, 'pipeline'),
        grade = required(state.grade, 'grade');
    const scene = pass(required(state.scene, 'scene'), required(state.camera, 'camera'), finish ? {} : { samples: 0 });
    // Only luminous highlights bloom; the landscape retains its texture and contrast.
    const glow = finish ? bloom(scene, 0.28, 0.35, 1.15) : null;
    // three's typings declare saturation() as vec3, but it returns the vec4 it is given.
    const color = saturation(glow ? scene.add(glow) : scene, 1.12) as unknown as THREE.Node<'vec4'>;
    // AgX flattens what it maps: the contrast is given back before it, around the grey that it keeps in place.
    const contrasted = color.rgb.max(0).div(MIDDLE_GREY).pow(CONTRAST).mul(MIDDLE_GREY);
    pipeline.outputNode = vec4(saturation(contrasted, grade.saturation).mul(grade.tint), color.a);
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

/** Sends the textures of a scene to the graphics card, one for each image: together, they would freeze the menus. */
async function uploadTextures(renderer: THREE.WebGPURenderer, scene: THREE.Scene) {
    const textures = new Set<THREE.Texture>();
    scene.traverse((node) => {
        if (!isMesh(node)) return;
        for (const material of [node.material].flat())
            for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value);
    });
    for (const texture of textures) {
        await nextFrame();
        renderer.initTexture(texture);
    }
}

/** Builds the shaders of a scene before its first image, a few at a time. */
export async function compileScene(state: JourneyState) {
    try {
        const renderer = required(state.renderer, 'renderer');
        await uploadTextures(renderer, required(state.scene, 'scene'));
        await renderer.compileAsync(required(state.scene, 'scene'), required(state.camera, 'camera'));
    } catch (error) {
        // The first image builds what is missing. A page that is left takes the renderer away.
        if (!state.disposed) console.warn('[horizons] shaders:', error);
    }
}

// Starts the animation loop (one closure per initialize; nothing allocated per frame).
export async function startRenderLoop(state: JourneyState) {
    const pacer = createFramePacer();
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
        blendPose(state.interpolation, state, state.accumulator / STEP);
        if (state.level) updateLevelFrame(state, delta, simulationTime, timestamp);
        updateEnvironment(state, delta);
        updateWildlife(state, delta);
        const warmup = state.pipelineWarmup;
        const warmFrame = isWarmFrame(state, warmup);
        if (warmFrame) beginWarmupFrame(state, warmup);
        required(state.pipeline, 'pipeline').render();
        restorePose(state.interpolation, state);
        state.frame++;
        if (warmFrame) endWarmupFrame(warmup);
        if (warmupDue(state, warmup)) startPipelineWarmup(state);
    };
    await required(state.renderer, 'renderer').setAnimationLoop(render);
}

// Runs the fixed steps owed this frame; returns the simulated time advanced.
function advanceSimulation(state: JourneyState): number {
    let simulationTime = 0;
    while (state.accumulator >= STEP) {
        captureBeforeStep(state.interpolation, state);
        step(state, STEP);
        simulationTime += STEP;
        state.accumulator -= STEP;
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

export function disposeRenderer(state: JourneyState) {
    state.composition?.dispose();
    state.composition = null;
    state.pipeline?.dispose();
    state.pipeline = null;
    void state.renderer?.dispose().catch((error) => console.warn('Journey renderer dispose failed:', error));
    state.renderer?.domElement.remove();
}
