import { airGravity, gapAt, skywayHeight, skywayProfileHeight } from '../../WorldSequence.ts';
import { GRAB_MAX, GRAB_POSE, GRAB_REWIND, RIDER_FOOT, THERMAL_EDGE, isGrabTap } from '../../Features.ts';
import { course, terrainHeight } from '../Track.ts';
import { grabFeedback } from '../Feedback.ts';
import { playSfx } from '../Audio.ts';
import { ONBOARD } from '../Onboarding.ts';
import type { JourneyState } from '../State.ts';
import { DIVE_WINDOW, GRAB_POSE_STRETCH } from './constants.ts';
import { emit } from './events.ts';
import { closeWing, openWing, thermalNear } from './wing.ts';
import type { SimState } from './types.ts';

const DIVE_STEP = 1 / 120;
const STRETCH_VY = 2.5; // u/s: a grab tapped with |vy| <= this is « tendue »
const GRAB_LOCK_SPIN = 0.3; // rad spun before a grab tap: the direction stays locked

// --- Press grammar (mechanics.md §2.1) ---
export function trackPress(state: SimState, delta: number) {
    if (state.pressed) {
        if (state.holdTime === 0) beginPress(state, true);
        state.holdTime += delta;
    } else if (state.holdTime > 0) {
        endPress(state);
    }
}

export function beginPress(state: SimState, allowWing: boolean) {
    state.pressAir = !state.grounded;
    state.pressWing = false;
    state.diving = false;
    state.pressGround = Infinity;
    if (!state.pressAir) return;
    state.pressAirTime = state.airTime;
    state.pressRotation = state.rotation;
    state.pressAngle = Math.atan2(Math.sin(state.rotation), Math.cos(state.rotation));
    // A new press cancels a grab pose (and its rewind) and spins as before.
    state.grabPose = 0;
    state.grabRewind = 0;
    if (state.wing) return;
    // Only a press made inside a column opens the wing (rule 1).
    const thermal = allowWing ? thermalNear(state, THERMAL_EDGE) : null;
    if (thermal) {
        openWing(state, thermal);
        state.pressWing = true;
        return;
    }
    // V6 « plongée »: too close to the ground to finish a turn → a dive.
    state.pressGround = timeToGround(state, DIVE_WINDOW);
    if (state.pressGround < DIVE_WINDOW) state.diving = true;
}

// V6: a press held from the ground into the air without a jump (roll-off) is
// judged like an air press made now: a dive when touchdown is under DIVE_WINDOW.
export function carriedDive(state: SimState) {
    if (state.pressed) state.diving = timeToGround(state, DIVE_WINDOW) < DIVE_WINDOW;
}

// V6: seconds until the current ballistic arc touches the surface under the
// rider (ground, or the deck it is above), or Infinity beyond `limit` s. Once
// per air press (≤ 90 terrain samples), never per step.
function timeToGround(state: SimState, limit: number) {
    const source = course(state);
    let x = state.x,
        y = state.y,
        vy = state.vy;
    const speed = state.speed,
        gravity = airGravity(speed);
    const start = terrainHeight(state, x);
    const deckStart = skywayProfileHeight(source, x, start);
    const onDeck = deckStart !== null && state.y >= deckStart + RIDER_FOOT - 0.05;
    for (let t = 0; t < limit; t += DIVE_STEP) {
        vy -= gravity * DIVE_STEP;
        y += vy * DIVE_STEP;
        x += speed * DIVE_STEP;
        if (gapAt(source, x)) continue;
        const ground = terrainHeight(state, x);
        const deck = onDeck ? skywayHeight(source, x, ground) : null;
        if (y <= (deck ?? ground) + RIDER_FOOT) return t + DIVE_STEP;
    }
    return Infinity;
}

export function endPress(state: SimState) {
    const held = state.holdTime;
    state.holdTime = 0;
    state.diving = false;
    if (state.grounded || !state.pressAir) return;
    if (state.wing) {
        const glide = closeWing(state);
        emit(state, 'glide:end', glide);
        return;
    }
    if (!state.pressWing && state.grabs < GRAB_MAX && isGrabTap(state.pressAirTime, state.pressAngle, held))
        startGrab(state);
}

function startGrab(state: SimState) {
    state.onboard |= ONBOARD.grab;
    state.grabs++;
    // Flow V3: a grab at the apex is « tendue » (held longer: more risk, more points).
    const stretch = Math.abs(state.vy) <= STRETCH_VY;
    if (stretch) state.stretchGrabs++;
    state.grabPose = stretch ? GRAB_POSE_STRETCH : GRAB_POSE;
    state.grabPoseTotal = state.grabPose;
    // The spin gained during the tap is eased back to the angle at the press
    // (in the tap's own direction); a tap that was the first spin of the air
    // does not lock the direction.
    const dir = state.spinDir || -1;
    state.grabRewindDir = dir;
    state.grabRewind = Math.max(0, dir * (state.rotation - state.pressRotation));
    state.grabRewindRate = state.grabRewind / GRAB_REWIND;
    if (state.airRotation - state.grabRewind < GRAB_LOCK_SPIN) state.spinDir = 0;
    state.grabHand ^= 1;
    grabFeedback(state);
    playSfx(state, 'grab', { hand: state.grabHand, stretch }); // Flow V4 audio
}

// Orchestrator hook (optional): a release while airborne, before resetInput.
// Evaluates a grab tap / wing fold at once, so a tap shorter than one fixed
// step still counts. Without it the next step sees the release edge instead.
export function releaseInAir(base: JourneyState) {
    const state = base as SimState;
    if (state.grounded || state.rail || !state.playing || state.finished) return;
    if (state.holdTime === 0) {
        if (!state.pressed) return;
        beginPress(state, false);
    }
    endPress(state);
}
