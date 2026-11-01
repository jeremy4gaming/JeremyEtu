import { hubLevel, courseLevel, platformTop, appendInfinite } from './Levels.ts';
import { FOES, makeFoe, foeBox, resetBoss, thinkFoe } from './Foes.ts';
import type { Foe as BaseFoe, FoeKind, FoeSpec } from './Foes.ts';

export interface Platform {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    kind: string;
    oneWay?: boolean;
    runnable?: boolean;
    slick?: boolean;
    face?: number;
    motion?: { amplitude: number; period: number; phase: number } | null;
    crumble?: { delay: number; regrow?: number | undefined };
    broken?: boolean;
    armed?: boolean;
    timer?: number | undefined;
    regrow?: number | undefined;
}

export interface Pickup {
    id: string;
    x: number;
    y: number;
    kind: string;
    letter?: string;
    collected?: boolean;
}

export interface Hazard {
    id?: string;
    x: number;
    y: number;
    w: number;
    h: number;
    jet?: { on: number; off: number; phase?: number };
    // Un piège armé par un interrupteur : il ne blesse qu'une fois l'interrupteur allumé.
    when?: string;
}

export interface Spring {
    id: string;
    x: number;
    y: number;
    w: number;
    power: number;
    angle?: number;
    at?: number;
}

export interface Updraft {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    lift: number;
    cap?: number;
}

export interface Gate {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    foes: string[];
    switch?: string;
    open?: boolean;
}
export interface Switch {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
    on?: boolean;
}

export interface ChaseZone {
    id: string;
    from: number;
    to: number;
    speed: number;
    lead: number;
}
export interface Portal {
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
}
export interface LevelEvent {
    x: number;
    text: string;
    hint: string;
}
export interface Checkpoint {
    x: number;
    y: number;
    time?: number;
}
export type FoeSeed = FoeSpec;
export interface Level {
    id: string;
    title: string;
    theme: string;
    kind: string;
    length: number;
    spawn: { x: number; y: number };
    platforms: Platform[];
    enemies: FoeSeed[];
    hazards: Hazard[];
    pickups: Pickup[];
    checkpoints: Checkpoint[];
    events: LevelEvent[];
    springs?: Spring[];
    updrafts?: Updraft[];
    gates?: Gate[];
    switches?: Switch[];
    chases?: ChaseZone[];
    portals: Portal[];
    autoRun?: { speed: number; bpm: number };
    bpm?: number;
    gateX?: number;
    revision: number;
    seed?: number;
    firstChunk?: number;
    lastChunk?: number;
}

export type Foe = BaseFoe & { launch?: { dir: number; power: number } };
export interface Shot {
    id: number;
    alive: boolean;
    kind: string;
    x: number;
    y: number;
    vx: number;
    vy: number;
    w: number;
    h: number;
    life: number;
    solid?: boolean;
}

export interface SimEvent {
    type: string;
    x?: number;
    y?: number;
    radius?: number;
    direction?: number;
    count?: number;
    charge?: number;
    hp?: number;
    max?: number;
    error?: number;
    heavy?: boolean;
    perfect?: boolean;
    id?: string;
    kind?: string;
    source?: string;
    reason?: string;
    letter?: string;
    text?: string;
    hint?: string;
}

export interface PlayerState {
    x: number;
    y: number;
    vx: number;
    vy: number;
    facing: number;
    grounded: boolean;
    wall: number;
    wallRunnable: boolean;
    wallRun: boolean;
    wallDir: number;
    wallRunTime: number;
    coyote: number;
    jumpBuffer: number;
    jumpArmed: boolean;
    jumpCut: boolean;
    jumpHeld: boolean;
    momentum: number;
    gliding: boolean;
    pounding: boolean;
    attack: number;
    attackKind: 'light' | 'heavy';
    attackId: number;
    attackBuffer: number;
    charging: boolean;
    charge: number;
    invulnerable: number;
    hurt: number;
    health: number;
    landing: number;
}

export interface SimState {
    level: Level;
    time: number;
    tick: number;
    hitstop: number;
    player: PlayerState;
    checkpoint: Checkpoint;
    score: number;
    shards: number;
    memories: number;
    letters: string[];
    combo: number;
    comboTime: number;
    bestCombo: number;
    deaths: number;
    finished: boolean;
    entering: string | null;
    nearPortal: string | null;
    chapter: number;
    events: SimEvent[];
    previous: { x: number; y: number };
    chase: { id: string; x: number; speed: number; from: number; to: number } | null;
    foes: Foe[];
    shots: Shot[];
    shotId: number;
    boss: Foe | null;
    timing: { total: number; perfect: number };
    lastHubX: number;
    endReason: string | null;
}

export interface Intent {
    x?: number;
    run?: boolean;
    jumpPressed?: boolean;
    jumpHeld?: boolean;
    attackPressed?: boolean;
    attackHeld?: boolean;
    downPressed?: boolean;
}

