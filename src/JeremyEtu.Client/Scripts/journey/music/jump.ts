// What a jump does to the score. Its big drums and its basses stop; its tempo bends for the landing to fall on the beat, or
// at least on an eighth; the drums roll louder and louder before it; then the beat starts again from there, with the board.
import { bendTo } from './clock.ts';
import { strike } from './cues.ts';
import type { Desk } from './desks.ts';
import type { Engine, Step } from './engine.ts';
import { above } from './notation.ts';
import type { Road } from './road.ts';
import { chordAt, chordLeft, sectionOf, type Theme } from './theme.ts';

/** In seconds. Under the first, a jump is only a bump: nothing stops for it. Under the second, nothing announces its end. */
const LEAST = 0.7;
const LEAST_ROLL = 1.2;
/** In seconds: a landing that close to a step is on it. */
const TOUCH = 0.04;
/** How long the drums roll. */
const ROLL_BEATS = 2;

/** A jump, as a step sees it. In seconds. */
export interface Jump {
    /** From the step to the landing. Infinite when nothing tells it. */
    readonly left: number;
    readonly whole: number;
}

/** The first beat from a step on. */
const beatFrom = (step: number, { meter: { beat } }: Theme) => Math.ceil(step / beat) * beat;

/** Once per step, before its notes. `late` is how long the step still has to wait before it is heard. */
export function followJump({ cursor }: Engine, { flight }: Road, late: number): Jump | null {
    const last = cursor.jump;
    // A landing that nothing had foreseen has just happened.
    const jump = flight
        ? { left: flight.left - late, whole: flight.since + flight.left }
        : { left: -late, whole: last?.whole ?? 0 };
    const flies = flight !== null && jump.left > TOUCH && (last !== null || jump.whole >= LEAST);
    cursor.jump = flies ? jump : null;
    if (flies) return jump;
    if (!last) return null;
    cursor.step = beatFrom(cursor.step, cursor.theme);
    return jump;
}

export const jumpPulse = ({ step, theme, jump }: Engine['cursor'], pulse: number) =>
    jump && Number.isFinite(jump.left) ? bendTo(jump.left, pulse, step, theme.meter) : pulse;

/** The drums roll, then strike as the board touches the sand, harder after a long jump. */
export function playJump(e: Engine, jump: Jump, { chord, pulse }: Step) {
    const { cursor } = e;
    const { climb, step, theme, time } = cursor;
    const { left, whole } = jump;
    if (!climb) roll(e, jump, chord.bass, pulse);
    if (left >= pulse + TOUCH) return;
    const at = time + left;
    const force = Math.min(0, (whole - 2) * 4);
    if (climb) {
        strike(e, at, chord, climb.left * pulse, force);
        return;
    }
    // The basses have the chord that starts there.
    const section = sectionOf(cursor);
    const landing = left > TOUCH ? beatFrom(step + 1, theme) : step;
    strike(e, at, chordAt(section, landing), chordLeft(section, landing) * pulse, force);
}

function roll({ cursor, voices }: Engine, { left, whole }: Jump, bass: number, pulse: number) {
    const { theme, intensity, time: at } = cursor;
    const { beat, eighth } = theme.meter;
    const steps = Math.round(left / pulse);
    if (whole < LEAST_ROLL || intensity < 1.5 || steps < 1 || steps > beat * ROLL_BEATS) return;
    const near = 1 - (steps - 1) / (beat * ROLL_BEATS);
    const hit = (desk: Desk, note: number | null, gain: number) => voices.play({ desk, note, at, length: pulse, gain });
    hit('snare', null, -24 + 14 * near + (steps % 2 ? 0 : 2));
    if (steps % eighth === 0) hit('timpani', above(43, bass), -18 + 12 * near);
    if (steps <= 3) hit('tenor', null, -7 - steps);
}
