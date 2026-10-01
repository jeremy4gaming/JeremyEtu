// Horizons (/journey) runtime entry point imported by Journey.razor.
// Thin orchestrator: owns the single shared `state`, the public interop API and
// the lifecycle ordering (initialize → selectLevel → start/pause/endRun → dispose).
// Systems live in ../js/journey/runtime/*.js (see .agent/architecture.md, H2-000).
import * as THREE from 'three/webgpu';
import { loadJourneyAssets, disposeJourneyAssets } from '../js/journey/Assets.js?v=b1aeac03';
import { resetRefreshEstimate } from '../js/journey/RenderQuality.js?v=5f9b35e5';
import { createState } from '../js/journey/runtime/State.js?v=aed3b8f9';
import { installDiagnostics, removeDiagnostics } from '../js/journey/runtime/Diagnostics.js?v=07b98c4c';
import { loadLevels, loadLevelsById, fetchJson, levelUrl, isCompleteLevel } from '../js/journey/runtime/Levels.js?v=50731a7d';
import { press as pressInput, cancelInput as cancelOwnedInput, resetInput, attachInput, detachInput } from '../js/journey/runtime/Input.js?v=f0c3092d';
import { createRenderer, resize, startRenderLoop, disposeRenderer } from '../js/journey/runtime/Render.js?v=0e8320b7';
import { createLevelScene, clearScene, setArtSetting as applyArtSetting } from '../js/journey/runtime/World.js?v=d7b7044f';
import { createFeedback, announce } from '../js/journey/runtime/Feedback.js?v=48d56c0e';
import { frameLevelPreview, snapCameraToSpawn } from '../js/journey/runtime/Camera.js?v=a263e645';
import { resetPlayer, jump, releaseInAir, bankLiveCombo } from '../js/journey/runtime/Simulation.js?v=865a67f1';
import { updateHud, saveBest, mountHud, unmountHud } from '../js/journey/runtime/Hud.js?v=ea4d982a';
import { loadSettings, updateSettings, applySettings as applySettingsToRuntime } from '../js/journey/runtime/Settings.js?v=838df9ef';
import { collectionView } from '../js/journey/runtime/MetaView.js?v=0e88aa40';
import { enterPhoto as enterPhotoMode, exitPhoto as exitPhotoMode, capturePhoto as capturePhotoMode,
    setPhotoOption as setPhotoOptionMode, disposePhoto } from '../js/journey/runtime/PhotoMode.js?v=97c9dcdd';
import { initAudio, updateAmbient, playSfx, setAudioBiome, disposeAudio, musicResolve,
    setSound as applySound, setVolume as applyVolume } from '../js/journey/runtime/Audio.js?v=60376ffa';
import { connect, join, broadcast, clearRemotes, disconnect } from '../js/journey/runtime/Network.js?v=aa7f5388';
import { createWildlife, disposeWildlife } from '../js/journey/runtime/Wildlife.js?v=37abd339';
import { applyCosmetics } from '../js/journey/runtime/Cosmetics.js?v=e2456fcf';
import { CHAPTERS } from '../js/journey/meta/Catalog.js?v=8f4ff6b9';
import { createSequence, segmentsFromChapters } from '../js/journey/Sequence.js?v=8072e6d1';
import { seededLevel } from '../js/journey/Terrain.js?v=19a53cf4';
import { createMetaBridge, createEventBus } from '../js/journey/runtime/MetaBridge.js?v=34f28a90';
import { setupGhost, updateGhost, disposeGhost, prepareGhostWarmup } from '../js/journey/runtime/Ghost.js?v=4a5b9323';

const state = createState();
// Meta event bus (R2 contract): Simulation emits, MetaBridge/Hud/Audio listen.
state.events ??= createEventBus();
state.mode ??= 'libre';
const MODES = ['libre', 'zen', 'voyage'];

