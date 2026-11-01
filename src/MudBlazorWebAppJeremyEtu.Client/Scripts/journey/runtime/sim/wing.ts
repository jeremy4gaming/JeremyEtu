import { ACT_LENGTH } from '../../WorldSequence.ts';
import {
    actFeatures,
    thermalAt,
    thermalLift,
    thermalTelegraph,
    wingVertical,
    WING_UPRIGHT_RATE,
} from '../../Features.ts';
import type { Thermal } from '../../Features.ts';
import { supportCombo } from '../../Combo.ts';
import { glideFeedback } from '../Feedback.ts';
import { playSfx } from '../Audio.ts';
import { ONBOARD, ONBOARD_TEXT, teach } from '../Onboarding.ts';
import { course } from '../Track.ts';
import { isZen } from './common.ts';
import { emit } from './events.ts';
import { TAU } from './constants.ts';
import type { SimState } from './types.ts';

const GLIDE_LOOP_INTERVAL = 0.6;

// The thermal under the rider within `tolerance` of its column, or null.
export function thermalNear(state: SimState, tolerance: number) {
    const act = Math.floor(state.x / ACT_LENGTH);
    const thermals = actFeatures(course(state), act).thermals;
    for (let i = 0; i < thermals.length; i++) {
        if (thermalAt(thermals[i], state.x, state.y, tolerance)) return thermals[i];
    }
    return null;
}

export function openWing(state: SimState, thermal: Thermal) {
    state.wing = true;
    state.wingTime = 0;
    state.wingStartX = state.x;
    state.wingLift = 1;
    state.glideLoopAt = state.runSeconds + GLIDE_LOOP_INTERVAL;
    // Completed turns stay; the partial rotation is discarded (not scored) and
    // the rider eases to the nearest upright pose.
    const turns = Math.max(0, Math.floor((state.airRotation + 0.5) / TAU));
    state.airRotation = turns * TAU;
    state.wingTarget = Math.round(state.rotation / TAU) * TAU;
    state.grabPose = 0;
    state.grabRewind = 0;
    // Support only (never opens a chain); the wing itself earns nothing.
    if (!isZen(state)) supportCombo(state.combo, 1);
    glideFeedback(state);
    playSfx(state, 'glideOpen');
    emit(state, 'glide:start', { thermalId: thermal.id });
    state.onboard |= ONBOARD.thermal;
    teach(state, ONBOARD.wing, ONBOARD_TEXT.wing);
}

// Folds the wing; returns the glide:end payload for the caller to emit in order.
export function closeWing(state: SimState) {
    state.wing = false;
    state.onboard |= ONBOARD.wing;
    playSfx(state, 'glideClose');
    return { seconds: state.wingTime, distance: Math.max(0, state.x - state.wingStartX) };
}

// Airborne wing physics: lift from the column, ease upright. Returns the previous y.
export function integrateWing(state: SimState, thermal: Thermal | null, delta: number) {
    const previous = state.y;
    state.wingLift = thermal ? thermalLift(thermal, state.y) : 0;
    state.vy = wingVertical(state.vy, thermal !== null, state.wingLift, delta);
    state.y += state.vy * delta;
    const difference = state.wingTarget - state.rotation,
        ease = WING_UPRIGHT_RATE * delta;
    state.rotation += Math.max(-ease, Math.min(ease, difference));
    state.wingTime += delta;
    if (!(state.onboard & ONBOARD.wing)) teach(state, ONBOARD.wing, ONBOARD_TEXT.wing);
    if (state.runSeconds >= state.glideLoopAt) {
        state.glideLoopAt = state.runSeconds + GLIDE_LOOP_INTERVAL;
        playSfx(state, 'glideLoop', { lift: state.wingLift });
    }
    return previous;
}

export function cueThermal(state: SimState) {
    const act = Math.floor(state.x / ACT_LENGTH);
    const reach = thermalTelegraph(state.speed);
    for (let a = act; a <= act + 1; a++) {
        const thermals = actFeatures(course(state), a).thermals;
        for (let i = 0; i < thermals.length; i++) {
            const thermal = thermals[i];
            const ahead = thermal.x0 - state.x;
            if (ahead > 0 && ahead <= reach && thermal.x0 > state.thermalCue) {
                state.thermalCue = thermal.x0;
                playSfx(state, 'thermalNear', { distance: ahead });
                return;
            }
        }
    }
}
