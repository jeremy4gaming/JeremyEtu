// Drives the Blender-built Sile model from the simulation's player state: picks the
// animation clip, scales run/walk playback to the ground speed and turns the body to
// a 3/4 view. The model faces +X with its feet at the origin.
import * as THREE from 'three/webgpu';
import { instantiate } from './Models.ts';

const FACE_RIGHT = -0.9;
const FACE_LEFT = Math.PI + 0.9;
// Liane : hauteur de son extrémité au-dessus des pieds simulés, et distance des poings levés aux pieds du modèle.
const ROPE_GRIP = 0.9;
const ROPE_HANG = 1.75;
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
    // Verbes de la version 6 (absents des anciens états : le clip correspondant n'est alors jamais choisi).
    sliding?: number;
    swimming?: boolean;
    swing?: { angle: number; speed: number } | null;
    hang?: { dir: number } | null;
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

// Les verbes qui prennent tout le corps : rebord, liane, nage, glissade. `has` écarte un clip absent du modèle chargé.
function verbClip(p: SilePlayerState, has: (name: string) => boolean): ClipChoice | null {
    if (p.hang && has('Hang')) return plain('Hang');
    if (p.swing && has('Swing'))
        return { next: 'Swing', options: { speed: clamp(Math.abs(p.swing.speed) * 0.9, 0.5, 1.6) }, strike: false };
    if (p.swimming && has('Swim'))
        return { next: 'Swim', options: { speed: clamp(Math.hypot(p.vx, p.vy) / 3.2, 0.6, 1.8) }, strike: false };
    if ((p.sliding ?? 0) > 0 && has('Slide')) return plain('Slide');
    return null;
}

// Le clip de cette image, par priorité : blessure, écrasement, course murale, frappe, charge, air, réception, puis vitesse au sol.
function chooseClip(
    p: SilePlayerState,
    hurting: boolean,
    landing: boolean,
    reduced: boolean,
    lastAttackId: number,
    has: (name: string) => boolean = () => false
): ClipChoice {
    const charging = p.charging && p.attack < 0 && p.charge > 0.05;
    if (hurting) return { next: 'Hurt', options: { once: true }, strike: false };
    const verb = p.attack >= 0 ? null : verbClip(p, has);
    if (verb) return verb;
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
    if (p.hang) return p.hang.dir >= 0 ? FACE_RIGHT : FACE_LEFT;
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
    let tilt = 0;
    let grip = 0;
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
            const choice = chooseClip(p, hurtTime > 0, landTime > 0, reduced, attackId, model.has);
            if (choice.strike) attackId = p.attackId;
            if (choice.next !== clip || choice.options.restart) {
                model.play(choice.next, choice.options);
                clip = choice.next;
            } else if (choice.options.speed && model.current) model.current.timeScale = choice.options.speed;
            yaw += wrap(facingYaw(p) - yaw) * (1 - Math.exp(-step * 18));
            turn.rotation.y = yaw;
            // Sur la liane, le corps suit l'inclinaison de la corde, autour des mains.
            const lean = p.swing ? p.swing.angle : 0;
            tilt += (lean - tilt) * (1 - Math.exp(-step * 14));
            root.rotation.z = tilt;
            // Pendu à la liane : les poings tiennent son extrémité (0,9 m au-dessus des pieds simulés), le corps pend dessous.
            grip += ((p.swing ? 1 : 0) - grip) * (1 - Math.exp(-step * 16));
            const drop = ROPE_HANG * grip;
            root.position.set(p.x + drop * Math.sin(tilt), p.y + (ROPE_GRIP - drop * Math.cos(tilt)) * grip, 4.1);
            model.update(step);
        },
        dispose() {
            model.dispose();
        },
    };
}
