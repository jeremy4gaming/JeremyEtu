import type { Scene } from 'three/webgpu';
import { createParticles } from '../effects.ts';
import { createPlayerRig, createScene, resizeScene } from '../scene.ts';
import { state } from './context.ts';

export function initializeScene(container: HTMLElement) {
    const { scene, timer, camera, renderer, sun } = createScene(container, state.settings.quality);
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

    resizeScene({ camera, renderer }, container);
}
