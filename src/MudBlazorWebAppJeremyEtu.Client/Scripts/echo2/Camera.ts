// Caméra à la troisième personne, dans l'esprit des grands jeux de plateforme 3D :
// - libre : dès que le joueur l'oriente (stick droit, souris), elle reste où il l'a mise ;
// - puis, après un court délai sans y toucher, elle revient en douceur derrière Brin, vers où il regarde, et
//   reprend son angle de départ ; elle attend seulement si Brin court vers elle (sinon les commandes, relatives
//   à la caméra, tourneraient sous les doigts) ;
// - sa hauteur suit le sol où Brin se pose, pas chacun de ses sauts. Sans Three.js : testable.

import { terrainHeight, type Heightfield } from './Heightfield.ts';
import type { Box } from './Room.ts';
import type { State } from './Sim.ts';
import type { Tuning } from './Tuning.ts';

const DEG = Math.PI / 180;
/** États où Brin se tient sur (ou à) quelque chose : la caméra recale sa hauteur. */
const ON_SOMETHING = new Set(['ground', 'brake', 'crouch', 'slide', 'poundLand', 'hang', 'climb', 'wall']);
const ABOVE = 1.3; // point visé : au-dessus des pieds
const MARGIN_UP = 2.6; // la tête peut monter jusque-là au-dessus du point visé avant que la caméra suive (un saut à l’arrêt reste dessous ; elle suit les saltos)
const MARGIN_DOWN = 2.5; // et les pieds descendre jusque-là en dessous
const PITCH_MIN = -10 * DEG;
const PITCH_MAX = 70 * DEG;

export interface CameraInput {
    /** Stick droit ou flèches : -1 à 1 (x vers la droite, y vers le haut). */
    stickX: number;
    stickY: number;
    /** Déplacement de la souris depuis le dernier pas (pixels). */
    mouseX: number;
    mouseY: number;
    recenter: boolean;
}

export interface Rig {
    /** Angle autour de Brin : la caméra est en (sin yaw, cos yaw) × distance par rapport au point visé. */
    yaw: number;
    pitch: number;
    focusX: number;
    focusY: number;
    focusZ: number;
    /** Hauteur du sol de référence (dernier sol, rebord ou mur touché). */
    floor: number;
    manual: number;
    /** Part de la distance gardée (1 : toute ; moins quand un obstacle cacherait Brin). */
    reach: number;
    /** Placée à la souris : elle reste où le joueur l'a mise (pas de retour automatique) jusqu'au stick ou au recentrage. */
    mouseFree: boolean;
    /** Rotation cumulée donnée par le joueur (souris, stick droit, flèches), sans le suivi automatique. */
    turned: number;
    recentering: number;
    /** Position calculée de la caméra et point regardé. */
    eye: { x: number; y: number; z: number };
    look: { x: number; y: number; z: number };
}

export function createRig(state: State, t: Tuning): Rig {
    const yaw = state.yaw + Math.PI; // derrière Brin
    const rig: Rig = {
        yaw,
        pitch: t.camPitch * DEG,
        focusX: state.x,
        focusY: state.y + ABOVE,
        focusZ: state.z,
        floor: state.y,
        manual: 0,
        reach: 1,
        mouseFree: false,
        turned: 0,
        recentering: 0,
        eye: { x: 0, y: 0, z: 0 },
        look: { x: 0, y: 0, z: 0 },
    };
    place(rig, t);
    return rig;
}

/** Ramène un angle dans ]-π, π]. */
export function wrap(angle: number): number {
    let a = angle % (Math.PI * 2);
    if (a > Math.PI) a -= Math.PI * 2;
    if (a <= -Math.PI) a += Math.PI * 2;
    return a;
}

interface Vec3 {
    x: number;
    y: number;
    z: number;
}

/** Resserre l'entrée et la sortie du segment sur la tranche [lo, hi] d'un axe ; faux si le segment la manque. */
const slab = { t0: 0, t1: 1 };
function clipSlab(o: number, dd: number, lo: number, hi: number): boolean {
    if (Math.abs(dd) < 1e-9) return o >= lo && o <= hi;
    const a = (lo - o) / dd;
    const c = (hi - o) / dd;
    slab.t0 = Math.max(slab.t0, Math.min(a, c));
    slab.t1 = Math.min(slab.t1, Math.max(a, c));
    return true;
}