export type { FoeKind };
export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}
export const FIXED_STEP = 1 / 120;
export const PLAYER = Object.freeze({
    width: 0.76,
    height: 1.8,
    walk: 6.8,
    run: 10.6,
    jump: 13,
    gravity: 30,
    coyote: 0.12,
    buffer: 0.14,
    rampTime: 0.4,
    airAccel: 40,
    apexHang: 0.85,
    apexBand: 2.2,
});
// Move data is separate from the step so it can be tuned (and tested) in one place.
// None of these values are claimed to be a published constant of another game.
export const MOVES = Object.freeze({
    light: Object.freeze({
        total: 0.34,
        from: 0.055,
        to: 0.2,
        reach: 1.45,
        base: 0.22,
        height: 1.25,
        points: 200,
        stop: 0.055,
    }),
    heavy: Object.freeze({
        total: 0.52,
        from: 0.04,
        to: 0.3,
        reach: 2.9,
        base: 0.1,
        height: 1.7,
        points: 320,
        stop: 0.12,
    }),
    chargeMin: 0.38,
    chargeFull: 0.75,
    attackBuffer: 0.12,
    wallRun: Object.freeze({ speed: 9.4, max: 1.25, vault: 4.2 }),
    shock: Object.freeze({ radius: 3.8, height: 0.9, stop: 0.09 }),
    // How close to a beat an action must land to count as "on the beat" in a musical level.
    beatWindow: 0.07,
});
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const approach = (value: number, target: number, amount: number) =>
    value < target ? Math.min(target, value + amount) : Math.max(target, value - amount);
const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const specOf = (kind: string): Readonly<FoeKind> => FOES[kind] ?? FOES.ronceur;
const box = (player: { x: number; y: number }): Rect => ({
    x: player.x - PLAYER.width / 2,
    y: player.y,
    w: PLAYER.width,
    h: PLAYER.height,
});

export function createSimulation(level: Level = hubLevel()): SimState {
    return {
        level,
        time: 0,
        tick: 0,
        hitstop: 0,
        player: {
            x: level.spawn.x,
            y: level.spawn.y,
            vx: 0,
            vy: 0,
            facing: 1,
            grounded: true,
            wall: 0,
            wallRunnable: false,
            wallRun: false,
            wallDir: 0,
            wallRunTime: 0,
            coyote: PLAYER.coyote,
            jumpBuffer: 0,
            jumpArmed: false,
            jumpCut: false,
            jumpHeld: false,
            momentum: 0,
            gliding: false,
            pounding: false,
            attack: -1,
            attackKind: 'light',
            attackId: 0,
            attackBuffer: 0,
            charging: false,
            charge: 0,
            invulnerable: 0,
            hurt: 0,
            health: 3,
            landing: 0,
        },
        checkpoint: { ...(level.checkpoints.filter((item) => item.x <= level.spawn.x + 1.5).at(-1) ?? level.spawn) },
        score: 0,
        shards: 0,
        memories: 0,
        letters: [],
        combo: 0,
        comboTime: 0,
        bestCombo: 0,
        deaths: 0,
        finished: false,
        entering: null,
        nearPortal: null,
        chapter: -1,
        events: [],
        previous: { x: level.spawn.x, y: level.spawn.y },
        chase: null,
        foes: level.enemies.map(makeFoe),
        shots: [],
        shotId: 0,
        boss: null,
        timing: { total: 0, perfect: 0 },
        lastHubX: 3,
        endReason: null,
    };
}

// Development helper behind ?debug&x=…: stand on the surface at x, with the last checkpoint behind it.
export function placePlayer(state: SimState, x: number) {
    const player = state.player;
    const support = state.level.platforms
        .filter((item) => !item.oneWay && x >= item.x && x <= item.x + item.w)
        .map((item) => platformTop(item, 0));
    player.x = x;
    player.y = support.length ? Math.max(...support) : 0;
    player.vx = 0;
    player.vy = 0;
    player.grounded = true;
    state.checkpoint = { ...(state.level.checkpoints.filter((item) => item.x <= x).at(-1) ?? state.level.spawn) };
    state.previous.x = player.x;
    state.previous.y = player.y;
    // In a musical level the position is the music time.
    if (state.level.autoRun) state.time = x / state.level.autoRun.speed;
    return state;
}

export function enterCourse(state: SimState, id: string) {
    const next = createSimulation(courseLevel(id));
    next.lastHubX = state.player.x;
    return next;
}

export function returnToHub(state: SimState) {
    return createSimulation(hubLevel((state.lastHubX ?? 3) - 2));
}

function emit(state: SimState, type: string, detail: Omit<SimEvent, 'type'> = {}) {
    state.events.push({ type, ...detail });
}

// A freeze would pull the simulation off the music, so musical levels never use one.
function stopTime(state: SimState, seconds: number) {
    if (!state.level.autoRun) state.hitstop = Math.max(state.hitstop, seconds);
}

// In a musical level, report how close an action fell to the nearest beat. It only ever scores.
function timing(state: SimState, kind: string) {
    const auto = state.level.autoRun;
    if (!auto) return;
    const beats = (state.time * auto.bpm) / 60;
    const error = (Math.abs(beats - Math.round(beats)) * 60) / auto.bpm;
    const perfect = error <= MOVES.beatWindow;
    state.timing.total++;
    if (perfect) {
        state.timing.perfect++;
        state.score += 25;
    }
    emit(state, 'timing', { kind, perfect, error });
}

