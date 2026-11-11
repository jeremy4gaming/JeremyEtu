import type { Scene } from 'three/webgpu';
import { createParticles } from '../../immersive/effects.ts';
import {
    createGroundGuide,
    createPlayerRig,
    createScene,
    createStarField,
    resizeScene,
} from '../../immersive/scene.ts';
import { pickPlayerColor } from './color.ts';
import { state } from './context.ts';

export function initializeScene(container: HTMLElement) {
    const { scene, timer, camera, renderer } = createScene(container, state.settings.quality);
    Object.assign(state.view, { scene, timer, camera, renderer });
    state.view.particles = createParticles(scene, state.settings);
    state.view.stars = createStarField(scene, state.settings.quality);
    state.view.groundLine = createGroundGuide(scene);
    createPlayer(scene);
}

function createPlayer(scene: Scene) {
    state.presence.color = state.presence.color || pickPlayerColor();
    const { x, y } = state.race.physics;
    state.view.player = createPlayerRig(scene, state.presence.color, x, y);
}

export function handleResize() {
    const { scene, timer, camera, renderer, container } = state.view;
    if (!scene || !timer || !camera || !renderer || !container) {
        return;
    }

    resizeScene({ scene, timer, camera, renderer }, container);
}
