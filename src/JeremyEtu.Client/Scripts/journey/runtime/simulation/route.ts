import { ACT_LENGTH, actLayout, forkAt } from '../../world-sequence.ts';
import { course } from '../track.ts';
import { emit } from './events.ts';
import type { JourneyState } from '../state.ts';
import type { RouteEntry } from './types.ts';

// route:enter once per act: the ramp, a landing on the deck, or the fork kept low.
export function routeEvents(state: JourneyState, via: RouteEntry) {
    const act = Math.floor(state.x / ACT_LENGTH);
    if (via) {
        state.forkAct = act;
        state.actStats.skyway = true;
        emit(state, { type: 'route:enter', route: 'skyway', act, via });
        return;
    }
    const fork = forkAt(course(state), state.x);
    if (
        fork &&
        state.forkAct !== act &&
        state.grounded &&
        state.route === 'ground' &&
        state.x >= fork.start + fork.ramp &&
        state.x < fork.end
    ) {
        state.forkAct = act;
        emit(state, { type: 'route:enter', route: 'ground', act, via: 'keptLow' });
    }
}

// Difficulty of the act under the rider (hooks for the storm / HUD waves).
export function updateDifficulty(state: JourneyState) {
    const layout = state.level ? actLayout(course(state), Math.max(0, Math.floor(state.x / ACT_LENGTH))) : null;
    state.difficulty = layout?.difficulty ?? 0;
    state.difficultyTier = layout?.tier ?? 0;
}

// Past the entrance of the act's own fork (or no fork): the lower-line
// decision (skipSkywayRamp) is over.
export function pastForkEntrance(state: JourneyState) {
    const fork = forkAt(course(state), state.x);
    return !fork || state.x >= fork.start + 4;
}
