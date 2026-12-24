// Notices by priority: 2 for the result of a landing; 1 for a milestone, a memory or the hint of a new mechanic; 0
// for pickups and route hints. A reward that is deferred does not erase the trick landed at the same time. hold and
// duration (ms, optional): the hints of the first runs stay a little longer, so that a pickup does not erase them
// before they are read.
import type { JourneyState } from '../state.ts';

const NOTICE_DURATION = 1800;

export function announce(
    state: JourneyState,
    message: string,
    priority: number = 0,
    deferOnEqual: boolean = false,
    hold: number = -1,
    duration: number = NOTICE_DURATION
) {
    const now = performance.now();
    if (holdsAgainst(state, priority, deferOnEqual, now)) {
        if (priority === 1) state.pendingMilestone = message;
        else if (deferOnEqual) state.pendingReward = message;
        return;
    }
    if (priority === 0 && state.pendingMilestone) return;
    if (priority === 1) state.pendingMilestone = null;
    state.notice = message;
    state.noticeUntil = now + duration;
    state.noticePriority = priority;
    state.noticeHoldUntil = now + holdFor(priority, hold);
}

// A notice with a higher priority (or the same, when this one is deferred) is still held.
function holdsAgainst(state: JourneyState, priority: number, deferOnEqual: boolean, now: number) {
    return (
        (priority < state.noticePriority || (deferOnEqual && priority === state.noticePriority)) &&
        now < state.noticeHoldUntil
    );
}

function holdFor(priority: number, hold: number) {
    if (hold >= 0) return hold;
    return priority === 2 ? 950 : priority === 1 ? 700 : 0;
}

// true when a notice of `priority` would show right now without cutting or
// queueing behind anything (no live hold of an equal/higher notice, nothing
// deferred). Onboarding hints wait for this instead of taking the single
// deferred slot a milestone or a reward may need.
export function noticeFree(state: JourneyState, priority: number) {
    if (state.pendingMilestone || state.pendingReward) return false;
    return !(priority <= state.noticePriority && performance.now() < state.noticeHoldUntil);
}
