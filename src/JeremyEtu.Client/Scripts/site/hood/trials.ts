// The search of a robot, kept try by try so that it can be shown again.
import type { Course } from '../../immersive/gameplay.ts';
import { posesOf } from '../../immersive/motion.ts';
import type { Pose } from '../../immersive/motion.ts';
import { findRun } from '../../immersive/search.ts';
import type { Point } from '../../immersive/search.ts';
import { cut } from './trace.ts';

export interface Trial {
    /** From the choice that started this try. */
    way: readonly Point[];
    nodes: readonly number[];
    crashed: boolean;
    /** Button of the whole run, and its step when this try starts. */
    button: readonly number[];
    firstStep: number;
    /** Steps played by the tries before this one. */
    before: number;
}

export interface Search {
    course: Course;
    trials: readonly Trial[];
    /** Steps played by all the tries. */
    steps: number;
    button: readonly number[];
}

/** The most careful robot of the game: it moves at the last moment. */
const REACH = 0.6;

export function search(course: Course): Search {
    const trials: Trial[] = [];
    let steps = 0;
    const { button } = findRun({
        course,
        reach: REACH,
        onTry(way, run) {
            const played = way.length - 1;
            trials.push({
                way,
                nodes: cut(way),
                crashed: !run.alive,
                button: [...run.button],
                firstStep: run.step - played,
                before: steps,
            });
            steps += played;
        },
    });
    return { course, trials, steps, button };
}

/** Milliseconds that this device takes to find the way. */
export function time(course: Course) {
    const start = performance.now();
    findRun({ course, reach: REACH });
    return performance.now() - start;
}

export interface Path {
    points: readonly Point[];
    nodes: readonly number[];
    /** The vehicle at each step. */
    poses: readonly Pose[];
}

/** A whole run, from the start line. */
export function pathOf(course: Course, button: readonly number[]): Path {
    const poses = posesOf(course, button);
    const points = poses.map(({ x, y }): Point => [x, y]);
    return { points, nodes: cut(points), poses };
}
