// The guaranteed line (used when building and in the tests), and the arc of a release.
import {
    nextTravelSpeed,
    launchSpeed,
    launchAheadSlope,
    launchVelocity,
    airGravity,
    FACE_LOOKBACK,
} from '../world-sequence.ts';
import type { TravelProfile } from '../world-sequence.ts';
import { HOLD_WIND, RIDER_FOOT, SIM_DT } from './constants.ts';
import { slopeOf } from './heights.ts';
import type { HeightFn, HolderRun, Launch } from './types.ts';

// The guaranteed line (build time and tests): a rider holding from `x0` at the
// travel floor, under the worst headwind, to `xRelease` — the same order of
// operations as step of simulation.ts (slope at x, speed, then x). Speed dynamics are
// monotone in the initial speed, so any holder arriving faster does better.
export function holderRun(heightAt: HeightFn, x0: number, xRelease: number, profile: TravelProfile): HolderRun {
    let x = x0,
        v = profile.floor,
        held = 0;
    for (let guard = 0; x < xRelease && guard < 20000; guard++) {
        v = nextTravelSpeed(v, slopeOf(heightAt, x), true, SIM_DT, true, profile);
        v = Math.max(Math.min(v, profile.floor), v - HOLD_WIND * SIM_DT);
        x += v * SIM_DT;
        held += SIM_DT;
    }
    return { x, v, charge: Math.min(1, held * 1.8) };
}

// Release of a holder (jump of simulation.ts without the perfect bonus: conservative).
// Like launchSlope of simulation.ts, slopes past `voidFrom` (a chasm's lip) read level.
export function holderLaunch(heightAt: HeightFn, run: HolderRun, profile: TravelProfile, voidFrom = Infinity): Launch {
    const slopeAt = (at: number) => (at > voidFrom ? 0 : slopeOf(heightAt, at));
    const { x, v, charge } = run;
    const slope = slopeAt(x);
    const vx = launchSpeed(v, charge, profile.cap);
    const ahead = launchAheadSlope(slopeAt, x, vx);
    const back = v * FACE_LOOKBACK;
    const face = Math.max(0, slope, slopeAt(x - back * 0.5), slopeAt(x - back));
    return { x, y: heightAt(x) + RIDER_FOOT, vx, vy: launchVelocity(v, slope, charge, ahead, face, false) };
}

// Airborne arc (Simulation's order: speed, x, gravity, y). Calls visit(x, y, vy)
// each step until it returns true or 1200 steps; returns the last { x, y, vy }.
export function flyArc(launch: Launch, profile: TravelProfile, visit: (x: number, y: number, vy: number) => boolean) {
    let x = launch.x,
        y = launch.y,
        vy = launch.vy,
        v = launch.vx;
    for (let guard = 0; guard < 1200; guard++) {
        v = nextTravelSpeed(v, 0, false, SIM_DT, false, profile);
        x += v * SIM_DT;
        vy -= airGravity(v) * SIM_DT;
        y += vy * SIM_DT;
        if (visit(x, y, vy)) break;
    }
    return { x, y, vy };
}
