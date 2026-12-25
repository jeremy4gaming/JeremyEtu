// How exact a press has to be. Nothing on a course is tighter than this, and the obstacles are as large as it allows.
import { STEPS_PER_BEAT } from '../../Scripts/immersive/gameplay.ts';
import { required } from '../../Scripts/shared/required.ts';

/** Milliseconds in which each press may fall, from difficulty 1 to 10. */
const WINDOWS = [210, 195, 180, 165, 150, 135, 120, 105, 95, 85];

/** Steps by which a press may come before its beat, or after it. */
export function leewayOf(difficulty: number, tempo: number) {
    const half = required(WINDOWS[difficulty - 1], `difficulty ${difficulty}`) / 2;
    return Math.floor((half / 60_000) * tempo * STEPS_PER_BEAT);
}

export const STEPS_PER_SIGN = STEPS_PER_BEAT / 2;
/** A press on a cube or a ball. */
export const TAP_STEPS = STEPS_PER_BEAT / 4;
