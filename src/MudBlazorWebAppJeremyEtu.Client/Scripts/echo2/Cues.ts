// Ce qu'on entend, et où : chaque événement de la simulation (`state.events`, comme Effects.ts) devient un ou
// plusieurs « signaux » (son, volume, hauteur, position), et l'état du monde en ajoute à chaque image : pas de Brin
// sur la foulée réelle (pied qui se pose, Hero.ts) selon la surface, pas des Ronceurs, nénuphars qui s'enfoncent,
// tronc et radeau qui accostent, tic du minuteur des défis ; sur un sol mouillé (météo), le pas clapote et le pied
// trouve des flaques (WeatherSound.ts). Pur (aucun accès à Web Audio) : testé sous Node.
// Aucune allocation par image : les signaux sont pris dans une réserve fixe.
// Pas de secours (sans modèle) cadencés à la distance : technique adaptée de « threejs-conference », Anderson
// Mancini et Sunag, licence MIT, © 2026 (voir docs/echo/credits.md).

import { ferryPhase } from './Living.ts';
import type { Room } from './Room.ts';
import type { SoundId } from './SoundBank.ts';
import {
    chainNote,
    roll,
    STEP_SOUND,
    surfaceUnder,
    trialTick,
    type Chain,
    type Dice,
    type Surface,
} from './SoundRules.ts';
import { HEIGHT, type SimEvent, type State } from './Types.ts';
import { dryStepScale, puddleAt, wetStepGain } from './WeatherSound.ts';

export interface Cue {
    id: SoundId;
    gain: number;
    /** Décalage de hauteur (demi-tons), en plus de la variation aléatoire du son. */
    semis: number;
    x: number;
    y: number;
    z: number;
    /** Joué « dans la tête » même si le son est d'ordinaire spatialisé (Brin vient d'être déplacé). */
    flat: boolean;
}

export interface CueList {
    items: Cue[];
    count: number;
}

export function createCueList(size = 48): CueList {
    return {
        items: Array.from({ length: size }, () => ({
            id: 'jump' as SoundId,
            gain: 0,
            semis: 0,
            x: 0,
            y: 0,
            z: 0,
            flat: false,
        })),
        count: 0,
    };
}

function push(out: CueList, id: SoundId, gain: number, x: number, y: number, z: number, semis = 0, flat = false) {
    if (out.count >= out.items.length) return;
    const c = out.items[out.count]!;
    out.count += 1;
    c.id = id;
    c.gain = gain;
    c.semis = semis;
    c.x = x;
    c.y = y;
    c.z = z;
    c.flat = flat;
}

/** Ce que les signaux retiennent d'une image à l'autre. */
export interface CueMemory {
    dice: Dice;
    shards: Chain;
    dews: Chain;
    /** Cachettes déjà ouvertes, Ronceurs déjà vaincus (pour trouver celui de l'événement). */
    opened: boolean[];
    fallen: boolean[];
    /** Temps restant de chaque défi à l'image précédente. */
    trialLeft: Float32Array;
    /** Cadence des pas de chaque Ronceur, enfoncement de chaque plateforme, avancée de chaque navette. */
    foeClock: Float32Array;
    sink: Float32Array;
    phase: Float32Array;
    /** Vitesse de chaque navette (0 à 1 : à quai ou en route), pour le clapot qui l'accompagne. */
    moving: Float32Array;
    /** Pieds posés (compteur de Hero.ts, -1 sans modèle) et horloge de foulée de secours. */
    footfalls: number;
    stride: number;
    /** Secours sans modèle : temps depuis le dernier pas (s), et distance parcourue depuis (cases). */
    sinceStep: number;
    /** Humidité du sol et étendue des flaques (0 à 1, données par la météo à chaque image). */
    wetness: number;
    puddles: number;
    /** Dernière surface foulée, et position de Brin à l'image précédente (là où il est tombé à l'eau). */
    surface: Surface;
    lastX: number;
    lastY: number;
    lastZ: number;
}

export function createCueMemory(room: Room, s: State, seed = 7): CueMemory {
    const lives = room.lives?.length ?? 0;
    const trials = room.trials?.length ?? 0;
    const memory: CueMemory = {
        dice: { seed },
        shards: { step: 0, last: -10 },
        dews: { step: 0, last: -10 },
        opened: s.caches.map((c) => c.open > 0),
        fallen: s.foes.map((f) => f.defeated > 0),
        trialLeft: new Float32Array(trials),
        foeClock: new Float32Array(s.foes.length),
        sink: new Float32Array(lives),
        phase: new Float32Array(lives),
        moving: new Float32Array(lives),
        footfalls: -1,
        stride: 0,
        sinceStep: 0,
        wetness: 0,
        puddles: 0,
        surface: 'grass',
        lastX: s.x,
        lastY: s.y,
        lastZ: s.z,
    };
    (room.lives ?? []).forEach((l, i) => {
        memory.phase[i] = l.kind === 'ferry' ? ferryPhase(l, s.time) : 0;
    });
    return memory;
}

