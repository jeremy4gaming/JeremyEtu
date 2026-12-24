import { scrollBackdrop } from '../backdrop.ts';
import { LONGEST_FRAME } from '../clock.ts';
import { animateDecorations } from '../decor.ts';
import { lookTarget, smoothCameraAxis } from '../motion.ts';
import { isRaceRunning } from '../race-phase.ts';
import { robotPose } from '../robots.ts';
import type { RobotPath, RobotPose } from '../robots.ts';
import { aimCamera } from '../scene.ts';
import { createFramePacer, paceFrame } from '../../shared/frame-pacer.ts';
import { state } from './context.ts';
import { updateGameplay } from './gameplay.ts';
import { updateRemotePlayers } from './players.ts';
import { updateRobots } from './robots.ts';
import { syncPlayerTransform } from './run.ts';
import { syncRace } from './sync.ts';
import { adaptPicture } from './view.ts';

const pacer = createFramePacer();

export function animate(timestamp: number) {
    const { view, race } = state;
    if (!view.renderer || !view.scene || !view.camera) {
        return;
    }

    adaptPicture(timestamp);
    view.timer?.update(timestamp);
    race.clock.shownAt = timestamp;
    const delta = Math.min(paceFrame(pacer, view.timer?.getDelta() ?? 0), LONGEST_FRAME);

    if (isRaceRunning(race) && state.level.current) {
        updateGameplay(delta);
    }

    updateRobots(delta);
    updateCamera(updateDemo(delta) ?? race.physics, delta);
    updateRemotePlayers(delta);
    syncRace();
    animateDecorations(
        { finishGate: state.level.finishGate, objects: state.level.objects, center: view.look?.x ?? 0 },
        delta
    );
    view.particles?.update(delta);
    view.renderer.render(view.scene, view.camera);
}

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const demo: RobotPose & { time: number; path: RobotPath | null } = {
    x: 0,
    y: 0,
    rotation: 0,
    gravityDirection: 1,
    time: 0,
    path: null,
};

// Behind the menu, the player's cube runs the selected course by itself.
function updateDemo(delta: number): RobotPose | null {
    const { race, robots, view, settings } = state;
    const path = robots.runners.at(-1)?.path;
    const playing = race.phase === 'lobby' && !settings.reducedEffects && !reducedMotion.matches;
    if (!path || !playing || !view.player) {
        if (demo.path) {
            demo.path = null;
            view.look = null;
            syncPlayerTransform();
        }
        return null;
    }

    if (demo.path !== path) {
        demo.path = path;
        demo.time = 0;
        view.look = null;
    }
    demo.time += delta;
    if (!robotPose(path, demo.time, demo)) {
        demo.time = 0;
        view.look = null;
    }
    view.player.group.position.set(demo.x, demo.y, 0);
    view.player.group.rotation.z = demo.rotation;
    view.player.group.scale.set(1, demo.gravityDirection, 1);
    return demo;
}

// In the menu, the ground goes up: the lower part of the screen holds the list of courses.
const MENU_LIFT = -0.04;

function updateCamera(body: { x: number; y: number; gravityDirection: number }, delta: number) {
    const { view, race } = state;
    const { camera, sun } = view;
    if (!camera || !sun) {
        return;
    }

    const size = { width: camera.right - camera.left, height: camera.top - camera.bottom };
    const target = lookTarget(body, size, race.phase === 'lobby' ? MENU_LIFT : undefined);
    view.look = view.look
        ? {
              x: smoothCameraAxis(view.look.x, target.x, delta),
              y: smoothCameraAxis(view.look.y, target.y, delta),
          }
        : target;
    aimCamera({ camera, sun }, view.look.x, view.look.y);
    if (view.backdrop) {
        scrollBackdrop(view.backdrop, view.look.x, 1 - view.look.y);
    }
}
