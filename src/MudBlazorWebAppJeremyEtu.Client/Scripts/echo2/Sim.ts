// Simulation du mouvement d'Echo v2 en 3D : pas fixe de 1/120 s, déterministe, sans rendu (testable sous Node).
// Brin est une boîte de 0,7 × 1,4 × 0,7 case posée par le milieu de ses pieds (x, y, z) ; le monde est fait de
// boîtes alignées sur les axes. L'intention arrive déjà exprimée dans le repère du monde (le jeu la tourne selon
// la caméra) : (moveX, moveZ) de longueur 0 à 1.

import { cornerAt, type Box, type Room, type Solid } from './Room.ts';
import { launchSpeed, type Tuning } from './Tuning.ts';

export const STEP = 1 / 120;
export const RADIUS = 0.35;
export const HEIGHT = 1.4;
const SKIN = 0.001;
const PROBE = 0.05;
const DEG = Math.PI / 180;

export interface Intent {
    moveX: number;
    moveZ: number;
    jumpPressed: boolean;
    jumpHeld: boolean;
    attackPressed: boolean;
}

export const IDLE: Intent = { moveX: 0, moveZ: 0, jumpPressed: false, jumpHeld: false, attackPressed: false };

export type Mode = 'ground' | 'air' | 'glide' | 'wall' | 'hang';
export type SimEvent = 'jump' | 'wallJump' | 'land' | 'glide' | 'grab' | 'climb' | 'attack' | 'hit' | 'respawn' | 'skid';

export interface TargetState {
    x: number;
    y: number;
    z: number;
    radius: number;
    height: number;
    down: number;
    flash: number;
}

/** Une face de boîte touchée : la normale pointe vers Brin (axe x ou z). */
export interface Contact {
    nx: number;
    nz: number;
    solid: Solid;
}

export interface State {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    /** Direction du regard (radians) : 0 regarde vers +z, π/2 vers +x. */
    yaw: number;
    mode: Mode;
    wall: Contact | null;
    coyote: number;
    buffer: number;
    rising: boolean;
    wallLock: number;
    grabCooldown: number;
    attack: number;
    attackCooldown: number;
    modeTime: number;
    landSpeed: number;
    /** Dérapage en cours (demi-tour brusque au sol). */
    skid: number;
    /** Temps restant de montée à vitesse constante tant que le saut est gardé (modèle d'Odyssey). */
    holdLeft: number;
    targets: TargetState[];
    hits: number;
    time: number;
    events: SimEvent[];
}

export function createState(room: Room): State {
    return {
        x: room.spawn.x,
        y: room.spawn.y,
        z: room.spawn.z,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw: Math.PI / 2,
        mode: 'ground',
        wall: null,
        coyote: 0,
        buffer: 0,
        rising: false,
        wallLock: 0,
        grabCooldown: 0,
        attack: 0,
        attackCooldown: 0,
        modeTime: 0,
        landSpeed: 0,
        skid: 0,
        holdLeft: 0,
        targets: room.targets.map((t) => ({ ...t, down: 0, flash: 0 })),
        hits: 0,
        time: 0,
        events: [],
    };
}

export function body(p: { x: number; y: number; z: number }): Box {
    return { x: p.x - RADIUS, y: p.y, z: p.z - RADIUS, w: RADIUS * 2, h: HEIGHT, d: RADIUS * 2 };
}

export function overlaps(a: Box, b: Box): boolean {
    return (
        a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y && a.z < b.z + b.d && a.z + a.d > b.z
    );
}

/** Centre et rayon de la zone touchée par le coup, devant Brin. */
export function attackSphere(s: State, t: Tuning): { x: number; y: number; z: number; r: number } {
    const reach = RADIUS + t.attackReach * 0.5;
    return { x: s.x + Math.sin(s.yaw) * reach, y: s.y + 0.75, z: s.z + Math.cos(s.yaw) * reach, r: t.attackReach * 0.6 };
}