function endWallRun(player: PlayerState) {
    player.wallRun = false;
    player.wallDir = 0;
}

function respawn(state: SimState, reason: string) {
    const player = state.player;
    player.x = state.checkpoint.x;
    player.y = state.checkpoint.y + 0.04;
    player.vx = 0;
    player.vy = 0;
    player.grounded = true;
    player.pounding = false;
    player.gliding = false;
    player.jumpBuffer = 0;
    player.jumpArmed = false;
    player.health = 3;
    player.invulnerable = 1.4;
    player.hurt = 0;
    player.attack = -1;
    player.charging = false;
    player.charge = 0;
    endWallRun(player);
    state.hitstop = 0;
    for (const platform of state.level.platforms) {
        if (platform.crumble && platform.broken && (platform.crumble.regrow ?? 0) <= 0) {
            platform.broken = false;
            platform.armed = false;
            platform.timer = 0;
        }
    }
    // A musical level rewinds to the checkpoint's beat so the music can follow.
    if (state.checkpoint.time !== undefined) state.time = state.checkpoint.time;
    state.shots.length = 0;
    state.chase = null;
    for (const foe of state.foes) if (foe.alive && specOf(foe.kind).boss) resetBoss(foe);
    state.combo = 0;
    state.comboTime = 0;
    state.deaths++;
    state.score = Math.max(0, state.score - 150);
    emit(state, 'respawn', { reason });
}

function damage(state: SimState, direction: number) {
    const player = state.player;
    if (player.invulnerable > 0 || state.level.kind === 'hub') return;
    player.health--;
    player.invulnerable = 1.15;
    player.hurt = 0.23;
    if (!state.level.autoRun) player.vx = direction * 7;
    player.vy = 6;
    player.grounded = false;
    player.jumpArmed = false;
    player.charging = false;
    player.charge = 0;
    endWallRun(player);
    state.combo = 0;
    state.comboTime = 0;
    emit(state, 'hurt');
    if (player.health <= 0) respawn(state, 'enemy');
}

function reward(state: SimState, points: number) {
    state.combo++;
    state.comboTime = 2.4;
    state.bestCombo = Math.max(state.bestCombo, state.combo);
    state.score += points;
}

// One place defeats an enemy, whichever move did it, so score, launch and the
// short impact freeze stay consistent.
function defeat(
    state: SimState,
    foe: Foe,
    { direction, heavy = false, source = 'punch' }: { direction?: number; heavy?: boolean; source?: string }
) {
    foe.alive = false;
    foe.defeatedAt = state.time;
    foe.launch = { dir: direction || 1, power: heavy ? 1 : source === 'shock' ? 0.7 : 0.45 };
    reward(state, heavy ? MOVES.heavy.points : MOVES.light.points);
    stopTime(state, heavy ? MOVES.heavy.stop : MOVES.light.stop);
    emit(state, 'enemy-hit', { x: foe.x, y: foe.y, direction: foe.launch.dir, heavy, source, kind: foe.kind });
}

function guard(state: SimState, foe: Foe) {
    foe.guardAt = state.time;
    stopTime(state, 0.035);
    emit(state, 'guard', { x: foe.x, y: foe.y + 0.8 });
}

function damageBoss(state: SimState, foe: Foe, amount: number, direction: number) {
    foe.hp = Math.max(0, foe.hp - amount);
    foe.hurtAt = state.time;
    reward(state, 150);
    stopTime(state, 0.09);
    emit(state, 'boss-hit', { x: foe.x, y: foe.y + 1.5, hp: foe.hp, max: foe.maxHp });
    if (foe.hp > 0) return;
    state.shots = state.shots.filter((shot) => !shot.solid);
    defeat(state, foe, { direction, heavy: true, source: 'boss' });
    state.score += 1500;
    emit(state, 'boss-defeated', { x: foe.x, y: foe.y });
}

// Armour turns a quick punch into a guard spark; only a heavy punch, a plunge or
// a dazed enemy is vulnerable. A boss can only be hurt while it is stunned.
function strike(state: SimState, foe: Foe, { heavy, source }: { heavy: boolean; source: string }) {
    const kind = specOf(foe.kind);
    const direction = state.player.facing;
    if (kind.boss) {
        if (foe.phase !== 'stun') guard(state, foe);
        else damageBoss(state, foe, heavy || source === 'plunge' ? 2 : 1, direction);
        return;
    }
    if (kind.armor && foe.exposed <= 0 && !heavy && source === 'punch') {
        guard(state, foe);
        return;
    }
    // A foe with more than one life takes the blow and flinches; a heavy punch or a plunge is worth two.
    const blowDamage = heavy || source === 'plunge' ? 2 : 1;
    if (foe.hp > blowDamage) {
        foe.hp -= blowDamage;
        foe.hurtAt = state.time;
        stopTime(state, 0.05);
        guard(state, foe);
        return;
    }
    defeat(state, foe, { direction, heavy, source });
    if (kind.cage) {
        state.score += 250;
        emit(state, 'cage-open', { x: foe.x, y: foe.y });
        for (let burst = -1; burst <= 1; burst++) {
            const wisp = makeFoe({
                id: `${foe.id}-wisp-${burst}`,
                x: foe.x + burst * 0.7,
                y: foe.y + 1.2,
                kind: 'wisp',
                patrol: 0,
                excited: true,
                fromCage: true,
                vx: burst * 2.5,
                vy: 3.5 + Math.abs(burst),
            });
            wisp.originX = wisp.x;
            wisp.baseY = wisp.y;
            state.foes.push(wisp);
        }
    }
}

