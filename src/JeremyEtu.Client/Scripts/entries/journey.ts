// Horizons, seen from its page (JourneyIsland.razor): the shared state, what the page can ask for, and the order of a
// visit (initialize → selectLevel → start / pause / endRun → dispose). The systems are in ../journey/runtime/.
import * as THREE from 'three/webgpu';
import { disposeJourneyAssets, loadJourneyAssets } from '../journey/assets.ts';
import { CHAPTERS } from '../journey/meta/catalog.ts';
import { restartMeasurement } from '../shared/render-quality.ts';
import type { RunMode } from '../journey/run-mode.ts';
import {
    disposeAudio,
    initAudio,
    loadOrchestra,
    playSfx,
    setAudioBiome,
    updateAmbient,
} from '../journey/runtime/audio.ts';
import { snapCameraToSpawn } from '../journey/runtime/camera.ts';
import { applyCosmetics } from '../journey/runtime/cosmetics.ts';
import { setupGhost } from '../journey/runtime/ghost.ts';
import { mountHud, unmountHud, updateHud } from '../journey/runtime/hud.ts';
import { sendSummary } from '../journey/runtime/hud/summary.ts';
import { attachInput, resetInput } from '../journey/runtime/input.ts';
import { endTitleHold } from '../journey/runtime/input/title-hold.ts';
import { loadLevel, loadLevels, loadLevelsById } from '../journey/runtime/levels.ts';
import { createMetaBridge } from '../journey/runtime/meta-bridge.ts';
import { broadcast, connect, disconnect } from '../journey/runtime/network.ts';
import { closePhoto, enterPhoto as enterPhotoMode } from '../journey/runtime/photo-mode.ts';
import { createRenderer, disposeRenderer, resize, startRenderLoop } from '../journey/runtime/render.ts';
import { buildScene, leaveScene } from '../journey/runtime/scene.ts';
import { applySettings as applyAll, changeSettings } from '../journey/runtime/settings.ts';
import { loadSettings, type SettingsPatch } from '../journey/runtime/settings/stored.ts';
import { bankLiveCombo, release, resetPlayer } from '../journey/runtime/simulation.ts';
import { createState, type DotNetRef, type JourneyLevel } from '../journey/runtime/state.ts';
import { createSequence } from '../journey/sequence.ts';
import { seededLevel } from '../journey/terrain.ts';
import { seedFromString } from '../shared/random.ts';
import { stopAnimationLoop } from '../shared/gpu-loss.ts';
import { nextFrame } from '../shared/next-frame.ts';
import { randomSeed } from '../shared/random.ts';
import { openPanels } from '../shared/panels.ts';
import { required } from '../shared/required.ts';
import { guardTouch } from '../shared/touch-guards.ts';

export { toggleFullscreen } from '../shared/fullscreen.ts';

const state = createState();

let stageOpening: Promise<void> | null = null;
/** The first press of a visit: who only looks at the title does not download the orchestra, heavier than all the rest. */
let firstPress = Promise.resolve();

// ------------------------------------------------------------------ visit

/**
 * Returns what the menus need to open. The models, much heavier, download behind them, and the first scene waits for them.
 * The HUD fills `hudRoot`, an element that the page leaves empty.
 */
export async function initialize(stage: HTMLElement, dotnet: DotNetRef, hudRoot: HTMLElement) {
    await dispose();
    state.disposed = false;
    state.stage = stage;
    state.dotnet = dotnet;
    state.onRunOver = endRun;
    const metaBridge = createMetaBridge(state);
    state.metaBridge = metaBridge;
    applyAll(state, loadSettings());
    listenToPlayer(stage, hudRoot);
    // A failure is not lost: the first scene asks again, and reports it.
    openStage(stage).catch(() => {});
    return { levels: await loadLevels(), progress: metaBridge.progress() };
}

function listenToPlayer(stage: HTMLElement, hudRoot: HTMLElement) {
    const { signal } = state.leaving;
    const page = required(stage.parentElement, '.journey');
    // The HUD first: it has the buttons that the controls listen to.
    mountHud(state, hudRoot);
    attachInput(state, stage, { release: (owner) => release(state, owner), togglePause });
    guardTouch(page, signal);
    firstPress = new Promise((resolve) => {
        for (const press of ['pointerdown', 'keydown'])
            window.addEventListener(press, () => resolve(), { signal, once: true });
    });
    openPanels(page, signal);
}

/** Models and renderer: once per visit. A failed download starts again at the next request. */
function openStage(stage: HTMLElement) {
    if (stageOpening) return stageOpening;
    const opening = buildStage(stage).catch((error: unknown) => {
        if (stageOpening === opening) stageOpening = null;
        console.warn('[horizons] stage:', error);
        throw new Error('le décor n’a pas pu être préparé. Vérifie ta connexion.', { cause: error });
    });
    stageOpening = opening;
    return opening;
}

