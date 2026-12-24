import { FLOW } from '../../world-sequence.ts';
import type { RunMode } from '../../run-mode.ts';

export const WIND_HEAD_MAX = 0.22; // u/s², = flat ground friction ("slightly slower")
export const WIND_TAIL_MAX = 0.14;

// Wind acceleration (u/s², negative = slowing) for a grounded rider on sand.
// Pure and bounded: a missing/partial weather object or Zen gives 0.
export function windAcceleration(weather: { headwind?: unknown } | null | undefined, mode: RunMode, grounded: boolean) {
    if (!grounded || mode === 'zen' || !weather) return 0;
    const headwind = weather.headwind;
    if (!(headwind === headwind) || typeof headwind !== 'number' || headwind === 0) return 0; // NaN / absent
    return headwind > 0 ? -WIND_HEAD_MAX * Math.min(1, headwind) : WIND_TAIL_MAX * Math.min(1, -headwind);
}

// Applies the wind to a travel speed; never pushes below the floor or above the cap
// (a speed already outside them, e.g. the floor itself, is left as it is).
// floor / cap: the run's travel profile (default: Libre / Voyage).
export function windSpeed(speed: number, acceleration: number, delta: number, floor = FLOW.floor, cap = FLOW.cap) {
    if (acceleration === 0) return speed;
    const next = speed + acceleration * delta;
    return acceleration < 0 ? Math.max(Math.min(speed, floor), next) : Math.min(Math.max(speed, cap), next);
}
