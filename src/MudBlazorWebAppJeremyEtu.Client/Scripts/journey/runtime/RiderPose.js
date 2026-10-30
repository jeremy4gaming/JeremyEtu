// @ts-check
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
import { WIPEOUT_DURATION } from '../Combo.js';
import { grabAmount, GRAB_POSE } from '../Features.js';
import { trickPoseTargets, easeToward } from '../VfxRules.js';
import { pathHeight } from './Track.js';

const RAIL_CROUCH = 0.45;     // charge-equivalent crouch while riding stone
const WING_EASE = 6;          // 1/s towards open/closed
const GUST_LEAN_HEAD = 0.085; // rad forward at a full headwind gust
const GUST_LEAN_TAIL = 0.045; // rad back at a full tailwind gust
const GUST_LEAN_EASE = 4;     // 1/s

/**
 * @typedef {object} TrickPose
 * @property {number} tuck
 * @property {number} layout
 * @property {number} stretch
 */

/**
 * @typedef {object} RiderWeather
 * @property {number} [gust]
 * @property {number} [headwind]
 */

/**
 * @typedef {object} RiderHooks
 * @property {(open: boolean, amount: number) => void} [setWing]
 * @property {(amount: number) => void} [setGrab]
 * @property {(tuck: number, layout: number, stretch: number) => void} [setTrick]
 * @property {(time: number, speed: number, grounded: boolean, crouch: number, vy: number, delta: number) => void} [animate]
 */

/**
 * State fields written by the simulation that State.js does not declare yet.
 * @typedef {import('./State.js').JourneyState & { spinDir?: number, grabPoseTotal?: number, windLean?: number }} JourneyState
 */

/**
 * Target lean (rad, rotation.z) for the current weather; 0 in the air, on rails, in Zen.
 * @param {RiderWeather | null | undefined} weather
 * @param {string | undefined} mode
 * @param {boolean} onSand
 */
export function gustLean(weather, mode, onSand) {
    if (!onSand || mode === 'zen' || !weather) return 0;
    const gust = weather.gust, headwind = weather.headwind;
    if (gust === undefined || !(gust > 0)) return 0;
    const amount = Math.min(1, gust);
    return (headwind ?? 0) < 0 ? GUST_LEAN_TAIL * amount : -GUST_LEAN_HEAD * amount;
}

// Reused input / target objects (no allocation per step).
const poseInput = { grounded: true, wing: false, pressed: false, spinDir: 0, wipeout: 0, grab: 0, grabTotal: GRAB_POSE, grabBase: GRAB_POSE };
const poseTarget = { tuck: 0, layout: 0, stretch: 0 };

/**
 * Eased trick pose weights in state.trickPose { tuck, layout, stretch } (delta 0 snaps).
 * @param {JourneyState} state
 * @param {number} delta
 * @param {number} grab
 * @returns {TrickPose}
 */
export function updateTrickPose(state, delta, grab) {
    const pose = state.trickPose ??= { tuck: 0, layout: 0, stretch: 0 };
    poseInput.grounded = !!state.grounded || !!state.rail;
    poseInput.wing = state.wing === true;
    poseInput.pressed = !!state.pressed;
    poseInput.spinDir = state.spinDir ?? 0;
    poseInput.wipeout = state.wipeout ?? 0;
    poseInput.grab = grab;
    poseInput.grabTotal = state.grabPoseTotal ?? GRAB_POSE;
    trickPoseTargets(poseInput, poseTarget);
    if (delta === 0) {
        pose.tuck = poseTarget.tuck; pose.layout = poseTarget.layout; pose.stretch = poseTarget.stretch;
    } else {
        pose.tuck = easeToward(pose.tuck, poseTarget.tuck, delta);
        pose.layout = easeToward(pose.layout, poseTarget.layout, delta);
        pose.stretch = easeToward(pose.stretch, poseTarget.stretch, delta);
    }
    return pose;
}