/**
 * Premier obstacle (boîte) entre `from` et `to` : fraction du segment (0 à 1), ou 1 si rien. Test des plans de la
 * boîte (« slabs »), élargie d'une marge pour que la caméra ne frôle pas les parois.
 */
export function obstruction(solids: readonly Box[], from: Vec3, to: Vec3, margin = 0.25): number {
    let best = 1;
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    for (const b of solids) {
        slab.t0 = 0;
        slab.t1 = best;
        const hit =
            clipSlab(from.x, dx, b.x - margin, b.x + b.w + margin) &&
            clipSlab(from.y, dy, b.y - margin, b.y + b.h + margin) &&
            clipSlab(from.z, dz, b.z - margin, b.z + b.d + margin);
        // Brin lui-même peut être dans la marge d'une paroi : on ignore les boîtes qui contiennent le point de visée.
        if (hit && slab.t0 <= slab.t1 && slab.t0 > 0.02) best = Math.min(best, slab.t0);
    }
    return best;
}

/** Échantillons le long du rayon caméra–Brin pour le relief, puis affinage par dichotomie. */
const RELIEF_SAMPLES = 24;
const RELIEF_MARGIN = 0.35;

const under = (fields: readonly Heightfield[], from: Vec3, dx: number, dy: number, dz: number, t: number) =>
    from.y + dy * t < terrainHeight(fields, from.x + dx * t, from.z + dz * t) + RELIEF_MARGIN;

/** Premier passage du segment sous le relief (plus une marge) : fraction du segment (0 à 1), ou 1 si rien. */
export function reliefObstruction(fields: readonly Heightfield[], from: Vec3, to: Vec3): number {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    let prev = 0;
    for (let i = 1; i <= RELIEF_SAMPLES; i += 1) {
        const t = i / RELIEF_SAMPLES;
        if (!under(fields, from, dx, dy, dz, t)) {
            prev = t;
            continue;
        }
        let lo = prev;
        let hi = t;
        for (let k = 0; k < 6; k += 1) {
            const mid = (lo + hi) / 2;
            if (under(fields, from, dx, dy, dz, mid)) hi = mid;
            else lo = mid;
        }
        return lo;
    }
    return 1;
}

/** Temporaires de `place` (aucune allocation par image). */
const focus = { x: 0, y: 0, z: 0 };
const ideal = { x: 0, y: 0, z: 0 };

function place(rig: Rig, t: Tuning, solids?: readonly Box[], dt = 0, terrain?: readonly Heightfield[]): void {
    const full = t.camDistance;
    const ax = Math.sin(rig.yaw) * Math.cos(rig.pitch);
    const ay = Math.sin(rig.pitch);
    const az = Math.cos(rig.yaw) * Math.cos(rig.pitch);
    focus.x = rig.focusX;
    focus.y = rig.focusY;
    focus.z = rig.focusZ;
    ideal.x = rig.focusX + ax * full;
    ideal.y = rig.focusY + ay * full;
    ideal.z = rig.focusZ + az * full;
    // Un obstacle masquerait Brin : la caméra se rapproche tout de suite, puis reprend sa distance en douceur.
    let free = solids ? Math.max(0.15, obstruction(solids, focus, ideal) - 0.04) : 1;
    // Relief : une colline entre Brin et la caméra la rapproche aussi.
    if (terrain?.length) free = Math.min(free, Math.max(0.15, reliefObstruction(terrain, focus, ideal) - 0.04));
    rig.reach = free < rig.reach || dt === 0 ? free : rig.reach + (free - rig.reach) * (1 - Math.exp(-dt * 2.5));
    const d = full * rig.reach;
    rig.look.x = rig.focusX;
    rig.look.y = rig.focusY;
    rig.look.z = rig.focusZ;
    rig.eye.x = rig.focusX + ax * d;
    rig.eye.y = rig.focusY + ay * d;
    rig.eye.z = rig.focusZ + az * d;
}

