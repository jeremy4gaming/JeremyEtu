// Rider presentation derived from the simulation: slope tilt, air rotation,
// charge squash, the wipeout tumble and the R2 poses (rail crouch, grab reach,
// handheld wing). Called from each fixed step and on reset. The Rider asset
// hooks (userData.setWing / setGrab) are optional: missing nodes are no-ops.
// R3 gust cue: on sand, a weather gust (state.weather.gust, may be absent) leans
// the rider a little into a headwind (forward) or back with a tailwind; off in Zen.
// Horizons 3.0 V4 (VfxAgent) trick poses, through the optional rider hook
// userData.setTrick(tuck, layout, stretch) (VfxRules.trickPoseTargets, eased here):
// « Salto » (front spin) tucks, « Salto arrière » (back spin) opens into a
// layout with the arms spread, a « Saisie tendue » stretches the grab (legs out,
// board tweaked, free arm high), a grab after a spin in the same air tucks.
import * as THREE from 'three/webgpu';
import { WIPEOUT_DURATION } from '../Combo.ts';
import { grabAmount, GRAB_POSE } from '../Features.ts';
import { trickPoseTargets, easeToward } from '../VfxRules.ts';
import { pathHeight } from './Track.ts';
import type { JourneyState as BaseJourneyState } from './State.ts';

const RIDER_SCALE = 1.35;
const RAIL_CROUCH = 0.45; // charge-equivalent crouch while riding stone
const WING_EASE = 6; // 1/s towards open/closed
const GUST_LEAN_HEAD = 0.085; // rad forward at a full headwind gust
const GUST_LEAN_TAIL = 0.045; // rad back at a full tailwind gust
const GUST_LEAN_EASE = 4; // 1/s

export interface TrickPose {
    tuck: number;
    layout: number;
    stretch: number;
}

export interface RiderWeather {
    gust?: number;
    headwind?: number;
}

export interface RiderHooks {
    setWing?: (open: boolean, amount: number) => void;
    setGrab?: (amount: number) => void;
    setTrick?: (tuck: number, layout: number, stretch: number) => void;
    animate?: (time: number, speed: number, grounded: boolean, crouch: number, vy: number, delta: number) => void;
}

// State fields written by the simulation that State.ts does not declare yet.
export type JourneyState = BaseJourneyState & { spinDir?: number; grabPoseTotal?: number; windLean?: number };

// Target lean (rad, rotation.z) for the current weather; 0 in the air, on rails, in Zen.
function gustLean(weather: RiderWeather | null | undefined, mode: string | undefined, onSand: boolean): number {
    if (!onSand || mode === 'zen' || !weather) return 0;
    const gust = weather.gust,
        headwind = weather.headwind;
    if (gust === undefined || !(gust > 0)) return 0;
    const amount = Math.min(1, gust);
    return (headwind ?? 0) < 0 ? GUST_LEAN_TAIL * amount : -GUST_LEAN_HEAD * amount;
}

// Reused input / target objects (no allocation per step).
const poseInput = {
    grounded: true,
    wing: false,
    pressed: false,
    spinDir: 0,
    wipeout: 0,
    grab: 0,
    grabTotal: GRAB_POSE,
    grabBase: GRAB_POSE,
};
const poseTarget = { tuck: 0, layout: 0, stretch: 0 };

// Eased trick pose weights in state.trickPose { tuck, layout, stretch } (delta 0 snaps).
function updateTrickPose(state: JourneyState, delta: number, grab: number): TrickPose {
    const pose = (state.trickPose ??= { tuck: 0, layout: 0, stretch: 0 });
    poseInput.grounded = !!state.grounded || !!state.rail;
    poseInput.wing = state.wing === true;
    poseInput.pressed = !!state.pressed;
    poseInput.spinDir = state.spinDir ?? 0;
    poseInput.wipeout = state.wipeout ?? 0;
    poseInput.grab = grab;
    poseInput.grabTotal = state.grabPoseTotal ?? GRAB_POSE;
    trickPoseTargets(poseInput, poseTarget);
    if (delta === 0) {
        pose.tuck = poseTarget.tuck;
        pose.layout = poseTarget.layout;
        pose.stretch = poseTarget.stretch;
    } else {
        pose.tuck = easeToward(pose.tuck, poseTarget.tuck, delta);
        pose.layout = easeToward(pose.layout, poseTarget.layout, delta);
        pose.stretch = easeToward(pose.stretch, poseTarget.stretch, delta);
    }
    return pose;
}

type Rider = NonNullable<JourneyState['rider']>;

