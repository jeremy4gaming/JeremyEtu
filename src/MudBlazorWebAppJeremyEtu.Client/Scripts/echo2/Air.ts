// Brin en l'air, d'après Super Mario Odyssey : chaque saut a sa propre impulsion et sa propre gravité ; garder le
// bouton prolonge la montée à vitesse constante ; contrôle en l'air asymétrique (accélérer, freiner, dévier) avec
// frottement de l'air sans commande. Plus le plané (propre à Brin), l'attaque plongeante et le plongeon.

import { groundSpeed, rotateToward, setMode, stick, wrap } from './Ground.ts';
import { heldLaunchSpeed, launchSpeed, type Tuning } from './Tuning.ts';
import type { Intent, JumpKind, Mode, State } from './Types.ts';

const DEG = Math.PI / 180;
const FRAME = 1 / 60;
/** Odyssey : le bouton gardé prolonge la montée au plus 10 images (sauts enchaînés). */
const HOLD = 10 / 60;

export const AIRBORNE: readonly Mode[] = ['air', 'glide', 'pound', 'dive', 'wall'];

/** Contrôle en l'air propre à chaque saut (Odyssey : avant, arrière, côté ; vitesse maximale). */
interface AirFeel {
    front: number;
    back: number;
    side: number;
}

function feel(s: State, t: Tuning): AirFeel {
    switch (s.jump) {
        case 'long':
            return { front: t.airAccel * 0.5, back: t.airBrake * 0.5, side: t.airAccel * 0.5 }; // 0,25 / 0,5 / 0,25
        case 'back':
            return { front: t.airAccel * 0.4, back: t.airAccel * 0.4, side: t.airAccel * 0.4 }; // 0,2
        case 'side':
            return { front: t.airAccel * 0.5, back: t.airAccel * 0.5, side: t.airSide * 0.25 }; // 0,25 / 0,075
        default:
            return { front: t.airAccel, back: t.airBrake, side: t.airSide };
    }
}

function launch(s: State, kind: JumpKind, vy: number, gravity: number, hold: number, cap: number): void {
    s.vy = vy;
    s.gravity = gravity;
    s.rising = hold > 0;
    s.holdLeft = hold;
    s.jump = kind;
    s.airCap = cap;
    s.buffer = 0;
    s.coyote = 0;
    setMode(s, 'air');
    s.events.push('jump');
}

/** Saut simple : impulsion du saut minimal, montée tenue jusqu'au maximal ; plus haut en pleine course. */
export function singleJump(s: State, t: Tuning): { speed: number; hold: number } {
    const low = t.runSpeed * (3 / 14);
    const f = Math.max(0, Math.min(1, (groundSpeed(s) - low) / Math.max(1e-6, t.runSpeed - low)));
    const scale = 1 + f * (t.runJumpScale - 1);
    const min = t.minJumpHeight * scale;
    const max = Math.max(min, t.jumpHeight * scale);
    const v = launchSpeed(t.gravity, min);
    return { speed: v, hold: (max - min) / Math.max(1e-6, v) };
}

function setHorizontal(s: State, speed: number, yaw: number): void {
    s.vx = Math.sin(yaw) * speed;
    s.vz = Math.cos(yaw) * speed;
}

/** Sauts depuis le sol (ou juste après le bord) ; renvoie vrai si Brin a décollé. */
export function takeOff(s: State, intent: Intent, t: Tuning): boolean {
    if (s.buffer <= 0) return false;
    const speed = groundSpeed(s);
    const cap = Math.max(t.airSpeedMin, Math.min(t.airSpeedMax, speed));
    if (s.mode === 'poundLand') {
        if (s.modeTime > t.poundJumpWindow) return false;
        launch(s, 'pound', t.poundJumpPower, t.gravity, 0, t.airSpeedMin);
        return true;
    }
    if (s.mode === 'brake' && speed > 1) {
        // Salto latéral : sauter pendant le freinage d'un demi-tour.
        const { r, dir } = stick(intent);
        s.yaw = r > 0.1 ? dir : wrap(s.yaw + Math.PI);
        setHorizontal(s, t.sideflipSpeed, s.yaw);
        launch(s, 'side', t.flipPower, t.flipGravity, 0, t.sideflipSpeed);
        return true;
    }
    if (s.mode === 'crouch') {
        if (speed > 1.3) {
            // Saut en longueur : accroupi en pleine course, puis saut.
            const heading = Math.atan2(s.vx, s.vz);
            s.yaw = heading;
            setHorizontal(s, Math.max(speed, t.longJumpSpeed), heading);
            launch(s, 'long', t.longJumpPower, t.longJumpGravity, 0, Math.max(speed, t.longJumpSpeed));
        } else {
            // Salto arrière : accroupi presque à l'arrêt, puis saut.
            setHorizontal(s, -t.backflipBack, s.yaw);
            launch(s, 'back', t.flipPower, t.flipGravity, 0, t.sideflipSpeed);
        }
        return true;
    }
    // Sauts enchaînés : rebondir aussitôt après la réception, avec de l'élan, monte d'un cran (jusqu'à trois).
    const chained = s.sinceLand <= t.chainWindow && speed >= t.chainMinSpeed && (s.chain === 1 || s.chain === 2);
    const rank = chained ? s.chain + 1 : 1;
    s.chain = rank;
    if (rank === 1) {
        const jump = singleJump(s, t);
        launch(s, 'single', jump.speed, t.gravity, jump.hold, cap);
    } else if (rank === 2) {
        launch(s, 'double', heldLaunchSpeed(t.gravity, t.jump2Height, HOLD), t.gravity, HOLD, cap);
    } else {
        const g = t.gravity * t.jump3Gravity;
        launch(s, 'triple', heldLaunchSpeed(g, t.jump3Height, HOLD), g, HOLD, cap);
    }
    return true;
}

