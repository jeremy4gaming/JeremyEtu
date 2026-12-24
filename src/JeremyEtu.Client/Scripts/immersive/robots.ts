// Robots: opponents when nobody else is online. A robot really plays the level, with the physics of the player
// (gameplay.ts): its jumps are searched once when the level loads, then its run is played again.
import type { Object3D } from 'three/webgpu';
import { WORLD } from './config.ts';
import { STEP, playRun } from './gameplay.ts';
import { nextPlayerRotation } from './motion.ts';
import { findJumps } from './search.ts';
import type { RobotPlan } from './search.ts';

export interface RobotPath {
    /** Steps at which the robot jumps: enough to play its run again. */
    jumps: number[];
    /** x, y, rotation and gravity direction at every step. */
    frames: Float32Array;
    finished: boolean;
}

export interface RobotPose {
    x: number;
    y: number;
    rotation: number;
    gravityDirection: number;
}

export interface RobotRunner {
    name: string;
    color: string;
    /** Seconds of advance on the player; negative = starts behind. */
    headStart: number;
    path: RobotPath;
    group: Object3D;
    character: Object3D;
    pose: RobotPose;
    running: boolean;
}

const FIELDS = 4;

/** The run of a robot, from the start line to its end. */
export function planRobot(plan: RobotPlan): RobotPath {
    const { jumps, finished } = findJumps(plan);
    const frames: number[] = [];
    let rotation = 0;
    playRun(plan, jumps, ({ x, y, gravityDirection, grounded }) => {
        rotation = nextPlayerRotation(rotation, grounded, STEP);
        frames.push(x, y, rotation, gravityDirection);
    });
    return { jumps, frames: Float32Array.from(frames), finished };
}

/** Pose `time` seconds after the robot's own start; false once its run is over. */
export function robotPose(path: RobotPath, time: number, pose: RobotPose): boolean {
    const last = path.frames.length / FIELDS - 1;
    // Before its start, a robot runs up behind the line.
    const cursor = Math.max(0, time / STEP);
    const index = Math.min(Math.floor(cursor), last);
    const next = Math.min(index + 1, last);
    const blend = Math.min(cursor - index, 1);
    const at = (field: number) => {
        const from = path.frames[index * FIELDS + field] ?? 0;
        return from + ((path.frames[next * FIELDS + field] ?? from) - from) * blend;
    };
    pose.x = at(0) + Math.min(0, time) * WORLD.runSpeed;
    pose.y = at(1);
    pose.rotation = at(2);
    pose.gravityDirection = path.frames[index * FIELDS + 3] ?? 1;
    return cursor < last;
}
