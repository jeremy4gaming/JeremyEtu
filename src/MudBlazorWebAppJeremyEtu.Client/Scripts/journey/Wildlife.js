// @ts-check
// Living world (R3, living-world.md § 4): pure fauna and rare-event schedule.
// No three.js, DOM or audio. Every decision is a function of
// (runSeed, act index, biome kind, mood, conditions), so any act can be
// evaluated in any order and a replay of the same seed sees the same wildlife.
// runtime/Wildlife.js renders it (GPU instances, created once per level).
//
// Conditions are sampled by the runtime: `weather` is the dominant kind of
// state.weather (read-only), `previous` the dominant kind recorded in the middle
// of the previous act, clock factors from the environment (0..1).
//
// Rare events (§ 4.3): slots are acts where (act + phase) % 3 == 0, phase from
// the seed (a memoryless cooldown: exactly one slot every third act, never act
// 0). A slot fires with probability EVENT_FILL when at least one event is
// eligible, and the event starts at act-local EVENT_WINDOW.start, i.e. while the
// rider is on the skyway deck (62–174), the elevated vista.
import { ACT_LENGTH, hash } from './WorldSequence.js';

export const WILDLIFE_CAPACITY = Object.freeze({ birds: 48, motes: 64, figures: 64 });
export const EVENT_PERIOD = 3;
export const EVENT_FILL = 0.8;
export const EVENT_WINDOW = Object.freeze({ start: 90, end: 150 });

// Ids are the AudioAgent rareEvent kinds (Sfx.rareEventKind); fogbow and bloom
// fall back to Sfx's quiet generic shimmer. seconds: visual duration (0: audio only).
export const RARE_EVENTS = Object.freeze({
    leviathan: Object.freeze({ seconds: 18, name: 'Les baleines de sable' }),
    cranes: Object.freeze({ seconds: 20, name: 'Migration des grues' }),
    fogbow: Object.freeze({ seconds: 22, name: 'Arc de brume' }),
    caravan: Object.freeze({ seconds: 14, name: 'Caravane de lanternes' }),
    bloom: Object.freeze({ seconds: 30, name: 'Floraison' }),
    moonVeil: Object.freeze({ seconds: 20, name: 'Voile de lune' }),
    constellation: Object.freeze({ seconds: 18, name: 'Constellation du veilleur' }),
    archChoir: Object.freeze({ seconds: 0, name: 'Chœur des arches' })
});
export const RARE_EVENT_IDS = Object.freeze(Object.keys(RARE_EVENTS));

// Hash channels (one per independent decision).
const CHANNEL = Object.freeze({
    phase: 1, fill: 2, pick: 3, flock: 4, flockSize: 5, flockPhase: 6, flockHeight: 7,
    perch: 8, perchSize: 9, perchX: 10, fennec: 11, fennecX: 12, skinks: 13, skinkCount: 14,
    skinkX: 15, motes: 16, eventVariant: 17
});

/**
 * @typedef {{ kind: string, next?: string | null, blend: number, intensity?: number }} WeatherBlend
 * @typedef {{ weather: string, previous: string, visibility: number, night: number, sunset: number,
 *   dawn: number, mood: string }} Conditions
 * @typedef {{ act: number, biome: string, flock: number, flockAnchor: number, flockPhase: number,
 *   flockHeight: number, perch: number, perchX: number, fennec: boolean, fennecX: number,
 *   skinks: number, skinkX: number, motes: string, moteCount: number }} FaunaPlan
 */

/**
 * @param {number} seed
 * @param {number} channel
 */
function salt(seed, channel) {
    return ((seed >>> 0) ^ Math.imul(channel, 0x27d4eb2d)) | 0;
}

// Deterministic roll in [0, 1) for (seed, act, channel).
/**
 * @param {number} seed
 * @param {number} act
 * @param {number} channel
 */
export function roll(seed, act, channel) {
    return hash(act | 0, salt(seed, channel));
}

/**
 * @param {number} x
 * @param {number} min
 * @param {number} max
 */
export function smooth(x, min, max) {
    if (x <= min) return 0;
    if (x >= max) return 1;
    const k = (x - min) / (max - min);
    return k * k * (3 - 2 * k);
}

// Daylight weight for birds/skinks (1 by day, 0 at deep night).
/** @param {number} night */
export function dayFactor(night) { return 1 - smooth(night, 0.35, 0.7); }

/** @param {number} seed */
export function eventPhase(seed) {
    return Math.floor(hash((seed >>> 0) | 0, 0x3a7) * EVENT_PERIOD);
}

