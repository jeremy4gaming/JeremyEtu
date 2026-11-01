import { animateDecorations } from '../../immersive/decor.ts';
import { cameraTarget, smoothCameraAxis } from '../../immersive/motion.ts';
import { isRaceRunning } from '../../immersive/race-phase.ts';
import { viewportProfile } from '../../immersive/scene.ts';
import { state } from './context.ts';
import { updateGameplay } from './gameplay.ts';
import { updateRemotePlayers } from './players.ts';

export function animate(timestamp?: number) {
    const { view, race } = state;
    if (!view.renderer || !view.scene || !view.camera) {
        return;
    }

    state.runtime.frame(animate);
    view.timer?.update(timestamp);
    const delta = Math.min(view.timer?.getDelta() ?? 0.016, 0.032);

    if (isRaceRunning(race) && race.mode === 'play' && state.level.current) {
        updateGameplay(delta);
    }

    updateDecorations(delta);
    updateRemotePlayers(delta);
    updateCamera(delta);
    view.renderer.render(view.scene, view.camera);
}

function updateDecorations(delta: number) {
    const { view, level } = state;
    animateDecorations(
        { finishGate: level.finishGate, stars: view.stars, objects: level.objects, meshes: level.meshes },
        delta
    );
    view.particles?.update(delta);
}

function updateCamera(delta: number) {
    const viewport = viewportProfile();
    const { camera } = state.view;
    if (!camera) {
        return;
    }

    const target = cameraTarget(state.race.physics, viewport);
    camera.position.x = smoothCameraAxis(camera.position.x, target.x, delta);
    camera.position.y = smoothCameraAxis(camera.position.y, target.y, delta);
    camera.lookAt(camera.position.x + viewport.lookAhead, state.race.physics.y, 0);
}