// hudRoot: Razor's empty `.journey-hud-root`, filled by the JS DOM HUD (H2-007).
export async function initialize(stage, dotnet, hudRoot = null) {
    await dispose();
    state.disposed = false;
    state.stage = stage;
    state.dotnet = dotnet;
    // The render loop ends a Voyage run once Simulation reports the final arrival.
    state.onArrival = () => endRun('arrival');
    // Flow V3 (Libre): the render loop ends the run once the storm caught the rider.
    state.onStormCaught = () => endRun('storm');
    // Flow V4: ghost recording / playback, driven from the render loop (Network.updateRemotes).
    state.ghostUpdate = updateGhost;
    // Progression (MetaBridge): save + missions; OnMeta is low frequency (throttled).
    state.metaBridge = createMetaBridge(state, {
        onMeta: snapshot => state.dotnet?.invokeMethodAsync('OnMeta', snapshot).catch(() => {}),
        onNotice: message => announce(state, message, 1)
    });
    applySettingsToRuntime(state, loadSettings());
    try {
        state.assets = await loadJourneyAssets();
    } catch (error) {
        state.disposed = true;
        throw error;
    }
    if (state.disposed) {
        disposeJourneyAssets(state.assets);
        state.assets = null;
        return [];
    }
    await createRenderer(state, stage);
    installDiagnostics(state);
    stage.appendChild(state.renderer.domElement);
    state.clock = new THREE.Timer();
    state.lastFrameTime = 0;
    state.resize = () => { resetRefreshEstimate(state.performance); resize(state); };
    window.addEventListener('resize', state.resize);
    // The HUD creates the touch button that attachInput binds: mount first.
    mountHud(state, hudRoot);
    attachInput(state, stage, { release, togglePause, enterPhoto });
    state.visibility = () => {
        state.paused = state.userPaused || document.hidden;
        if (state.paused) {
            resetInput(state);
            if (state.playing) state.scoreMusic?.pause();
        } else {
            resetRefreshEstimate(state.performance);
            if (state.playing) state.scoreMusic?.resume();
        }
        updateAmbient(state);
        state.clock?.update();
        if (!state.paused && state.playing && state.audio) state.audio.context.resume().catch(() => {});
    };
    document.addEventListener('visibilitychange', state.visibility);
    resize(state);
    startRenderLoop(state);
    return loadLevels(state);
}

export async function selectLevel(id) {
    const version = ++state.loading;
    state.levelReady = false;
    state.playing = false;
    state.finished = false;
    state.userPaused = false;
    state.lastHudPayload = null;
    updateAmbient(state);
    state.scoreMusic?.stop();
    resetInput(state);
    let level;
    try {
        level = await fetchJson(levelUrl(state, id));
    } catch (error) {
        if (!state.disposed && version === state.loading) state.levelReady = !!state.level;
        throw error;
    }
    if (!isCompleteLevel(level)) {
        if (!state.disposed && version === state.loading) state.levelReady = !!state.level;
        throw new Error('Les données de ce biome sont incomplètes.');
    }
    if (state.disposed || version !== state.loading) return;
    // Libre / Zen: a single level, no sequence (behaviour identical to the pre-Voyage game).
    state.sequence = null;
    state.voyage = null;
    await prepareScene(level, version);
}

// Builds the scene for `level`; state.sequence must already be set (or null) because
// chunks, props and the story read it. Shared by selectLevel and startVoyage.
async function prepareScene(level, version) {
    state.stage.style.background = `linear-gradient(180deg, ${level.skyTop} 2%, ${level.skyBottom} 78%, ${level.midColor} 100%)`;
    clearRemotes(state);
    disposeGhost(state);
    disposeWildlife(state);
    clearScene(state);
    state.level = level;
    // Flow V2: the authored level; start() rides a seeded copy of it (Libre / Zen).
    state.baseLevel = level.base ?? level;
    state.lastHudPayload = null;
    setAudioBiome(state, level.id);
    createLevelScene(state, level);
    createWildlife(state);
    applyCosmetics(state, state.metaBridge?.snapshot()?.equipped);
    createFeedback(state, level);
    // V5: parked ghost / record-flag copies for the level's pipeline warm-up.
    prepareGhostWarmup(state);
    resetPlayer(state);
    frameLevelPreview(state);
    if (state.usesServerApi) await connect(state);
    else state.online = 1;
    if (!state.disposed && version === state.loading) state.levelReady = true;
    updateHud(state);
}

// Voyage (R2b): one continuous descent from `chapterId` to the last chapter.
// Returns false when the chapter is unknown/locked or loading was superseded.
export async function startVoyage(chapterId, name) {
    if (state.disposed || !state.metaBridge) return false;
    const index = CHAPTERS.findIndex(chapter => chapter.id === chapterId);
    if (index < 0 || state.metaBridge.isChapterUnlocked?.(chapterId) === false) return false;
    const version = ++state.loading;
    state.levelReady = false;
    state.playing = false;
    state.finished = false;
    state.userPaused = false;
    state.scoreMusic?.stop();
    resetInput(state);
    const segments = segmentsFromChapters(CHAPTERS, index);
    const levels = await loadLevelsById(state, [...new Set(segments.map(segment => segment.levelId))]);
    if (state.disposed || version !== state.loading) return false;
    const sequence = createSequence(segments, levels);
    state.mode = 'voyage';
    state.sequence = sequence;
    state.voyage = { chapterIndex: index, startChapter: chapterId };
    state.chapterId = chapterId;
    await prepareScene(sequence.segments[0].level, version);
    if (state.disposed || version !== state.loading) return false;
    // Start in the chapter's light instead of fading in from daylight.
    state.environment?.setTimeOverride?.(CHAPTERS[index].time ?? null, { immediate: true });
    return start(name);
}