/**
 * @param {number} seed
 * @param {number} act
 */
export function isEventSlot(seed, act) {
    return Number.isInteger(act) && act >= 1 && (act + eventPhase(seed)) % EVENT_PERIOD === 0;
}

// Dominant weather kind of the shared state.weather ({ kind, next, blend }).
/** @param {WeatherBlend | null | undefined} weather */
export function dominantWeather(weather) {
    if (!weather || typeof weather.kind !== 'string') return 'clear';
    return weather.next && weather.blend > 0.5 ? weather.next : weather.kind;
}

// Weight (0..1) of `kind` in the current weather blend, times its intensity.
/**
 * @param {WeatherBlend | null | undefined} weather
 * @param {string} kind
 */
export function weatherWeight(weather, kind) {
    if (!weather || typeof weather.kind !== 'string') return 0;
    const blend = weather.next && weather.next !== weather.kind
        ? Math.max(0, Math.min(1, Number(weather.blend) || 0)) : 0;
    const weight = (weather.kind === kind ? 1 - blend : 0) + (weather.next === kind && weather.next !== weather.kind ? blend : 0);
    const intensity = typeof weather.intensity === 'number' && Number.isFinite(weather.intensity) ? Math.max(0, Math.min(1, weather.intensity)) : 1;
    return weight * (0.4 + 0.6 * intensity);
}

/** @returns {Conditions} */
export function createConditions() {
    return { weather: 'clear', previous: 'clear', visibility: 1, night: 0, sunset: 0, dawn: 0, mood: '' };
}

/** @returns {FaunaPlan} */
export function createFaunaPlan() {
    return {
        act: -1, biome: 'desert',
        flock: 0, flockAnchor: 0, flockPhase: 0, flockHeight: 0,
        perch: 0, perchX: 0,
        fennec: false, fennecX: 0,
        skinks: 0, skinkX: 0,
        motes: 'none', moteCount: 0
    };
}

const FIREFLY_MOODS = new Set(['Rives des lucioles', 'Palmeraie nocturne']);

// Birds per weather at plan time (sandstorm: none; rain and mist thin them out).
/** @param {string} weather */
export function birdWeatherScale(weather) {
    return weather === 'sandstorm' ? 0 : weather === 'drizzle' ? 0.5 : weather === 'mist' ? 0.6 : 1;
}

// Fauna of one act. Positions are world x (act-local slots avoid the fork and
// its guides at 44–56): perch and fennec in the calm stretch 186–232, skinks at
// 8–36, the far flock anchored so it crosses the screen inside the act.
// Time-of-day gating is live (runtime), so dusk fades fauna instead of popping.
/**
 * @param {number} seed
 * @param {string} biome
 * @param {number} act
 * @param {Partial<Conditions> | null | undefined} conditions
 * @param {FaunaPlan} [out]
 */
export function faunaPlan(seed, biome, act, conditions, out = createFaunaPlan()) {
    const weather = conditions?.weather ?? 'clear';
    const mood = conditions?.mood ?? '';
    const storm = weather === 'sandstorm', wet = weather === 'drizzle';
    const start = act * ACT_LENGTH;
    out.act = act;
    out.biome = biome;

    const flockChance = biome === 'ruins' ? 0.3 : 0.65;
    const size = 6 + Math.floor(roll(seed, act, CHANNEL.flockSize) * 9);
    out.flock = roll(seed, act, CHANNEL.flock) < flockChance ? Math.round(size * birdWeatherScale(weather)) : 0;
    out.flockPhase = roll(seed, act, CHANNEL.flockPhase);
    out.flockAnchor = start + 100 + out.flockPhase * 40;
    out.flockHeight = roll(seed, act, CHANNEL.flockHeight);

    out.perch = !storm && !wet && biome !== 'ruins' && roll(seed, act, CHANNEL.perch) < 0.4
        ? 5 + Math.floor(roll(seed, act, CHANNEL.perchSize) * 5) : 0;
    out.perchX = start + 214 + roll(seed, act, CHANNEL.perchX) * 18;

    out.fennec = biome === 'desert' && !storm && !wet && roll(seed, act, CHANNEL.fennec) < 0.35;
    out.fennecX = start + 186 + roll(seed, act, CHANNEL.fennecX) * 16;

    out.skinks = (biome === 'desert' || biome === 'canyon') && !storm && !wet && roll(seed, act, CHANNEL.skinks) < 0.5
        ? 2 + Math.floor(roll(seed, act, CHANNEL.skinkCount) * 2) : 0;
    out.skinkX = start + 8 + roll(seed, act, CHANNEL.skinkX) * 20;

    const moteRoll = roll(seed, act, CHANNEL.motes);
    if (storm) {
        out.motes = 'none';
        out.moteCount = 0;
    } else if (biome === 'oasis' && (FIREFLY_MOODS.has(mood) || moteRoll < 0.7)) {
        out.motes = 'fireflies';
        out.moteCount = wet ? 14 : 36;
    } else if (biome === 'ruins' && (mood === 'Cour des lanternes' || moteRoll < 0.3)) {
        out.motes = 'moths';
        out.moteCount = 20;
    } else {
        out.motes = 'none';
        out.moteCount = 0;
    }
    return out;
}

