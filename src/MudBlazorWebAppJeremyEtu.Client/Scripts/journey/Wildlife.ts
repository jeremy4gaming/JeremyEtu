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
import { ACT_LENGTH, hash } from './WorldSequence.ts';
import { required } from '../shared/required.ts';

export const WILDLIFE_CAPACITY = Object.freeze({ birds: 48, motes: 64, figures: 64 });
const EVENT_PERIOD = 3;
const EVENT_FILL = 0.8;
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
    archChoir: Object.freeze({ seconds: 0, name: 'Chœur des arches' }),
});
export const RARE_EVENT_IDS = Object.freeze(Object.keys(RARE_EVENTS));

// Hash channels (one per independent decision).
const CHANNEL = Object.freeze({
    phase: 1,
    fill: 2,
    pick: 3,
    flock: 4,
    flockSize: 5,
    flockPhase: 6,
    flockHeight: 7,
    perch: 8,
    perchSize: 9,
    perchX: 10,
    fennec: 11,
    fennecX: 12,
    skinks: 13,
    skinkCount: 14,
    skinkX: 15,
    motes: 16,
    eventVariant: 17,
});

export interface WeatherBlend {
    kind: string;
    next?: string | null;
    blend: number;
    intensity?: number;
}
export interface Conditions {
    weather: string;
    previous: string;
    visibility: number;
    night: number;
    sunset: number;
    dawn: number;
    mood: string;
}
export interface FaunaPlan {
    act: number;
    biome: string;
    flock: number;
    flockAnchor: number;
    flockPhase: number;
    flockHeight: number;
    perch: number;
    perchX: number;
    fennec: boolean;
    fennecX: number;
    skinks: number;
    skinkX: number;
    motes: string;
    moteCount: number;
}

function salt(seed: number, channel: number) {
    return ((seed >>> 0) ^ Math.imul(channel, 0x27d4eb2d)) | 0;
}

// Deterministic roll in [0, 1) for (seed, act, channel).
export function roll(seed: number, act: number, channel: number) {
    return hash(act | 0, salt(seed, channel));
}

export function smooth(x: number, min: number, max: number) {
    if (x <= min) return 0;
    if (x >= max) return 1;
    const k = (x - min) / (max - min);
    return k * k * (3 - 2 * k);
}

// Daylight weight for birds/skinks (1 by day, 0 at deep night).
export function dayFactor(night: number) {
    return 1 - smooth(night, 0.35, 0.7);
}

function eventPhase(seed: number) {
    return Math.floor(hash((seed >>> 0) | 0, 0x3a7) * EVENT_PERIOD);
}

export function isEventSlot(seed: number, act: number) {
    return Number.isInteger(act) && act >= 1 && (act + eventPhase(seed)) % EVENT_PERIOD === 0;
}

// Dominant weather kind of the shared state.weather ({ kind, next, blend }).
export function dominantWeather(weather: WeatherBlend | null | undefined) {
    if (!weather || typeof weather.kind !== 'string') return 'clear';
    return weather.next && weather.blend > 0.5 ? weather.next : weather.kind;
}

// Weight (0..1) of `kind` in the current weather blend, times its intensity.
export function weatherWeight(weather: WeatherBlend | null | undefined, kind: string) {
    if (!weather || typeof weather.kind !== 'string') return 0;
    const blend =
        weather.next && weather.next !== weather.kind ? Math.max(0, Math.min(1, Number(weather.blend) || 0)) : 0;
    const weight =
        (weather.kind === kind ? 1 - blend : 0) + (weather.next === kind && weather.next !== weather.kind ? blend : 0);
    const intensity =
        typeof weather.intensity === 'number' && Number.isFinite(weather.intensity)
            ? Math.max(0, Math.min(1, weather.intensity))
            : 1;
    return weight * (0.4 + 0.6 * intensity);
}

export function createConditions(): Conditions {
    return { weather: 'clear', previous: 'clear', visibility: 1, night: 0, sunset: 0, dawn: 0, mood: '' };
}

