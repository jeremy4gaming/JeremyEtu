import type { Scene } from 'three/webgpu';
import { fitRatio, measureRenderQuality, restartMeasurement } from '../../shared/render-quality.ts';
import { createParticles } from '../effects.ts';
import { isRaceRunning } from '../race-phase.ts';
import { applyRendererQuality, createPlayerRig, createScene, finestPixelRatio, resizeScene } from '../scene.ts';
import { state } from './context.ts';

export function initializeScene(container: HTMLElement) {
    const { scene, timer, camera, renderer, sun } = createScene(
        container,
        state.settings.quality,
        state.view.rendering
    );
    Object.assign(state.view, { scene, timer, camera, renderer, sun });
    state.view.particles = createParticles(scene, state.settings);
    createPlayer(scene);
}

function createPlayer(scene: Scene) {
    const { x, y } = state.race.physics;
    state.view.player = createPlayerRig(scene, state.presence.color, x, y);
}

export function handleResize() {
    const { camera, renderer, container } = state.view;
    if (!camera || !renderer || !container) {
        return;
    }

    fitPicture();
    resizeScene({ camera, renderer }, container);
}

/** Another window, another display or another setting: the finest picture is not the same. */
export function fitPicture() {
    const { renderer, container, rendering } = state.view;
    if (!renderer || !container) {
        return;
    }

    state.view.density = window.devicePixelRatio;
    restartMeasurement(rendering);
    fitRatio(rendering, finestPixelRatio(container, state.settings.quality));
    applyRendererQuality(renderer, state.settings.quality, rendering);
}

/** Asked at every image: draws less finely on a machine that cannot keep up. */
export function adaptPicture(timestamp: number) {
    const { view, settings, race } = state;
    const { renderer, rendering, drawnAt } = view;
    view.drawnAt = timestamp;
    // Some browsers go on asking for an image per second when the page is hidden.
    if (!renderer || !drawnAt || document.hidden) {
        return;
    }

    // A window that goes to a display of another density keeps its size: no event tells it.
    if (window.devicePixelRatio !== view.density) {
        fitPicture();
    }
    if (measureRenderQuality(rendering, (timestamp - drawnAt) / 1000, isRaceRunning(race))) {
        applyRendererQuality(renderer, settings.quality, rendering);
    }
}
