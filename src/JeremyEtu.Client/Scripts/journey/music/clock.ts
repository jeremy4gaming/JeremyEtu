// When the steps fall. The tempo follows the speed, and bends a little for a beat to fall where the run needs one: when
// the board touches the sand, or on the crest that ends an act.
import { clamp, clamp01, lerp } from '../../shared/math.ts';
import type { Meter } from './notation.ts';
import type { Theme } from './theme.ts';

/** In metres per second: the slowest tempo, then the fastest. */
const SPEEDS = { slow: 8, fast: 32 };
/** In seconds. A tempo that followed each hill would sway. */
const INERTIA = 2.5;
/** How far the tempo bends to reach a beat, then an eighth: an instant of it is heard less than a lost sixteenth. */
const BEND = { beat: 0.08, eighth: 0.14 };

/** The speed that the tempo follows, one step later. */
export const settle = (speed: number, now: number, pulse: number) => lerp(now, speed, Math.exp(-pulse / INERTIA));

/** The length of a step, in seconds. The tempo counts beats, from the slowest to the fastest. */
export function pulseOf({ tempo: [slow, fast], meter }: Pick<Theme, 'tempo' | 'meter'>, speed: number) {
    const drive = clamp01((speed - SPEEDS.slow) / (SPEEDS.fast - SPEEDS.slow));
    return 60 / lerp(slow, fast, drive) / meter.beat;
}

/** The length of a step for `steps` of them to last `seconds`, or as close to it as the tempo bends. */
export const bendOver = (seconds: number, steps: number, pulse: number) =>
    clamp(seconds / steps, pulse * (1 - BEND.beat), pulse * (1 + BEND.beat));

/** The same, for a beat to fall in `seconds`, or an eighth when no beat is close enough, or any step. */
export function bendTo(seconds: number, pulse: number, step: number, meter: Meter) {
    for (const count of ['beat', 'eighth'] as const) {
        const grid = meter[count];
        const first = grid - (step % grid);
        const steps = first + grid * Math.max(0, Math.round((seconds / pulse - first) / grid));
        if (Math.abs(seconds / steps / pulse - 1) <= BEND[count]) return seconds / steps;
    }
    return bendOver(seconds, Math.max(1, Math.round(seconds / pulse)), pulse);
}
