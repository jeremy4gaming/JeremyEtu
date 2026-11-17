// Simulation du mouvement d'Echo v2 : pas fixe de 1/120 s, déterministe, sans rendu (testable sous Node).
// Le personnage est une boîte de 0,7 × 1,4 case, posée par le milieu de ses pieds (x, y).

import { cornerAt, type Rect, type Room, type Solid } from './Room.ts';
import { launchSpeed, type Tuning } from './Tuning.ts';

export const STEP = 1 / 120;
export const WIDTH = 0.7;
export const HEIGHT = 1.4;
const SKIN = 0.001;
const PROBE = 0.04;

export interface Intent {
    /** -1 à 1. */
    x: number;
    /** -1 (bas) à 1 (haut). */
    y: number;
    jumpPressed: boolean;
    jumpHeld: boolean;
    attackPressed: boolean;
}

export const IDLE: Intent = { x: 0, y: 0, jumpPressed: false, jumpHeld: false, attackPressed: false };

export type Mode = 'ground' | 'air' | 'glide' | 'wall' | 'hang';
export type SimEvent = 'jump' | 'wallJump' | 'land' | 'glide' | 'grab' | 'climb' | 'attack' | 'hit' | 'respawn';

export interface Target extends Rect {
    /** Temps restant avant de revenir après un coup (0 : debout). */
    down: number;
    flash: number;
}

export interface State {
    x: number;
    y: number;
    vx: number;
    vy: number;
    facing: 1 | -1;
    mode: Mode;
    /** Côté du mur touché (-1 gauche, 1 droite, 0 aucun). */
    wall: -1 | 0 | 1;
    coyote: number;
    buffer: number;
    /** Le saut en cours est encore tenu (hauteur variable). */
    rising: boolean;
    wallLock: number;
    grabCooldown: number;
    attack: number;
    attackCooldown: number;
    /** Durée passée dans l'état courant. */
    modeTime: number;
    /** Vitesse verticale juste avant le dernier atterrissage (pour l'écrasement à l'écran). */
    landSpeed: number;
    targets: Target[];
    hits: number;
    time: number;
    events: SimEvent[];
}

export function createState(room: Room): State {
    return {
        x: room.spawn.x,
        y: room.spawn.y,
        vx: 0,
        vy: 0,
        facing: 1,
        mode: 'ground',
        wall: 0,
        coyote: 0,
        buffer: 0,
        rising: false,
        wallLock: 0,
        grabCooldown: 0,
        attack: 0,
        attackCooldown: 0,
        modeTime: 0,
        landSpeed: 0,
        targets: room.targets.map((t) => ({ ...t, down: 0, flash: 0 })),
        hits: 0,
        time: 0,
        events: [],
    };
}

export function body(s: { x: number; y: number }): Rect {
    return { x: s.x - WIDTH / 2, y: s.y, w: WIDTH, h: HEIGHT };
}

