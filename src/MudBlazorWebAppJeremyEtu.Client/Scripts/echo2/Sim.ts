// Simulation du mouvement d'Echo v2 en 3D : pas fixe de 1/120 s, déterministe, sans rendu (testable sous Node).
// Les verbes et leurs valeurs viennent de Super Mario Odyssey (voir Tuning.ts) ; ce fichier enchaîne les modules :
// sol (Ground.ts), air (Air.ts), mur et rebord (Wall.ts), collisions (Collide.ts).

import { airStep, AIRBORNE, takeOff } from './Air.ts';
import { moveAxis, moveY, support } from './Collide.ts';
import { groundStep, isGrounded, setMode } from './Ground.ts';
import { createCaches, createTrials, placeCaches, playStep } from './Interactive.ts';
import { livesStep } from './Living.ts';
import { createRealm, realmAfter, realmBefore, type Interaction } from './Realm.ts';
import { reliefAxis, reliefVertical } from './Slope.ts';
import type { Room } from './Room.ts';
import { createFoes, worldStep } from './World.ts';
import type { Tuning } from './Tuning.ts';
import { MAX_HEALTH, RADIUS, STEP, type Intent, type State } from './Types.ts';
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
        foes: createFoes(room),
        caches: createCaches(room),
        trials: createTrials(room),
        lives: (room.lives ?? []).map(() => 0),
        checkpoint: -1,
        invulnerable: 0,
        finished: false,
        time: 0,
        realm: createRealm(room),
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

/** Ce que Brin fait aux choses dans ce pas (réutilisé : aucune allocation par pas). */
const interaction: Interaction = { attack: null, pounded: false };

export function step(s: State, room: Room, intent: Intent, t: Tuning, dt = STEP): State {
    tick(s, intent, t, dt);
    // Le monde de cette partie : cosses cassées ou non, plateformes vivantes (qui emportent Brin).
    placeCaches(s, room);
    livesStep(s, room, dt);
    const pounded = s.mode === 'pound';
    // Monde ouvert : plateformes rythmées ; Brin qui parle ou tient un câble n'a ni contrôle ni déplacement propres.
    const held = realmBefore(s, room, intent, t, dt);
    const rest = held ? null : ledgePhase(s, room, intent, t, dt);
    if (rest) {
        controlPhase(s, rest, t, dt);
        movePhase(s, room, rest, t, dt);
    }
    strike(s, t);
    const attack = s.attack > 0 ? attackSphere(s, t) : null;
    playStep(s, room, attack, dt);
    worldStep(s, room, t, dt, attack, pounded);
    interaction.attack = attack;
    interaction.pounded = pounded;
    realmAfter(s, room, t, interaction, dt);
    return s;
}

/** Déplacement horizontal (boîtes, puis murs du relief), sur un axe. */
function slideAxis(s: State, room: Room, axis: 'x' | 'z', delta: number): void {
    moveAxis(s, room, axis, delta);
    reliefAxis(s, room, axis, delta);
}

function movePhase(s: State, room: Room, intent: Intent, t: Tuning, dt: number): void {
    const before = s.vy;
    const wasGrounded = isGrounded(s.mode);
    // Descente d'une pente : Brin colle au sol jusqu'à 45° (autant de chute que de chemin parcouru).
    const reach = Math.hypot(s.vx, s.vz) * dt + 0.05;
    slideAxis(s, room, 'x', s.vx * dt);
    slideAxis(s, room, 'z', s.vz * dt);
    let landed = moveY(s, room, s.vy * dt);
    let floor = !landed && s.vy <= 0 ? support(s, room) : null;
    const snap = wasGrounded && !landed && floor === null && s.vy <= 0 ? reach : 0;
    const relief = reliefVertical(s, room, snap, dt);
    if (relief === 'land') {
        landed = true;
        floor = null; // le relief, plus haut que la boîte, porte Brin
    } else if (relief === 'floor') floor = s.y;
    else if (relief === 'lift') floor = null;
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