// Ease the wing amount towards open/closed; returned for the wing hook.
function easeWing(state: JourneyState, opening: boolean, delta: number): number {
    let amount = opening
        ? Math.min(1, (state.wingAmount ?? 0) + delta * WING_EASE)
        : Math.max(0, (state.wingAmount ?? 0) - delta * WING_EASE);
    if (delta === 0 && !opening) amount = 0;
    state.wingAmount = amount;
    return amount;
}

function grabFor(state: JourneyState): number {
    return state.wipeout > 0 ? 0 : grabAmount(state.grabPose ?? 0, state.grabPoseTotal);
}

// Eases the gust lean (state.windLean) towards its target; snaps on delta 0.
function easeWindLean(state: JourneyState, lean: number, delta: number): number {
    return delta === 0
        ? lean
        : (state.windLean ?? 0) + (lean - (state.windLean ?? 0)) * Math.min(1, delta * GUST_LEAN_EASE);
}

function riderTime(state: JourneyState): number {
    return state.environment?.shared.time.value ?? 0;
}

// Slope of the sand path under the rider (rise over the 0.6 u run around x).
function pathSlope(state: JourneyState): number {
    return (pathHeight(state, state.x + 0.3) - pathHeight(state, state.x - 0.3)) / 0.6;
}

// Wipeout: the existing transform finishes the over-rotation as a forward
// roll to upright, low and squashed, rising as control returns.
function wipeoutPose(state: JourneyState, rider: Rider) {
    const progress = 1 - state.wipeout / WIPEOUT_DURATION;
    const ease = 1 - (1 - progress) ** 3;
    rider.rotation.z = Math.atan(pathSlope(state)) * 0.75 + state.wipeoutAngle - state.wipeoutSpan * ease;
    rider.position.y += Math.sin(Math.min(1, progress * 1.6) * Math.PI) * 0.22;
    rider.scale.x = RIDER_SCALE * (1.14 - 0.14 * ease);
    rider.scale.y = RIDER_SCALE * (0.76 + 0.24 * ease);
}

// Board tilt: on stone it lies along the rail; on sand it follows 3/4 of the slope.
function applyTilt(state: JourneyState, rider: Rider, rail: JourneyState['rail'], windLean: number, delta: number) {
    if (!state.grounded) {
        rider.rotation.z = state.rotation;
        return;
    }
    const tilt = (rail ? Math.atan(rail.slope) : Math.atan(pathSlope(state)) * 0.75) + windLean;
    // A finished full turn is equivalent to a near-zero angle; interpolate
    // along the short arc instead of visibly unwinding a flip on the ground.
    const difference = Math.atan2(Math.sin(tilt - rider.rotation.z), Math.cos(tilt - rider.rotation.z));
    rider.rotation.z = tilt - difference * (1 - Math.min(1, delta * 12));
}

function applyScale(state: JourneyState, rider: Rider, crouch: number, delta: number) {
    if (state.grounded && crouch > 0) {
        rider.scale.y = RIDER_SCALE * (1 - crouch * 0.18);
        rider.scale.x = RIDER_SCALE * (1 + crouch * 0.08);
    } else {
        rider.scale.x = THREE.MathUtils.lerp(rider.scale.x, RIDER_SCALE, Math.min(1, delta * 12));
        rider.scale.y = THREE.MathUtils.lerp(rider.scale.y, RIDER_SCALE, Math.min(1, delta * 12));
    }
}

export function updateRider(state: JourneyState, delta: number) {
    if (!state.rider) return;
    const rider = state.rider;
    const hooks = rider.userData;
    const opening = state.wing === true;
    // The eased amount is computed before the optional hook call so state stays up to date without it.
    const wingAmount = easeWing(state, opening, delta);
    hooks['setWing']?.(opening, wingAmount);
    const grab = grabFor(state);
    hooks['setGrab']?.(grab);
    if (hooks['setTrick']) {
        const trick = updateTrickPose(state, delta, grab);
        hooks['setTrick'](trick.tuck, trick.layout, trick.stretch);
    }
    rider.position.set(state.x, state.y + (RIDER_SCALE - 1) * 0.43, 1);
    if (state.wipeout > 0) {
        wipeoutPose(state, rider);
        hooks['animate']?.(riderTime(state), state.speed, false, 0, 0, delta);
        return;
    }
    const rail = state.rail;
    const lean = gustLean(state.weather, state.mode, state.grounded && !rail);
    const windLean = easeWindLean(state, lean, delta);
    state.windLean = windLean;
    applyTilt(state, rider, rail, windLean, delta);
    const crouch = rail ? Math.max(RAIL_CROUCH, state.charge) : state.charge;
    applyScale(state, rider, crouch, delta);
    hooks['animate']?.(
        riderTime(state),
        state.speed,
        state.grounded,
        state.grounded ? crouch : state.charge,
        state.vy,
        delta
    );
}
