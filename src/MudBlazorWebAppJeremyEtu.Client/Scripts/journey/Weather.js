// @ts-check
// Pure weather schedule (R3, contracts-r3 `state.weather`, living-world §2).
// No three.js, DOM or audio: every value is a function of (runSeed, the course
// at x, act index), so any x can be sampled in any order (streaming, photo pan,
// multiplayer presence riders on the same seed all agree).
//
// Cells: one weather cell per act (240 u). Its state is a weighted pick from the
// act's biome table (x time-of-day modifiers), intensity .45..1 (clear: 0).
// Constraints: act 0 is clear or breeze; a sandstorm never follows a *raw*
// sandstorm pick of the previous act (memoryless, so O(1) and order-free).
// Cells blend over the 96 u zone centred on each act boundary [B - 48, B + 48]
// (the no-decision stretch, same zone as biome transitions).
//
// Output (one reused object, `createWeatherState`):
//   kind/next/blend — shown weather = mix(kind, next, blend). Inside a blend zone
//     kind is the leaving cell and next the arriving one; elsewhere kind is the
//     current cell, next the upcoming cell and blend 0.
//   intensity 0..1 (clear 0), headwind -1..1 (+ slows the rider, - tailwind;
//   Simulation scales it, never in Zen / air), visibility .45..1 with a ≥ .75
//   floor around the fork (act-local [30, 90], eased), gust 0..1 (leads the push
//   by ~6 u: a visible/audible cue), front 0..1 (a storm announced on the
//   horizon during the act before it arrives).
// Optional `fx` (createWeatherFx): per-state strengths for the renderers.
import { ACT_LENGTH, biomeKind } from './WorldSequence.js';
import { dayCycle, timePreset } from './TimeOfDay.js';

/**
 * @typedef {import('./WorldSequence.js').BiomeKind} BiomeKind
 * @typedef {import('./TimeOfDay.js').DayClock} DayClock
 * @typedef {'clear' | 'breeze' | 'mist' | 'drizzle' | 'sandstorm' | 'heat'} WeatherKind
 * @typedef {{ kind: WeatherKind, next: WeatherKind, blend: number, intensity: number, headwind: number,
 *   visibility: number, gust: number, front: number }} WeatherState
 * @typedef {{ clear: number, breeze: number, mist: number, drizzle: number, sandstorm: number, heat: number,
 *   dusty: number, thin: number, rawVisibility: number, frontKind: WeatherKind }} WeatherFx
 * @typedef {{ id?: string | null }} WeatherLevel
 * @typedef {{ id?: string | null, levelOfAct?: (act: number) => WeatherLevel | null | undefined,
 *   timeAt?: (x: number) => unknown }} WeatherSource A level ({ id }) or a Sequence (levelOfAct, timeAt).
 * @typedef {{ act: number, state: number, intensity: number, biome: BiomeKind }} WeatherCell
 */

/** @type {readonly WeatherKind[]} */
export const WEATHER_KINDS = Object.freeze(['clear', 'breeze', 'mist', 'drizzle', 'sandstorm', 'heat']);
const CLEAR = 0, BREEZE = 1, MIST = 2, DRIZZLE = 3, SANDSTORM = 4, HEAT = 5;

// Base weights per cell, in WEATHER_KINDS order (living-world §2.3).
/** @type {Readonly<Record<BiomeKind, readonly number[]>>} */
export const WEATHER_TABLES = Object.freeze({
    desert: Object.freeze([0.40, 0.28, 0.04, 0, 0.14, 0.14]),
    canyon: Object.freeze([0.42, 0.30, 0.14, 0.04, 0.10, 0]),
    oasis: Object.freeze([0.38, 0.12, 0.26, 0.24, 0, 0]),
    ruins: Object.freeze([0.50, 0.22, 0.28, 0, 0, 0])
});
// Canyon sandstorm is a "dust veil".
/** @type {Readonly<Partial<Record<BiomeKind, number>>>} */
const SANDSTORM_CAP = Object.freeze({ canyon: 0.6 });

export const WEATHER_BLEND_HALF = 48;
export const VISIBILITY_MIN = 0.45;
export const FORK_VISIBILITY = 0.75;
// Act-local fork window: floor eases in over [18, 30], holds, eases out over [90, 102].
export const FORK_WINDOW = Object.freeze([18, 30, 90, 102]);
const GUST_SLOT = 24;
// Gust envelope inside a 24 u slot: visual/audio rise [2, 6], hold, fall [10, 14];
// the push follows GUST_LEAD u later (≈ .5 s at 12 u/s), ≤ ~1 s at the speed floor.
const GUST_LEAD = 6;

