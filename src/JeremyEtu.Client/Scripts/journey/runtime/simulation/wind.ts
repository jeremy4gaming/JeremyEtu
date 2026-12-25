import { FLOW, WIND_HEAD_MAX } from '../../world-sequence.ts';
import type { RunMode } from '../../run-mode.ts';
import { clamp } from '../../../shared/math.ts';
import type { WeatherState } from '../../weather.ts';

export const WIND_TAIL_MAX = 0.14;

/** In u/s², negative against the rider. The wind only pushes on the sand, and never in Zen. */
export function windAcceleration(weather: Pick<WeatherState, 'headwind'> | null, mode: RunMode, grounded: boolean) {
    if (!grounded || mode === 'zen' || !weather) return 0;
    const wind = clamp(weather.headwind, -1, 1);
    return wind > 0 ? -WIND_HEAD_MAX * wind : WIND_TAIL_MAX * Math.abs(wind);
}

// Applies the wind to a travel speed; never pushes below the floor or above the cap
// (a speed already outside them, e.g. the floor itself, is left as it is).
// floor / cap: the run's travel profile (default: Libre / Voyage).
export function windSpeed(speed: number, acceleration: number, delta: number, floor = FLOW.floor, cap = FLOW.cap) {
    if (acceleration === 0) return speed;
    const next = speed + acceleration * delta;
    return acceleration < 0 ? Math.max(Math.min(speed, floor), next) : Math.min(Math.max(speed, cap), next);
}
