// Brin au sol, d'après Super Mario Odyssey : course à vitesse proportionnelle au stick, virage dont la vitesse
// de rotation monte progressivement, demi-tour en deux temps (freinage, pivot, relance plus rapide), accroupi qui
// freine jusqu'à la marche lente, glissade sur le ventre après un plongeon, réception d'attaque plongeante.

import type { Tuning } from './Tuning.ts';
import type { Intent, Mode, State } from './Types.ts';

const DEG = Math.PI / 180;
const FRAME = 1 / 60; // les constantes d'Odyssey sont données par image de 1/60 s

export const GROUNDED: readonly Mode[] = ['ground', 'brake', 'crouch', 'slide', 'poundLand'];
export const isGrounded = (mode: Mode) => GROUNDED.includes(mode);

export function setMode(s: State, mode: Mode): void {
    if (s.mode !== mode) {
        s.mode = mode;
        s.modeTime = 0;
    }
}

export function wrap(angle: number): number {
    let a = angle % (Math.PI * 2);
    if (a > Math.PI) a -= Math.PI * 2;
    if (a <= -Math.PI) a += Math.PI * 2;
    return a;
}

export function approach(value: number, target: number, delta: number): number {
    return value < target ? Math.min(target, value + delta) : Math.max(target, value - delta);
}

/** Le stick : force (0 à 1) et direction (angle de regard) dans le monde. */
export function stick(intent: Intent): { r: number; dir: number } {
    const r = Math.min(1, Math.hypot(intent.moveX, intent.moveZ));
    return { r, dir: Math.atan2(intent.moveX, intent.moveZ) };
}

export const groundSpeed = (s: State) => Math.hypot(s.vx, s.vz);

const CROUCH_TURN = 600 * DEG;

/** Tourne `from` vers `to` d'au plus `maxStep` radians. */
export function rotateToward(from: number, to: number, maxStep: number): number {
    const d = wrap(to - from);
    return wrap(from + Math.max(-maxStep, Math.min(maxStep, d)));
}

function setVelocity(s: State, speed: number, yaw = s.yaw): void {
    s.vx = Math.sin(yaw) * speed;
    s.vz = Math.cos(yaw) * speed;
}

/**
 * Virage d'Odyssey : la vitesse de rotation monte de 1/20 du plafond par image si l'écart au stick est sous 45°,
 * de 1/5 entre 45° et 95° ; rien sous 0,5° ; elle repart de zéro si le stick change de côté.
 */
function turn(s: State, diff: number, t: Tuning, dt: number): void {
    const cap = t.turnRate * DEG;
    const gap = Math.abs(diff);
    if (gap < 0.5 * DEG) {
        s.spin = 0;
        return;
    }
    if (s.spin * diff < 0) s.spin = 0;
    const accel = (gap < 45 * DEG ? cap / 20 : cap / 5) / FRAME; // gagné à chaque image : 1/20 ou 1/5 du plafond
    s.spin = Math.sign(diff) * Math.min(cap, Math.abs(s.spin) + accel * dt);
    const step = s.spin * dt;
    if (Math.abs(step) >= gap) {
        s.yaw = wrap(s.yaw + diff);
        s.spin = 0;
    } else s.yaw = wrap(s.yaw + step);
}