/** Repère du joueur : où vont « devant » et « droite » pour le stick gauche, vus depuis la caméra (ou `yaw`). */
export function moveBasis(
    rig: Rig,
    yaw = rig.yaw
): { forwardX: number; forwardZ: number; rightX: number; rightZ: number } {
    return {
        forwardX: -Math.sin(yaw),
        forwardZ: -Math.cos(yaw),
        rightX: Math.cos(yaw),
        rightZ: -Math.sin(yaw),
    };
}

export function updateRig(
    rig: Rig,
    state: State,
    input: CameraInput,
    t: Tuning,
    dt: number,
    solids?: readonly Box[],
    terrain?: readonly Heightfield[]
): void {
    // Le joueur oriente la caméra.
    const stick = Math.abs(input.stickX) > 0.15 || Math.abs(input.stickY) > 0.15;
    const mouse = input.mouseX !== 0 || input.mouseY !== 0;
    if (stick || mouse) {
        rig.manual = t.camReturnDelay;
        rig.recentering = 0;
    }
    // À la souris, la caméra reste libre ; au stick (ou aux flèches), elle revient derrière Brin après le délai.
    if (mouse) rig.mouseFree = true;
    if (stick || input.recenter) rig.mouseFree = false;
    const turn = -(input.stickX * t.camSpeed * DEG * dt + input.mouseX * t.camMouse * DEG);
    rig.yaw += turn;
    rig.turned += turn;
    // Non inversé : pousser vers le haut (ou monter la souris) lève le regard, donc abaisse la caméra.
    rig.pitch += -input.stickY * t.camSpeed * DEG * dt * 0.6 + input.mouseY * t.camMouse * DEG;
    rig.pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, rig.pitch));
    rig.manual = Math.max(0, rig.manual - dt);
    if (input.recenter) rig.recentering = 0.35;

    if (rig.recentering > 0) recenter(rig, state, t, dt);
    else if (t.camAuto >= 0.5 && rig.manual <= 0 && !rig.mouseFree) autoFollow(rig, state, t, dt);
    rig.yaw = wrap(rig.yaw);
    follow(rig, state, t, dt);
    place(rig, t, solids, dt, terrain);
}

const ease = (dt: number, time: number) => 1 - Math.exp(-dt / Math.max(1e-3, time));

function recenter(rig: Rig, state: State, t: Tuning, dt: number): void {
    rig.recentering = Math.max(0, rig.recentering - dt);
    rig.yaw += wrap(state.yaw + Math.PI - rig.yaw) * ease(dt, 0.08);
    rig.pitch += (t.camPitch * DEG - rig.pitch) * ease(dt, 0.08);
}

/** Retour derrière Brin, vers où il regarde ; en attente tant qu'il court vers la caméra. */
function autoFollow(rig: Rig, state: State, t: Tuning, dt: number): void {
    const k = ease(dt, t.camReturnTime);
    const diff = wrap(state.yaw + Math.PI - rig.yaw);
    const comingAtUs = Math.hypot(state.vx, state.vz) > 1 && Math.abs(diff) > 135 * DEG;
    if (!comingAtUs) rig.yaw += diff * k;
    rig.pitch += (t.camPitch * DEG - rig.pitch) * k;
}

/** Point visé : suit Brin à l'horizontale, et en hauteur le sol où il se tient (sans le perdre par un bord). */
function follow(rig: Rig, state: State, t: Tuning, dt: number): void {
    const k = ease(dt, t.camFollow);
    rig.focusX += (state.x - rig.focusX) * k;
    rig.focusZ += (state.z - rig.focusZ) * k;
    if (ON_SOMETHING.has(state.mode)) rig.floor = state.y;
    rig.focusY += (rig.floor + ABOVE - rig.focusY) * ease(dt, 0.35);
    const low = state.y + 0.2 - (rig.focusY - MARGIN_DOWN);
    if (low < 0) rig.focusY += low;
    const high = state.y + 1.4 - (rig.focusY + MARGIN_UP);
    if (high > 0) rig.focusY += high;
}

