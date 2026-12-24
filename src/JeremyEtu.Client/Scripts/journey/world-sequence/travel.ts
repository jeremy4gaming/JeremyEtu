import type { RunMode } from '../run-mode.ts';
import type { TravelProfile } from './types.ts';

// The momentum. On the ground, holding dives: it adds a strong acceleration in a descent and costs a little on a climb.
// Letting go is the jump, so a rider who aims for the crest still holds up the next face. That is why the climb costs so
// little: a real cost would tax the very gesture that the game teaches, and an average player would crawl.
// A passive rider slowly loses speed, down to a floor that feels slow. Speeds are in world units per second, slopes in
// rise per horizontal unit. Zen is gentler: less friction, no cost on a climb nor at a landing.
export const SPEED_FLOOR = 5;
export const SPEED_CAP = 40;
export const FLOW: Readonly<TravelProfile> = Object.freeze({
    floor: SPEED_FLOOR,
    cap: SPEED_CAP,
    slopeGravity: 11, // u/s² per unit of slope, both ways
    friction: 0.3, // u/s² lost on the ground
    airDrag: 0.055, // u/s² lost in the air
    pumpDown: 11, // extra u/s² per unit of downslope while holding
    pumpUp: 1, // extra loss per unit of upslope while holding
    capEase: 6, // u/s² back to the cap when above it (a bonus ended)
    landGain: 0.5,
    landGainMax: 6, // landing on a down-face turns the fall into speed
    landLoss: 0.2,
    landLossMax: 2, // landing into an up-face costs speed
});
// Voyage has a higher floor: its memories, rails and thermals are proven to be within reach from 7.2 u/s up, and a rider
// with a poor rhythm must reach them too.
export const VOYAGE_FLOW: Readonly<TravelProfile> = Object.freeze({ ...FLOW, floor: 7.2 });
export const ZEN_FLOW: Readonly<TravelProfile> = Object.freeze({
    floor: 7.2,
    cap: 32,
    slopeGravity: 11,
    friction: 0.22,
    airDrag: 0.055,
    pumpDown: 7,
    pumpUp: 0,
    capEase: 6,
    landGain: 0.5,
    landGainMax: 5,
    landLoss: 0,
    landLossMax: 0,
});

const PROFILES = { libre: FLOW, voyage: VOYAGE_FLOW, zen: ZEN_FLOW };

export const travelProfile = (mode: RunMode) => PROFILES[mode];

// The cap of the moment: Flow raises it by `bonus`.
export function speedCap(profile: Readonly<TravelProfile> = FLOW, bonus: number = 0) {
    return profile.cap + (bonus > 0 ? bonus : 0);
}

// Above the cap (a cap bonus just ended) speed eases down instead of snapping.
function capSpeed(speed: number, next: number, cap: number, ease: number, dt: number) {
    return next <= cap ? next : Math.max(cap, Math.min(next, speed - ease * dt));
}

export function nextTravelSpeed(
    speed: number,
    slope: number,
    grounded: boolean,
    dt: number,
    pumping: boolean = false,
    profile: Readonly<TravelProfile> = FLOW,
    capBonus: number = 0
) {
    let acceleration;
    if (grounded) {
        acceleration = -slope * profile.slopeGravity - profile.friction;
        if (pumping) acceleration += slope < 0 ? -slope * profile.pumpDown : -slope * profile.pumpUp;
    } else {
        acceleration = -profile.airDrag;
    }
    const next = capSpeed(speed, speed + acceleration * dt, speedCap(profile, capBonus), profile.capEase, dt);
    return Math.max(profile.floor, next);
}

// Touchdown speed change: the fall (vy < 0) is converted along the slope under
// the board. A down-face (vy · slope > 0) gives speed like Tiny Wings, flat
// ground changes nothing, an up-face costs speed. Bounded both ways; never
// pushes under the floor or over the cap (a speed already outside is kept).
export function landingSpeed(
    speed: number,
    vy: number,
    slope: number,
    profile: Readonly<TravelProfile> = FLOW,
    capBonus: number = 0
) {
    // A rising contact (ground climbing faster than the rider) converts nothing.
    if (!(vy < 0)) return speed;
    const conversion = vy * slope;
    if (conversion > 0) {
        const gain = Math.min(profile.landGainMax, conversion * profile.landGain);
        return Math.max(speed, Math.min(speedCap(profile, capBonus), speed + gain));
    }
    const loss = Math.min(profile.landLossMax, -conversion * profile.landLoss);
    return loss > 0 ? Math.max(Math.min(speed, profile.floor), speed - loss) : speed;
}

// Gravity in the air. Above FLOAT_SPEED a rider floats: it eases down to FLOAT_GRAVITY at the cap, so that a pumped
// launch hangs long enough for two or three turns without leaving the frame. Under it, it is constant: this is where the
// reach of memories, rails and relics is proven.
export const GRAVITY = 20;
export const FLOAT_SPEED = 20;
export const FLOAT_GRAVITY = 10;

export function airGravity(speed: number) {
    if (!(speed > FLOAT_SPEED)) return GRAVITY;
    const t = Math.min(1, (speed - FLOAT_SPEED) / (SPEED_CAP - FLOAT_SPEED));
    return GRAVITY + (FLOAT_GRAVITY - GRAVITY) * t;
}
