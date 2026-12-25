// Framing and movement: what the camera shows, where it looks, how a vehicle turns. Pure functions.
import { WORLD } from './config.ts';
import { STEPS_PER_BEAT, playRun } from './gameplay.ts';
import type { Course, Physics } from './gameplay.ts';
import { clamp, clamp01, lerp, TURN } from '../shared/math.ts';

/** What the screen shows of a runner. */
export type Pose = Pick<Physics, 'x' | 'y' | 'size' | 'mode' | 'gravityDirection' | 'grounded'> & { rotation: number };

export const poseOf = ({ x, y, size, mode, gravityDirection, grounded }: Physics, rotation: number): Pose => ({
    x,
    y,
    size,
    mode,
    gravityDirection,
    grounded,
    rotation,
});

const STRIDE = WORLD.speed / STEPS_PER_BEAT;

/** Between two steps. Below 0, the run has not started: the runner comes from behind the line. */
export const between = (from: Pose, to: Pose, share: number): Pose => ({
    ...to,
    x: lerp(from.x, to.x, clamp01(share)) + Math.min(0, share) * STRIDE,
    y: lerp(from.y, to.y, clamp01(share)),
    rotation: lerp(from.rotation, to.rotation, clamp01(share)),
});

/** Share of the way to its new angle that a vehicle covers in a beat, at the start. */
const LANDING = 9;
const STEERING = { Ship: 12, Dart: 30, Saucer: 14 };
/** Share of its slope that a saucer takes. */
const SWAY = 0.3;

function ease(from: number, to: number, share: number) {
    const eased = lerp(from, to, Math.min(1, share));
    return Math.abs(eased - to) < 0.01 ? to : eased;
}

/**
 * A cube rolls in the air, a whole turn for a jump, and lands on its feet. A ball always rolls; the others point where
 * they go.
 */
export function nextRotation(rotation: number, physics: Physics, beats: number) {
    const { mode, size, speed, velocityY, grounded, gravityDirection } = physics;
    const upright = Math.round(rotation / TURN) * TURN;
    switch (mode) {
        case 'Ball':
            return rotation - ((2 * speed * beats) / size) * gravityDirection;
        case 'Cube':
            return grounded
                ? ease(rotation, upright, beats * LANDING)
                : rotation - ((TURN * beats) / size) * gravityDirection;
        case 'Bolt':
            return upright;
        default: {
            const slope = Math.atan2(velocityY, speed) * (mode === 'Saucer' ? SWAY : 1);
            return ease(rotation, upright + slope, beats * STEERING[mode]);
        }
    }
}

/** A runner at every step of a run. */
export function posesOf(course: Course, button: readonly number[]) {
    const poses: Pose[] = [];
    playRun(course, button, (physics) => {
        const rotation = nextRotation(poses.at(-1)?.rotation ?? 0, physics, 1 / STEPS_PER_BEAT);
        poses.push(poseOf(physics, rotation));
    });
    return poses;
}

/** What the camera shows, in world units. */
export interface ViewSize {
    width: number;
    height: number;
}

const IDEAL_WIDTH = 26;
const MIN_WIDTH = 15;
const MIN_HEIGHT = 12;
const MAX_HEIGHT = 17;

/** Same course seen on every screen, whatever its number of pixels. */
export function viewSize(pixelWidth: number, pixelHeight: number): ViewSize {
    const aspect = Math.max(pixelWidth, 1) / Math.max(pixelHeight, 1);
    const height = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, IDEAL_WIDTH / aspect));
    const width = height * aspect;
    return width >= MIN_WIDTH ? { width, height } : { width: MIN_WIDTH, height: MIN_WIDTH / aspect };
}

/** Where the camera looks. */
export interface Look {
    /** Point of the course at the centre of the screen. */
    x: number;
    y: number;
    /** Height that it goes to. */
    aim: number;
    /** 1: it looks down, and sees the top of the ground; -1: it looks up, at a ceiling. */
    tilt: number;
}

// The runner stands on the left of the screen: what matters is what comes next.
const LEAD = 0.3;
/** Share of the screen between its centre and the ground: a cube runs low, or high once the world is upside down. */
const LIFT = 0.22;
/** How far from the centre a runner may go. */
const REACH = 0.36;
/** How fast the camera goes to its height, per second: calmly, then faster and faster as it is far from it. */
const CALM = 2.2;
const HURRY = 11;
const LEAN = 7;

/**
 * Follows a runner. A jump does not move the camera, which waits for the landing; a flight does. The runner always stays
 * at the same place from left to right: a press depends on what is ahead.
 */
export function follow(look: Look | null, runner: Pose, view: ViewSize, delta: number): Look {
    const { x, y, mode, grounded, gravityDirection } = runner;
    const onFeet = y + view.height * LIFT * gravityDirection;
    const aim = mode === 'Cube' ? (grounded || !look ? onFeet : look.aim) : y;
    const lean = mode === 'Cube' ? gravityDirection : 0;
    const from = look ?? { y: aim, tilt: lean };
    const away = (aim - from.y) / (view.height * REACH);
    const eased = lerp(from.y, aim, 1 - Math.exp(-delta * (CALM + HURRY * away * away)));
    const room = view.height * REACH;
    return {
        x: x + view.width * LEAD,
        y: clamp(eased, y - room, y + room),
        aim,
        tilt: lerp(from.tilt, lean, 1 - Math.exp(-delta * LEAN)),
    };
}
