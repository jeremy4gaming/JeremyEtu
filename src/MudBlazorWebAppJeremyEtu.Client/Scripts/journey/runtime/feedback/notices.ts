// Notices prioritaires : 2 résultat d'atterrissage ; 1 jalon / souvenir / indice de mécanique
// découverte ; 0 collectes / indices de route. Une récompense différée évite d'écraser un atterrissage
// de figure simultané. hold / duration (ms, optionnels) : les indices d'intégration tiennent un peu plus
// longtemps pour ne pas être effacés par une collecte avant d'être lus.
import type { JourneyState } from '../State.ts';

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

// Une tenue active d'une notice plus prioritaire (ou égale, si elle est différée).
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