function shockwave(state: SimState) {
    const player = state.player;
    emit(state, 'shockwave', { x: player.x, y: player.y, radius: MOVES.shock.radius });
    let hit = false;
    for (const foe of state.foes) {
        const kind = specOf(foe.kind);
        if (
            !foe.alive ||
            kind.boss ||
            Math.abs(foe.x - player.x) > MOVES.shock.radius ||
            Math.abs(foe.y - player.y) > MOVES.shock.height
        )
            continue;
        // Armour shrugs the wave off but leaves the enemy dazed and open to a punch.
        if (kind.armor) {
            foe.exposed = 1.6;
            emit(state, 'stagger', { x: foe.x, y: foe.y + 0.8 });
            hit = true;
            continue;
        }
        defeat(state, foe, { direction: Math.sign(foe.x - player.x) || player.facing, source: 'shock' });
        hit = true;
    }
    if (hit) stopTime(state, MOVES.shock.stop);
}

function jump(state: SimState, wall = 0) {
    const player = state.player;
    player.vy = wall ? 13.3 : PLAYER.jump;
    if (wall) {
        player.vx = -wall * 9;
        player.facing = -wall;
        player.hurt = 0.1;
    }
    player.grounded = false;
    player.wall = 0;
    player.coyote = 0;
    player.jumpBuffer = 0;
    player.jumpArmed = true;
    player.jumpCut = false;
    player.pounding = false;
    endWallRun(player);
    emit(state, wall ? 'wall-jump' : 'jump');
    if (!wall) timing(state, 'jump');
}

function collideX(state: SimState, previousX: number) {
    const player = state.player;
    const actor = box(player);
    player.wall = 0;
    player.wallRunnable = false;
    for (const platform of state.level.platforms) {
        if (platform.oneWay || platform.broken) continue;
        const top = platformTop(platform, state.time);
        const rect = { ...platform, h: top - platform.y };
        if (!overlap(actor, rect)) continue;
        // Tiny surface changes are walkable, but tall walls must be jumped.
        if (player.grounded && top >= player.y && top - player.y <= 0.42) {
            player.y = top;
            actor.y = top;
            continue;
        }
        if (previousX + PLAYER.width / 2 <= platform.x + 0.02) {
            player.x = platform.x - PLAYER.width / 2;
            player.wall = 1;
        } else if (previousX - PLAYER.width / 2 >= platform.x + platform.w - 0.02) {
            player.x = platform.x + platform.w + PLAYER.width / 2;
            player.wall = -1;
        } else continue;
        player.wallRunnable = !!platform.runnable;
        player.vx = 0;
        actor.x = player.x - PLAYER.width / 2;
    }
}

function collideY(state: SimState, previousY: number) {
    const player = state.player;
    const left = player.x - PLAYER.width / 2;
    const right = player.x + PLAYER.width / 2;
    let surface = -Infinity;
    let ceiling = Infinity;
    for (const platform of state.level.platforms) {
        if (platform.broken || right <= platform.x + 0.01 || left >= platform.x + platform.w - 0.01) continue;
        const top = platformTop(platform, state.time);
        const oldTop = platformTop(platform, Math.max(0, state.time - FIXED_STEP));
        if (player.vy <= 0 && previousY >= oldTop - 0.13 && player.y <= top + 0.015) surface = Math.max(surface, top);
        if (
            !platform.oneWay &&
            player.vy > 0 &&
            previousY + PLAYER.height <= platform.y + 0.01 &&
            player.y + PLAYER.height >= platform.y
        )
            ceiling = Math.min(ceiling, platform.y);
    }
    if (surface > -Infinity) {
        if (!player.grounded && player.vy < -2) {
            player.landing = 0.14;
            emit(state, player.pounding ? 'pound-land' : 'land');
            if (player.pounding) shockwave(state);
        }
        player.y = surface;
        player.vy = 0;
        player.grounded = true;
        player.pounding = false;
        player.jumpArmed = false;
        player.gliding = false;
        player.coyote = PLAYER.coyote;
        player.wallRunTime = 0;
        endWallRun(player);
    } else player.grounded = false;
    if (ceiling < Infinity) {
        player.y = ceiling - PLAYER.height;
        player.vy = 0;
        if (player.wallRun) endWallRun(player);
    }
}

