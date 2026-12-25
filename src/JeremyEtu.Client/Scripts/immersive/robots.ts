// Robots: opponents when nobody else is online. A robot really plays the course, with the rules of the player
// (gameplay.ts): its run is searched once, when the course opens, then shown again.
import { clamp } from '../shared/math.ts';
import { required } from '../shared/required.ts';
import { between, posesOf } from './motion.ts';
import type { Figure } from './meshes/figure.ts';
import type { Pose } from './motion.ts';
import { findRun } from './search.ts';
import type { RobotPlan } from './search.ts';

export interface RobotPath {
    /** The robot at every step. */
    poses: readonly Pose[];
    finished: boolean;
}

/** A robot on the course. */
export interface RobotRunner {
    name: string;
    color: string;
    path: RobotPath;
    figure: Figure;
    /** Steps by which it leads the player at the start. */
    ahead: number;
    /** Where it is in its own run. */
    step: number;
}

/** The run of a robot, from the start line to its end. */
export function planRobot(plan: RobotPlan): RobotPath {
    const { button, finished } = findRun(plan);
    return { poses: posesOf(plan.course, button), finished };
}

/** The robot at this step of its own run; before its start, it comes from behind the line. */
export function robotPose({ poses }: RobotPath, step: number): Pose {
    const last = poses.length - 1;
    const index = clamp(Math.floor(step), 0, last);
    const at = (place: number) => required(poses[Math.min(place, last)], 'step of a robot');
    return between(at(index), at(index + 1), step - index);
}

export const isOver = ({ poses }: RobotPath, step: number) => step >= poses.length - 1;
