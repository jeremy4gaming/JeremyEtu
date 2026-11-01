import { nextTravelSpeed, speedCap, travelProfile } from '../../WorldSequence.ts';
import { railTravelSpeed } from '../../Features.ts';
import type { Rail } from '../../Features.ts';
import { flowRules } from '../../FlowMode.ts';
import { CALM_ELAN } from './constants.ts';
import { windAcceleration, windSpeed } from './wind.ts';
import type { SimState } from './types.ts';

// Grounded time closes the coyote window; airborne time accrues; pumping is
// judged for this step (Flow V1).
export function stepTimers(state: SimState, rail: Rail | null, delta: number) {
    if (state.grounded) {
        state.coyote = 0.13;
        if (state.pressed) state.charge = Math.min(1, state.charge + delta * 1.8);
    } else {
        state.coyote = Math.max(0, state.coyote - delta);
        state.airTime += delta;
    }
    // Flow V1: holding on sand (not on a rail, not in a recovery) dives / pumps.
    state.pumping = state.grounded && !rail && state.pressed && state.wipeout === 0;
}

export function integrateTravel(state: SimState, rail: Rail | null, slope: number, delta: number) {
    const profile = travelProfile(state.mode),
        capBonus = state.speedCapBonus ?? 0;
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
    // Flow V3: Flow mode pushes the grounded rider on sand toward its raised cap.
    if (state.flow?.active && state.grounded && !rail && state.wipeout === 0) {
        const cap = speedCap(profile, capBonus);
        if (state.speed < cap) state.speed = Math.min(cap, state.speed + flowRules(state.mode).accel * delta);
    }
    // V6 « élan du calme » (Libre, first acts only): holding on sand pushes toward CALM_ELAN.target.
    if (state.pumping && state.mode === 'libre' && state.x < CALM_ELAN.until && state.speed < CALM_ELAN.target) {
        state.speed = Math.min(CALM_ELAN.target, state.speed + CALM_ELAN.accel * delta);
    }
}
