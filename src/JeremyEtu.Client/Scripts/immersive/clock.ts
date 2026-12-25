// Cuts the time of the screen into steps of the same length. A screen shows an image when it can; the rules only
// know steps, so the same run gives the same end everywhere.
import { createFramePacer, paceFrame } from '../shared/frame-pacer.ts';
import { STEPS_PER_BEAT } from './gameplay.ts';

export interface RunClock {
    /** Seconds of a step: the song decides. */
    readonly stepLength: number;
    /** Next step to play. */
    step: number;
    /** Seconds already shown that no step has played yet; below 0, the run has not started. */
    owed: number;
    /** Time of the last image, in milliseconds. */
    shownAt: number;
}

/** After a longer wait, the game slows down instead of jumping ahead. */
const LONGEST_FRAME = 0.1;

/** A run that starts `wait` seconds after the last image. */
export const createClock = (tempo: number, shownAt = 0, wait = 0): RunClock => ({
    stepLength: 60 / tempo / STEPS_PER_BEAT,
    step: 0,
    owed: -wait,
    shownAt,
});

/** Plays the steps that an image owes, as long as `play` agrees to go on. */
export function advance(clock: RunClock, elapsed: number, play: (step: number) => boolean) {
    clock.owed += elapsed;
    let running = true;
    while (running && clock.owed >= clock.stepLength) {
        clock.owed -= clock.stepLength;
        running = play(clock.step);
        clock.step += 1;
    }
}

/** Step under way at this moment: a press between two images still falls on its own step. */
export function stepAt({ step, owed, shownAt, stepLength }: RunClock, time: number) {
    const since = Math.min(Math.max(time - shownAt, 0) / 1000, LONGEST_FRAME);
    return step + Math.max(0, Math.floor((owed + since) / stepLength));
}

/** Seconds since the first beat of the song, at the last image. */
export const timeOf = ({ step, owed, stepLength }: RunClock) => step * stepLength + owed;

/** What the pacer sets aside comes back by this share at each image: nobody sees it. */
const GIVEN_BACK = 0.1;

/** Tells how long each image lasts, without the jitter of the screen and without drifting from the song. */
export function createStopwatch() {
    const pacer = createFramePacer();
    let aside = 0;
    return (elapsed: number) => {
        const paced = Math.min(paceFrame(pacer, elapsed), LONGEST_FRAME);
        aside += Math.min(elapsed, LONGEST_FRAME) - paced;
        const back = aside * GIVEN_BACK;
        aside -= back;
        return paced + back;
    };
}