// Per-state tables (index = WEATHER_KINDS), as functions of intensity i.
const VISIBILITY_LOSS = Object.freeze([0, 0, 0.38, 0.25, 0.55, 0.06]);
const STEADY_HEAD = Object.freeze([0, 0, 0, 0, 0.45, 0]);
const GUST_CHANCE = Object.freeze([0, 0.3, 0, 0.08, 0.45, 0]);
const GUST_CHANCE_I = Object.freeze([0, 0.35, 0, 0, 0.3, 0]);
const GUST_PUSH = Object.freeze([0, 0.6, 0, 0.4, 0.55, 0]);
const GUST_PUSH_I = Object.freeze([0, 0.4, 0, 0, 0, 0]);
// Storm fronts announced on the horizon: sandstorm (dust wall), drizzle (rain veil).
const FRONT_WEIGHT = Object.freeze([0, 0, 0, 0.6, 1, 0]);

const SALT_PICK = 0x57, SALT_INTENSITY = 0x58, SALT_GUST = 0x59, SALT_GUST_SIDE = 0x5a;

// uint32 avalanche hash -> [0, 1).
/**
 * @param {number} seed
 * @param {number} index
 * @param {number} salt
 * @returns {number}
 */
export function weatherHash(seed, index, salt) {
    let h = Math.imul(((seed >>> 0) ^ Math.imul(salt, 0x27d4eb2d)) >>> 0, 0x9e3779b1) ^ Math.imul(index | 0, 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
    h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** @type {(biome: BiomeKind) => number} */
const dusty = biome => biome === 'desert' || biome === 'canyon' ? 1 : 0;

/** @param {number} t */
function smooth(t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    return t * t * (3 - 2 * t);
}

// Biome kind of an act for a level or a Sequence (Voyage).
/**
 * @param {WeatherSource | null | undefined} source
 * @param {number} act
 * @returns {BiomeKind}
 */
export function biomeOfAct(source, act) {
    const level = typeof source?.levelOfAct === 'function' ? source.levelOfAct(act) : source;
    const kind = biomeKind(level?.id);
    return Object.hasOwn(WEATHER_TABLES, kind) ? kind : 'desert';
}

// Clock factors at the act centre: a Voyage chapter's time preset, else the distance clock.
/**
 * @param {WeatherSource | null | undefined} source
 * @param {number} act
 * @param {DayClock} out
 * @returns {DayClock}
 */
function lightOfAct(source, act, out) {
    const center = act * ACT_LENGTH + ACT_LENGTH / 2;
    const time = typeof source?.timeAt === 'function' ? source.timeAt(center) : null;
    const preset = time ? timePreset(time) : null;
    if (preset) {
        out.sunset = preset.sunset; out.night = preset.night; out.dawn = preset.dawn;
        return out;
    }
    return dayCycle(center, 1, 1, out);
}

// Weights (in place) after the time-of-day modifiers: mist likes dawn, drizzle
// dusk, heat full day only, no sandstorm at night (legibility), half at dusk.
/**
 * @param {readonly number[]} table
 * @param {{ night: number, sunset: number, dawn: number }} light
 * @param {Float64Array} out
 */
function modifiedWeights(table, light, out) {
    const { night, sunset, dawn } = light;
    out[CLEAR] = table[CLEAR];
    out[BREEZE] = table[BREEZE];
    out[MIST] = table[MIST] * (1 + dawn);
    out[DRIZZLE] = table[DRIZZLE] * (1 + 0.4 * sunset);
    out[SANDSTORM] = night > 0.5 ? 0 : table[SANDSTORM] * (1 - 0.5 * sunset);
    out[HEAT] = table[HEAT] * (1 - Math.max(night, sunset, dawn));
    return out;
}

// Weighted pick with `h` in [0, 1); `mask` bit k excludes state k.
/**
 * @param {Float64Array} weights
 * @param {number} h
 * @param {number} mask
 * @returns {number}
 */
function pick(weights, h, mask) {
    let total = 0;
    for (let k = 0; k < 6; k++) if (!(mask & (1 << k))) total += weights[k];
    if (!(total > 0)) return CLEAR;
    let target = h * total;
    for (let k = 0; k < 6; k++) {
        if (mask & (1 << k)) continue;
        target -= weights[k];
        if (target < 0) return k;
    }
    for (let k = 5; k >= 0; k--) if (!(mask & (1 << k)) && weights[k] > 0) return k;
    return CLEAR;
}

/** @returns {WeatherState} */
export function createWeatherState() {
    return { kind: 'clear', next: 'clear', blend: 0, intensity: 0, headwind: 0, visibility: 1, gust: 0, front: 0 };
}

// Renderer-side strengths (0..1, already weighted by the blend), never read by gameplay.
// `thin` (0..1) scales dense visuals where the fork floor lifts the visibility.
/** @returns {WeatherFx} */
export function createWeatherFx() {
    return { clear: 0, breeze: 0, mist: 0, drizzle: 0, sandstorm: 0, heat: 0, dusty: 0, thin: 1,
        rawVisibility: 1, frontKind: 'clear' };
}

// Floor of the visibility at an act-local x.
/**
 * @param {number} local
 * @returns {number}
 */
export function visibilityFloor(local) {
    const [a, b, c, d] = FORK_WINDOW;
    const fork = smooth((local - a) / (b - a)) * (1 - smooth((local - c) / (d - c)));
    return VISIBILITY_MIN + (FORK_VISIBILITY - VISIBILITY_MIN) * fork;
}

/** @param {number} local */
function forkAmount(local) {
    const [a, b, c, d] = FORK_WINDOW;
    return smooth((local - a) / (b - a)) * (1 - smooth((local - c) / (d - c)));
}

// Envelope 0..1 of a gust slot at slot-local s.
/** @param {number} s */
function gustEnvelope(s) {
    return smooth((s - 2) / 4) * (1 - smooth((s - 10) / 4));
}

// seed: uint32 run seed; source: a level ({ id }) or a Sequence (levelOfAct, timeAt).
/**
 * @param {number} [seed]
 * @param {WeatherSource | null} [source]
 */
export function createWeatherSchedule(seed = 0, source = null) {
    const runSeed = seed >>> 0;
    const scratchWeights = new Float64Array(6);
    const scratchLight = { t: 0, cycle: 0, sunset: 0, night: 0, dawn: 0 };
    // Direct-mapped cell cache: an entry is rebuilt from (seed, act) only, never from history.
    /** @type {WeatherCell[]} */
    const cache = Array.from({ length: 8 }, () => ({ act: -1, state: CLEAR, intensity: 0, biome: 'desert' }));

    /**
     * @param {number} act
     * @param {BiomeKind} biome
     */
    function rawPick(act, biome) {
        modifiedWeights(WEATHER_TABLES[biome], lightOfAct(source, act, scratchLight), scratchWeights);
        return pick(scratchWeights, weatherHash(runSeed, act, SALT_PICK), 0);
    }

    /**
     * @param {number} act
     * @returns {WeatherCell}
     */
    function cell(act) {
        const index = Math.max(0, Math.floor(act));
        const entry = cache[index & 7];
        if (entry.act === index) return entry;
        const biome = biomeOfAct(source, index);
        modifiedWeights(WEATHER_TABLES[biome], lightOfAct(source, index, scratchLight), scratchWeights);
        const h = weatherHash(runSeed, index, SALT_PICK);
        let mask = 0;
        // A run opens gently: clear or breeze only.
        if (index === 0) mask = ~((1 << CLEAR) | (1 << BREEZE));
        let state = pick(scratchWeights, h, mask);
        if (state === SANDSTORM && index > 0 && rawPick(index - 1, biomeOfAct(source, index - 1)) === SANDSTORM) {
            modifiedWeights(WEATHER_TABLES[biome], lightOfAct(source, index, scratchLight), scratchWeights);
            state = pick(scratchWeights, h, 1 << SANDSTORM);
        }
        let intensity = state === CLEAR ? 0 : 0.45 + 0.55 * weatherHash(runSeed, index, SALT_INTENSITY);
        const cap = SANDSTORM_CAP[biome];
        if (state === SANDSTORM && cap !== undefined) intensity = Math.min(intensity, cap);
        entry.act = index;
        entry.state = state;
        entry.intensity = intensity;
        entry.biome = biome;
        return entry;
    }

    // Gust envelope (visual lead, or the push when `lead` = GUST_LEAD) of a cell at x.
    /**
     * @param {WeatherCell} entry
     * @param {number} x
     * @param {number} lead
     */
    function gustOf(entry, x, lead) {
        const chance = GUST_CHANCE[entry.state] + GUST_CHANCE_I[entry.state] * entry.intensity;
        if (chance <= 0) return 0;
        const probe = x - lead;
        const slot = Math.floor(probe / GUST_SLOT);
        if (weatherHash(runSeed, slot, SALT_GUST) >= chance) return 0;
        return gustEnvelope(probe - slot * GUST_SLOT);
    }

    // Push of one cell (+ head, - tail) at x, gusts eased out around the fork.
    /**
     * @param {WeatherCell} entry
     * @param {number} x
     * @param {number} fork
     */
    function pushOf(entry, x, fork) {
        const state = entry.state, i = entry.intensity;
        let push = STEADY_HEAD[state] * i;
        const gust = gustOf(entry, x, GUST_LEAD);
        if (gust > 0) {
            const slot = Math.floor((x - GUST_LEAD) / GUST_SLOT);
            // 70 % headwind gusts, 30 % gentle tailwind.
            const side = weatherHash(runSeed, slot, SALT_GUST_SIDE) < 0.7 ? 1 : -0.6;
            push += side * gust * (GUST_PUSH[state] + GUST_PUSH_I[state] * i) * (1 - 0.8 * fork);
        }
        return push;
    }

    /** @type {(entry: WeatherCell) => number} */
    const visibilityOf = entry => 1 - VISIBILITY_LOSS[entry.state] * entry.intensity;
    /** @type {(entry: WeatherCell) => number} */
    const frontOf = entry => FRONT_WEIGHT[entry.state] * entry.intensity;

    /**
     * @param {number} x
     * @param {WeatherState} [out]
     * @param {WeatherFx | null} [fx]
     * @returns {WeatherState}
     */
    function sample(x, out = createWeatherState(), fx = null) {
        const position = x > 0 ? x : 0;
        const act = Math.floor(position / ACT_LENGTH);
        const local = position - act * ACT_LENGTH;
        /** @type {WeatherCell} */
        let from;
        /** @type {WeatherCell} */
        let to;
        let w = 0, front = 0;
        if (local >= ACT_LENGTH - WEATHER_BLEND_HALF) {
            from = cell(act);
            to = cell(act + 1);
            w = smooth((local - (ACT_LENGTH - WEATHER_BLEND_HALF)) / (2 * WEATHER_BLEND_HALF));
        } else if (local < WEATHER_BLEND_HALF && act > 0) {
            from = cell(act - 1);
            to = cell(act);
            w = smooth((local + WEATHER_BLEND_HALF) / (2 * WEATHER_BLEND_HALF));
        } else {
            from = cell(act);
            to = cell(act + 1);
        }
        // Front: the arriving cell rises on the horizon from act-local 48 to 180,
        // then gives way as that cell blends in (continuous across the boundary).
        if (from.state !== to.state) {
            const rise = local < WEATHER_BLEND_HALF && act > 0 ? 1 : smooth((local - WEATHER_BLEND_HALF) / 132);
            front = frontOf(to) * rise * (1 - w);
        }
        const fork = forkAmount(local);
        const rawVisibility = visibilityOf(from) + (visibilityOf(to) - visibilityOf(from)) * w;
        const visibility = Math.min(1, Math.max(rawVisibility, visibilityFloor(local)));
        const gustFrom = gustOf(from, position, 0), gustTo = gustOf(to, position, 0);
        const pushFrom = pushOf(from, position, fork), pushTo = pushOf(to, position, fork);
        const headwind = pushFrom + (pushTo - pushFrom) * w;
        out.kind = WEATHER_KINDS[from.state];
        out.next = WEATHER_KINDS[to.state];
        out.blend = w;
        out.intensity = from.intensity + (to.intensity - from.intensity) * w;
        out.headwind = headwind > 1 ? 1 : headwind < -1 ? -1 : headwind;
        out.visibility = visibility;
        out.gust = gustFrom + (gustTo - gustFrom) * w;
        out.front = front;
        if (fx) {
            fx.clear = 0; fx.breeze = 0; fx.mist = 0; fx.drizzle = 0; fx.sandstorm = 0; fx.heat = 0;
            fx[WEATHER_KINDS[from.state]] += (1 - w) * from.intensity;
            fx[WEATHER_KINDS[to.state]] += w * to.intensity;
            fx.clear = Math.max(0, 1 - fx.breeze - fx.mist - fx.drizzle - fx.sandstorm - fx.heat);
            fx.dusty = dusty(from.biome) + (dusty(to.biome) - dusty(from.biome)) * w;
            fx.rawVisibility = rawVisibility;
            fx.thin = rawVisibility < 1 ? Math.min(1, (1 - visibility) / (1 - rawVisibility)) : 1;
            fx.frontKind = front > 0 ? WEATHER_KINDS[to.state] : 'clear';
        }
        return out;
    }

    return Object.freeze({ seed: runSeed, source, cell, sample });
}

// One-shot convenience (allocates a schedule; use createWeatherSchedule per run).
/**
 * @param {number} seed
 * @param {WeatherSource | null} source
 * @param {number} x
 * @param {WeatherState} [out]
 * @param {WeatherFx | null} [fx]
 * @returns {WeatherState}
 */
export function weatherAt(seed, source, x, out = createWeatherState(), fx = null) {
    return createWeatherSchedule(seed, source).sample(x, out, fx);
}
