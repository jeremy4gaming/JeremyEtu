// The rider of the drawing while nobody plays: small hops down the dunes, longer jumps off the crests and now
// and then a turn in the air. It only presses and lets go, like a visitor.
import { terrainSlope } from '../../journey/terrain.ts';
import { STEP } from '../../journey/world-sequence.ts';
import { TURN } from '../../shared/math.ts';
import { forecast, onCrest, press, release } from './ride.ts';
import type { Ride } from './ride.ts';

/** Above this speed it stops pushing, so that the jumps stay inside the drawing. */
const CRUISE = 15;
/** Seconds on the sand between two jumps. */
const REST = 0.7;
const HOP_CHARGE = 0.35;

export interface Autopilot {
    /** Seconds on the sand since the last landing. */
    rolled: number;
    jumps: number;
    /** Radians to turn during this jump. */
    turn: number;
}

export const createAutopilot = (): Autopilot => ({ rolled: 0, jumps: 0, turn: 0 });

/** One decision before each step of the ride. */
export function decide(pilot: Autopilot, ride: Ride) {
    if (ride.grounded) roll(pilot, ride);
    else if (ride.held && ride.turned >= pilot.turn) release(ride);
}

function roll(pilot: Autopilot, ride: Ride) {
    pilot.rolled += STEP;
    const hop = pilot.jumps % 3 === 0;
    if (ride.held) {
        if (hop ? ride.charge > HOP_CHARGE : ride.charge > 0.2 && onCrest(ride)) leap(pilot, ride);
        return;
    }
    if (pilot.rolled < REST || ride.recovery > 0) return;
    const slope = terrainSlope(ride.level, ride.x);
    if (hop ? slope < -0.12 : ride.speed < CRUISE ? slope < -0.05 : slope > 0.15) press(ride);
}

function leap(pilot: Autopilot, ride: Ride) {
    release(ride);
    pilot.rolled = 0;
    pilot.jumps++;
    const seconds = forecast(ride).points.length / 30;
    pilot.turn = pilot.jumps % 3 === 0 && seconds > 1.4 ? TURN * 0.96 : 0;
    if (pilot.turn > 0) press(ride);
}
