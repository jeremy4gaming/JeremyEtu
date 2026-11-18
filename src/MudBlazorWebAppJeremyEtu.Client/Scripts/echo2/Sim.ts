// Simulation du mouvement d'Echo v2 en 3D : pas fixe de 1/120 s, déterministe, sans rendu (testable sous Node).
// Les verbes et leurs valeurs viennent de Super Mario Odyssey (voir Tuning.ts) ; ce fichier enchaîne les modules :
// sol (Ground.ts), air (Air.ts), mur et rebord (Wall.ts), collisions (Collide.ts).

import { airStep, AIRBORNE, takeOff } from './Air.ts';
import { moveAxis, moveY, support } from './Collide.ts';
import { groundStep, isGrounded, setMode } from './Ground.ts';
import { cornerAt, type Room } from './Room.ts';
import type { Tuning } from './Tuning.ts';
import { HEIGHT, MAX_HEALTH, RADIUS, STEP, type Intent, type State } from './Types.ts';
import { ledgeStep, wallContact, wallJump } from './Wall.ts';

export { body, groundBelow, overlaps } from './Collide.ts';
export { HEIGHT, IDLE, RADIUS, STEP } from './Types.ts';
export type { Contact, Intent, JumpKind, Mode, SimEvent, State, TargetState } from './Types.ts';

export function createState(room: Room): State {
    return {
        x: room.spawn.x,
        y: room.spawn.y,
        z: room.spawn.z,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw: Math.PI / 2,
        spin: 0,
        mode: 'ground',
        jump: 'none',
        gravity: 0,
        airCap: 0,
        wall: null,
        coyote: 0,
        buffer: 0,
        rising: false,
        holdLeft: 0,
        afterTurn: 0,
        wallLock: 0,
        grabCooldown: 0,
        attack: 0,
        attackCooldown: 0,
        modeTime: 0,
        landSpeed: 0,
        targets: room.targets.map((t) => ({ ...t, plate: t.plate ?? false, down: 0, flash: 0 })),
        hits: 0,
        health: MAX_HEALTH,
        shards: 0,
        memories: 0,
        taken: (room.pickups ?? []).map(() => false),
        time: 0,
        events: [],
    };
}

/** Centre et rayon de la zone touchée par le coup, devant Brin. */
export function attackSphere(s: State, t: Tuning): { x: number; y: number; z: number; r: number } {
    const reach = RADIUS + t.attackReach * 0.5;
    return {
        x: s.x + Math.sin(s.yaw) * reach,
        y: s.y + 0.75,
        z: s.z + Math.cos(s.yaw) * reach,
        r: t.attackReach * 0.6,
    };
}

function tick(s: State, intent: Intent, t: Tuning, dt: number): void {
    s.events.length = 0;
    s.time += dt;
    s.modeTime += dt;
    for (const key of [
        'wallLock',
        'grabCooldown',
        'attackCooldown',
        'attack',
        'coyote',
        'buffer',
        'afterTurn',
    ] as const) {
        s[key] = Math.max(0, s[key] - dt);
    }
    if (intent.jumpPressed) s.buffer = t.jumpBuffer > 0 ? t.jumpBuffer : dt / 2;
    for (const target of s.targets) {
        target.flash = Math.max(0, target.flash - dt);
        target.down = Math.max(0, target.down - dt);
    }
    // Frappe : partout sauf suspendu, en attaque plongeante, ou quand « accroupi + frappe » lance un plongeon.
    const diving = !isGrounded(s.mode) && (intent.crouchHeld || s.mode === 'pound');
    const busy = s.mode === 'hang' || s.mode === 'climb' || s.mode === 'dive' || s.mode === 'slide' || diving;
    if (intent.attackPressed && s.attackCooldown <= 0 && !busy) {
        s.attack = t.attackTime;
        s.attackCooldown = t.attackCooldown;
        s.events.push('attack');
    }
}

function land(s: State, before: number): void {
    s.landSpeed = before;
    s.vy = 0;
    s.rising = false;
    s.wall = null;
    s.jump = 'none';
    s.events.push('land');
    if (s.mode === 'pound') {
        setMode(s, 'poundLand');
        s.events.push('poundLand');
        poundHits(s);
    } else if (s.mode === 'dive') setMode(s, 'slide');
    else setMode(s, 'ground');
}