// Springs, updrafts and crumbling platforms: authored level props with their own state.
function updateProps(state: SimState, intent: Intent, dt: number) {
    const player = state.player;
    for (const spring of state.level.springs ?? []) {
        const pad = { x: spring.x - spring.w / 2, y: spring.y, w: spring.w, h: 0.35 };
        if (player.vy > 0.5 || !overlap(box(player), pad)) continue;
        const diving = player.pounding;
        const tilt = ((spring.angle ?? 0) * Math.PI) / 180;
        const boost = spring.power * (diving ? 1.7 : intent.jumpHeld ? 1.1 : 1);
        player.vy = Math.cos(tilt) * boost;
        if (tilt) player.vx = Math.sin(tilt) * boost;
        player.grounded = false;
        player.jumpArmed = false;
        player.jumpCut = true;
        player.coyote = 0;
        player.pounding = false;
        player.gliding = false;
        endWallRun(player);
        spring.at = state.time;
        emit(state, 'spring', { x: spring.x, y: spring.y });
    }
    for (const platform of state.level.platforms) {
        if (!platform.crumble) continue;
        const top = platformTop(platform, state.time);
        if (platform.broken) {
            platform.regrow = (platform.regrow ?? NaN) - dt;
            if (
                platform.regrow <= 0 &&
                !overlap(box(player), { x: platform.x, y: platform.y, w: platform.w, h: top - platform.y })
            ) {
                platform.broken = false;
                platform.armed = false;
                platform.timer = 0;
                emit(state, 'regrow', { id: platform.id });
            }
            continue;
        }
        const standing =
            player.grounded &&
            player.x + PLAYER.width / 2 > platform.x &&
            player.x - PLAYER.width / 2 < platform.x + platform.w &&
            Math.abs(top - player.y) < 0.05;
        if (standing && !platform.armed) {
            platform.armed = true;
            platform.timer = 0;
            emit(state, 'crumble-start', { id: platform.id, x: platform.x + platform.w / 2, y: top });
        }
        if (!platform.armed) continue;
        platform.timer = (platform.timer ?? NaN) + dt;
        if (platform.timer >= platform.crumble.delay) {
            platform.broken = true;
            platform.regrow = platform.crumble.regrow;
            if (standing) player.grounded = false;
            emit(state, 'crumble', { id: platform.id, x: platform.x + platform.w / 2, y: top });
        }
    }
}

function updateShots(state: SimState, dt: number, attackActive: boolean, fist: Rect) {
    const player = state.player;
    let removed = false;
    for (const shot of state.shots) {
        shot.x += shot.vx * dt;
        shot.y += shot.vy * dt;
        shot.life -= dt;
        if (shot.life <= 0) {
            shot.alive = false;
            removed = true;
            continue;
        }
        const body = { x: shot.x - shot.w / 2, y: shot.y - shot.h / 2, w: shot.w, h: shot.h };
        if (!shot.solid && attackActive && overlap(fist, body)) {
            shot.alive = false;
            removed = true;
            reward(state, 30);
            stopTime(state, 0.03);
            emit(state, 'shot-hit', { x: shot.x, y: shot.y });
        } else if (overlap(box(player), body)) {
            if (!shot.solid) {
                shot.alive = false;
                removed = true;
            }
            damage(state, Math.sign(shot.vx) || 1);
        }
    }
    if (removed) state.shots = state.shots.filter((shot) => shot.alive);
}