/** Volume d'un pas selon la vitesse : la marche est plus discrète que la course. */
const stepGain = (s: State) => 0.5 + 0.5 * Math.min(1, Math.hypot(s.vx, s.vz) / 7);

/**
 * Un pied qui se pose : le son de la surface ; sur un sol mouillé, un clapotis en plus (et le pas sec adouci), ou
 * l'éclaboussure d'une flaque à la place du pas.
 */
function stepAt(out: CueList, s: State, room: Room, m: CueMemory, gain: number) {
    const surface = surfaceUnder(room, s.x, s.y, s.z);
    m.surface = surface;
    const wet = m.wetness;
    if (m.puddles > 0 && puddleAt(s.x, s.z, m.puddles, surface)) {
        push(out, 'puddle', Math.min(1, gain * 1.1), s.x, s.y, s.z);
        push(out, STEP_SOUND[surface], gain * 0.35, s.x, s.y, s.z);
        return;
    }
    push(out, STEP_SOUND[surface], gain * (wet > 0 ? dryStepScale(surface, wet) : 1), s.x, s.y, s.z);
    const splash = wet > 0 ? wetStepGain(surface, wet) : 0;
    if (splash > 0.02) push(out, 'stepWet', gain * splash, s.x, s.y, s.z);
}

function landing(out: CueList, s: State, room: Room, m: CueMemory, events: readonly SimEvent[]) {
    if (events.includes('spring') || events.includes('poundLand')) return;
    const fall = -s.landSpeed;
    stepAt(out, s, room, m, Math.min(1.25, 0.45 + fall / 14));
    // Un saut ordinaire retombe à 10-15 c/s : le choc lourd est réservé aux vraies chutes (comme le tremblement).
    if (fall > 16) push(out, 'landHeavy', Math.min(1, 0.4 + (fall - 16) / 12), s.x, s.y, s.z);
}

/** La cachette qui vient de s'ouvrir (cosse, coque) : son bruit selon sa sorte, à sa place. */
function broken(out: CueList, s: State, room: Room, m: CueMemory) {
    const list = room.caches ?? [];
    for (let i = 0; i < list.length; i += 1) {
        if (m.opened[i] || !(s.caches[i]!.open > 0)) continue;
        m.opened[i] = true;
        const c = list[i]!;
        if (c.kind === 'bush') continue;
        push(out, c.kind === 'shell' ? 'shellBreak' : 'huskBreak', 1, c.x, c.y + 0.6, c.z);
        if (c.golden) push(out, 'goldenBreak', 1, c.x, c.y + 0.6, c.z);
    }
}

/** Le buisson qui vient d'être frappé (le plus secoué). */
function rustled(out: CueList, s: State, room: Room) {
    const list = room.caches ?? [];
    let best = -1;
    for (let i = 0; i < list.length; i += 1) {
        if (list[i]!.kind !== 'bush' || s.caches[i]!.shake < 0.45) continue;
        if (best < 0 || s.caches[i]!.shake > s.caches[best]!.shake) best = i;
    }
    const b = best >= 0 ? list[best]! : null;
    push(out, 'bushRustle', 1, b ? b.x : s.x, (b ? b.y : s.y) + 0.5, b ? b.z : s.z);
}

function defeated(out: CueList, s: State, m: CueMemory) {
    for (let i = 0; i < s.foes.length; i += 1) {
        const f = s.foes[i]!;
        if (m.fallen[i] || !(f.defeated > 0)) continue;
        m.fallen[i] = true;
        push(out, 'foeDefeat', 1, f.x, f.y + 0.4, f.z);
    }
}

type Handler = (out: CueList, s: State, room: Room, m: CueMemory, now: number, events: readonly SimEvent[]) => void;