/**
 * @param {JourneyState} state
 * @param {number} delta
 */
export function updateRider(state, delta) {
    if (!state.rider) return;
    const riderScale = 1.35;
    const hooks = state.rider.userData;
    const opening = state.wing === true;
    state.wingAmount = opening
        ? Math.min(1, (state.wingAmount ?? 0) + delta * WING_EASE)
        : Math.max(0, (state.wingAmount ?? 0) - delta * WING_EASE);
    if (delta === 0 && !opening) state.wingAmount = 0;
    hooks.setWing?.(opening, state.wingAmount);
    const grab = state.wipeout > 0 ? 0 : grabAmount(state.grabPose ?? 0, state.grabPoseTotal);
    hooks.setGrab?.(grab);
    if (hooks.setTrick) {
        const trick = updateTrickPose(state, delta, grab);
        hooks.setTrick(trick.tuck, trick.layout, trick.stretch);
    }
    state.rider.position.set(state.x, state.y + (riderScale - 1) * 0.43, 1);
    if (state.wipeout > 0) {
        // Wipeout: the existing transform finishes the over-rotation as a forward
        // roll to upright, low and squashed, rising as control returns.
        const progress = 1 - state.wipeout / WIPEOUT_DURATION;
        const ease = 1 - (1 - progress) ** 3;
        const slope = (pathHeight(state, state.x + 0.3) - pathHeight(state, state.x - 0.3)) / 0.6;
        state.rider.rotation.z = Math.atan(slope) * 0.75 + state.wipeoutAngle - state.wipeoutSpan * ease;
        state.rider.position.y += Math.sin(Math.min(1, progress * 1.6) * Math.PI) * 0.22;
        state.rider.scale.x = riderScale * (1.14 - 0.14 * ease);
        state.rider.scale.y = riderScale * (0.76 + 0.24 * ease);
        hooks.animate?.(state.environment?.shared.time.value ?? 0, state.speed,
            false, 0, 0, delta);
        return;
    }
    const rail = /** @type {import('../Features.js').Rail | null} */ (state.rail ?? null);
    const lean = gustLean(state.weather, state.mode, state.grounded && !rail);
    state.windLean = delta === 0 ? lean
        : (state.windLean ?? 0) + (lean - (state.windLean ?? 0)) * Math.min(1, delta * GUST_LEAN_EASE);
    if (state.grounded) {
        // On stone the board lies along the rail; on sand it follows 3/4 of the slope.
        const tilt = (rail ? Math.atan(rail.slope)
            : Math.atan((pathHeight(state, state.x + 0.3) - pathHeight(state, state.x - 0.3)) / 0.6) * 0.75) + state.windLean;
        // A finished full turn is equivalent to a near-zero angle; interpolate
        // along the short arc instead of visibly unwinding a flip on the ground.
        const difference = Math.atan2(Math.sin(tilt - state.rider.rotation.z), Math.cos(tilt - state.rider.rotation.z));
        state.rider.rotation.z = tilt - difference * (1 - Math.min(1, delta * 12));
    } else {
        state.rider.rotation.z = state.rotation;
    }
    const crouch = rail ? Math.max(RAIL_CROUCH, state.charge) : state.charge;
    if (state.grounded && crouch > 0) {
        state.rider.scale.y = riderScale * (1 - crouch * 0.18);
        state.rider.scale.x = riderScale * (1 + crouch * 0.08);
    } else {
        state.rider.scale.x = THREE.MathUtils.lerp(state.rider.scale.x, riderScale, Math.min(1, delta * 12));
        state.rider.scale.y = THREE.MathUtils.lerp(state.rider.scale.y, riderScale, Math.min(1, delta * 12));
    }
    hooks.animate?.(state.environment?.shared.time.value ?? 0, state.speed,
        state.grounded, state.grounded ? crouch : state.charge, state.vy, delta);
}
