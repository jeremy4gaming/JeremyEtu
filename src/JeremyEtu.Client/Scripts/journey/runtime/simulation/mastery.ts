import type { JourneyState } from '../state.ts';

/** The three goals of the Voyage, always the same: one bit each. Tells whether this one is new. */
export function completeMastery(state: JourneyState, goal: 1 | 2 | 4) {
    if (state.mode !== 'voyage' || state.mastery & goal) return false;
    state.mastery |= goal;
    state.score += MASTERY_BONUS[goal];
    return true;
}

const MASTERY_BONUS = { 1: 250, 2: 400, 4: 450 };