/** Les signaux de chaque événement. */
const ON: Partial<Record<SimEvent, Handler>> = {
    jump: (o, s, r, m) => {
        push(o, 'jump', 1, s.x, s.y + 0.5, s.z);
        stepAt(o, s, r, m, 0.7);
    },
    wallJump: (o, s) => {
        push(o, 'jump', 1.1, s.x, s.y + 0.5, s.z, 1);
        push(o, 'grab', 0.6, s.x, s.y + 0.6, s.z, 2);
    },
    land: (o, s, r, m, _n, e) => landing(o, s, r, m, e),
    glide: (o, s) => push(o, 'glideOpen', 1, s.x, s.y + HEIGHT, s.z),
    grab: (o, s) => push(o, 'grab', 1, s.x, s.y + HEIGHT, s.z),
    climb: (o, s) => push(o, 'climb', 1, s.x, s.y + 0.6, s.z),
    attack: (o, s) => push(o, 'swing', 1, s.x, s.y + 0.7, s.z),
    hit: (o, s) => push(o, 'hit', 1, s.x, s.y + 0.7, s.z),
    skid: (o, s) => push(o, 'skid', 1, s.x, s.y, s.z),
    pivot: (o, s) => push(o, 'pivot', 1, s.x, s.y, s.z),
    crouch: (o, s) => push(o, 'crouch', 1, s.x, s.y + 0.4, s.z),
    pound: (o, s) => push(o, 'poundStart', 1, s.x, s.y + 0.7, s.z),
    poundLand: (o, s, r, m) => {
        push(o, 'poundImpact', 1, s.x, s.y, s.z);
        stepAt(o, s, r, m, 1.2);
    },
    dive: (o, s) => push(o, 'dive', 1, s.x, s.y + 0.5, s.z),
    shard: (o, s, _r, m, now) => push(o, 'shard', 1, s.x, s.y, s.z, chainNote(m.shards, now)),
    dew: (o, s, _r, m, now) => push(o, 'dew', 1, s.x, s.y, s.z, chainNote(m.dews, now)),
    memory: (o, s) => push(o, 'memory', 1, s.x, s.y, s.z),
    leaf: (o, s) => push(o, 'leafGain', 1, s.x, s.y, s.z),
    // Tombé à l'eau : la gerbe, là où il est tombé (Brin est déjà au jalon) ; le coup ne se double pas d'un « aïe ».
    splash: (o, _s, _r, m) => push(o, 'splash', 1, m.lastX, m.lastY, m.lastZ, 0, true),
    hurt: (o, s, _r, _m, _n, e) => {
        if (!e.includes('splash') && !e.includes('respawn')) push(o, 'hurt', 1, s.x, s.y + 0.7, s.z);
    },
    respawn: (o, s) => push(o, 'respawn', 1, s.x, s.y, s.z),
    spring: (o, s) => push(o, 'spring', 1, s.x, s.y, s.z),
    stomp: (o, s) => push(o, 'stomp', 1, s.x, s.y, s.z),
    defeat: (o, s, _r, m) => defeated(o, s, m),
    checkpoint: (o, s, r) => {
        const c = r.checkpoints?.[s.checkpoint];
        push(o, 'checkpoint', 1, c ? c.x : s.x, (c ? c.y : s.y) + 1.2, c ? c.z - 1.6 : s.z);
    },
    goal: (o, s) => push(o, 'goal', 1, s.x, s.y, s.z),
    break: (o, s, r, m) => broken(o, s, r, m),
    rustle: (o, s, r) => rustled(o, s, r),
    trialStart: (o, s) => push(o, 'trialStart', 1, s.x, s.y, s.z),
    trialWon: (o, s) => push(o, 'trialWon', 1, s.x, s.y, s.z),
    trialFail: (o, s) => push(o, 'trialFail', 1, s.x, s.y, s.z),
};

/**
 * Les signaux des événements de l'image (`events` : ceux de tous ses pas). Un même événement répété dans l'image
 * (plusieurs pas) ne compte qu'une fois, sauf les ramassages (chaque éclat sonne).
 */
export function eventCues(
    events: readonly SimEvent[],
    s: State,
    room: Room,
    m: CueMemory,
    now: number,
    out: CueList
): void {
    for (let i = 0; i < events.length; i += 1) {
        const e = events[i]!;
        if (e !== 'shard' && e !== 'dew' && events.indexOf(e) !== i) continue;
        ON[e]?.(out, s, room, m, now, events);
    }
}

const GROUND = new Set(['ground', 'brake', 'crouch']);

/**
 * Secours sans modèle : longueur de foulée (cases) de la marche à la course, et écart minimal entre deux pas (s).
 * Technique adaptée de « threejs-conference » (createWetFootstepAudio.js), Anderson Mancini et Sunag, MIT, © 2026.
 */
const WALK_SPEED = 2.5;
const WALK_STRIDE = 0.75;
const RUN_STRIDE = 1.5;
const MIN_STEP = 0.2;

/** Longueur de foulée à cette vitesse : elle s'allonge en courant, la cadence n'accélère qu'un peu. */
export function strideFor(speed: number): number {
    const run = Math.min(1, Math.max(0, (speed - WALK_SPEED) / (WALK_SPEED * 2)));
    return WALK_STRIDE + (RUN_STRIDE - WALK_STRIDE) * run;
}