// seed (Flow V4, optional): replay a given terrain seed in Libre / Zen (« Rejouer
// cette graine », « Défier mon record »); omitted = a fresh seed. On the level's
// record seed the ghost of the record run rides along.
export function start(name, seed = null) {
    if (!state.level || !state.levelReady || state.disposed) return false;
    state.playerName = (name || 'Voyageur').trim().slice(0, 24) || 'Voyageur';
    const requested = Number(seed);
    // Weather / wildlife seed: fixed per chapter in Voyage, fresh per run otherwise (no daily seed).
    state.runSeed = state.mode === 'voyage'
        ? chapterSeed(state.voyage?.startChapter ?? 'ch1')
        : Number.isInteger(requested) && requested > 0 && requested <= 0xffffffff ? requested >>> 0
            : ((Math.random() * 0x100000000) >>> 0) || 1;
    // Flow V2: Libre / Zen ride fresh seeded terrain every run (act 0 stays the
    // authored intro); Voyage chapters carry fixed seeds in their sequence.
    if (!state.sequence) {
        state.level = seededLevel(state.baseLevel ?? state.level, state.runSeed, state.mode);
        state.terrainSeed = state.runSeed;
    }
    resetPlayer(state);
    snapCameraToSpawn(state);
    state.playing = true;
    state.finished = false;
    state.userPaused = false;
    state.paused = document.hidden;
    state.metaReport = null;
    state.metaBridge?.startRun(state.mode, state.level.id);
    // Flow V4 (Libre): best-distance flag, the record-run ghost on its seed, the trace recorder.
    setupGhost(state, state.mode === 'libre' ? state.metaBridge?.ghostPlan?.(state.level.id, state.runSeed) ?? { flagX: null } : null);
    initAudio(state);
    state.scoreMusic?.start();
    if (state.paused) state.scoreMusic?.pause();
    updateAmbient(state);
    join(state);
    updateHud(state);
    return true;
}

// reason: 'quit' (player), 'arrival' (end of the Voyage, from the render loop)
// or 'storm' (Libre: the storm caught the rider, from the render loop, Flow V3).
export function endRun(reason = 'quit') {
    if (!state.playing) return;
    // V5 integration: once the storm has caught the rider (the 0.8 s engulf hold,
    // state.stormHold), any end (quit, dispose, blur…) is the storm's.
    if (state.storm?.caught) reason = 'storm';
    if (state.runStats) state.runStats.endReason = reason;
    exitPhotoMode(state, { notify: false });
    if (reason === 'arrival') musicResolve(state);
    state.playing = false;
    state.finished = true;
    state.userPaused = false;
    state.paused = false;
    state.scoreMusic?.stop();
    updateAmbient(state);
    resetInput(state);
    bankLiveCombo(state);
    state.wipeout = 0;
    if (state.mode !== 'zen') saveBest(state);
    // Run-end progression report; Hud.pushSummary sends it as `summary.meta`.
    state.metaReport = state.metaBridge?.endRun(reason) ?? null;
    broadcast(state);
    updateHud(state);
}

export function togglePause() {
    if (!state.playing || state.finished || state.disposed) return false;
    // V5: no pause menu over the storm engulf (the results follow within 0.8 s).
    if (state.storm?.caught) return false;
    // Photo mode keeps the run paused; it is left through exitPhoto (Échap / « Quitter »).
    if (state.photo?.active) return state.userPaused;
    state.userPaused = !state.userPaused;
    state.paused = state.userPaused || document.hidden;
    resetInput(state);
    state.accumulator = 0;
    state.clock?.update();
    if (state.paused) state.scoreMusic?.pause();
    else state.scoreMusic?.resume();
    if (!document.hidden) playSfx(state, state.userPaused ? 'pause' : 'resume');
    updateAmbient(state);
    state.dotnet?.invokeMethodAsync('SetPaused', state.userPaused).catch(() => {});
    updateHud(state);
    return state.userPaused;
}