/** Contrôle en l'air : avant, freinage et déviation séparés ; sans commande, l'air freine (0,99 par image). */
function steer(s: State, intent: Intent, t: Tuning, dt: number): void {
    const { r, dir } = stick(intent);
    if (s.mode === 'pound') return;
    if (r < 0.1) {
        const drag = t.airDrag ** (dt / FRAME);
        s.vx *= drag;
        s.vz *= drag;
        return;
    }
    const f = s.mode === 'dive' ? { front: 0, back: t.airSide * 0.5, side: t.airSide * 0.5 } : feel(s, t);
    const lock = s.wallLock > 0 ? 1 - s.wallLock / Math.max(1e-6, t.wallJumpLock) : 1;
    const speed = Math.hypot(s.vx, s.vz);
    const dx = speed > 0.3 ? s.vx / speed : Math.sin(s.yaw);
    const dz = speed > 0.3 ? s.vz / speed : Math.cos(s.yaw);
    const mx = intent.moveX;
    const mz = intent.moveZ;
    const along = mx * dx + mz * dz;
    const px = mx - dx * along;
    const pz = mz - dz * along;
    const forward = along > 0 ? along * f.front : along * f.back;
    s.vx += (dx * forward + px * f.side) * dt * lock;
    s.vz += (dz * forward + pz * f.side) * dt * lock;
    const cap =
        s.mode === 'glide'
            ? Math.max(t.glideSpeed, Math.min(s.airCap, speed))
            : Math.max(s.airCap, Math.min(speed, t.airSpeedMax));
    const now = Math.hypot(s.vx, s.vz);
    if (now > cap && now > speed) {
        // Le stick n'ajoute pas de vitesse au-delà du plafond, mais n'enlève pas l'élan acquis.
        const keep = Math.max(cap, speed) / now;
        s.vx *= keep;
        s.vz *= keep;
    }
    if (s.jump !== 'back' && s.mode !== 'dive' && s.wallLock <= 0)
        s.yaw = rotateToward(s.yaw, dir, t.airTurnRate * DEG * dt * r);
}

/** Plané, attaque plongeante et plongeon : entrées depuis un saut ou une chute. */
/** Attaque plongeante (accroupi en l'air) et plongeon (frappe pendant l'attaque, ou accroupi + frappe). */
function poundOrDive(s: State, intent: Intent, t: Tuning): boolean {
    if (s.mode === 'dive') return true;
    if (s.mode === 'pound') {
        if (intent.attackPressed) startDive(s, intent, t);
        return true;
    }
    const free = s.mode === 'air' || s.mode === 'glide' || s.mode === 'wall';
    if (free && intent.attackPressed && (intent.crouchPressed || intent.crouchHeld)) {
        startDive(s, intent, t);
        return true;
    }
    if (free && intent.crouchPressed) {
        setMode(s, 'pound');
        s.vx = s.vz = s.vy = 0;
        s.rising = false;
        s.events.push('pound');
        return true;
    }
    return false;
}

function airMoves(s: State, intent: Intent, t: Tuning): void {
    if (poundOrDive(s, intent, t)) return;
    if (s.mode === 'glide' && !intent.jumpHeld) setMode(s, 'air');
    const reopen = intent.jumpPressed && !s.rising && s.mode === 'air' && s.buffer > 0;
    const held = t.glideOnHold >= 0.5 && s.mode === 'air' && intent.jumpHeld && s.vy < 0 && s.modeTime > 0.05;
    if (reopen || held) {
        setMode(s, 'glide');
        s.events.push('glide');
    }
}

function startDive(s: State, intent: Intent, t: Tuning): void {
    const { r, dir } = stick(intent);
    if (r > 0.3) s.yaw = dir;
    setHorizontal(s, Math.max(t.diveSpeed, groundSpeed(s)), s.yaw);
    s.vy = t.diveLift;
    s.gravity = t.gravity;
    s.rising = false;
    s.jump = 'none';
    setMode(s, 'dive');
    s.events.push('dive');
}

function applyGravity(s: State, t: Tuning, dt: number): void {
    if (s.mode === 'pound') {
        s.vy = s.modeTime < t.poundHang ? 0 : -t.poundSpeed;
        return;
    }
    if (s.rising) {
        s.holdLeft -= dt; // montée tenue : vitesse constante, pas de gravité
        return;
    }
    const base = s.gravity > 0 ? s.gravity : t.gravity;
    const g = s.mode === 'wall' ? t.wallSlideGravity : base * (s.vy < 0 ? t.fallGravity : 1);
    if (s.mode === 'glide') {
        // Plané : la descente est freinée jusqu'à sa vitesse, sans la dépasser ensuite.
        s.vy =
            s.vy < -t.glideFall ? Math.min(-t.glideFall, s.vy + base * 3 * dt) : Math.max(-t.glideFall, s.vy - g * dt);
        return;
    }
    s.vy = Math.max(s.vy - g * dt, -t.maxFall);
}

export function airStep(s: State, intent: Intent, t: Tuning, dt: number): void {
    if (s.rising && (!intent.jumpHeld || s.holdLeft <= 0)) s.rising = false;
    if (s.vy <= 0) s.rising = false;
    airMoves(s, intent, t);
    steer(s, intent, t, dt);
    applyGravity(s, t, dt);
}
