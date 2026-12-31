// Rider presentation derived from the simulation: slope tilt, air rotation,
// charge squash, the wipeout tumble and the trick poses (rail crouch, grab reach,
// handheld wing). Called from each fixed step and on reset.
// Gust cue: on sand, a weather gust (state.weather.gust, may be absent) leans
// the rider a little into a headwind (forward) or back with a tailwind; off in Zen.
// Trick poses (trickPoseTargets of vfx-rules.ts, eased here):
// « Salto » (front spin) tucks, « Salto arrière » (back spin) opens into a
// layout with the arms spread, a « Saisie tendue » stretches the grab (legs out,
// board tweaked, free arm high), a grab after a spin in the same air tucks.
import * as THREE from 'three/webgpu';
import { WIPEOUT_DURATION } from '../combo.ts';
import { grabAmount, GRAB_POSE } from '../features.ts';
import { RIDER_Z, easeToward, trickPoseTargets } from '../vfx-rules.ts';
import { pathSlope } from './track.ts';
import { RIDER_SCALE } from '../rider/rig.ts';
import type { JourneyState } from './state.ts';

/** Speed that the scarf believes in when nothing moves. */
const IDLE_WIND = 12;
const RAIL_CROUCH = 0.45; // charge-equivalent crouch while riding stone
const WING_EASE = 6; // 1/s towards open/closed
const GUST_LEAN_HEAD = 0.085; // rad forward at a full headwind gust
const GUST_LEAN_TAIL = 0.045; // rad back at a full tailwind gust
const GUST_LEAN_EASE = 4; // 1/s

interface TrickPose {
    tuck: number;
    layout: number;
    stretch: number;
}

interface RiderWeather {
    gust?: number;
    headwind?: number;
}

// Target lean (rad, rotation.z) for the current weather; 0 in the air, on rails, in Zen.
function gustLean(weather: RiderWeather | null, mode: string | undefined, onSand: boolean): number {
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
    const pose = state.trickPose;
    poseInput.grounded = state.grounded || !!state.rail;
    poseInput.wing = state.wing;
    poseInput.pressed = state.pressed;
    poseInput.spinDir = state.spinDir;
    poseInput.wipeout = state.wipeout;
    poseInput.grab = grab;
    poseInput.grabTotal = state.grabPoseTotal;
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
        ? Math.min(1, state.wingAmount + delta * WING_EASE)
        : Math.max(0, state.wingAmount - delta * WING_EASE);
    if (delta === 0 && !opening) amount = 0;
    state.wingAmount = amount;
    return amount;
}

function grabFor(state: JourneyState): number {
    return state.wipeout > 0 ? 0 : grabAmount(state.grabPose, state.grabPoseTotal);
}

// Eases the gust lean (state.windLean) towards its target; snaps on delta 0.
function easeWindLean(state: JourneyState, lean: number, delta: number): number {
    return delta === 0 ? lean : state.windLean + (lean - state.windLean) * Math.min(1, delta * GUST_LEAN_EASE);
}

function riderTime(state: JourneyState): number {
    return state.environment?.shared.time.value ?? 0;
}

// Wipeout: the existing transform finishes the over-rotation as a forward
// roll to upright, low and squashed, rising as control returns.
function wipeoutPose(state: JourneyState, rider: Rider) {
    const progress = 1 - state.wipeout / WIPEOUT_DURATION;
    const ease = 1 - (1 - progress) ** 3;
    rider.rotation.z = Math.atan(pathSlope(state, state.x)) * 0.75 + state.wipeoutAngle - state.wipeoutSpan * ease;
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
    const tilt = (rail ? Math.atan(rail.slope) : Math.atan(pathSlope(state, state.x)) * 0.75) + windLean;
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

/** On the menus, no run moves the rider: the wind does. */
export function breathe(state: JourneyState, delta: number) {
    state.rider?.userData.animate(riderTime(state), IDLE_WIND, true, 0, 0, delta);
}

/** A blow, that `updateRider` lets go of. */
export function squashRider({ rider }: JourneyState, across: number, up: number) {
    rider?.scale.set(RIDER_SCALE * across, RIDER_SCALE * up, RIDER_SCALE);
}

export function updateRider(state: JourneyState, delta: number) {
    if (!state.rider) return;
    const rider = state.rider;
    const pose = rider.userData;
    pose.setWing(easeWing(state, state.wing, delta));
    const grab = grabFor(state);
    pose.setGrab(grab);
    const { tuck, layout, stretch } = updateTrickPose(state, delta, grab);
    pose.setTrick(tuck, layout, stretch);
    rider.position.set(state.x, state.y + (RIDER_SCALE - 1) * 0.43, RIDER_Z);
    if (state.wipeout > 0) {
        wipeoutPose(state, rider);
        pose.animate(riderTime(state), state.speed, false, 0, 0, delta);
        return;
    }
    const rail = state.rail;
    const lean = gustLean(state.weather, state.mode, state.grounded && !rail);
    const windLean = easeWindLean(state, lean, delta);
    state.windLean = windLean;
    applyTilt(state, rider, rail, windLean, delta);
    const crouch = rail ? Math.max(RAIL_CROUCH, state.charge) : state.charge;
    applyScale(state, rider, crouch, delta);
    pose.animate(
        riderTime(state),
        state.speed,
        state.grounded,
        state.grounded ? crouch : state.charge,
        state.vy,
        delta
    );
}