/**
 * Pas de Brin : à chaque pied posé (compteur `footfalls` de Hero.ts) ; sans modèle (-1), à chaque foulée parcourue
 * (distance, pas temps : le pas suit le sol réellement couvert). La glissade sur le ventre frotte le sol.
 */
function footsteps(out: CueList, s: State, room: Room, m: CueMemory, footfalls: number, dt: number) {
    const speed = Math.hypot(s.vx, s.vz);
    const grounded = GROUND.has(s.mode) && speed > 0.25;
    const quiet = s.mode === 'crouch' ? 0.55 : 1;
    if (footfalls >= 0) {
        const fresh = footfalls !== m.footfalls && m.footfalls >= 0;
        m.footfalls = footfalls;
        if (fresh && grounded) stepAt(out, s, room, m, stepGain(s) * quiet);
        return;
    }
    const slide = s.mode === 'slide' && speed > 1;
    if (!(grounded || slide)) {
        m.stride = 0;
        m.sinceStep = MIN_STEP;
        return;
    }
    m.sinceStep += dt;
    m.stride += speed * dt;
    const every = slide ? speed * 0.22 : strideFor(speed);
    if (m.stride < every || m.sinceStep < MIN_STEP) return;
    m.stride %= every;
    m.sinceStep = 0;
    if (slide) push(out, 'skid', 0.45, s.x, s.y, s.z);
    else stepAt(out, s, room, m, stepGain(s) * quiet);
}

/** Pas des Ronceurs proches (petits craquements de ronces), chacun à sa cadence. */
function foeSteps(out: CueList, s: State, m: CueMemory, dt: number) {
    for (let i = 0; i < s.foes.length; i += 1) {
        const f = s.foes[i]!;
        if (f.defeated > 0 || Math.abs(f.x - s.x) > 18 || Math.abs(f.z - s.z) > 18) continue;
        m.foeClock[i]! -= dt;
        if (m.foeClock[i]! > 0) continue;
        m.foeClock[i] = 0.2 + roll(m.dice) * 0.12;
        push(out, 'foeStep', 0.7 + roll(m.dice) * 0.3, f.x, f.y + 0.1, f.z);
    }
}

/** Nénuphars qui commencent à s'enfoncer ; tronc et radeau qui arrivent à quai. */
function platforms(out: CueList, s: State, room: Room, m: CueMemory, dt: number) {
    const list = room.lives ?? [];
    for (let i = 0; i < list.length; i += 1) {
        const l = list[i]!;
        const b = room.solids[l.solid]!;
        if (l.kind === 'sink') {
            const depth = s.lives[i] ?? 0;
            if (depth > 0 && m.sink[i]! <= 0) push(out, 'padSink', 1, b.x + b.w / 2, b.y + b.h, b.z + b.d / 2);
            m.sink[i] = depth;
            continue;
        }
        const k = ferryPhase(l, s.time);
        const before = m.phase[i]!;
        m.moving[i] = dt > 0 ? Math.min(1, (Math.abs(k - before) / dt) * (l.travel ?? 6) * 0.6) : 0;
        const docked = (k <= 0 || k >= 1) && before > 0 && before < 1;
        if (docked) push(out, 'logBump', 1, b.x + b.w / 2, b.y + b.h, b.z + b.d / 2);
        m.phase[i] = k;
    }
}

function ticks(out: CueList, s: State, m: CueMemory) {
    for (let k = 0; k < s.trials.length; k += 1) {
        const left = s.trials[k]!.left;
        const t = trialTick(m.trialLeft[k]!, left);
        if (t > 0) push(out, t === 2 ? 'tickUrgent' : 'tick', 1, s.x, s.y, s.z);
        m.trialLeft[k] = left;
    }
}

/**
 * Les signaux continus de l'image (pas, Ronceurs, plateformes vivantes, minuteur). `footfalls` : pieds posés depuis
 * le début (Hero.ts), -1 sans modèle. À appeler après `eventCues`, une fois par image (même en pause : rien ne
 * bouge, rien ne sonne).
 */
export function motionCues(
    s: State,
    room: Room,
    m: CueMemory,
    footfalls: number,
    dt: number,
    out: CueList,
    paused: boolean
): void {
    if (!paused) {
        footsteps(out, s, room, m, footfalls, dt);
        foeSteps(out, s, m, dt);
        platforms(out, s, room, m, dt);
        ticks(out, s, m);
    }
    m.lastX = s.x;
    m.lastY = s.y;
    m.lastZ = s.z;
}