/** Hauteur du sol sous (x, z), au plus haut à `fromY` : pour l'ombre portée. -Infinity s'il n'y a rien. */
export function groundBelow(room: Room, x: number, z: number, fromY: number): number {
    let best = -Infinity;
    for (const s of room.solids) {
        if (x < s.x || x > s.x + s.w || z < s.z || z > s.z + s.d) continue;
        const top = s.y + s.h;
        if (top <= fromY + 0.01 && top > best) best = top;
    }
    return best;
}

function approach(value: number, target: number, delta: number): number {
    return value < target ? Math.min(target, value + delta) : Math.max(target, value - delta);
}

function angleTo(from: number, to: number, maxStep: number): number {
    let d = (to - from) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return from + Math.max(-maxStep, Math.min(maxStep, d));
}

function setMode(s: State, mode: Mode): void {
    if (s.mode !== mode) {
        s.mode = mode;
        s.modeTime = 0;
    }
}

// Collisions
function moveAxis(s: State, room: Room, axis: 'x' | 'z', delta: number): void {
    if (delta === 0) return;
    s[axis] += delta;
    for (const solid of room.solids) {
        if (!overlaps(body(s), solid)) continue;
        const min = axis === 'x' ? solid.x : solid.z;
        const size = axis === 'x' ? solid.w : solid.d;
        s[axis] = delta > 0 ? min - RADIUS - SKIN : min + size + RADIUS + SKIN;
        if (axis === 'x') s.vx = 0;
        else s.vz = 0;
    }
}

/** Renvoie vrai si Brin s'est posé. */
function moveY(s: State, room: Room, delta: number): boolean {
    if (delta === 0) return false;
    s.y += delta;
    let landed = false;
    for (const solid of room.solids) {
        if (!overlaps(body(s), solid)) continue;
        if (delta < 0) {
            s.y = solid.y + solid.h;
            landed = true;
        } else {
            s.y = solid.y - HEIGHT - SKIN;
            s.rising = false;
        }
        s.vy = 0;
    }
    return landed;
}

/** Le dessus du sol qui porte Brin (à moins de PROBE sous ses pieds), ou null. */
function support(s: State, room: Room): number | null {
    const feet: Box = { x: s.x - RADIUS, y: s.y - PROBE, z: s.z - RADIUS, w: RADIUS * 2, h: PROBE, d: RADIUS * 2 };
    let top: number | null = null;
    for (const solid of room.solids) {
        if (overlaps(feet, solid)) top = Math.max(top ?? -Infinity, solid.y + solid.h);
    }
    return top;
}

const SIDES: readonly [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
];

/** Faces touchées sur les côtés (bande du milieu du corps), la plus en face de `prefer` d'abord. */
function contacts(s: State, room: Room, preferX: number, preferZ: number): Contact[] {
    const found: Contact[] = [];
    for (const [dx, dz] of SIDES) {
        const probe: Box = {
            x: dx > 0 ? s.x + RADIUS : dx < 0 ? s.x - RADIUS - PROBE : s.x - RADIUS + 0.05,
            y: s.y + 0.25,
            z: dz > 0 ? s.z + RADIUS : dz < 0 ? s.z - RADIUS - PROBE : s.z - RADIUS + 0.05,
            w: dx !== 0 ? PROBE : RADIUS * 2 - 0.1,
            h: HEIGHT - 0.5,
            d: dz !== 0 ? PROBE : RADIUS * 2 - 0.1,
        };
        const solid = room.solids.find((w) => overlaps(probe, w));
        if (solid) found.push({ nx: -dx, nz: -dz, solid });
    }
    return found.sort((a, b) => a.nx * preferX + a.nz * preferZ - (b.nx * preferX + b.nz * preferZ));
}

/** Un rebord accrochable sur la face `c` : sommet à portée des mains, place au-dessus, corps libre une fois suspendu. */
function ledgeOf(s: State, room: Room, t: Tuning, c: Contact): boolean {
    const top = c.solid.y + c.solid.h;
    const hands = s.y + HEIGHT;
    if (top > hands + t.ledgeReach * 0.5 || top < hands - t.ledgeReach) return false;
    const above = { x: s.x - c.nx * (RADIUS * 2 + 0.05), z: s.z - c.nz * (RADIUS * 2 + 0.05), y: top + 0.01 };
    if (room.solids.some((o) => overlaps(body(above), o))) return false;
    const hanging = { x: s.x, y: top - HEIGHT, z: s.z };
    return !room.solids.some((o) => overlaps(body(hanging), o));
}

