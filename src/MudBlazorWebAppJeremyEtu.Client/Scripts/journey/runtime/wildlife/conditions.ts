// Wildlife conditions and fauna planning, read once per frame from the environment,
// the weather and the act (pure reads, plan refresh on act or seed change).
import { required } from '../../../shared/required.ts';
import { dayFactor, dominantWeather, faunaPlan, weatherWeight } from '../../Wildlife.ts';
import type { Conditions, FaunaPlan } from '../../Wildlife.ts';
import { ACT_LENGTH, biomeKind, worldAct } from '../../WorldSequence.ts';
import type { JourneyLevel, JourneyState } from '../State.ts';
import { levelAt, terrainHeight } from '../Track.ts';
import { MAX_SKINKS, jitter } from './constants.ts';
import type { WildlifeSystem } from './types.ts';

export function readConditions(state: JourneyState, wildlife: WildlifeSystem, act: number) {
    const c = wildlife.conditions,
        weather = state.weather ?? null;
    readSky(state, c);
    c.weather = dominantWeather(weather);
    c.visibility = weather && Number.isFinite(weather.visibility) ? weather.visibility : 1;
    const slot = (act - 1) & 7;
    c.previous =
        act > 0 && wildlife.memoryTag[slot] === act - 1 ? required(wildlife.memory[slot], 'memory[slot]') : 'clear';
    readWeatherWeights(wildlife, weather, c);
}

function readSky(state: JourneyState, c: Conditions) {
    const clock = state.environment?.clock;
    c.night = clock?.night ?? state.environment?.shared?.nightFactor?.value ?? 0;
    c.sunset = clock?.sunset ?? 0;
    c.dawn = clock?.dawn ?? 0;
}

function readWeatherWeights(wildlife: WildlifeSystem, weather: JourneyState['weather'], c: Conditions) {
    wildlife.stormW = weatherWeight(weather, 'sandstorm');
    wildlife.mistW = weatherWeight(weather, 'mist');
    wildlife.drizzleW = weatherWeight(weather, 'drizzle');
    wildlife.dayW = dayFactor(c.night);
    wildlife.haze = Math.max(0, Math.min(0.6, (1 - c.visibility) * 0.9));
}

// The dominant weather in the middle of each act, for "after the rain" events.
export function recordWeather(wildlife: WildlifeSystem, act: number, local: number) {
    const slot = act & 7;
    if (local >= ACT_LENGTH / 2 && wildlife.memoryTag[slot] !== act) {
        wildlife.memoryTag[slot] = act;
        wildlife.memory[slot] = wildlife.conditions.weather;
    }
}

function moodAt(state: JourneyState, level: JourneyLevel, x: number) {
    if (state.sequence?.actAt) return state.sequence.actAt(x).name ?? '';
    return worldAct(level.id, x).name;
}

export function planAct(
    state: JourneyState,
    wildlife: WildlifeSystem,
    seed: number,
    act: number,
    fallback: JourneyLevel
) {
    const plan = wildlife.plan,
        c = wildlife.conditions;
    const mid = act * ACT_LENGTH + ACT_LENGTH / 2;
    const level = levelAt(state, mid) ?? fallback;
    const fresh = plan.act !== act || wildlife.seed !== seed;
    c.mood = moodAt(state, level, mid);
    faunaPlan(seed, biomeKind(level.id), act, c, plan);
    wildlife.seed = seed;
    wildlife.planWeather = c.weather;
    wildlife.perchGround = plan.perch ? terrainHeight(state, plan.perchX) : 0;
    for (let index = 0; index < plan.skinks && index < MAX_SKINKS; index++) {
        wildlife.skinkGround[index] = terrainHeight(state, skinkX(plan, index));
        if (fresh) wildlife.skinkDart[index] = -1;
    }
}

// A planned count at a density (0..1]: at least one when any was planned.
export function scaled(count: number, density: number) {
    return density >= 1 || count <= 0 ? count : Math.max(1, Math.round(count * density));
}

export function skinkX(plan: FaunaPlan, index: number) {
    return plan.skinkX + index * 3.1 + jitter(index + 20, 0) * 1.2;
}