export function createFaunaPlan(): FaunaPlan {
    return {
        act: -1,
        biome: 'desert',
        flock: 0,
        flockAnchor: 0,
        flockPhase: 0,
        flockHeight: 0,
        perch: 0,
        perchX: 0,
        fennec: false,
        fennecX: 0,
        skinks: 0,
        skinkX: 0,
        motes: 'none',
        moteCount: 0,
    };
}

const FIREFLY_MOODS = new Set(['Rives des lucioles', 'Palmeraie nocturne']);

// Birds per weather at plan time (sandstorm: none; rain and mist thin them out).
function birdWeatherScale(weather: string) {
    return weather === 'sandstorm' ? 0 : weather === 'drizzle' ? 0.5 : weather === 'mist' ? 0.6 : 1;
}

// Fauna of one act. Positions are world x (act-local slots avoid the fork and
// its guides at 44–56): perch and fennec in the calm stretch 186–232, skinks at
// 8–36, the far flock anchored so it crosses the screen inside the act.
// Time-of-day gating is live (runtime), so dusk fades fauna instead of popping.
export function faunaPlan(
    seed: number,
    biome: string,
    act: number,
    conditions: Partial<Conditions> | null | undefined,
    out: FaunaPlan = createFaunaPlan()
) {
    const weather = conditions?.weather ?? 'clear';
    const mood = conditions?.mood ?? '';
    const storm = weather === 'sandstorm',
        wet = weather === 'drizzle';
    const calm = !storm && !wet;
    const start = act * ACT_LENGTH;
    out.act = act;
    out.biome = biome;
    planFlock(out, seed, act, start, biome, weather);
    planPerch(out, seed, act, start, calm && biome !== 'ruins');
    planFennec(out, seed, act, start, biome === 'desert' && calm);
    planSkinks(out, seed, act, start, (biome === 'desert' || biome === 'canyon') && calm);
    planMotes(out, seed, act, biome, mood, storm, wet);
    return out;
}

function planFlock(out: FaunaPlan, seed: number, act: number, start: number, biome: string, weather: string) {
    const flockChance = biome === 'ruins' ? 0.3 : 0.65;
    const size = 6 + Math.floor(roll(seed, act, CHANNEL.flockSize) * 9);
    out.flock = roll(seed, act, CHANNEL.flock) < flockChance ? Math.round(size * birdWeatherScale(weather)) : 0;
    out.flockPhase = roll(seed, act, CHANNEL.flockPhase);
    out.flockAnchor = start + 100 + out.flockPhase * 40;
    out.flockHeight = roll(seed, act, CHANNEL.flockHeight);
}

function planPerch(out: FaunaPlan, seed: number, act: number, start: number, open: boolean) {
    out.perch =
        open && roll(seed, act, CHANNEL.perch) < 0.4 ? 5 + Math.floor(roll(seed, act, CHANNEL.perchSize) * 5) : 0;
    out.perchX = start + 214 + roll(seed, act, CHANNEL.perchX) * 18;
}

function planFennec(out: FaunaPlan, seed: number, act: number, start: number, open: boolean) {
    out.fennec = open && roll(seed, act, CHANNEL.fennec) < 0.35;
    out.fennecX = start + 186 + roll(seed, act, CHANNEL.fennecX) * 16;
}

function planSkinks(out: FaunaPlan, seed: number, act: number, start: number, open: boolean) {
    out.skinks =
        open && roll(seed, act, CHANNEL.skinks) < 0.5 ? 2 + Math.floor(roll(seed, act, CHANNEL.skinkCount) * 2) : 0;
    out.skinkX = start + 8 + roll(seed, act, CHANNEL.skinkX) * 20;
}

function planMotes(
    out: FaunaPlan,
    seed: number,
    act: number,
    biome: string,
    mood: string,
    storm: boolean,
    wet: boolean
) {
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
}

