// The way down the home page: the scroll says how far the rider should be, and the rider goes there on the same dunes as
// the game of the first screen. Fast enough over a crest, the board leaves the sand.
import { terrainHeight, terrainSlope } from '../../journey/terrain.ts';
import { RIDER_FOOT, STEP } from '../../journey/world-sequence.ts';
import { clamp, clamp01, lerp, smooth } from '../../shared/math.ts';
import { settle } from './scene.ts';
import type { Scene } from './scene.ts';

/** A place of the page: at `scroll` pixels, the rider is `distance` metres from the start. */
export interface Stop {
    readonly scroll: number;
    readonly distance: number;
}

const FASTEST = 70;
const GRAVITY = 24;
/** Upward speed at most, so that a flick of the wheel does not throw the rider out of the sheet. */
const HIGHEST = 9;
/** Further than this, the page was not scrolled but opened there. */
const ELSEWHERE = 110;

/** The rider lingers at each stop, and hurries between two of them. */
export function distanceAt(stops: readonly Stop[], scroll: number) {
    let before: Stop = { scroll: 0, distance: 0 };
    for (const stop of stops) {
        if (scroll < stop.scroll) {
            const share = clamp01((scroll - before.scroll) / (stop.scroll - before.scroll));
            return lerp(before.distance, stop.distance, share * 0.4 + smooth(share) * 0.6);
        }
        before = stop;
    }
    return before.distance;
}

/** Metres a second, below zero on the way back up. */
export interface Glide {
    pace: number;
}

/** One step of the way down, towards `target`. */
export function glide(scene: Scene, move: Glide, target: number) {
    const { ride } = scene;
    const gap = target - ride.x;
    if (Math.abs(gap) > ELSEWHERE) {
        settleAt(scene, target);
        return;
    }
    move.pace += (clamp(gap * 7, -FASTEST, FASTEST) - move.pace) * (1 - Math.exp(-STEP * 12));
    if (Math.abs(move.pace) < 0.02) move.pace = 0;
    // The short way back after a stop too long does not turn the rider round.
    if (move.pace > 1) scene.facing = 1;
    else if (move.pace < -6) scene.facing = -1;
    ride.x += move.pace * STEP;
    ride.speed = Math.abs(move.pace);
    ride.vy -= GRAVITY * STEP;
    ride.y += ride.vy * STEP;
    const ground = terrainHeight(ride.level, ride.x) + RIDER_FOOT;
    const slope = terrainSlope(ride.level, ride.x);
    ride.grounded = ride.y <= ground + 0.02;
    if (ride.grounded) {
        ride.y = ground;
        ride.vy = Math.min(HIGHEST, slope * move.pace);
    }
    const flight = move.pace === 0 ? 0 : clamp(ride.vy / move.pace, -0.7, 0.7);
    scene.time += STEP;
    settle(scene, ride.grounded ? slope : flight);
}

/** Puts the rider down at once: a page opened in its middle, or a visitor who asked for less motion. */
export function settleAt(scene: Scene, x: number) {
    const { ride } = scene;
    Object.assign(ride, { x, y: terrainHeight(ride.level, x) + RIDER_FOOT, vy: 0, speed: 0, grounded: true });
    scene.camera = ride.y - RIDER_FOOT;
    scene.tilt = Math.atan(terrainSlope(ride.level, x));
}