// Eligibility weight of one event under conditions (0: not eligible).
/**
 * @param {string} id
 * @param {string} biome
 * @param {Conditions} conditions
 */
export function eventWeight(id, biome, conditions) {
    const { weather, previous, night, sunset, dawn, mood } = conditions;
    const dusk = sunset > 0.2 || dawn > 0.2;
    const wetBefore = previous === 'mist' || previous === 'drizzle' || weather === 'mist' || weather === 'drizzle';
    switch (id) {
    case 'leviathan':
        return biome === 'desert' && night < 0.3 ? 3 : 0;
    case 'cranes':
        if (night >= 0.6) return 0;
        return (dusk ? 2 : 0.75) * (weather === 'mist' ? 0.5 : 1);
    case 'fogbow':
        return (biome === 'oasis' || biome === 'canyon') && wetBefore && weather !== 'drizzle' && night < 0.3 ? 5 : 0;
    case 'caravan':
        return biome === 'desert' && (sunset > 0.3 || night > 0.35) ? (mood === 'Caravane des vents' ? 8 : 2) : 0;
    case 'bloom':
        return (biome === 'oasis' || biome === 'canyon') && previous === 'drizzle' && weather !== 'drizzle' ? 6 : 0;
    case 'moonVeil':
        return biome === 'ruins' && night > 0.15 && (weather === 'clear' || weather === 'mist' || weather === 'breeze') ? 3 : 0;
    case 'constellation':
        return biome === 'ruins' && night > 0.15 && (weather === 'clear' || weather === 'breeze')
            ? (mood === 'Veille des étoiles' ? 6 : 2) : 0;
    case 'archChoir':
        return biome === 'ruins' && weather === 'breeze' ? 3 : 0;
    default:
        return 0;
    }
}

const weights = new Float64Array(RARE_EVENT_IDS.length);

// The rare event of `act` under conditions sampled at its trigger, or null.
// Sandstorms and low visibility never host an event (it would not be seen).
/**
 * @param {number} seed
 * @param {string} biome
 * @param {number} act
 * @param {Conditions | null | undefined} conditions
 * @returns {string | null}
 */
export function eventPlan(seed, biome, act, conditions) {
    if (!isEventSlot(seed, act) || !conditions) return null;
    if (conditions.weather === 'sandstorm' || (conditions.visibility ?? 1) < 0.6) return null;
    if (roll(seed, act, CHANNEL.fill) >= EVENT_FILL) return null;
    let total = 0;
    for (let index = 0; index < RARE_EVENT_IDS.length; index++) {
        weights[index] = eventWeight(RARE_EVENT_IDS[index], biome, conditions);
        total += weights[index];
    }
    if (total <= 0) return null;
    let target = roll(seed, act, CHANNEL.pick) * total;
    for (let index = 0; index < RARE_EVENT_IDS.length; index++) {
        target -= weights[index];
        if (target < 0 && weights[index] > 0) return RARE_EVENT_IDS[index];
    }
    for (let index = RARE_EVENT_IDS.length - 1; index >= 0; index--) if (weights[index] > 0) return RARE_EVENT_IDS[index];
    return null;
}

// Per-event deterministic variant roll (whale count, formation sizes...).
/**
 * @param {number} seed
 * @param {number} act
 */
export function eventVariant(seed, act) { return roll(seed, act, CHANNEL.eventVariant); }

// Visibility envelope of an event: smooth fade in, hold, smooth fade out.
/**
 * @param {number} age
 * @param {number} seconds
 * @param {number} [fadeIn]
 * @param {number} [fadeOut]
 */
export function eventEnvelope(age, seconds, fadeIn = 2.5, fadeOut = 3) {
    if (!(seconds > 0) || age < 0 || age >= seconds) return 0;
    return smooth(age, 0, fadeIn) * (1 - smooth(age, seconds - fadeOut, seconds));
}