// Run mode ('libre' | 'zen' | 'voyage'), set before start(); ignored mid-run.
export function setMode(mode) {
    if (!state.playing && MODES.includes(mode)) state.mode = mode;
    return state.mode;
}

// Meta (progression) snapshot and menu commands; null / false before initialize.
export function getMeta() { return state.metaBridge?.snapshot() ?? null; }

export function swapMission(id) { return state.metaBridge?.swapMission(id) ?? { ok: false, id: null }; }

// Flow V4: the level's Libre record (score, distance, time, combo, trick, medal,
// record-run seed, ghost stored) for « Défier mon record »; null when none.
export function getRecord(levelId) { return state.metaBridge?.record?.(levelId) ?? null; }

export function equipCosmetic(slot, id) {
    const ok = state.metaBridge?.equip(slot, id) ?? false;
    if (ok) applyCosmetics(state, state.metaBridge.snapshot()?.equipped);
    return ok;
}

function chapterSeed(id) {
    let hash = 2166136261;
    for (let index = 0; index < id.length; index++) hash = Math.imul(hash ^ id.charCodeAt(index), 16777619);
    return hash >>> 0;
}

export function setSound(enabled) { applySound(state, enabled); }

export function setVolume(channel, value) { applyVolume(state, channel, value); }

export function setArtSetting(name, value) { applyArtSetting(state, name, value); }

// Settings store `journey-settings-v1` (runtime/Settings.js). getSettings is
// stateless (callable before initialize); applySettings merges, persists and
// applies (audio gains, touch button position) and returns the stored object.
export function getSettings() { return loadSettings(); }

export function applySettings(partial) { return applySettingsToRuntime(state, updateSettings(partial)); }

// Kept for compatibility: the touch button is now bound in Input.js (pointer ids);
// callers without arguments use the 'touch' owner.
export function press(owner = 'touch') { return pressInput(state, owner); }

// Release-to-jump guard stays here (decision 2026-09-24): an intentional release
// launches; blur/pointer cancellation only resets input (Input.resetInput).
export function release(owner = 'touch') {
    if (state.inputOwner !== owner) return;
    if (state.playing && !state.finished && !state.paused && state.pressed) {
        // Grounded (or coyote) release jumps; an airborne release resolves a grab tap.
        if (state.grounded || state.coyote > 0) jump(state); else releaseInAir(state);
    }
    resetInput(state);
}

export function cancelInput() { cancelOwnedInput(state); }

// Collection screen (UiAgent, R2): every cosmetic with its state and a French
// unlock hint, plus the achievement list, from the live MetaBridge model (or a
// read-only view of the save before the bridge is wired). Menus only.
export function getCollection() { return collectionView(state.metaBridge); }

// Story commands (MetaBridge): epilogue shown, « Nouveau voyage », chapter lock state.
export function markEpilogueSeen() { return state.metaBridge?.markEpilogueSeen?.() ?? false; }

export function resetStory() { return state.metaBridge?.resetStory?.() ?? false; }

export function isChapterUnlocked(id) { return state.metaBridge?.isChapterUnlocked?.(id) ?? id === 'ch1'; }

export function uiClick() { playSfx(state, 'uiClick'); }

// Photo mode (UiAgent, R3; runtime/PhotoMode.js). Only from pause: the run stays
// paused, the render loop keeps drawing, Camera.js frames state.photo.view.
// PhotoMode notifies Razor through OnPhotoMode(active); captures stay in the browser.
export function enterPhoto() { return enterPhotoMode(state); }

export function exitPhoto() { return exitPhotoMode(state); }

// → Promise<{ fileName } | null>: PNG downloaded in the browser, bytes never sent.
export function capturePhoto() { return capturePhotoMode(state); }

// name: 'grade' | 'guides' | 'ui' (the JS toolbar calls these itself).
export function setPhotoOption(name, value) { return setPhotoOptionMode(state, name, value); }

export async function dispose() {
    // Ends an active run ('dispose', rewards kept), flushes the save, unsubscribes.
    state.metaBridge?.dispose();
    state.metaBridge = null;
    state.disposed = true;
    disposePhoto(state);
    resetInput(state);
    state.loading++;
    cancelAnimationFrame(state.frame);
    if (state.resize) window.removeEventListener('resize', state.resize);
    detachInput(state);
    unmountHud(state);
    if (state.visibility) document.removeEventListener('visibilitychange', state.visibility);
    await disconnect(state);
    clearRemotes(state);
    disposeGhost(state);
    disposeWildlife(state);
    clearScene(state);
    disposeRenderer(state);
    disposeJourneyAssets(state.assets);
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
    removeDiagnostics();
}
