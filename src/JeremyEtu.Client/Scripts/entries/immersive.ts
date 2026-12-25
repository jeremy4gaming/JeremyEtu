// Immersive, seen from its page: start, stop, and what the page can ask for. The systems are in ./immersive/, around
// the state of ./immersive/runtime/context.ts.
import { closeSong } from '../immersive/runtime/audio.ts';
import { state } from '../immersive/runtime/context.ts';
import { registerEvents } from '../immersive/runtime/controls.ts';
import { restoreEconomy } from '../immersive/runtime/economy-store.ts';
import { closeLevel, loadLevel } from '../immersive/runtime/level.ts';
import { animate } from '../immersive/runtime/loop.ts';
import { restorePlayerName } from '../immersive/runtime/player-name.ts';
import { initializeRealtime, stopRealtime } from '../immersive/runtime/realtime.ts';
import { restoreRecords } from '../immersive/runtime/records.ts';
import { clearRobots } from '../immersive/runtime/robots.ts';
import { restoreGameSettings } from '../immersive/runtime/settings.ts';
import { sendState } from '../immersive/runtime/sync.ts';
import { openPicture } from '../immersive/runtime/view.ts';
import { reportIgnoredError } from '../immersive/report.ts';
import { disposePicture } from '../immersive/scene.ts';
import { closeAudio } from '../immersive/sound/engine.ts';
import type { DotNetRef, LevelCatalogEntry } from '../immersive/state.ts';
import { guardTouch } from '../shared/touch-guards.ts';

export { loadLevel } from '../immersive/runtime/level.ts';
export { restartLevel, returnToLobby, togglePause } from '../immersive/runtime/controls.ts';
export { setPlayerName } from '../immersive/runtime/player-name.ts';
export { buyCubeColor } from '../immersive/runtime/shop.ts';
export {
    getGameSettings,
    setMusicVolume,
    setQuality,
    setReducedEffects,
    setSfxVolume,
    setSoundEnabled,
    toggleFullscreen,
} from '../immersive/runtime/settings.ts';

export async function initializeImmersiveGame(dotNetRef: DotNetRef, courses: LevelCatalogEntry[]) {
    await disposeImmersiveGame();
    const { bridge, view, level, leaving } = state;
    const { lifecycleVersion } = bridge;
    bridge.dotNet = dotNetRef;
    level.catalog = courses;
    const container = document.getElementById('threejs-container');
    view.container = container;
    if (!container) return;

    restoreGameSettings();
    restoreRecords();
    restoreEconomy();
    restorePlayerName();
    openPicture(container);
    // WebGPURenderer must be initialised (device request) before its first render.
    await view.picture?.renderer.init();
    if (lifecycleVersion !== bridge.lifecycleVersion) return;
    registerEvents(container);
    guardTouch(container.closest<HTMLElement>('.immersive-root') ?? container, leaving.signal);
    // The menu first, then the course behind it; the other players join when they can.
    const [first] = courses;
    const course = first ? loadLevel(first.id) : Promise.resolve();
    await sendState();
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
    level.opening = null;
    level.startWhenOpen = false;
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
    view.recordFlag = null;
    view.look = null;
    view.container = null;
    if (picture) await disposePicture(picture);
    await closeAudio();
}
