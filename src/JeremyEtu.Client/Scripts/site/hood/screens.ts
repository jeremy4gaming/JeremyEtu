// The same presses on six screens. Until December 2026, Immersive played one step per image, as long as the image:
// the same run then ended at another place on each screen.
import { advance, createClock } from '../../immersive/clock.ts';
import { STEP, createPhysics, jump, playRun, stepRun } from '../../immersive/gameplay.ts';
import type { Course } from '../../immersive/gameplay.ts';
import { createJumpInput, jumped, press, release, wantsJump } from '../../immersive/input.ts';
import { progressPercent } from '../../immersive/progress.ts';
import type { Point } from '../../immersive/search.ts';
import { required } from '../../shared/required.ts';
import { cut } from './trace.ts';

/** Images per second. */
export const SCREENS = [30, 60, 75, 120, 144, 240] as const;

/** What the game does of the time between two images: one step as long as it, or several of the same length. */
export type Timing = 'image' | 'fixed';

export interface Run {
    points: readonly Point[];
    nodes: readonly number[];
    /** Points per second. */
    rate: number;
    finished: boolean;
    percentage: number;
}

export function playOnScreen(course: Course, jumps: readonly number[], hertz: number, timing: Timing): Run {
    const points: Point[] = [];
    const physics = createPhysics();
    const input = createJumpInput();
    let next = 0;
    let alive = true;

    const running = () => alive && physics.x < course.length;
    /** `now` counts steps of the game, whole or not. */
    const play = (now: number, seconds: number) => {
        points.push([physics.x, physics.y]);
        for (let step = jumps[next]; step !== undefined && step <= now + 1e-6; step = jumps[next]) {
            press(input, step);
            release(input, step);
            next += 1;
        }
        if (wantsJump(input, now) && jump(physics)) jumped(input);
        alive = stepRun(physics, course.objects, undefined, seconds);
        return running();
    };

    const image = 1 / hertz;
    if (timing === 'fixed') {
        const clock = createClock();
        while (running()) advance(clock, image, (step) => play(step, STEP));
    } else {
        // Multiplied before it is divided: a whole step stays whole.
        for (let shown = 0; play(shown / STEP / hertz, image);) shown += 1;
    }
    points.push([physics.x, physics.y]);
    return {
        points,
        nodes: cut(points),
        rate: timing === 'fixed' ? 1 / STEP : hertz,
        finished: alive,
        percentage: progressPercent(physics.x, course.length),
    };
}

/** The run that these jumps give, by the rules that the server plays again. */
export function replay(course: Course, jumps: readonly number[]): Run & { x: number; steps: number } {
    const points: Point[] = [];
    const { finished, steps, physics } = playRun(course, jumps, ({ x, y }) => points.push([x, y]));
    const percentage = progressPercent(physics.x, course.length);
    return { points, nodes: cut(points), rate: 1 / STEP, finished, percentage, steps, x: physics.x };
}

/** Seconds of the game that a run takes. */
export const secondsOf = ({ points, rate }: Run) => (points.length - 1) / rate;

/** Where the cube is, `seconds` after the start. */
export function stateAt({ points, rate, finished }: Run, seconds: number) {
    const last = points.length - 1;
    const index = Math.min(Math.floor(seconds * rate + 1e-6), last);
    return {
        index,
        point: required(points[index], 'point'),
        over: index === last,
        crashed: index === last && !finished,
    };
}