// Eligibility weight rule of each rare event (0: not eligible), keyed by RARE_EVENTS id.
type EventRule = (biome: string, conditions: Conditions) => number;
const EVENT_RULES: Readonly<Record<string, EventRule>> = Object.freeze({
    leviathan: (biome, { night }) => (biome === 'desert' && night < 0.3 ? 3 : 0),
    cranes: (_biome, { weather, sunset, dawn, night }) => {
        if (night >= 0.6) return 0;
        const dusk = sunset > 0.2 || dawn > 0.2;
        return (dusk ? 2 : 0.75) * (weather === 'mist' ? 0.5 : 1);
    },
    fogbow: (biome, { weather, previous, night }) => {
        const wetBefore = previous === 'mist' || previous === 'drizzle' || weather === 'mist' || weather === 'drizzle';
        return (biome === 'oasis' || biome === 'canyon') && wetBefore && weather !== 'drizzle' && night < 0.3 ? 5 : 0;
    },
    caravan: (biome, { sunset, night, mood }) =>
        biome === 'desert' && (sunset > 0.3 || night > 0.35) ? (mood === 'Caravane des vents' ? 8 : 2) : 0,
    bloom: (biome, { previous, weather }) =>
        (biome === 'oasis' || biome === 'canyon') && previous === 'drizzle' && weather !== 'drizzle' ? 6 : 0,
    moonVeil: (biome, { weather, night }) =>
        biome === 'ruins' && night > 0.15 && (weather === 'clear' || weather === 'mist' || weather === 'breeze')
            ? 3
            : 0,
    constellation: (biome, { weather, night, mood }) =>
        biome === 'ruins' && night > 0.15 && (weather === 'clear' || weather === 'breeze')
            ? mood === 'Veille des étoiles'
                ? 6
                : 2
            : 0,
    archChoir: (biome, { weather }) => (biome === 'ruins' && weather === 'breeze' ? 3 : 0),
});

// Eligibility weight of one event under conditions (0: not eligible).
function eventWeight(id: string, biome: string, conditions: Conditions) {
    const rule = Object.hasOwn(EVENT_RULES, id) ? EVENT_RULES[id] : undefined;
    return rule ? rule(biome, conditions) : 0;
}

const weights = new Float64Array(RARE_EVENT_IDS.length);
const eventIdAt = (index: number) => required(RARE_EVENT_IDS[index], 'RARE_EVENT_IDS[index]');
const weightAt = (index: number) => required(weights[index], 'event weight');

// The rare event of `act` under conditions sampled at its trigger, or null.
// Sandstorms and low visibility never host an event (it would not be seen).
export function eventPlan(
    seed: number,
    biome: string,
    act: number,
    conditions: Conditions | null | undefined
): string | null {
    if (!isEventSlot(seed, act) || !conditions) return null;
    if (conditions.weather === 'sandstorm' || (conditions.visibility ?? 1) < 0.6) return null;
    if (roll(seed, act, CHANNEL.fill) >= EVENT_FILL) return null;
    let total = 0;
    for (let index = 0; index < RARE_EVENT_IDS.length; index++) {
        weights[index] = eventWeight(eventIdAt(index), biome, conditions);
        total += weightAt(index);
    }
    if (total <= 0) return null;
    let target = roll(seed, act, CHANNEL.pick) * total;
    for (let index = 0; index < RARE_EVENT_IDS.length; index++) {
        target -= weightAt(index);
        if (target < 0 && weightAt(index) > 0) return eventIdAt(index);
    }
    for (let index = RARE_EVENT_IDS.length - 1; index >= 0; index--) if (weightAt(index) > 0) return eventIdAt(index);
    return null;
}

// Per-event deterministic variant roll (whale count, formation sizes...).
export function eventVariant(seed: number, act: number) {
    return roll(seed, act, CHANNEL.eventVariant);
}

// Visibility envelope of an event: smooth fade in, hold, smooth fade out.
export function eventEnvelope(age: number, seconds: number, fadeIn = 2.5, fadeOut = 3) {
    if (!(seconds > 0) || age < 0 || age >= seconds) return 0;
    return smooth(age, 0, fadeIn) * (1 - smooth(age, seconds - fadeOut, seconds));
}