function updateWorld(state: SimState, dt: number) {
    const player = state.player;
    if (state.level.kind === 'hub') {
        state.nearPortal = state.level.portals.find((portal) => Math.abs(player.x - portal.x) < 4.2)?.id ?? null;
        if (player.jumpArmed && !player.grounded && player.y > 0.28) {
            const portal = state.level.portals.find((item) =>
                overlap(box(player), {
                    x: item.x - item.w / 2 + 0.32,
                    y: item.y + 0.2,
                    w: item.w - 0.64,
                    h: item.h - 0.4,
                })
            );
            if (portal) {
                state.entering = portal.id;
                emit(state, 'portal', { id: portal.id });
            }
        }
        return;
    }
    for (const pickup of state.level.pickups) {
        if (pickup.collected) continue;
        if (
            Math.abs(pickup.x - player.x) < 0.64 &&
            pickup.y >= player.y - 0.1 &&
            pickup.y <= player.y + PLAYER.height + 0.1
        ) {
            pickup.collected = true;
            if (pickup.kind === 'memory') {
                state.memories++;
                reward(state, 350);
                emit(state, 'memory', { count: state.memories });
            } else if (pickup.kind === 'heart') {
                player.health = Math.min(3, player.health + 1);
                reward(state, 100);
                emit(state, 'heart');
            } else if (pickup.kind === 'letter') {
                const letter = pickup.letter as string;
                if (!state.letters.includes(letter)) state.letters.push(letter);
                reward(state, 150);
                emit(state, 'letter', { letter });
            } else {
                state.shards++;
                reward(state, 50);
                emit(state, 'pickup');
            }
        }
    }
    const move = MOVES[player.attackKind];
    const attackActive = player.attack >= move.from && player.attack <= move.to;
    const fist = {
        x: player.facing > 0 ? player.x + 0.1 : player.x - 0.1 - move.reach,
        y: player.y + move.base,
        w: move.reach,
        h: move.height,
    };
    const hooks = {
        emit: (type: string, detail: Omit<SimEvent, 'type'>) => emit(state, type, detail),
        shoot: (spec: Omit<Shot, 'id' | 'alive'>) => state.shots.push({ id: ++state.shotId, alive: true, ...spec }),
    };
    for (const foe of state.foes) {
        if (!foe.alive) continue;
        thinkFoe(state, foe, dt, hooks);
        const kind = specOf(foe.kind);
        const target = foeBox(foe);
        if (kind.wisp) {
            if (overlap(box(player), target) || (attackActive && overlap(fist, target))) {
                foe.alive = false;
                foe.defeatedAt = state.time;
                reward(state, 150);
                emit(state, 'wisp', { x: foe.x, y: foe.y });
            }
            continue;
        }
        const dazed = kind.boss && foe.phase === 'stun';
        const plunge = player.pounding && player.vy < -4 && (!kind.boss || dazed) && overlap(box(player), target);
        if ((attackActive && foe.hitBy !== player.attackId && overlap(fist, target)) || plunge) {
            foe.hitBy = player.attackId;
            strike(state, foe, {
                heavy: attackActive && player.attackKind === 'heavy',
                source: plunge ? 'plunge' : 'punch',
            });
            if (plunge) {
                player.vy = 8.3;
                player.pounding = false;
            }
        } else if (!dazed && !kind.cage && overlap(box(player), target)) damage(state, player.x < foe.x ? -1 : 1);
    }
    updateShots(state, dt, attackActive, fist);
    // Interrupteur : une frappe qui le touche l'allume, une seule fois.
    if (attackActive)
        for (const sw of state.level.switches ?? [])
            if (!sw.on && overlap(fist, sw)) {
                sw.on = true;
                emit(state, 'switch', { id: sw.id, x: sw.x, y: sw.y });
            }
    state.boss = state.foes.find((foe) => foe.alive && specOf(foe.kind).boss) ?? null;
    if (state.boss && state.level.gateX !== undefined && player.x > state.level.gateX - PLAYER.width / 2) {
        player.x = state.level.gateX - PLAYER.width / 2;
        player.vx = Math.min(0, player.vx);
    }
    // Arena gates: a bramble wall that holds until every listed guardian is defeated.
    // Too tall to jump over, open forever once opened (even through a respawn), rebuilt on retry.
    for (const gate of state.level.gates ?? []) {
        if (gate.open) continue;
        const guarded = state.foes.some((foe) => foe.alive && gate.foes.includes(foe.id));
        const locked = gate.switch !== undefined && !state.level.switches?.some((sw) => sw.id === gate.switch && sw.on);
        if (!guarded && !locked && (gate.foes.length > 0 || gate.switch !== undefined)) {
            gate.open = true;
            emit(state, 'gate-open', { x: gate.x, y: gate.y });
            continue;
        }
        if (player.x > gate.x - PLAYER.width / 2 && player.x < gate.x && player.y < gate.y + gate.h) {
            player.x = gate.x - PLAYER.width / 2;
            player.vx = Math.min(0, player.vx);
        }
    }
    for (const hazard of state.level.hazards) {
        if (hazard.when && !state.level.switches?.some((sw) => sw.id === hazard.when && sw.on)) continue;
        if (hazard.jet) {
            const period = hazard.jet.on + hazard.jet.off;
            if ((state.time + (hazard.jet.phase ?? 0)) % period >= hazard.jet.on) continue;
        }
        if (overlap(box(player), hazard)) damage(state, player.facing * -1);
    }
    // Poursuite : un mur de ronces part derrière le joueur à l'entrée du tronçon et avance à vitesse constante,
    // plus vite que la marche, moins vite que la course. Le toucher renvoie au dernier point de contrôle.
    const run = (state.level.chases ?? []).find((item) => player.x >= item.from && player.x < item.to);
    if (!run) state.chase = null;
    else {
        if (!state.chase || state.chase.id !== run.id) {
            state.chase = { id: run.id, x: player.x - run.lead, speed: run.speed, from: run.from, to: run.to };
            emit(state, 'chase-start', { id: run.id });
        }
        state.chase.x += run.speed * dt;
        if (player.x - PLAYER.width / 2 < state.chase.x) {
            respawn(state, 'chase');
            return;
        }
    }
    for (const checkpoint of state.level.checkpoints) {
        if (player.x >= checkpoint.x && checkpoint.x > state.checkpoint.x && player.grounded) {
            state.checkpoint = { ...checkpoint };
            emit(state, 'checkpoint');
        }
    }
    const chapter = state.level.events.findLastIndex((event) => player.x >= event.x);
    if (chapter !== state.chapter && chapter >= 0) {
        state.chapter = chapter;
        emit(state, 'chapter', state.level.events[chapter]);
    }
    if (player.x >= state.level.length && !state.boss) {
        state.finished = true;
        state.endReason = 'arrival';
        state.score += 1000;
        emit(state, 'finish');
    }
    if (state.level.kind === 'infini') {
        const nextChunk = Math.floor(player.x / 40);
        // Generated terrain behind the rider is released, so the respawn point
        // must move forward with it instead of returning to the discarded start.
        const anchor = nextChunk * 40 + 1;
        if (player.grounded && player.x >= anchor && anchor > state.checkpoint.x)
            state.checkpoint = { x: anchor, y: 0 };
        if ((state.level.lastChunk ?? -1) < nextChunk + 4) {
            appendInfinite(state.level, (state.level.lastChunk ?? -1) + 1, nextChunk + 4);
            const existing = new Set(state.foes.map((foe) => foe.id));
            state.foes.push(...state.level.enemies.filter((foe) => !existing.has(foe.id)).map(makeFoe));
        }
        if (nextChunk - (state.level.firstChunk ?? 0) > 2) {
            const before = (nextChunk - 2) * 40;
            const kept = (item: { x: number; w?: number }) => item.x + (item.w ?? 0) >= before;
            state.level.platforms = state.level.platforms.filter(kept);
            state.level.pickups = state.level.pickups.filter(kept);
            state.level.enemies = state.level.enemies.filter(kept);
            state.level.hazards = state.level.hazards.filter(kept);
            state.foes = state.foes.filter((foe) => foe.x > before);
            state.level.firstChunk = nextChunk - 2;
            state.level.revision++;
        }
        // A generated run has no backtracking into discarded rewards.
        player.x = Math.max(player.x, (state.level.firstChunk ?? 0) * 40 + 0.5);
    }
}

