// The same presses on six screens. Until December 2026, Immersive played one step per image, as long as the image:
// the same run then ended at another place on each screen.
import { advance, createClock } from '../../immersive/clock.ts';
import { STEPS_PER_BEAT, createPhysics, moveButton, playRun, stepRun } from '../../immersive/gameplay.ts';
import type { Course } from '../../immersive/gameplay.ts';
import { progressPercent } from '../../immersive/progress.ts';
import type { Point } from '../../immersive/search.ts';
import { required } from '../../shared/required.ts';
import { cut } from './trace.ts';

/** Images per second. */
export const SCREENS = [30, 60, 75, 120, 144, 240] as const;

/** What the game does of the time between two images: one step as long as it, or several of the same length. */
export type Timing = 'image' | 'fixed';

/** A course, the beats per minute of its song, and what the button does. */
export interface Attempt {
    course: Course;
    tempo: number;
    button: readonly number[];
}

export interface Run {
    points: readonly Point[];
    nodes: readonly number[];
    /** Points per second. */
    rate: number;
    finished: boolean;
    percentage: number;
}

export function playOnScreen({ course, tempo, button }: Attempt, hertz: number, timing: Timing): Run {
    const points: Point[] = [];
    const physics = createPhysics();
    const beatsPerImage = tempo / 60 / hertz;
    let next = 0;
    let alive = true;

    const running = () => alive && physics.x < course.length;
    /** `now` counts steps of the game, whole or not. */
    const play = (now: number, beats?: number) => {
        points.push([physics.x, physics.y]);
        for (let step = button[next]; step !== undefined && step <= now + 1e-6; step = button[next]) {
            moveButton(physics);
            next += 1;
        }
        alive = stepRun(physics, course.around(physics.x), undefined, beats);
        return running();
    };

    if (timing === 'fixed') {
        const clock = createClock(tempo);
        while (running()) advance(clock, 1 / hertz, (step) => play(step));
    } else {
        for (let shown = 0; play(shown * beatsPerImage * STEPS_PER_BEAT, beatsPerImage);) shown += 1;
    }
    points.push([physics.x, physics.y]);
    return {
        points,
        nodes: cut(points),
        rate: timing === 'fixed' ? stepsPerSecond(tempo) : hertz,
        finished: alive,
        percentage: progressPercent(physics.x, course.length),
    };
}

export const stepsPerSecond = (tempo: number) => (tempo / 60) * STEPS_PER_BEAT;

/** The run that this button gives, by the rules that the server plays again. */
export function replay({ course, tempo, button }: Attempt): Run & { x: number; steps: number } {
    const points: Point[] = [];
    const { finished, steps, physics } = playRun(course, button, ({ x, y }) => points.push([x, y]));
    const percentage = progressPercent(physics.x, course.length);
    return { points, nodes: cut(points), rate: stepsPerSecond(tempo), finished, percentage, steps, x: physics.x };
}

/** Seconds of the game that a run takes. */
export const secondsOf = ({ points, rate }: Run) => (points.length - 1) / rate;

/** Where the runner is, `seconds` after the start. */
export function stateAt({ points, rate, finished }: Run, seconds: number) {
    const last = points.length - 1;
    const index = Math.min(Math.floor(seconds * rate + 1e-6), last);
    return {
        index,
        point: required(points[index], 'point'),
        crashed: index === last && !finished,
    };
}
