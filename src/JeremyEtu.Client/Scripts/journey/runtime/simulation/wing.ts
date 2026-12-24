import { ACT_LENGTH } from '../../world-sequence.ts';
import {
    actFeatures,
    thermalAt,
    thermalLift,
    thermalTelegraph,
    wingVertical,
    WING_UPRIGHT_RATE,
} from '../../features.ts';
import type { Thermal } from '../../features.ts';
import { supportCombo } from '../../combo.ts';
import { glideFeedback } from '../feedback.ts';
import { playSfx } from '../audio.ts';
import { ONBOARD, ONBOARD_TEXT, teach } from '../onboarding.ts';
import { course } from '../track.ts';
import { isZen } from './common.ts';
import { emit } from './events.ts';
import { TAU } from './constants.ts';
import type { JourneyState } from '../state.ts';

const GLIDE_LOOP_INTERVAL = 0.6;

// The thermal under the rider within `tolerance` of its column, or null.
export function thermalNear(state: JourneyState, tolerance: number) {
    const act = Math.floor(state.x / ACT_LENGTH);
    const thermals = actFeatures(course(state), act).thermals;
    for (const thermal of thermals) {
        if (thermalAt(thermal, state.x, state.y, tolerance)) return thermal;
    }
    return null;
}

export function openWing(state: JourneyState, thermal: Thermal) {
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
    emit(state, { type: 'glide:start', thermalId: thermal.id });
    state.onboard |= ONBOARD.thermal;
    teach(state, ONBOARD.wing, ONBOARD_TEXT.wing);
}

/** Folds the wing. The glide it returns is told once the landing is. */
export function closeWing(state: JourneyState) {
    state.wing = false;
    state.onboard |= ONBOARD.wing;
    playSfx(state, 'glideClose');
    return { seconds: state.wingTime, distance: Math.max(0, state.x - state.wingStartX) };
}

// Airborne wing physics: lift from the column, ease upright. Returns the previous y.
export function integrateWing(state: JourneyState, thermal: Thermal | null, delta: number) {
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

export function cueThermal(state: JourneyState) {
    const act = Math.floor(state.x / ACT_LENGTH);
    const reach = thermalTelegraph(state.speed);
    for (let a = act; a <= act + 1; a++) {
        const thermals = actFeatures(course(state), a).thermals;
        for (const thermal of thermals) {
            const ahead = thermal.x0 - state.x;
            if (ahead > 0 && ahead <= reach && thermal.x0 > state.thermalCue) {
                state.thermalCue = thermal.x0;
                playSfx(state, 'thermalNear', { distance: ahead });
                return;
            }
        }
    }
}
