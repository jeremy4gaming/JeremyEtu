import { FLOAT_SPEED, SPEED_CAP } from './travel.ts';

// A jump always leaves the slope under the board: the launch keeps the charged
// impulse, but on a climb (now or a short look-ahead further on) it is raised
// to the ground's own climb rate plus JUMP_MIN_LIFT. Gentle slopes are
// unchanged; a steep terrace can no longer outrun a tap jump and swallow it.
export const JUMP_MIN_LIFT = 6;
export const JUMP_LOOKAHEAD = 0.1;
// Flow V1: above FLOAT_SPEED a second look-ahead sample (0.2 s) also counts, so
// a 40 u/s jump at the foot of a steep climb still reads as a hop. At 7.2–20 m/s
// launches are unchanged (Story.js places crest memories with one sample).
const JUMP_LOOKAHEAD_FAST = 0.2;

// Climb ahead of a launch: slope at +JUMP_LOOKAHEAD s and, when fast, at
// +JUMP_LOOKAHEAD_FAST s. `slopeAt(x)` reads the launch route.
export function launchAheadSlope(slopeAt: (x: number) => number, x: number, travel: number) {
    const near = slopeAt(x + travel * JUMP_LOOKAHEAD);
    return travel > FLOAT_SPEED ? Math.max(near, slopeAt(x + travel * JUMP_LOOKAHEAD_FAST)) : near;
}

// Flow launch (V1): the up-face just ridden is carried into the jump along its
// tangent (big speed on a kicker = big air), and a release inside the crest
// window is « parfait ». faceSlope = steepest climb over the last FACE_LOOKBACK
// seconds (so a release on the crest itself still carries its face).
export const LAUNCH_CARRY = 0.6; // share of the face climb rate (slope × speed) carried
export const LAUNCH_VY_MAX = 18; // carried lift never pushes a launch above this
export const FACE_LOOKBACK = 0.12; // s behind the rider read as the up-face
export const CREST_EARLY = 0.1; // s: a crest this close ahead is inside the window ...
export const CREST_LATE = 0.06; // ... or this far behind
const CREST_FACE_MIN = 0.06; // a real climb leads to the crest
const CREST_TURN = -0.02; // ... and the ground turns down after it
export const PERFECT_LIFT = 2.5; // u/s of vy for a perfect release
export const PERFECT_SPEED = 1.5; // u/s of travel speed for a perfect release

// behindSlope: slope CREST_LATE s behind; aheadSlope: slope CREST_EARLY s ahead.
export function isCrestRelease(behindSlope: number, aheadSlope: number) {
    return behindSlope >= CREST_FACE_MIN && aheadSlope <= CREST_TURN;
}

// The charge adds a little travel speed, up to the live cap (a speed already
// above it, during a cap bonus, is kept).
export function launchSpeed(speed: number, charge: number, cap: number = SPEED_CAP) {
    return Math.max(speed, Math.min(cap, speed + charge * 1.1));
}

// Four-argument calls are the historical launch (bit for bit below the old
// 28 cap; Story.js and the reachability tests use them for 7.2–20 m/s
// placements). The flow terms only add lift, bounded by LAUNCH_VY_MAX.
export function launchVelocity(
    speed: number,
    slope: number,
    charge: number,
    aheadSlope: number = slope,
    faceSlope: number = 0,
    perfect: boolean = false
) {
    const impulse = 9 + charge * 5.8 + Math.max(0, -slope) * 1.4 + Math.min(2, speed * 0.07);
    const launch = launchSpeed(speed, charge);
    const climb = Math.max(0, slope, aheadSlope) * launch;
    const base = Math.max(impulse, climb + JUMP_MIN_LIFT);
    const bonus = LAUNCH_CARRY * Math.max(0, faceSlope) * launch + (perfect ? PERFECT_LIFT : 0);
    if (!(bonus > 0)) return base;
    return Math.max(base, Math.min(base + bonus, LAUNCH_VY_MAX));
}
