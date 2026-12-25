// Immersive, seen from its page: start, stop, and what the page can ask for. The systems are in ./immersive/, around
// the state of ./immersive/runtime/context.ts.
import { closeSong } from '../immersive/runtime/audio.ts';
import { state } from '../immersive/runtime/context.ts';
import { registerEvents, togglePause } from '../immersive/runtime/controls.ts';
import { restoreEconomy } from '../immersive/runtime/economy-store.ts';
import { mountHud } from '../immersive/runtime/hud.ts';
import { lastCourse } from '../immersive/runtime/last-course.ts';
import { closeLevel, loadLevel } from '../immersive/runtime/level.ts';
import { animate } from '../immersive/runtime/loop.ts';
import { restorePlayerName } from '../immersive/runtime/player-name.ts';
import { initializeRealtime, stopRealtime } from '../immersive/runtime/realtime.ts';
import { restoreRecords } from '../immersive/runtime/records.ts';
import { clearRobots } from '../immersive/runtime/robots.ts';
import { restoreGameSettings } from '../immersive/runtime/settings.ts';
import { pushState } from '../immersive/runtime/sync.ts';
import { openPicture } from '../immersive/runtime/view.ts';
import { reportIgnoredError } from '../immersive/report.ts';
import { disposePicture } from '../immersive/scene.ts';
import { closeAudio } from '../immersive/sound/engine.ts';
import type { DotNetRef, LevelCatalogEntry } from '../immersive/state.ts';
import { required } from '../shared/required.ts';
import { guardTouch } from '../shared/touch-guards.ts';

export { loadLevel, stepCourse } from '../immersive/runtime/level.ts';
export { playNext, restartLevel, returnToLobby, togglePause } from '../immersive/runtime/controls.ts';
export { setPlayerName } from '../immersive/runtime/player-name.ts';
export { buyCubeColor } from '../immersive/runtime/shop.ts';
export {
    setMusicVolume,
    setQuality,
    setReducedEffects,
    setSfxVolume,
    setSoundEnabled,
} from '../immersive/runtime/settings.ts';
export { toggleFullscreen } from '../shared/fullscreen.ts';

export async function initializeImmersiveGame(dotNetRef: DotNetRef, courses: LevelCatalogEntry[]) {
    await disposeImmersiveGame();
    const { bridge, view, level, leaving } = state;
    const { lifecycleVersion } = bridge;
    bridge.dotNet = dotNetRef;
    level.catalog = courses;
    const container = document.getElementById('threejs-container');
    view.container = container;
    if (!container) return;
    const root = required(container.closest<HTMLElement>('.immersive-root'), '.immersive-root');

    restoreGameSettings();
    restoreRecords();
    restoreEconomy();
    restorePlayerName();
    openPicture(container);
    view.hud = mountHud(root, togglePause);
    // WebGPURenderer must be initialised (device request) before its first render.
    await view.picture?.renderer.init();
    if (lifecycleVersion !== bridge.lifecycleVersion) return;
    registerEvents(root, container);
    guardTouch(root, leaving.signal);
    // The menu first, then the course behind it; the other players join when they can.
    const first = lastCourse() ?? courses[0]?.id;
    const course = first ? loadLevel(first) : Promise.resolve();
    pushState();
    await view.picture?.renderer.setAnimationLoop(animate);
    void course
        .then(() => (lifecycleVersion === bridge.lifecycleVersion ? initializeRealtime() : undefined))
        .catch((error) => reportIgnoredError('course.open', error));
}

export async function disposeImmersiveGame() {
    const { bridge, view, level, race } = state;
    bridge.lifecycleVersion += 1;
    bridge.dotNet = null;
    state.notice = null;
    Object.assign(level, { opening: null, chosen: null, startWhenOpen: false });
    race.phase = 'lobby';
    race.pointerId = null;
    stopRealtime();
    state.leaving.abort();
    state.leaving = new AbortController();

    closeSong();
    clearRobots();
    closeLevel();
    const { picture } = view;
    view.picture = null;
    view.hud = null;
    view.recordFlag = null;
    view.look = null;
    view.container = null;
    if (picture) await disposePicture(picture);
    await closeAudio();
}
