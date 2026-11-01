import type { TravelProfile } from './types.ts';

// --- Horizons 3.0 « Flow » momentum (wave V1, PhysicsAgent) -----------------
// One button, Tiny Wings / Alto feel. Grounded, holding = « plonger / pomper »:
// pressing into a descent adds a strong acceleration, holding on a climb costs a
// little (skilled play: hold in the dips, release at the crest). Holding never
// brakes any more. A passive rider slowly bleeds speed; the floor is low enough
// that a bad rhythm genuinely feels slow, the cap high enough to feel earned.
// Speed is world units per second; slope is rise per horizontal unit.
// Profiles are frozen constants (no per-step allocation). Zen keeps today's
// gentleness: floor 7.2, friction 0.22, no climb cost, no landing loss.
// V6 (GameplayAgent, ISS-042): release = jump, so the intended rhythm (hold
// down the dip *and up the next face*, release at the crest) always holds on
// the climb. The V1 climb cost (pumpUp 5) was therefore a tax on exactly that
// technique: a rider pumping symmetric hills gained 9·|s| on the way down and
// paid 5·s on the (slower, longer) way up, so the pump roughly broke even and
// average players sat at the 5 u/s floor for the first minute. The climb cost
// is now token (« en perd un peu »), the dive a bit stronger and the up-face
// landing loss softer; the skill ceiling stays in crest timing (perfect
// launch), down-face landings, tricks and Flow.
export const SPEED_FLOOR = 5;
export const SPEED_CAP = 40;
export const FLOW: Readonly<TravelProfile> = Object.freeze({
    floor: SPEED_FLOOR,
    cap: SPEED_CAP,
    slopeGravity: 11, // u/s² per unit of slope, both ways (unchanged)
    friction: 0.3, // u/s² grounded rolling loss (was 0.22)
    airDrag: 0.055, // u/s² airborne (unchanged)
    pumpDown: 11, // extra u/s² per unit of downslope while holding (V1: 9)
    pumpUp: 1, // extra loss per unit of upslope while holding (V1: 5)
    capEase: 6, // u/s² decay toward the cap when above it (a bonus ended)
    landGain: 0.5,
    landGainMax: 6, // landing onto a down-face converts the fall
    landLoss: 0.2,
    landLossMax: 2, // landing into an up-face costs speed (V1: 0.45 / 5)
});
// Voyage: the same controls and losses, but the historical 7.2 floor, so every
// reachability guarantee (memories, rails, thermals: proven from 7.2 m/s up)
// holds even for a rider with a poor rhythm.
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

// 'libre' (and any unknown mode) → FLOW, 'voyage' → VOYAGE_FLOW, 'zen' → ZEN_FLOW.
export function travelProfile(mode: string) {
    return mode === 'zen' ? ZEN_FLOW : mode === 'voyage' ? VOYAGE_FLOW : FLOW;
}

// The live cap. `bonus` is the later « Flow mode » hook (state.speedCapBonus).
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

// Airborne gravity. Up to FLOAT_SPEED it is the historical 20 u/s² (every
// reachability guarantee measured at 7.2–20 m/s — Story memories, rails,
// relics — is untouched). Faster riders float: gravity eases to FLOAT_GRAVITY
// at the cap, so a pumped launch hangs long enough for doubles and triples
// without leaving the frame as high as a 20 u/s² arc would.
export const GRAVITY = 20;
export const FLOAT_SPEED = 20;
export const FLOAT_GRAVITY = 10;

export function airGravity(speed: number) {
    if (!(speed > FLOAT_SPEED)) return GRAVITY;
    const t = Math.min(1, (speed - FLOAT_SPEED) / (SPEED_CAP - FLOAT_SPEED));
    return GRAVITY + (FLOAT_GRAVITY - GRAVITY) * t;
}