function run(s: State, intent: Intent, t: Tuning, dt: number): void {
    const { r, dir } = stick(intent);
    let speed = groundSpeed(s);
    if (r < 0.1) {
        s.spin = 0;
        setVelocity(s, approach(speed, 0, t.groundDecel * dt));
        return;
    }
    const diff = wrap(dir - s.yaw);
    if (speed > 1.5 && Math.abs(diff) > 95 * DEG) {
        setMode(s, 'brake');
        s.events.push('skid');
        return;
    }
    if (speed < 0.6) {
        s.yaw = dir; // à l'arrêt : Brin se tourne tout de suite vers le stick
        s.spin = 0;
    } else turn(s, diff, t, dt);
    const cap =
        s.afterTurn > 0
            ? Math.max(t.afterTurnSpeed * r, (t.runSpeed * (3 + 11 * r)) / 14)
            : (t.runSpeed * (3 + 11 * r)) / 14;
    // Après un demi-tour, Odyssey relance Mario jusqu'à sa vitesse bonus en 30 images.
    const accel =
        s.afterTurn > 0 ? Math.max(t.groundAccel, t.afterTurnSpeed / Math.max(0.05, t.afterTurnTime)) : t.groundAccel;
    speed = speed < cap ? Math.min(cap, speed + accel * dt) : Math.max(cap, speed - t.overSpeedDecel * dt);
    setVelocity(s, speed);
}

/** Freinage avant un demi-tour : arrêt en 10 images, puis pivot vers le stick et relance plus rapide. */
function brake(s: State, intent: Intent, t: Tuning, dt: number): void {
    const { r, dir } = stick(intent);
    const speed = approach(groundSpeed(s), 0, t.groundDecel * dt);
    const heading = Math.atan2(s.vx, s.vz);
    setVelocity(s, speed, heading);
    if (r > 0.1 && Math.abs(wrap(dir - s.yaw)) < 95 * DEG) {
        setMode(s, 'ground');
        return;
    }
    if (speed > 0) return;
    if (r > 0.1) {
        s.yaw = dir;
        s.afterTurn = t.afterTurnTime;
        s.events.push('pivot');
    }
    s.spin = 0;
    setMode(s, 'ground');
}

/** Accroupi : la vitesse fond (0,95 par image) jusqu'à la marche accroupie, guidée par le stick. */
function crouch(s: State, intent: Intent, t: Tuning, dt: number): void {
    const { r, dir } = stick(intent);
    const speed = groundSpeed(s);
    const target = t.crouchSpeed * r;
    const next =
        speed > target ? Math.max(target, speed * 0.95 ** (dt / FRAME)) : Math.min(target, speed + t.groundAccel * dt);
    if (r > 0.1) s.yaw = rotateToward(s.yaw, dir, CROUCH_TURN * dt);
    setVelocity(s, next, speed > target ? Math.atan2(s.vx, s.vz) : s.yaw);
}

/** Glissade sur le ventre après un plongeon : la vitesse s'éteint en `slideTime`, le stick dévie un peu. */
function slide(s: State, intent: Intent, t: Tuning, dt: number): void {
    const { r, dir } = stick(intent);
    const heading = Math.atan2(s.vx, s.vz);
    const turned = r > 0.1 ? heading + Math.max(-1, Math.min(1, wrap(dir - heading))) * 1.5 * dt : heading;
    const speed = approach(groundSpeed(s), 0, (t.diveSpeed / Math.max(0.05, t.slideTime)) * dt);
    setVelocity(s, speed, turned);
    s.yaw = turned;
    if (speed <= 0 || s.modeTime > t.slideTime) setMode(s, intent.crouchHeld ? 'crouch' : 'ground');
}

export function groundStep(s: State, intent: Intent, t: Tuning, dt: number): void {
    if ((s.mode === 'ground' || s.mode === 'brake') && intent.crouchHeld) {
        setMode(s, 'crouch');
        s.events.push('crouch');
    } else if (s.mode === 'crouch' && !intent.crouchHeld) setMode(s, 'ground');
    switch (s.mode) {
        case 'ground':
            run(s, intent, t, dt);
            break;
        case 'brake':
            brake(s, intent, t, dt);
            break;
        case 'crouch':
            crouch(s, intent, t, dt);
            break;
        case 'slide':
            slide(s, intent, t, dt);
            break;
        case 'poundLand':
            s.vx = 0;
            s.vz = 0;
            if (s.modeTime >= t.poundLand) setMode(s, 'ground');
            break;
        default:
            break;
    }
}
