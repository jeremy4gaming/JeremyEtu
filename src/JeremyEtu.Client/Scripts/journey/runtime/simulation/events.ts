import { challengeEvent } from '../../meta/challenges.ts';
import type { Happening } from '../../meta/events.ts';
import type { JourneyState } from '../state.ts';
import { completeChallenges } from './challenges.ts';

/** Tells everyone, then the challenges of the run: what one of them brings comes after what completed it. */
export function emit(state: JourneyState, happening: Happening) {
    const event = { ...happening, t: state.runSeconds, x: state.x };
    state.events.emit(event);
    if (state.challenges) completeChallenges(state, challengeEvent(state.challenges, event));
}
