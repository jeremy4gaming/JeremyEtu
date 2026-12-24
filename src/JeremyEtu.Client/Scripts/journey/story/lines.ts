import {
    GRAVITY,
    railY,
    railHopVelocity,
    railExitVelocity,
    cadenceWindow,
    thermalAt,
    thermalLift,
    wingVertical,
    wingSpeed,
} from '../features.ts';
import type { Rail as StoryRail, Thermal as StoryThermal } from '../features.ts';
import { CANONICAL_SPEED } from './constants.ts';
import type { StoryWorld } from './types.ts';
import { RIDER_FOOT, STEP } from '../world-sequence.ts';

// Height of the canonical cadence hop (tap, in the middle of the window) at `x`.
export function cadenceArc(rail: StoryRail, x: number, speed = CANONICAL_SPEED) {
    const hopX = rail.x1 - cadenceWindow(speed) * 0.5;
    const t = (x - hopX) / speed;
    return railY(rail, hopX) + RIDER_FOOT + railHopVelocity(0, speed) * t - GRAVITY * 0.5 * t * t;
}

// Rolling off the rail end without a hop (the line that must miss).
export function rollOffArc(rail: StoryRail, x: number, speed = CANONICAL_SPEED) {
    const t = (x - rail.x1) / speed;
    return railY(rail, rail.x1) + RIDER_FOOT + railExitVelocity(rail, speed) * t - GRAVITY * 0.5 * t * t;
}

// Canonical wing line through a column: tap jump 4 u before it at the reference
// speed, a new press on entry, held until `untilX`. Returns the rider y there
// (or null if the line lands first).
export function wingLine(
    world: StoryWorld,
    thermal: StoryThermal,
    untilX: number,
    speed = CANONICAL_SPEED,
    lead = 4
): number | null {
    let x = thermal.x0 - lead,
        v = speed;
    let y = world.ground(x) + RIDER_FOOT,
        vy = 9 + Math.min(2, v * 0.07);
    let wing = false;
    for (let guard = 0; guard < 2400 && x < untilX; guard++) {
        const inside = wing && thermalAt(thermal, x, y, 0);
        if (wing) v = wingSpeed(v, inside, STEP);
        x += v * STEP;
        if (!wing) {
            vy -= GRAVITY * STEP;
            y += vy * STEP;
            if (x >= thermal.x0 && thermalAt(thermal, x, y, 0)) wing = true;
        } else {
            vy = wingVertical(vy, inside, inside ? thermalLift(thermal, y) : 0, STEP);
            y += vy * STEP;
        }
        if (y <= world.ground(x) + RIDER_FOOT) return null;
    }
    return y;
}