export function stepSimulation(state: SimState, intent: Intent = {}, dt = FIXED_STEP) {
    state.events.length = 0;
    if (state.finished || state.entering) return;
    const player = state.player;
    if (state.hitstop > 0) {
        // Impact freeze: the world holds still, but a press made during it is not lost.
        state.hitstop = Math.max(0, state.hitstop - dt);
        if (intent.jumpPressed) player.jumpBuffer = PLAYER.buffer;
        if (intent.attackPressed) player.attackBuffer = MOVES.attackBuffer;
        return;
    }
    state.previous.x = player.x;
    state.previous.y = player.y;
    state.time += dt;
    state.tick++;
    player.invulnerable = Math.max(0, player.invulnerable - dt);
    player.hurt = Math.max(0, player.hurt - dt);
    player.landing = Math.max(0, player.landing - dt);
    player.coyote = player.grounded ? PLAYER.coyote : Math.max(0, player.coyote - dt);
    player.jumpBuffer = intent.jumpPressed ? PLAYER.buffer : Math.max(0, player.jumpBuffer - dt);
    player.attackBuffer = intent.attackPressed ? MOVES.attackBuffer : Math.max(0, player.attackBuffer - dt);
    if (player.attack >= 0) {
        player.attack += dt;
        if (player.attack >= MOVES[player.attackKind].total) player.attack = -1;
    }
    // A punch can be followed up as soon as its hit has landed, so strikes chain into a combo.
    const followUp = player.attack >= 0 && player.attackKind === 'light' && player.attack >= MOVES.light.to + 0.03;
    if (player.attackBuffer > 0 && (player.attack < 0 || followUp) && player.hurt <= 0) {
        player.attack = 0;
        player.attackKind = 'light';
        player.attackId++;
        player.attackBuffer = 0;
        player.charging = true;
        player.charge = 0;
        emit(state, 'attack');
        timing(state, 'attack');
    }
    // Holding strike after the quick punch charges a heavy punch released on key-up.
    // It stays planted: charging adds reach and force, never forward travel.
    if (player.charging) {
        if (!intent.attackHeld || player.hurt > 0) {
            if (player.attack < 0 && player.charge >= MOVES.chargeMin && player.hurt <= 0) {
                player.attack = 0;
                player.attackKind = 'heavy';
                player.attackId++;
                emit(state, 'heavy', { charge: player.charge });
            }
            player.charging = false;
            player.charge = 0;
        } else if (player.attack < 0) {
            const before = player.charge;
            player.charge = Math.min(MOVES.chargeFull, player.charge + dt);
            if (before < MOVES.chargeMin && player.charge >= MOVES.chargeMin) emit(state, 'charged');
        }
    }
    // A musical level scrolls at the tempo: the player always runs right at a fixed speed.
    const auto = state.level.autoRun;
    const axis = auto ? 1 : clamp(Number(intent.x) || 0, -1, 1);
    if (axis) player.facing = Math.sign(axis);
    if (auto) player.vx = auto.speed;
    else if (player.hurt <= 0) {
        const footing = player.grounded
            ? state.level.platforms.find(
                  (item) =>
                      !item.broken &&
                      player.x + PLAYER.width / 2 > item.x &&
                      player.x - PLAYER.width / 2 < item.x + item.w &&
                      Math.abs(platformTop(item, state.time) - player.y) < 0.14
              )
            : null;
        // Momentum: holding a direction builds speed from a walk up to a full run (Shift is only a shortcut
        // to the run), so a chase never requires a modifier. Releasing or reversing bleeds it off.
        if (!axis || (player.vx && Math.sign(player.vx) !== Math.sign(axis)))
            player.momentum = Math.max(0, player.momentum - dt * (player.grounded ? 4 : 1));
        else if (player.grounded || player.momentum > 0)
            player.momentum = Math.min(1, player.momentum + dt / PLAYER.rampTime);
        if (intent.run && axis) player.momentum = 1;
        const build = player.momentum;
        const cruise = PLAYER.walk + (PLAYER.run - PLAYER.walk) * build * build * (3 - 2 * build);
        // A half-tilted stick (or a held walk) caps the speed: only a full push earns the run.
        const target = Math.sign(axis) * Math.min(cruise, Math.abs(axis) * PLAYER.run);
        player.vx = approach(
            player.vx,
            target,
            dt * (player.grounded ? (axis ? 66 : 80) : PLAYER.airAccel) * (footing?.slick ? 0.25 : 1)
        );
    }
    // Running (or jumping) into a marked wall climbs it; reaching the top vaults over.
    // The climb budget refills only on the ground, so a wall cannot be climbed forever.
    const pushing = player.wall !== 0 && axis === player.wall;
    if (player.wallRun) {
        const climbing =
            player.wall === player.wallDir && axis === player.wallDir && player.wallRunTime < MOVES.wallRun.max;
        if (!climbing) {
            const topped = player.wall === 0 && axis === player.wallDir && player.wallRunTime < MOVES.wallRun.max;
            endWallRun(player);
            if (topped) {
                player.vy = MOVES.wallRun.vault;
                player.vx = player.facing * PLAYER.walk;
                emit(state, 'wall-vault');
            }
        }
    } else if (
        pushing &&
        player.wallRunnable &&
        player.hurt <= 0 &&
        (intent.run || !player.grounded) &&
        player.wallRunTime < MOVES.wallRun.max
    ) {
        player.wallRun = true;
        player.wallDir = player.wall;
        player.grounded = false;
        player.jumpArmed = false;
        player.gliding = false;
        player.coyote = 0;
        emit(state, 'wall-run');
    }
    if (player.jumpBuffer > 0 && (player.grounded || player.coyote > 0 || player.wall))
        jump(state, player.wall && !player.grounded ? player.wall : 0);
    if (intent.downPressed && !player.grounded) {
        player.pounding = true;
        player.gliding = false;
        endWallRun(player);
        player.vy = -17;
        emit(state, 'pound');
        timing(state, 'pound');
    }
    if (!intent.jumpHeld && player.jumpHeld && player.vy > 0 && !player.jumpCut && !player.wallRun) {
        player.vy *= 0.53;
        player.jumpCut = true;
    }
    player.jumpHeld = !!intent.jumpHeld;
    // Holding jump in an updraft keeps the leaf-veil open and carries the player up with it.
    const draft = (state.level.updrafts ?? []).find((item) => overlap(box(player), item));
    player.gliding =
        !player.grounded && !player.wallRun && (player.vy < 0 || !!draft) && !!intent.jumpHeld && !player.pounding;
    if (player.wallRun) {
        player.vy = MOVES.wallRun.speed;
        player.vx = player.wallDir * 2;
        player.wallRunTime += dt;
    } else if (!player.grounded) {
        // A held jump hangs a moment at its apex: easier to aim a landing.
        const hang =
            !player.gliding && intent.jumpHeld && !player.pounding && Math.abs(player.vy) < PLAYER.apexBand
                ? PLAYER.apexHang
                : 1;
        player.vy -= (player.gliding ? 8 : PLAYER.gravity * hang) * dt;
        if (player.gliding)
            player.vy = draft ? Math.min(draft.cap ?? 5.5, player.vy + draft.lift * dt) : Math.max(-3.6, player.vy);
        if (player.wall && axis === player.wall && player.vy < 0 && !player.pounding)
            player.vy = Math.max(player.vy, -3);
        player.vy = Math.max(-25, player.vy);
    }
    const previousX = player.x;
    player.x += player.vx * dt;
    player.x = clamp(
        player.x,
        state.level.kind === 'infini' ? 0 : -5,
        state.level.kind === 'hub' ? state.level.length - 3 : state.level.length + 2
    );
    collideX(state, previousX);
    const previousY = player.y;
    player.y += player.vy * dt;
    // Ground following tests top surfaces again, so running off an edge falls.
    if (
        player.grounded &&
        !state.level.platforms.some(
            (platform) =>
                !platform.broken &&
                player.x + PLAYER.width / 2 > platform.x &&
                player.x - PLAYER.width / 2 < platform.x + platform.w &&
                Math.abs(platformTop(platform, state.time) - player.y) < 0.14
        )
    )
        player.grounded = false;
    collideY(state, previousY);
    if (player.y < -9) respawn(state, 'fall');
    state.comboTime = Math.max(0, state.comboTime - dt);
    if (!state.comboTime) state.combo = 0;
    updateProps(state, intent, dt);
    updateWorld(state, dt);
}
