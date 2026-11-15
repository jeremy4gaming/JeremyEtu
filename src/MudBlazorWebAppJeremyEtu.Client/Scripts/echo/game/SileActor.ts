// Drives the Blender-built Sile model from the simulation's player state: picks the
// animation clip, scales run/walk playback to the ground speed and turns the body to
// a 3/4 view. The model faces +X with its feet at the origin.
import * as THREE from 'three/webgpu';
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
interface ClipOptions {
    once?: boolean;
    restart?: boolean;
    fade?: number;
    speed?: number;
}
interface ClipChoice {
    next: string;
    options: ClipOptions;
    // Vrai lorsqu'une branche de frappe a été choisie : son identifiant d'attaque sert de référence à l'image suivante.
    strike: boolean;
}

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
const plain = (next: string): ClipChoice => ({ next, options: {}, strike: false });

function strikeClip(p: SilePlayerState, lastAttackId: number): ClipChoice {
    const heavy = p.attackKind === 'heavy';
    return {
        next: heavy ? 'PunchHeavy' : 'Punch',
        options: {
            once: true,
            restart: p.attackId !== lastAttackId,
            fade: 0.04,
            speed: heavy ? 1.22 : 1.08,
        },
        strike: true,
    };
}

function locomotionClip(speed: number, reduced: boolean): ClipChoice {
    if (speed > 7.5) return { next: 'Run', options: { speed: clamp(speed / 5, 0.9, 2.2) }, strike: false };
    if (speed > 0.4) return { next: 'Walk', options: { speed: clamp(speed / 2.6, 0.8, 1.8) }, strike: false };
    return { next: 'Idle', options: { speed: reduced ? 0.25 : 1 }, strike: false };
}

// Le clip de cette image, par priorité : blessure, écrasement, course murale, frappe, charge, air, réception, puis vitesse au sol.
function chooseClip(
    p: SilePlayerState,
    hurting: boolean,
    landing: boolean,
    reduced: boolean,
    lastAttackId: number
): ClipChoice {
    const charging = p.charging && p.attack < 0 && p.charge > 0.05;
    if (hurting) return { next: 'Hurt', options: { once: true }, strike: false };
    if (p.pounding) return plain('Pound');
    if (p.wallRun) return plain('WallRun');
    if (p.attack >= 0) return strikeClip(p, lastAttackId);
    if (charging) return plain('Charge');
    if (!p.grounded) return plain(p.gliding ? 'Glide' : p.vy > 0 ? 'Rise' : 'Fall');
    if (landing) return { next: 'Land', options: { once: true }, strike: false };
    return locomotionClip(Math.abs(p.vx), reduced);
}

function facingYaw(p: SilePlayerState) {
    if (p.wallRun) return p.wallDir >= 0 ? FACE_RIGHT : FACE_LEFT;
    return p.facing >= 0 ? FACE_RIGHT : FACE_LEFT;
}

export function createSileActor(gltf: Parameters<typeof instantiate>[0]) {
    // Brighter, more saturated lift and a firmer outline keep him readable on every backdrop.
    // Guide de style : le jouable ressort par un contour épais et un liseré de lumière franc.
    const model = instantiate(gltf, { lift: 0.25, thickness: 0.045, rim: 0.85 });
    const root = new THREE.Group();
    const turn = new THREE.Group();
    turn.add(model.root);
    root.add(turn);
    // The collision body is 1.8 m; the drawn hero is a little larger so he reads at game scale.
    turn.scale.setScalar(1.38);
    root.userData['dynamic'] = true;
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
            const choice = chooseClip(p, hurtTime > 0, landTime > 0, reduced, attackId);
            if (choice.strike) attackId = p.attackId;
            if (choice.next !== clip || choice.options.restart) {
                model.play(choice.next, choice.options);
                clip = choice.next;
            } else if (choice.options.speed && model.current) model.current.timeScale = choice.options.speed;
            yaw += wrap(facingYaw(p) - yaw) * (1 - Math.exp(-step * 18));
            turn.rotation.y = yaw;
            root.position.set(p.x, p.y, 4.1);
            model.update(step);
        },
        dispose() {
            model.dispose();
        },
    };
}
