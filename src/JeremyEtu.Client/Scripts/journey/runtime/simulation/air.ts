import { airGravity } from '../../world-sequence.ts';
import { GRAB_TAP } from '../../features.ts';
import type { Thermal } from '../../features.ts';
import { AIR_SPIN_DELAY, AIR_SPIN_RATE, DIVE_GRAVITY } from './constants.ts';
import { airContact } from './landing.ts';
import { integrateWing } from './wing.ts';
import type { RouteEntry, StepFrame } from './types.ts';
import type { JourneyState } from '../state.ts';

const REVERSE_SPIN_VY = 0; // u/s: a spin starting at or below this vy turns backward

export function stepAirborne(state: JourneyState, frame: StepFrame): RouteEntry {
    const prevY = integrateAir(state, frame.thermal, frame.delta);
    if (state.grabPose > 0) state.grabPose = Math.max(0, state.grabPose - frame.delta);
    return airContact(state, frame, prevY);
}

function integrateAir(state: JourneyState, thermal: Thermal | null, delta: number) {
    return state.wing ? integrateWing(state, thermal, delta) : integrateBallistic(state, delta);
}

// Ballistic flight: gravity, air spin while held, grab tap rewind. Returns the previous y.
function integrateBallistic(state: JourneyState, delta: number) {
    // Fast riders float (20 u/s² up to 20 m/s, see airGravity).
    // A dive press (« plongée ») never spins; held past a tap it falls a little faster.
    const diving = state.diving && state.pressed;
    const gravity = airGravity(state.speed) * (diving && state.holdTime > GRAB_TAP ? DIVE_GRAVITY : 1);
    state.vy -= gravity * delta;
    state.y += state.vy * delta;
    if (state.pressed && !diving && state.airTime > AIR_SPIN_DELAY) spinAir(state, delta);
    if (state.grabRewind > 0) rewindGrab(state, delta);
    return state.y - (state.vy + gravity * delta) * delta;
}

function spinAir(state: JourneyState, delta: number) {
    // Rising, it turns forward; after the apex, backward: the direction then holds until the ground.
    if (state.spinDir === 0) state.spinDir = state.vy > REVERSE_SPIN_VY ? -1 : 1;
    const turn = AIR_SPIN_RATE * delta;
    state.rotation += state.spinDir * turn;
    state.airRotation += turn;
}

function rewindGrab(state: JourneyState, delta: number) {
    const back = Math.min(state.grabRewind, state.grabRewindRate * delta);
    state.grabRewind -= back;
    state.rotation -= state.grabRewindDir * back;
    state.airRotation -= back;
}