async function buildStage(stage: HTMLElement) {
    const visit = state.dotnet;
    /** The page was left, or opened again. */
    const left = () => state.disposed || state.dotnet !== visit;
    const assets = state.assets ?? (await loadJourneyAssets());
    if (left()) {
        disposeJourneyAssets(assets);
        return;
    }
    state.assets = assets;
    if (state.renderer) disposeRenderer(state);
    await createRenderer(state, stage);
    if (left()) return;
    stage.appendChild((state.renderer as THREE.WebGPURenderer).domElement);
    state.clock = new THREE.Timer();
    state.lastFrameTime = 0;
    const { signal } = state.leaving;
    const onResize = () => {
        restartMeasurement(state.performance);
        resize(state);
    };
    window.addEventListener('resize', onResize, { signal });
    document.addEventListener('visibilitychange', onVisibilityChange, { signal });
    resize(state);
    // After the models, that the first scene waits for.
    void firstPress.then(() => {
        if (!left()) loadOrchestra(state);
    });
    await startRenderLoop(state);
    // The first image, still empty, builds the shaders of the glow.
    await nextFrame();
}

/** The last event that a page is sure to see before it goes: the save is written there. */
function onVisibilityChange() {
    state.paused = state.userPaused || document.hidden;
    if (document.hidden) state.metaBridge?.flush();
    if (state.paused) {
        resetInput(state);
        if (state.playing) state.scoreMusic?.pause();
    } else {
        restartMeasurement(state.performance);
        if (state.playing) state.scoreMusic?.resume();
    }
    updateAmbient(state);
    state.clock?.update();
    if (!state.paused && state.playing) state.audio?.context.resume().catch(() => {});
}

export async function dispose() {
    state.leaving.abort();
    state.leaving = new AbortController();
    state.metaBridge?.dispose();
    state.metaBridge = null;
    state.disposed = true;
    state.building = null;
    stageOpening = null;
    closePhoto(state);
    endTitleHold(state);
    resetInput(state);
    state.loading++;
    if (state.renderer) stopAnimationLoop(state.renderer);
    unmountHud(state);
    await disconnect(state);
    leaveScene(state);
    disposeRenderer(state);
    if (state.assets) disposeJourneyAssets(state.assets);
    state.assets = null;
    await disposeAudio(state);
    state.renderer = null;
    state.scene = null;
    state.camera = null;
    state.level = null;
    state.dotnet = null;
    state.stage = null;
    state.playing = false;
    state.levelReady = false;
}

// ------------------------------------------------------------------ landscape

/** For Libre and Zen, and behind the menus. */
export async function selectLevel(id: string) {
    const wanted = leaveForAnother();
    const level = await orStay(loadLevel(id), wanted);
    if (!wanted()) return;
    state.sequence = null;
    await prepareScene(level, wanted);
}

/** What it returns tells whether the next landscape is still the one to show. */
function leaveForAnother() {
    const version = ++state.loading;
    state.levelReady = false;
    state.playing = false;
    state.finished = false;
    state.userPaused = false;
    state.paused = document.hidden;
    updateAmbient(state);
    state.scoreMusic?.stop();
    resetInput(state);
    return () => !state.disposed && version === state.loading;
}

/** Without the data of the next landscape, the one that is there can still be ridden. */
async function orStay<T>(download: Promise<T>, wanted: () => boolean) {
    try {
        return await download;
    } catch (error) {
        if (wanted()) state.levelReady = !!state.level;
        throw error;
    }
}

/** The chunks, the scenery and the story read state.sequence: it has to be the right one already. */
async function prepareScene(level: JourneyLevel, wanted: () => boolean) {
    if (!state.stage) return;
    state.stage.style.background = `linear-gradient(180deg, ${level.skyTop} 2%, ${level.skyBottom} 78%, ${level.midColor} 100%)`;
    await openStage(state.stage);
    // Two scenes never build at once.
    await state.building;
    if (!wanted()) return;
    leaveScene(state);
    state.level = level;
    setAudioBiome(state, level.id);
    void connect(state);
    await buildScene(state, level, wanted);
    if (wanted()) state.levelReady = true;
    updateHud(state);
}

// ------------------------------------------------------------------ run

/**
 * Libre or Zen, in the landscape shown behind the menus: on new terrain each time, or on that of a seed, to ride a run
 * again. Returns whether it has started.
 */