export function snapRig(rig: Rig, state: State, t: Tuning): void {
    rig.yaw = wrap(state.yaw + Math.PI);
    rig.pitch = t.camPitch * DEG;
    rig.focusX = state.x;
    rig.focusY = state.y + ABOVE;
    rig.focusZ = state.z;
    rig.floor = state.y;
    place(rig, t);
}

/** Écart d'angle du stick au-delà duquel on considère que le joueur a changé de direction. */
const STEER_CHANGE = (25 * Math.PI) / 180;

export interface Steering {
    /** Stick gauche (repère de l'écran) → direction dans le monde. */
    world(rig: Rig, moveX: number, moveY: number): { x: number; z: number };
}

/**
 * Direction de course stable quand le joueur tourne la caméra (comme dans Mario Odyssey) : tant que le stick reste
 * tenu dans la même direction, les rotations données par le joueur (souris, stick droit, flèches) ne dévient pas Brin.
 * Le suivi automatique, lui, compte : stick tenu à gauche, la caméra revient derrière Brin et il tourne en rond, comme
 * avant. Le repère complet de la caméra est repris au relâchement du stick ou quand sa direction change nettement.
 */
export function createSteering(): Steering {
    let lockedTurn: number | null = null;
    let lockedAngle = 0;
    return {
        world(rig, moveX, moveY) {
            const length = Math.hypot(moveX, moveY);
            if (length < 0.1) {
                lockedTurn = null;
                return { x: 0, z: 0 };
            }
            const angle = Math.atan2(moveX, moveY);
            if (lockedTurn === null || Math.abs(wrap(angle - lockedAngle)) > STEER_CHANGE) {
                lockedTurn = rig.turned;
                lockedAngle = angle;
            }
            // Le repère de la caméra, moins ce que le joueur l'a tournée depuis.
            const b = moveBasis(rig, rig.yaw - (rig.turned - lockedTurn));
            return { x: b.rightX * moveX + b.forwardX * moveY, z: b.rightZ * moveX + b.forwardZ * moveY };
        },
    };
}

/**
 * Tremblement à l'impact (grande chute, attaque plongeante, coup reçu) : un « choc » qui s'amortit vite ; l'écart
 * suit le carré du choc (les petits chocs restent discrets) et un bruit doux fait de sinus de fréquences sans rapport
 * entre elles (pas de motif répété). Décalage dans le plan de l'écran et léger roulis. Sans allocation.
 */
export interface Shake {
    /** 0 à 1. */
    trauma: number;
    time: number;
    /** Décalage (unités du monde) vers la droite et vers le haut de l'écran, et roulis (radians). */
    x: number;
    y: number;
    roll: number;
}

const SHAKE_MOVE = 0.14;
const SHAKE_ROLL = 1.4 * DEG;
/** Choc perdu par seconde. */
const SHAKE_DECAY = 2.4;

export function createShake(): Shake {
    return { trauma: 0, time: 0, x: 0, y: 0, roll: 0 };
}

export function kickShake(shake: Shake, amount: number): void {
    shake.trauma = Math.min(1, Math.max(shake.trauma, 0) + amount);
}

const wobble = (t: number, a: number, b: number, c: number) =>
    (Math.sin(t * a) + Math.sin(t * b + 1.7) * 0.6 + Math.sin(t * c + 4.1) * 0.35) / 1.95;

/** `scale` : 0 coupe le tremblement (option ou préférence « mouvements réduits »). */
export function updateShake(shake: Shake, dt: number, scale: number): void {
    shake.trauma = Math.max(0, shake.trauma - dt * SHAKE_DECAY);
    shake.time += dt;
    const k = shake.trauma * shake.trauma * scale;
    const t = shake.time;
    shake.x = k * SHAKE_MOVE * wobble(t, 97, 61, 143);
    shake.y = k * SHAKE_MOVE * wobble(t + 13, 83, 127, 53);
    shake.roll = k * SHAKE_ROLL * wobble(t + 29, 71, 109, 47);
}