// Étapes du pas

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
    s.skid = Math.max(0, s.skid - dt);
    if (intent.jumpPressed) s.buffer = t.jumpBuffer > 0 ? t.jumpBuffer : dt / 2;
    for (const target of s.targets) {
        target.flash = Math.max(0, target.flash - dt);
        target.down = Math.max(0, target.down - dt);
    }
    if (intent.attackPressed && s.attackCooldown <= 0 && s.mode !== 'hang') {
        s.attack = t.attackTime;
        s.attackCooldown = t.attackCooldown;
        s.events.push('attack');
    }
}

function groundRate(s: State, t: Tuning, mx: number, mz: number, amount: number): number {
    if (amount < 0.05) return t.groundDecel;
    const speed = Math.hypot(s.vx, s.vz);
    const against = speed > 1 && amount > 0.3 && (s.vx * mx + s.vz * mz) / (speed * amount) < -0.5;
    if (!against) return t.groundAccel;
    if (s.skid <= 0 && speed > t.runSpeed * 0.6) {
        s.skid = 0.18;
        s.events.push('skid');
    }
    return t.turnAccel;
}

function airRate(s: State, t: Tuning, tx: number, tz: number, amount: number, top: number): number {
    let rate = amount < 0.05 ? t.airDecel : t.airAccel;
    if (s.wallLock > 0) rate *= 1 - s.wallLock / Math.max(1e-6, t.wallJumpLock);
    // Au-delà de la vitesse visée (après un saut au mur), on garde l'élan.
    if (Math.hypot(s.vx, s.vz) > top && tx * s.vx + tz * s.vz > 0) rate = Math.min(rate, t.airDecel);
    return rate;
}

/** Course : la vitesse horizontale tend vers l'intention ; dérapage au demi-tour, élan conservé en l'air. */
function steer(s: State, intent: Intent, t: Tuning, grounded: boolean, dt: number): void {
    let mx = intent.moveX;
    let mz = intent.moveZ;
    const amount = Math.hypot(mx, mz);
    if (amount > 1) {
        mx /= amount;
        mz /= amount;
    }
    const top = s.mode === 'glide' ? t.glideSpeed : t.runSpeed;
    const tx = mx * top;
    const tz = mz * top;
    const rate = grounded ? groundRate(s, t, mx, mz, Math.min(1, amount)) : airRate(s, t, tx, tz, amount, top);
    // Rapprocher le vecteur vitesse du vecteur visé (et non chaque axe séparément : les diagonales restent justes).
    const ex = tx - s.vx;
    const ez = tz - s.vz;
    const gap = Math.hypot(ex, ez);
    const stepLen = Math.min(gap, rate * dt);
    if (gap > 0) {
        s.vx += (ex / gap) * stepLen;
        s.vz += (ez / gap) * stepLen;
    }
    // Le regard tourne vers la direction voulue, vite au sol, plus lentement en l'air ; pendant un dérapage il attend.
    if (amount > 0.1 && s.wallLock <= 0 && s.skid <= 0) {
        const turn = (grounded ? t.turnRate : t.airTurnRate) * DEG * dt;
        s.yaw = angleTo(s.yaw, Math.atan2(mx, mz), turn);
    }
}

function startJump(s: State, speed: number, hold = 0): void {
    s.vy = speed;
    s.rising = hold > 0;
    s.holdLeft = hold;
    s.buffer = 0;
    s.coyote = 0;
    setMode(s, 'air');
}

/**
 * Saut au sol, modèle d'Odyssey : une impulsion qui donne le saut minimal, puis, tant que le bouton est gardé,
 * une montée à vitesse constante jusqu'à atteindre le saut maximal. En pleine course, les deux hauteurs augmentent.
 */
