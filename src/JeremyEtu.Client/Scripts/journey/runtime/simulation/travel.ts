import { nextTravelSpeed, speedCap, travelProfile } from '../../world-sequence.ts';
import { railTravelSpeed } from '../../features.ts';
import type { Rail } from '../../features.ts';
import { flowRules } from '../../flow-mode.ts';
import { CALM_ELAN, CHARGE_RATE, COYOTE_TIME } from './constants.ts';
import { windAcceleration, windSpeed } from './wind.ts';
import type { JourneyState } from '../state.ts';

// Grounded time closes the coyote window; airborne time accrues; pumping is
// judged for this step.
export function stepTimers(state: JourneyState, rail: Rail | null, delta: number) {
    if (state.grounded) {
        state.coyote = COYOTE_TIME;
        if (state.pressed) state.charge = Math.min(1, state.charge + delta * CHARGE_RATE);
    } else {
        state.coyote = Math.max(0, state.coyote - delta);
        state.airTime += delta;
    }
    // Holding on sand (not on a rail, not in a recovery) dives / pumps.
    state.pumping = state.grounded && !rail && state.pressed && state.wipeout === 0;
}

export function integrateTravel(state: JourneyState, rail: Rail | null, slope: number, delta: number) {
    const profile = travelProfile(state.mode),
        capBonus = state.speedCapBonus;
    // Stone rails: lower friction and holding never brakes (it charges the hop).
    state.speed = rail
        ? railTravelSpeed(state.speed, slope, delta, speedCap(profile, capBonus))
        : nextTravelSpeed(state.speed, slope, state.grounded, delta, state.pumping, profile, capBonus);
    // Weather wind: sand only (not rails, not air), bounded, off in Zen.
    if (!rail)
        state.speed = windSpeed(
            state.speed,
            windAcceleration(state.weather, state.mode, state.grounded),
            delta,
            profile.floor,
            speedCap(profile, capBonus)
        );
    // Flow mode pushes the grounded rider on sand toward its raised cap.
    if (state.flow.active && state.grounded && !rail && state.wipeout === 0) {
        const cap = speedCap(profile, capBonus);
        if (state.speed < cap) state.speed = Math.min(cap, state.speed + flowRules(state.mode).accel * delta);
    }
    // « élan du calme » (Libre, first acts only): holding on sand pushes toward CALM_ELAN.target.
    if (state.pumping && state.mode === 'libre' && state.x < CALM_ELAN.until && state.speed < CALM_ELAN.target) {
        state.speed = Math.min(CALM_ELAN.target, state.speed + CALM_ELAN.accel * delta);
    }
}