/** L'attaque plongeante enfonce les plaques et renverse les mannequins tout autour du point d'impact. */
function poundHits(s: State): void {
    for (const target of s.targets) {
        if (target.down > 0) continue;
        const near = Math.hypot(target.x - s.x, target.z - s.z) < target.radius + RADIUS + 0.6;
        const level = Math.abs(target.y - s.y) < 0.5;
        if (!near || !level) continue;
        target.down = target.plate ? 3 : 1.5;
        target.flash = 0.25;
        s.hits += 1;
        s.events.push('hit');
    }
}

function strike(s: State, t: Tuning): void {
    if (s.attack <= 0) return;
    const hit = attackSphere(s, t);
    for (const target of s.targets) {
        if (target.down > 0 || target.plate) continue;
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

/** Ramasse les éclats et souvenirs que Brin touche (distance au milieu de son corps). */
function collect(s: State, room: Room): void {
    const pickups = room.pickups ?? [];
    for (let i = 0; i < pickups.length; i += 1) {
        const p = pickups[i]!;
        if (s.taken[i]) continue;
        const reach = p.kind === 'memory' ? 0.95 : 0.75;
        if (Math.hypot(p.x - s.x, p.y - (s.y + HEIGHT / 2), p.z - s.z) > reach) continue;
        s.taken[i] = true;
        if (p.kind === 'memory') s.memories += 1;
        else s.shards += 1;
        s.events.push(p.kind);
    }
}

/** Chute dans le vide : une feuille de vie en moins ; à zéro, Brin se relève au début du coin, vie pleine. */
function respawn(s: State, room: Room): void {
    if (s.y >= room.killY) return;
    s.health -= 1;
    s.events.push('hurt');
    if (s.health <= 0) {
        s.health = MAX_HEALTH;
        s.events.push('revive');
    }
    const c = cornerAt(room, s.x);
    Object.assign(s, {
        x: c.x,
        y: c.y,
        z: c.z,
        vx: 0,
        vy: 0,
        vz: 0,
        yaw: Math.PI / 2,
        wall: null,
        jump: 'none',
    });
    setMode(s, 'ground');
    s.events.push('respawn');
}

/** Suspendu ou en train de monter : renvoie l'intention restante, ou null si Brin y est encore. */
function ledgePhase(s: State, room: Room, intent: Intent, t: Tuning, dt: number): Intent | null {
    if (s.mode !== 'hang' && s.mode !== 'climb') return intent;
    if (ledgeStep(s, room, intent, t, dt)) {
        s.buffer = 0;
        return null;
    }
    // Les appuis qui ont servi au rebord (lâcher, sauter) ne déclenchent rien d'autre dans ce pas.
    return { ...intent, jumpPressed: false, crouchPressed: false, attackPressed: false };
}

function controlPhase(s: State, intent: Intent, t: Tuning, dt: number): void {
    if (isGrounded(s.mode)) groundStep(s, intent, t, dt);
    const fromGround = isGrounded(s.mode) || (s.coyote > 0 && s.mode === 'air' && !s.rising && s.vy <= 0);
    if (!(fromGround && takeOff(s, t)) && AIRBORNE.includes(s.mode)) wallJump(s, t);
    if (AIRBORNE.includes(s.mode)) airStep(s, intent, t, dt);
}

export function step(s: State, room: Room, intent: Intent, t: Tuning, dt = STEP): State {
    tick(s, intent, t, dt);
    const rest = ledgePhase(s, room, intent, t, dt);
    if (rest) {
        controlPhase(s, rest, t, dt);
        movePhase(s, room, rest, t, dt);
    }
    strike(s, t);
    collect(s, room);
    respawn(s, room);
    return s;
}

function movePhase(s: State, room: Room, intent: Intent, t: Tuning, dt: number): void {
    const before = s.vy;
    moveAxis(s, room, 'x', s.vx * dt);
    moveAxis(s, room, 'z', s.vz * dt);
    const landed = moveY(s, room, s.vy * dt);
    const floor = !landed && s.vy <= 0 ? support(s, room) : null;
    if (landed || floor !== null) {
        if (floor !== null) s.y = floor; // posé à plat, jamais en lévitation
        if (!isGrounded(s.mode)) land(s, before);
        else s.vy = 0;
    } else {
        if (isGrounded(s.mode)) {
            // Parti du bord sans sauter : quelques images pour sauter quand même.
            s.coyote = t.coyoteTime;
            s.jump = 'none';
            setMode(s, 'air');
            s.gravity = t.gravity;
        }
        wallContact(s, room, intent, t);
    }
}
