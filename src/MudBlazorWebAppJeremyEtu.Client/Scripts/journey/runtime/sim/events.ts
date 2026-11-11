import { challengeEvent } from '../../meta/Challenges.ts';
import { challengeDone } from './challenges.ts';
import type { SimState } from './types.ts';

// Contract v1: every payload carries t (run seconds) and x. Discrete events only.
export function emit(state: SimState, type: string, payload: Record<string, unknown>) {
    const bus = state.events;
    payload['t'] = state.runSeconds ?? 0;
    payload['x'] = state.x;
    // Flow V4: the run challenges read the same events (Libre only; no bus needed).
    if (state.challengeRun && type !== 'mastery:complete') {
        const done = challengeEvent(state.challengeRun, type, payload);
        if (done) challengeDone(state, done);
    }
    if (!bus) return;
    bus.emit(type, payload);
}
