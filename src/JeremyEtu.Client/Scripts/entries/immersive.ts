// Immersive, seen from its page: start, stop, and what the page can ask for. The systems are in ./immersive/, around
// the state of ./immersive/runtime/context.ts.
import { createJumpInput } from '../immersive/input.ts';
import { disposeMesh } from '../immersive/meshes.ts';
import { guardTouch } from '../shared/touch-guards.ts';
import { createResources } from '../immersive/resources.ts';
import { closeAudio } from '../immersive/sound.ts';
import type { DotNetRef, LevelCatalogEntry } from '../immersive/state.ts';
import { stopMusic } from '../immersive/runtime/audio.ts';
import { state } from '../immersive/runtime/context.ts';
import { restoreEconomy } from '../immersive/runtime/economy-store.ts';
import { loadLevel } from '../immersive/runtime/level.ts';
import { sendState } from '../immersive/runtime/sync.ts';
import { reportIgnoredError } from '../immersive/util.ts';
import { registerEvents } from '../immersive/runtime/controls.ts';
import { animate } from '../immersive/runtime/loop.ts';
import { restorePlayerName } from '../immersive/runtime/player-name.ts';
import { initializeRealtime, stopRealtime } from '../immersive/runtime/realtime.ts';
import { restoreRecords } from '../immersive/runtime/records.ts';
import { clearRobots } from '../immersive/runtime/robots.ts';
import { getSettingsSnapshot, restoreGameSettings } from '../immersive/runtime/settings.ts';
import { initializeScene } from '../immersive/runtime/view.ts';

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

let releaseTouchGuard: (() => void) | null = null;

export async function initializeImmersiveGame(dotNetRef: DotNetRef, courses: LevelCatalogEntry[]) {
    await disposeImmersiveGame();
    const lifecycleVersion = state.bridge.lifecycleVersion;
    state.bridge.dotNet = dotNetRef;
    state.level.catalog = courses;
    const container = document.getElementById('threejs-container');
    state.view.container = container;
    if (!container) {
        return getSettingsSnapshot();
    }

    restoreGameSettings();
    restoreRecords();
    restoreEconomy();
    restorePlayerName();
    initializeScene(container);
    // WebGPURenderer must be initialised (device request) before its first render.
    await state.view.renderer?.init();
    if (lifecycleVersion !== state.bridge.lifecycleVersion) {
        return getSettingsSnapshot();
    }
    registerEvents(container);
    releaseTouchGuard = guardTouch(container.closest<HTMLElement>('.immersive-root') ?? container);
    // The menu first, then the course behind it; the other players join when they can.
    const course = loadLevel(state.level.id ?? state.level.catalog[0]?.id, false);
    await sendState();
    await state.view.renderer?.setAnimationLoop(animate);
    void course
        .then(() => (lifecycleVersion === state.bridge.lifecycleVersion ? initializeRealtime() : undefined))
        .catch((error) => reportIgnoredError('course.open', error));
    return getSettingsSnapshot();
}

export async function disposeImmersiveGame() {
    releaseTouchGuard?.();
    releaseTouchGuard = null;
    const { bridge, view, level, race } = state;
    bridge.lifecycleVersion += 1;
    bridge.dotNet = null;
    state.notice = null;
    level.opening = null;
    level.startWhenOpen = false;
    stopRealtime();
    stopMusic();
    state.runtime.release();
    state.runtime = createResources(window);

    race.input = createJumpInput();
    race.activePointerId = null;

    for (const mesh of level.meshes) {
        disposeMesh(mesh);
    }
    level.meshes = [];
    level.objects = [];
    level.finishGate = null;

    view.particles?.clear();
    view.particles = null;

    clearRobots();
    if (view.backdrop) {
        disposeMesh(view.backdrop.group);
        view.backdrop = null;
    }
    if (view.recordFlag) {
        disposeMesh(view.recordFlag);
        view.recordFlag = null;
    }

    if (view.player) {
        disposeMesh(view.player.group);
        view.scene?.remove(view.player.group);
        view.player = null;
    }

    if (view.renderer) {
        await view.renderer.dispose();
        view.renderer.domElement.remove();
        view.renderer = null;
    }

    await closeAudio();

    view.scene = null;
    view.camera = null;
    view.sun = null;
    view.look = null;
    view.timer = null;
    view.container = null;
}