export function groundJump(s: State, t: Tuning): { speed: number; hold: number } {
    const speed = Math.hypot(s.vx, s.vz);
    const low = t.runSpeed * (3 / 14); // Odyssey : de 3 à 14 u/image
    const f = Math.max(0, Math.min(1, (speed - low) / Math.max(1e-6, t.runSpeed - low)));
    const scale = 1 + f * (t.runJumpScale - 1);
    const min = t.minJumpHeight * scale;
    const max = Math.max(min, t.jumpHeight * scale);
    const v = launchSpeed(t.gravity, min);
    return { speed: v, hold: (max - min) / Math.max(1e-6, v) };
}

function takeOff(s: State, intent: Intent, t: Tuning, grounded: boolean): void {
    if (s.buffer <= 0) return;
    if (grounded || s.coyote > 0) {
        const jump = groundJump(s, t);
        startJump(s, jump.speed, jump.hold);
        s.events.push('jump');
    } else if (s.wall) {
        const { nx, nz } = s.wall;
        startJump(s, launchSpeed(t.gravity, t.wallJumpHeight));
        s.vx = nx * t.wallJumpPush;
        s.vz = nz * t.wallJumpPush;
        s.yaw = Math.atan2(nx, nz);
        s.wallLock = t.wallJumpLock;
        s.wall = null;
        s.events.push('wallJump');
    } else if (intent.jumpPressed && (s.mode === 'air' || s.mode === 'wall') && !s.rising) {
        // Rappuyer en l'air ouvre aussi le plané ; le saut reste mémorisé pour l'atterrissage.
        setMode(s, 'glide');
        s.events.push('glide');
    }
}

function jumps(s: State, intent: Intent, t: Tuning, grounded: boolean): void {
    takeOff(s, intent, t, grounded);
    // Hauteur variable : la montée à vitesse constante dure tant que le saut est gardé (et au plus `hold`).
    if (s.rising && (!intent.jumpHeld || s.holdLeft <= 0)) s.rising = false;
    if (s.vy <= 0) s.rising = false;
    if (s.mode === 'glide' && !intent.jumpHeld) setMode(s, 'air');
    if (t.glideOnHold >= 0.5 && s.mode === 'air' && intent.jumpHeld && s.vy < 0 && s.modeTime > 0.05) {
        setMode(s, 'glide');
        s.events.push('glide');
    }
}

function fall(s: State, t: Tuning, dt: number): void {
    if (s.mode === 'ground') return;
    if (s.rising) {
        s.holdLeft -= dt; // montée à vitesse constante : pas de gravité
        return;
    }
    const g = s.vy < 0 ? t.gravity * t.fallGravity : t.gravity;
    s.vy -= g * dt;
    if (s.mode === 'glide' && s.vy < -t.glideFall) s.vy = approach(s.vy, -t.glideFall, g * 3 * dt);
    if (s.mode === 'wall' && s.vy < -t.wallSlide) s.vy = approach(s.vy, -t.wallSlide, g * 2 * dt);
    s.vy = Math.max(s.vy, -t.maxFall);
}

/** En l'air : mur touché (glissade si on pousse contre lui en descendant), puis accroche à un rebord. */
function airborne(s: State, room: Room, intent: Intent, t: Tuning): void {
    if (s.mode === 'ground') {
        s.coyote = s.vy > 0 ? 0 : t.coyoteTime;
        setMode(s, 'air');
    }
    const found = contacts(s, room, intent.moveX, intent.moveZ);
    wallSlide(s, found[0] ?? null, intent);
    if (s.vy > 0 || s.grabCooldown > 0) return;
    const into = (c: Contact) => -(c.nx * intent.moveX + c.nz * intent.moveZ);
    for (const c of found) {
        const facing = -(c.nx * Math.sin(s.yaw) + c.nz * Math.cos(s.yaw));
        if ((into(c) > 0.2 || facing > 0.7) && ledgeOf(s, room, t, c)) {
            grab(s, c);
            return;
        }
    }
}

