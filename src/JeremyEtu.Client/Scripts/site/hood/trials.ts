// The search of a robot, kept try by try so that it can be shown again.
import type { Course } from '../../immersive/gameplay.ts';
import { STEP, playRun } from '../../immersive/gameplay.ts';
import { nextPlayerRotation } from '../../immersive/motion.ts';
import { findJumps } from '../../immersive/search.ts';
import type { Point } from '../../immersive/search.ts';
import { cut } from './trace.ts';

export interface Trial {
    /** From the choice that started this try. */
    way: readonly Point[];
    nodes: readonly number[];
    crashed: boolean;
    /** Jumps of the whole run, and its step when this try starts. */
    jumps: readonly number[];
    firstStep: number;
    /** Steps played by the tries before this one. */
    before: number;
}

export interface Search {
    course: Course;
    trials: readonly Trial[];
    /** Steps played by all the tries. */
    steps: number;
    jumps: readonly number[];
}

/** The most careful robot of the game: it jumps at the last moment. */
const REACH = 0.6;

export function search(course: Course): Search {
    const trials: Trial[] = [];
    let steps = 0;
    const { jumps } = findJumps({
        ...course,
        reach: REACH,
        onTry(way, { alive, jumps: made, step }) {
            const played = way.length - 1;
            trials.push({
                way,
                nodes: cut(way),
                crashed: !alive,
                jumps: [...made],
                firstStep: step - played,
                before: steps,
            });
            steps += played;
        },
    });
    return { course, trials, steps, jumps };
}

/** Milliseconds that this device takes to find the way. */
export function time(course: Course) {
    const start = performance.now();
    findJumps({ ...course, reach: REACH });
    return performance.now() - start;
}

export interface Path {
    points: readonly Point[];
    nodes: readonly number[];
    /** Rotation of the cube at each step, in radians. */
    turns: readonly number[];
}

/** A whole run, from the start line. */
export function pathOf(course: Course, jumps: readonly number[]): Path {
    const points: Point[] = [];
    const turns: number[] = [];
    let turn = 0;
    playRun(course, jumps, ({ x, y, grounded }) => {
        turn = nextPlayerRotation(turn, grounded, STEP);
        points.push([x, y]);
        turns.push(turn);
    });
    return { points, nodes: cut(points), turns };
}
