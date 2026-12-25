// How much of the orchestra plays. The run asks for a level: a rise comes on the next beat, a fall waits until it has been
// asked for during a whole bar, then for a bar line. A single number goes from one level to the next, and each part comes
// and goes with it, in the volume of its notes: nothing is cut.
import { clamp01, lerp } from '../../shared/math.ts';
import type { Engine } from './engine.ts';
import type { Level, Part } from './parts.ts';
import type { Road } from './road.ts';

/** In metres per second: what brings the second and the third level, and under what they leave. */
export const SPEEDS = { 2: { enter: 14, leave: 12 }, 3: { enter: 24, leave: 21 } } as const;
/** In beats per level on the way up, in bars on the way down. */
const RISE = 1;
const FALL = 1;
/** What each level adds to the whole orchestra, in dB: it does not come in at full force. */
const FORCES = [-1, -2, 0, 0.5] as const;

/** `now` is the last answer: around a threshold, the level does not flicker. */
export function levelFor({ speed, chain, flow, fallen }: Road, now: Level, calm: boolean): Level {
    if (fallen) return 1;
    if (!calm && (flow || chain >= 4)) return 4;
    if (chain >= 2 || speed >= SPEEDS[3][now >= 3 ? 'leave' : 'enter']) return 3;
    return speed >= SPEEDS[2][now >= 2 ? 'leave' : 'enter'] ? 2 : 1;
}

/** Once per step, before its notes. */
export function advanceLevel({ cursor, storm, calm }: Engine, road: Road) {
    const { step, theme, level } = cursor;
    const { bar, beat } = theme.meter;
    const asked = levelFor(road, level, calm);
    cursor.patience = asked < level ? cursor.patience + 1 : 0;
    const falls = road.fallen || (cursor.patience > bar && step % bar === 0);
    if (step % beat === 0 && (asked > level || (asked < level && falls))) cursor.level = asked;
    cursor.intensity = glide(cursor.intensity, cursor.level, RISE / beat, FALL / (road.fallen ? beat : bar));
    cursor.menace = glide(cursor.menace, storm.tension, 1 / beat, 1 / bar);
}

const glide = (from: number, to: number, up: number, down: number) =>
    to > from ? Math.min(to, from + up) : Math.max(to, from - down);

/** In dB. */
export function forceOf(intensity: number) {
    const level = Math.floor(intensity);
    const [from = 0, to = from] = FORCES.slice(level - 1);
    return lerp(from, to, intensity - level);
}

/** From 0 to 1: how much of a part is heard at this intensity. */
export const shareOf = ({ from = 1, to = 4 }: Pick<Part, 'from' | 'to'>, intensity: number) =>
    Math.min(clamp01(intensity - from + 1), clamp01(to + 1 - intensity));
