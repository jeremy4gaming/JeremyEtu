// Cuts the time of the screen into steps of the same length. A screen shows an image when it can; the rules only
// know steps, so the same run gives the same end everywhere.
import { STEP } from './gameplay.ts';

export interface RunClock {
    /** Next step to play. */
    step: number;
    /** Seconds already shown that no step has played yet. */
    owed: number;
    /** Time of the last image, in milliseconds. */
    shownAt: number;
}

/** After a longer wait, the game slows down instead of jumping ahead. */
export const LONGEST_FRAME = 0.1;

export const createClock = (shownAt = 0): RunClock => ({ step: 0, owed: 0, shownAt });

/** Plays the steps that an image owes, as long as `play` agrees to go on. */
export function advance(clock: RunClock, elapsed: number, play: (step: number) => boolean) {
    clock.owed += Math.min(elapsed, LONGEST_FRAME);
    let running = true;
    while (running && clock.owed >= STEP) {
        clock.owed -= STEP;
        running = play(clock.step);
        clock.step += 1;
    }
}

/** Step under way at this moment: a press between two images still falls on its own step. */
export function stepAt({ step, owed, shownAt }: RunClock, time: number) {
    const since = Math.min(Math.max(time - shownAt, 0) / 1000, LONGEST_FRAME);
    return step + Math.floor((owed + since) / STEP);
}
