// Entrée Immersive (Razor) : cycle de vie (initialisation / libération) et réexports de l'API publique.
// Les systèmes vivent dans ./immersive/*.ts, branchés sur l'état partagé de ./immersive/context.ts.
import { disposeMesh } from '../immersive/meshes.ts';
import { guardTouch } from '../shared/TouchGuards.ts';
import { createResources } from '../immersive/resources.ts';
import { disposeStars } from '../immersive/scene.ts';
import { closeAudio } from '../immersive/sound.ts';
import type { DotNetRef } from '../immersive/state.ts';
import { stopMusic } from './immersive/audio.ts';
import { restoreSession } from './immersive/account.ts';
import { state } from './immersive/context.ts';
import { refreshGameData } from './immersive/level.ts';
import { registerEvents } from './immersive/controls.ts';
import { animate } from './immersive/loop.ts';
import { initializeRealtime, stopRealtime } from './immersive/realtime.ts';
import { getSettingsSnapshot, restoreGameSettings } from './immersive/settings.ts';
import { initializeScene } from './immersive/view.ts';

export { authenticate, setPlayerName } from './immersive/account.ts';
export { refreshGameData, loadLevel } from './immersive/level.ts';
export { performPrimaryAction, restartLevel, returnToLobby, togglePause } from './immersive/controls.ts';
export { buyCubeColor, setPlayerColor } from './immersive/shop.ts';
export {
    getGameSettings,
    setMusicVolume,
    setQuality,
    setReducedEffects,
    setSfxVolume,
    setSoundEnabled,
    toggleFullscreen,
} from './immersive/settings.ts';

let releaseTouchGuard: (() => void) | null = null;

export async function initializeImmersiveGame(dotNetRef: DotNetRef) {
    await disposeImmersiveGame();
    const lifecycleVersion = state.bridge.lifecycleVersion;
    state.bridge.dotNet = dotNetRef;
    const container = document.getElementById('threejs-container');
    state.view.container = container;
    if (!container) {
        return getSettingsSnapshot();
    }

    restoreGameSettings();
    initializeScene(container);
    // WebGPURenderer must be initialised (device request) before its first render.
    await state.view.renderer?.init();
    if (lifecycleVersion !== state.bridge.lifecycleVersion) {
        return getSettingsSnapshot();
    }
    registerEvents(container);
    releaseTouchGuard = guardTouch(container.closest<HTMLElement>('.immersive-root') ?? container);
    await restoreSession();
    await refreshGameData();
    if (lifecycleVersion !== state.bridge.lifecycleVersion) {
        return getSettingsSnapshot();
    }
    await initializeRealtime();
    if (lifecycleVersion !== state.bridge.lifecycleVersion) {
        return getSettingsSnapshot();
    }
    animate();
    return getSettingsSnapshot();
}

export async function disposeImmersiveGame() {
    releaseTouchGuard?.();
    releaseTouchGuard = null;
    const { bridge, view, level, race } = state;
    bridge.lifecycleVersion += 1;
    bridge.dotNet = null;
    stopRealtime();
    stopMusic();
    state.runtime.release();
    state.runtime = createResources(window);

    race.input.keyboardPressed = false;
    race.input.pointerPressed = false;
    race.input.activePointerId = null;

    for (const mesh of level.meshes) {
        disposeMesh(mesh);
    }
    level.meshes = [];
    level.objects = [];
    level.finishGate = null;

    view.particles?.clear();
    view.particles = null;

    if (view.stars) {
        disposeStars(view.stars);
        view.stars = null;
    }

    if (view.player) {
        view.player.group.traverse((child) => {
            if ((child as { isMesh?: boolean }).isMesh) {
                disposeMesh(child);
            }
        });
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
    view.timer = null;
    view.container = null;
}
