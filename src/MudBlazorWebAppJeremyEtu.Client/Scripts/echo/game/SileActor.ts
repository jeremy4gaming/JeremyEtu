// Drives the Blender-built Sile model from the simulation's player state: picks the
// animation clip, scales run/walk playback to the ground speed and turns the body to
// a 3/4 view. The model faces +X with its feet at the origin.
import * as THREE from 'three';
import { instantiate } from './Models.ts';

const FACE_RIGHT = -0.9;
const FACE_LEFT = Math.PI + 0.9;
export interface SilePlayerState {
    x: number;
    y: number;
    vx: number;
    vy: number;
    grounded: boolean;
    attack: number;
    attackId: number;
    attackKind: string;
    charging: boolean;
    charge: number;
    pounding: boolean;
    wallRun: boolean;
    wallDir: number;
    gliding: boolean;
    facing: number;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

export function createSileActor(gltf: Parameters<typeof instantiate>[0]) {
    // Brighter, more saturated lift and a firmer outline keep him readable on every backdrop.
    const model = instantiate(gltf, { lift: 0.2, thickness: 0.03, rim: 0.65 });
    const root = new THREE.Group();
    const turn = new THREE.Group();
    turn.add(model.root);
    root.add(turn);
    // The collision body is 1.8 m; the drawn hero is a little larger so he reads at game scale.
    turn.scale.setScalar(1.38);
    root.userData.dynamic = true;
    let yaw = FACE_RIGHT;
    let hurtTime = 0;
    let attackId = -1;
    let landTime = 0;
    let grounded = true;
    let clip = '';
    model.play('Idle');
    return {
        root,
        hurt() {
            hurtTime = 0.3;
        },
        update(p: SilePlayerState, dt: number, { reduced = false }: { reduced?: boolean } = {}) {
            const step = Math.min(dt, 0.05);
            hurtTime = Math.max(0, hurtTime - step);
            if (p.grounded && !grounded) landTime = 0.12;
            grounded = p.grounded;
            landTime = Math.max(0, landTime - step);
            const speed = Math.abs(p.vx);
            const striking = p.attack >= 0;
            const charging = p.charging && p.attack < 0 && p.charge > 0.05;
            let next: string;
            let options: { once?: boolean; restart?: boolean; fade?: number; speed?: number } = {};
            if (hurtTime > 0) {
                next = 'Hurt';
                options = { once: true };
            } else if (p.pounding) next = 'Pound';
            else if (p.wallRun) next = 'WallRun';
            else if (striking) {
                next = p.attackKind === 'heavy' ? 'PunchHeavy' : 'Punch';
                options = {
                    once: true,
                    restart: p.attackId !== attackId,
                    fade: 0.04,
                    speed: p.attackKind === 'heavy' ? 1.22 : 1.08,
                };
                attackId = p.attackId;
            } else if (charging) next = 'Charge';
            else if (!p.grounded) next = p.gliding ? 'Glide' : p.vy > 0 ? 'Rise' : 'Fall';
            else if (landTime > 0) {
                next = 'Land';
                options = { once: true };
            } else if (speed > 7.5) {
                next = 'Run';
                options = { speed: clamp(speed / 5, 0.9, 2.2) };
            } else if (speed > 0.4) {
                next = 'Walk';
                options = { speed: clamp(speed / 2.6, 0.8, 1.8) };
            } else {
                next = 'Idle';
                options = { speed: reduced ? 0.25 : 1 };
            }
            if (next !== clip || options.restart) {
                model.play(next, options);
                clip = next;
            } else if (options.speed && model.current) model.current.timeScale = options.speed;
            const target = p.wallRun
                ? p.wallDir >= 0
                    ? FACE_RIGHT
                    : FACE_LEFT
                : p.facing >= 0
                  ? FACE_RIGHT
                  : FACE_LEFT;
            yaw += wrap(target - yaw) * (1 - Math.exp(-step * 18));
            turn.rotation.y = yaw;
            root.position.set(p.x, p.y, 4.1);
            model.update(step);
        },
        dispose() {
            model.dispose();
        },
    };
}