export function overlaps(a: Rect, b: Rect): boolean {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function attackBox(s: State, t: Tuning): Rect {
    const front = s.facing > 0 ? s.x + WIDTH / 2 - 0.1 : s.x - WIDTH / 2 + 0.1 - t.attackReach;
    return { x: front, y: s.y + 0.25, w: t.attackReach, h: 0.9 };
}

function approach(value: number, target: number, delta: number): number {
    return value < target ? Math.min(target, value + delta) : Math.max(target, value - delta);
}

function setMode(s: State, mode: Mode): void {
    if (s.mode !== mode) {
        s.mode = mode;
        s.modeTime = 0;
    }
}

function blocking(solid: Solid, s: State, previousBottom: number): boolean {
    if (!solid.oneWay) return true;
    return s.vy <= 0 && previousBottom >= solid.y + solid.h - 0.02;
}

function moveX(s: State, room: Room, dx: number): void {
    if (dx === 0) return;
    s.x += dx;
    const b = body(s);
    for (const solid of room.solids) {
        if (solid.oneWay || !overlaps(b, solid)) continue;
        s.x = dx > 0 ? solid.x - WIDTH / 2 - SKIN : solid.x + solid.w + WIDTH / 2 + SKIN;
        s.vx = 0;
        b.x = s.x - WIDTH / 2;
    }
}

/** Renvoie vrai si le personnage s'est posé. */
function moveY(s: State, room: Room, dy: number): boolean {
    if (dy === 0) return false;
    const previousBottom = s.y;
    s.y += dy;
    let landed = false;
    const b = body(s);
    for (const solid of room.solids) {
        if (!overlaps(b, solid) || !blocking(solid, s, previousBottom)) continue;
        if (dy < 0) {
            s.y = solid.y + solid.h;
            landed = true;
        } else {
            s.y = solid.y - HEIGHT - SKIN;
            s.rising = false;
        }
        s.vy = 0;
        b.y = s.y;
    }
    return landed;
}

function standing(s: State, room: Room): boolean {
    const feet: Rect = { x: s.x - WIDTH / 2, y: s.y - PROBE, w: WIDTH, h: PROBE };
    return room.solids.some((solid) => overlaps(feet, solid) && (!solid.oneWay || s.y >= solid.y + solid.h - 0.02));
}

function wallSide(s: State, room: Room): -1 | 0 | 1 {
    const band = { y: s.y + 0.2, h: HEIGHT - 0.4 };
    const right: Rect = { x: s.x + WIDTH / 2, y: band.y, w: PROBE, h: band.h };
    const left: Rect = { x: s.x - WIDTH / 2 - PROBE, y: band.y, w: PROBE, h: band.h };
    const solid = (r: Rect) => room.solids.some((w) => !w.oneWay && overlaps(r, w));
    if (solid(right)) return 1;
    if (solid(left)) return -1;
    return 0;
}

/** Un rebord accrochable devant le personnage : son sommet à portée des mains et de la place au-dessus. */
function findLedge(s: State, room: Room, t: Tuning, side: 1 | -1): Solid | null {
    const hands = s.y + HEIGHT;
    const edgeX = side > 0 ? s.x + WIDTH / 2 : s.x - WIDTH / 2;
    for (const solid of room.solids) {
        if (solid.oneWay) continue;
        const face = side > 0 ? solid.x : solid.x + solid.w;
        if (Math.abs(face - edgeX) > PROBE + SKIN) continue;
        const top = solid.y + solid.h;
        if (top > hands + t.ledgeReach * 0.5 || top < hands - t.ledgeReach) continue;
        const room_above: Rect = {
            x: side > 0 ? solid.x + 0.05 : solid.x + solid.w - WIDTH - 0.05,
            y: top + 0.01,
            w: WIDTH,
            h: HEIGHT,
        };
        if (room.solids.some((o) => o !== solid && !o.oneWay && overlaps(room_above, o))) continue;
        // Suspendu, le corps doit tenir dans le vide (pas d'accroche à une marche basse, juste avant de toucher le sol).
        const hanging: Rect = { x: s.x - WIDTH / 2, y: top - HEIGHT, w: WIDTH, h: HEIGHT };
        if (room.solids.some((o) => !o.oneWay && overlaps(hanging, o))) continue;
        return solid;
    }
    return null;
}

function startJump(s: State, speed: number): void {
    s.vy = speed;
    s.rising = true;
    s.buffer = 0;
    s.coyote = 0;
    setMode(s, 'air');
}

function steer(s: State, intent: Intent, t: Tuning, grounded: boolean, dt: number): void {
    const gliding = s.mode === 'glide';
    const top = gliding ? t.glideSpeed : t.runSpeed;
    const target = Math.max(-1, Math.min(1, intent.x)) * top;
    let rate: number;
    if (grounded) {
        if (target === 0) rate = t.groundDecel;
        else if (s.vx !== 0 && Math.sign(target) !== Math.sign(s.vx)) rate = t.turnAccel;
        else rate = t.groundAccel;
    } else {
        rate = target === 0 ? t.airDecel : t.airAccel;
        if (s.wallLock > 0) rate *= 1 - s.wallLock / Math.max(1e-6, t.wallJumpLock);
    }
    // Au-delà de la vitesse visée (après un saut au mur, une sortie de plané) on garde son élan en l'air.
    if (!grounded && Math.abs(s.vx) > Math.abs(target) && Math.sign(s.vx) === Math.sign(target)) rate = t.airDecel;
    s.vx = approach(s.vx, target, rate * dt);
    if (intent.x > 0.2 && s.wallLock <= 0) s.facing = 1;
    else if (intent.x < -0.2 && s.wallLock <= 0) s.facing = -1;
}

function hang(s: State, room: Room, intent: Intent, t: Tuning): void {
    s.vx = 0;
    s.vy = 0;
    const side = s.facing;
    // Se hisser : haut, saut, ou pousser vers le rebord après un court temps suspendu (pour qu'on voie l'accroche).
    const toward = intent.x * side > 0.5 && s.modeTime > 0.12;
    if (intent.y > 0.5 || s.buffer > 0 || toward) {
        const ledge = findLedge(s, room, t, side);
        if (ledge) {
            // Monter : on se retrouve debout sur le rebord.
            s.y = ledge.y + ledge.h;
            s.x = side > 0 ? ledge.x + WIDTH / 2 + 0.05 : ledge.x + ledge.w - WIDTH / 2 - 0.05;
            s.buffer = 0;
            setMode(s, 'ground');
            s.events.push('climb');
            return;
        }
        startJump(s, launchSpeed(t.gravity, t.jumpHeight));
        s.events.push('jump');
        s.grabCooldown = 0.2;
        return;
    }
    if (intent.y < -0.5 || intent.x * side < -0.5) {
        // Lâcher : bas, ou s'éloigner du mur.
        s.grabCooldown = 0.3;
        setMode(s, 'air');
    }
}

function tickTimers(s: State, intent: Intent, t: Tuning, dt: number): void {
    s.events.length = 0;
    s.time += dt;
    s.modeTime += dt;
    s.wallLock = Math.max(0, s.wallLock - dt);
    s.grabCooldown = Math.max(0, s.grabCooldown - dt);
    s.attackCooldown = Math.max(0, s.attackCooldown - dt);
    s.attack = Math.max(0, s.attack - dt);
    s.coyote = Math.max(0, s.coyote - dt);
    s.buffer = Math.max(0, s.buffer - dt);
    if (intent.jumpPressed) s.buffer = t.jumpBuffer > 0 ? t.jumpBuffer : dt / 2;
    for (const target of s.targets) {
        target.flash = Math.max(0, target.flash - dt);
        target.down = Math.max(0, target.down - dt);
    }
    // Frappe : déclenchée dans tous les états sauf suspendu.
    if (intent.attackPressed && s.attackCooldown <= 0 && s.mode !== 'hang') {
        s.attack = t.attackTime;
        s.attackCooldown = t.attackCooldown;
        s.events.push('attack');
    }
}

/** Saut : au sol (ou juste après le bord), sinon contre un mur, sinon un nouvel appui ouvre le plané. */
function takeOff(s: State, intent: Intent, t: Tuning, grounded: boolean): void {
    if (s.buffer > 0) {
        if (grounded || s.coyote > 0) {
            startJump(s, launchSpeed(t.gravity, t.jumpHeight));
            s.events.push('jump');
        } else if (s.wall !== 0) {
            startJump(s, launchSpeed(t.gravity, t.wallJumpHeight));
            s.vx = -s.wall * t.wallJumpPush;
            s.facing = s.wall > 0 ? -1 : 1;
            s.wallLock = t.wallJumpLock;
            s.events.push('wallJump');
        } else if (intent.jumpPressed && (s.mode === 'air' || s.mode === 'wall') && !s.rising) {
            // Le saut reste mémorisé : rappuyer juste avant de toucher le sol relance un saut à l'atterrissage.
            setMode(s, 'glide');
            s.events.push('glide');
        }
    }
}

function jumps(s: State, intent: Intent, t: Tuning, grounded: boolean): void {
    takeOff(s, intent, t, grounded);
    // Hauteur variable : relâcher pendant la montée ramène la vitesse à celle du saut minimal.
    if (s.rising && !intent.jumpHeld) {
        s.rising = false;
        s.vy = Math.min(s.vy, launchSpeed(t.gravity, t.minJumpHeight));
    }
    if (s.vy <= 0) s.rising = false;
    if (s.mode === 'glide' && !intent.jumpHeld) setMode(s, 'air');
    // Garder saut appuyé : le plané s'ouvre dès que Brin redescend.
    if (t.glideOnHold >= 0.5 && s.mode === 'air' && intent.jumpHeld && s.vy < 0 && s.modeTime > 0.05) {
        setMode(s, 'glide');
        s.events.push('glide');
    }
}

function fall(s: State, intent: Intent, t: Tuning, dt: number): void {
    if (s.mode === 'ground') return;
    let g = t.gravity;
    if (s.vy < 0) g *= t.fallGravity;
    if (Math.abs(s.vy) < t.apexBand && intent.jumpHeld) g = t.gravity * t.apexGravity;
    s.vy -= g * dt;
    if (s.mode === 'glide' && s.vy < -t.glideFall) s.vy = approach(s.vy, -t.glideFall, g * 3 * dt);
    if (s.mode === 'wall' && s.vy < -t.wallSlide) s.vy = approach(s.vy, -t.wallSlide, g * 2 * dt);
    s.vy = Math.max(s.vy, -t.maxFall);
}

/** En l'air : mur touché, glissade, puis accroche à un rebord à portée de mains en descendant. */
function airborne(s: State, room: Room, intent: Intent, t: Tuning): void {
    if (s.mode === 'ground') {
        s.coyote = s.vy > 0 ? 0 : t.coyoteTime;
        setMode(s, 'air');
    }
    s.wall = wallSide(s, room);
    const pushing = s.wall !== 0 && intent.x * s.wall > 0.2;
    if (s.mode === 'air' && pushing && s.vy <= 0) setMode(s, 'wall');
    else if (s.mode === 'wall' && (!pushing || s.vy > 0)) setMode(s, 'air');
    if (s.mode === 'wall') s.facing = s.wall > 0 ? 1 : -1;
    grab(s, room, intent, t);
}

function grab(s: State, room: Room, intent: Intent, t: Tuning): void {
    if (s.vy > 0 || s.grabCooldown > 0) return;
    const side = s.wall !== 0 ? s.wall : s.facing;
    if (intent.x * side <= 0.2 && s.wall === 0) return;
    const ledge = findLedge(s, room, t, side);
    if (!ledge) return;
    s.facing = side;
    s.y = ledge.y + ledge.h - HEIGHT;
    s.vx = 0;
    s.vy = 0;
    s.rising = false;
    setMode(s, 'hang');
    s.events.push('grab');
}

function strike(s: State, t: Tuning): void {
    if (s.attack <= 0) return;
    const reach = attackBox(s, t);
    for (const target of s.targets) {
        if (target.down > 0 || !overlaps(reach, target)) continue;
        target.down = 1.5;
        target.flash = 0.2;
        s.hits += 1;
        s.events.push('hit');
    }
}

/** Chute hors de la salle : retour au début du coin. */
function respawn(s: State, room: Room): void {
    if (s.y >= room.killY) return;
    const corner = cornerAt(room, s.x);
    s.x = corner.x + 1;
    s.y = corner.spawnY;
    s.vx = 0;
    s.vy = 0;
    setMode(s, 'ground');
    s.events.push('respawn');
}

export function step(s: State, room: Room, intent: Intent, t: Tuning, dt = STEP): State {
    tickTimers(s, intent, t, dt);
    if (s.mode === 'hang') {
        hang(s, room, intent, t);
        if (s.mode === 'hang') {
            s.buffer = 0;
            return s;
        }
    }
    const grounded = s.mode === 'ground';
    steer(s, intent, t, grounded, dt);
    jumps(s, intent, t, grounded);
    fall(s, intent, t, dt);

    const before = s.vy;
    moveX(s, room, s.vx * dt);
    const landed = moveY(s, room, s.vy * dt);
    if (landed || (s.vy <= 0 && standing(s, room))) {
        if (s.mode !== 'ground') {
            s.landSpeed = before;
            s.events.push('land');
        }
        s.vy = 0;
        s.rising = false;
        s.wall = 0;
        setMode(s, 'ground');
    } else {
        airborne(s, room, intent, t);
    }
    strike(s, t);
    respawn(s, room);
    return s;
}
