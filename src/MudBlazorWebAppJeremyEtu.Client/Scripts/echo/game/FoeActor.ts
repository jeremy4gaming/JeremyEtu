// Drives one Blender-built enemy from its simulation state: clip choice, facing, and
// the 3/4 turn. The creature faces +X with its feet at the origin; the view layer adds
// the defeat fly-away on top of the transform this sets.
import * as THREE from 'three';
import { instantiate } from './Models.ts';
import type { Foe, SimState } from './Simulation.ts';

const FACE_RIGHT = -0.8;
const FACE_LEFT = Math.PI + 0.8;
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

export function createFoeActor(kind: string, gltf: Parameters<typeof instantiate>[0]) {
    const model = instantiate(gltf);
    const root = new THREE.Group();
    const turn = new THREE.Group();
    turn.add(model.root);
    root.add(turn);
    root.userData.dynamic = true;
    let lastX: number | null = null;
    let yaw = FACE_RIGHT;
    let clip = '';
    let direction = 1;
    let wasTelegraph = false;
    let fireTime = 0;
    let lastGuard = -9;
    let lastHurt = -9;
    model.play('Idle');
    const once = (name: string, options: { restart?: boolean; fade?: number } = {}) => {
        if (clip !== name || options.restart) {
            model.play(name, { once: true, ...options });
            clip = name;
        }
    };
    const loop = (name: string, options: { fade?: number; speed?: number } = {}) => {
        if (clip !== name) {
            model.play(name, options);
            clip = name;
        }
    };
    return {
        root,
        update(foe: Foe, state: SimState, dt: number, { reduced = false }: { reduced?: boolean } = {}) {
            const step = Math.min(dt, 0.05);
            if (lastX !== null && Math.abs(foe.x - lastX) > 0.0005) direction = Math.sign(foe.x - lastX);
            const moving = lastX !== null && Math.abs(foe.x - lastX) > 0.0005;
            lastX = foe.x;
            const facing = kind === 'tireur' || kind === 'gardien' ? foe.facing : direction;
            fireTime = Math.max(0, fireTime - step);
            if (wasTelegraph && foe.telegraph <= 0 && kind === 'tireur') fireTime = 0.35;
            wasTelegraph = foe.telegraph > 0;
            const guarded = foe.guardAt > lastGuard && state.time - foe.guardAt < 0.4;
            if (guarded) lastGuard = foe.guardAt;
            const hurt = foe.hurtAt > lastHurt && state.time - foe.hurtAt < 0.3;
            if (hurt) lastHurt = foe.hurtAt;
            if (kind === 'gardien') {
                if (foe.phase === 'stun') loop('Stun');
                else if (foe.phase === 'telegraph') loop('Raise');
                else if (foe.phase === 'slam') once('Slam');
                else if (foe.phase === 'walk') loop('Walk');
                else loop('Idle');
            } else if (kind === 'tireur') {
                if (foe.telegraph > 0) loop('Telegraph');
                else if (fireTime > 0) once('Fire');
                else loop('Idle');
            } else if (kind === 'carapace') {
                if (guarded) once('Guard', { restart: true, fade: 0.03 });
                else if (clip === 'Guard' && model.current?.isRunning()) {
                    /* let it finish */
                } else if (foe.exposed > 0) loop('Stagger');
                else if (moving) loop('Walk');
                else loop('Idle');
            } else if (kind === 'ronceur') {
                if (hurt) once('Hurt', { restart: true });
                else if (clip === 'Hurt' && model.current?.isRunning()) {
                    /* finish */
                } else if (moving) loop('Walk');
                else loop('Idle');
            } else loop('Idle');
            if (reduced && model.current && (clip === 'Idle' || clip === 'Walk')) model.current.timeScale = 0.3;
            const target = facing >= 0 ? FACE_RIGHT : FACE_LEFT;
            yaw += wrap(target - yaw) * (1 - Math.exp(-step * 14));
            turn.rotation.y =
                kind === 'gardien' || kind === 'luciole' ? yaw * 0.6 + (facing >= 0 ? 0 : Math.PI * 0.4) : yaw;
            root.position.set(foe.x, foe.y, 3.6);
            model.update(step);
        },
        dispose() {
            model.dispose();
        },
    };
}