export function start(mode: Exclude<RunMode, 'voyage'>, name: string, seed: number | null) {
    if (!state.level || !state.levelReady) return false;
    state.mode = mode;
    state.runSeed = seed ?? randomSeed();
    begin(seededLevel(state.level, state.runSeed, mode), name);
    return true;
}

/** Voyage: one descent, from this chapter to the last. Returns whether it has started. */
export async function startVoyage(chapterId: string, name: string) {
    const wanted = leaveForAnother();
    const chapters = CHAPTERS.slice(CHAPTERS.findIndex(({ id }) => id === chapterId));
    const levels = await orStay(loadLevelsById(chapters.map(({ levelId }) => levelId)), wanted);
    if (!wanted()) return false;
    state.mode = 'voyage';
    state.sequence = createSequence(chapters, levels);
    // The land of a chapter never changes, nor does its weather.
    state.runSeed = seedFromString(chapterId);
    const { chapter, level } = state.sequence.segmentAt(0);
    await prepareScene(level, wanted);
    if (!wanted()) return false;
    // At once in the light of the chapter, instead of coming from that of the day.
    state.environment?.setTimeOverride(chapter.time, { immediate: true });
    begin(level, name);
    return true;
}

function begin(level: JourneyLevel, name: string) {
    const { metaBridge } = state;
    if (!metaBridge) return;
    state.level = level;
    state.playerName = name;
    resetPlayer(state);
    snapCameraToSpawn(state);
    state.playing = true;
    state.finished = false;
    state.userPaused = false;
    state.paused = document.hidden;
    restartMeasurement(state.performance);
    metaBridge.startRun(level.id);
    setupGhost(state, state.mode === 'libre' ? metaBridge.ghostPlan(level.id, state.runSeed) : null);
    initAudio(state);
    state.scoreMusic?.start(state.mode === 'zen');
    if (state.paused) state.scoreMusic?.pause();
    updateAmbient(state);
    broadcast(state);
    updateHud(state);
}

export function togglePause() {
    const { playing, storm, photo } = state;
    // Not under the sand of the storm: the results are about to open. Photo mode has its own way out.
    if (!playing || storm.caught || photo) return;
    state.userPaused = !state.userPaused;
    state.paused = state.userPaused || document.hidden;
    resetInput(state);
    state.accumulator = 0;
    state.clock?.update();
    if (state.paused) state.scoreMusic?.pause();
    else state.scoreMusic?.resume();
    if (!document.hidden) playSfx(state, state.userPaused ? 'pause' : 'resume');
    updateAmbient(state);
    updateHud(state);
    // The dialog opens with the summary: it goes first.
    if (state.userPaused) sendSummary(state, null);
    state.dotnet?.invokeMethodAsync('SetPaused', state.userPaused).catch(() => {});
}

/** From the pause of a run of Libre, which counts as if the player had ended it: another one starts, on new terrain. */
export function restart() {
    const { level, metaBridge, mode } = state;
    if (!level || !metaBridge || !state.userPaused || mode !== 'libre') return;
    bankLiveCombo(state);
    metaBridge.endRun();
    state.runSeed = randomSeed();
    begin(seededLevel(level, state.runSeed, mode), state.playerName);
    state.dotnet?.invokeMethodAsync('SetPaused', false).catch(() => {});
}

/** The page hears of it through OnPhotoMode. The run stays paused. */
export function enterPhoto() {
    enterPhotoMode(state);
}

/** Asked for by the player, or by the loop at the end of the Voyage and once the sand has covered the rider. */
export function endRun() {
    const { metaBridge } = state;
    if (!state.playing || !metaBridge) return;
    const reason = state.storm.caught ? 'storm' : state.voyageArrived ? 'arrival' : 'quit';
    closePhoto(state);
    state.playing = false;
    state.finished = true;
    state.userPaused = false;
    state.paused = false;
    if (reason === 'arrival') state.scoreMusic?.resolve();
    else state.scoreMusic?.stop();
    updateAmbient(state);
    resetInput(state);
    bankLiveCombo(state);
    state.wipeout = 0;
    const report = metaBridge.endRun();
    sendSummary(state, { reason, report, progress: metaBridge.progress() });
    broadcast(state);
    updateHud(state);
}

// ------------------------------------------------------------------ progression and settings

export const getProgress = () => state.metaBridge?.progress() ?? null;

export const getCollection = () => state.metaBridge?.collection() ?? null;

export function swapMission(id: string) {
    state.metaBridge?.swapMission(id);
}

export function equipCosmetic(id: string) {
    state.metaBridge?.equip(id);
    applyCosmetics(state);
}

/** Before `initialize` too: the size of the text and the contrast are those of the player from the first screen on. */
export const getSettings = () => loadSettings();

export function applySettings(patch: SettingsPatch) {
    changeSettings(state, patch);
}