function wallSlide(s: State, wall: Contact | null, intent: Intent): void {
    s.wall = wall;
    const pushing = wall !== null && -(wall.nx * intent.moveX + wall.nz * intent.moveZ) > 0.3;
    if ((s.mode === 'air' || s.mode === 'glide') && pushing && s.vy <= 0) setMode(s, 'wall');
    else if (s.mode === 'wall' && (!pushing || s.vy > 0)) setMode(s, 'air');
    if (s.mode === 'wall' && wall) s.yaw = Math.atan2(-wall.nx, -wall.nz);
}

function grab(s: State, c: Contact): void {
    s.wall = c;
    s.yaw = Math.atan2(-c.nx, -c.nz);
    s.y = c.solid.y + c.solid.h - HEIGHT;
    s.vx = 0;
    s.vy = 0;
    s.vz = 0;
    s.rising = false;
    setMode(s, 'hang');
    s.events.push('grab');
}

/** Suspendu : pousser vers le rebord (après un court temps) ou sauter pour se hisser ; s'éloigner pour lâcher. */
function hang(s: State, intent: Intent): void {
    s.vx = 0;
    s.vy = 0;
    s.vz = 0;
    const c = s.wall;
    if (!c) {
        setMode(s, 'air');
        return;
    }
    const into = -(c.nx * intent.moveX + c.nz * intent.moveZ);
    if (s.buffer > 0 || (into > 0.5 && s.modeTime > 0.12)) {
        s.y = c.solid.y + c.solid.h;
        s.x -= c.nx * (RADIUS * 2 + 0.05);
        s.z -= c.nz * (RADIUS * 2 + 0.05);
        s.buffer = 0;
        s.wall = null;
        setMode(s, 'ground');
        s.events.push('climb');
        return;
    }
    if (into < -0.5) {
        s.grabCooldown = 0.3;
        s.wall = null;
        setMode(s, 'air');
    }
}

function strike(s: State, t: Tuning): void {
    if (s.attack <= 0) return;
    const hit = attackSphere(s, t);
    for (const target of s.targets) {
        if (target.down > 0) continue;
        const dx = hit.x - target.x;
        const dz = hit.z - target.z;
        const dy = Math.max(target.y - hit.y, 0, hit.y - (target.y + target.height));
        if (Math.hypot(dx, dz) > hit.r + target.radius || dy > hit.r) continue;
        target.down = 1.5;
        target.flash = 0.2;
        s.hits += 1;
        s.events.push('hit');
    }
}

function respawn(s: State, room: Room): void {
    if (s.y >= room.killY) return;
    const c = cornerAt(room, s.x);
    Object.assign(s, { x: c.x, y: c.y, z: c.z, vx: 0, vy: 0, vz: 0, yaw: Math.PI / 2, wall: null });
    setMode(s, 'ground');
    s.events.push('respawn');
}

export function step(s: State, room: Room, intent: Intent, t: Tuning, dt = STEP): State {
    tickTimers(s, intent, t, dt);
    if (s.mode === 'hang') {
        hang(s, intent);
        if (s.mode === 'hang') {
            s.buffer = 0;
            return s;
        }
    }
    const grounded = s.mode === 'ground';
    steer(s, intent, t, grounded, dt);
    jumps(s, intent, t, grounded);
    fall(s, t, dt);

    const before = s.vy;
    moveAxis(s, room, 'x', s.vx * dt);
    moveAxis(s, room, 'z', s.vz * dt);
    const landed = moveY(s, room, s.vy * dt);
    const floor = !landed && s.vy <= 0 ? support(s, room) : null;
    if (landed || floor !== null) {
        if (floor !== null) s.y = floor; // posé à plat, jamais en lévitation au-dessus du sol
        if (s.mode !== 'ground') {
            s.landSpeed = before;
            s.events.push('land');
        }
        s.vy = 0;
        s.rising = false;
        s.wall = null;
        setMode(s, 'ground');
    } else {
        airborne(s, room, intent, t);
    }
    strike(s, t);
    respawn(s, room);
    return s;
}
