// The HUD of a run: about five times a second, the loop has it written from the state of the run (./hud/ computes it,
// ./hud-view/ writes it). The page itself only hears of a pause and of the end, with a summary (./hud/summary.ts).
import { announce } from './feedback.ts';
import { mountHudView, renderHud, setPhase, unmountHudView, type Hud } from './hud-view.ts';
import { hudModel } from './hud/model.ts';
import { createStory, storyEnterChapter, storyTick } from './hud/story.ts';
import { followStory, voyageChapter } from './hud/voyage.ts';
import type { JourneyState } from './state.ts';

/** To call before the controls are attached: the HUD holds the buttons that pause and that jump. */
export function mountHud(state: JourneyState, root: HTMLElement) {
    unmountHud(state);
    const hud = mountHudView(root, state.settings);
    state.hud = hud;
    hud.off.push(followStory(state, hud));
}

export function unmountHud(state: JourneyState) {
    if (state.hud) unmountHudView(state.hud);
    state.hud = null;
}

function runPhase(state: JourneyState) {
    if (state.finished) return 'finished';
    if (!state.playing) return 'idle';
    return state.userPaused ? 'paused' : 'playing';
}

export function updateHud(state: JourneyState) {
    if (!state.level || state.disposed) return;
    const now = performance.now();
    announcePending(state, now);
    const { hud } = state;
    if (!hud) return;
    const phase = runPhase(state);
    if (phase === 'playing' && hud.phase !== 'paused' && hud.phase !== 'playing') openStory(state, hud);
    setPhase(hud, phase);
    if (phase === 'playing') renderHud(hud, hudModel(state, storyTick(hud.story, state.runSeconds), now), now);
}

function announcePending(state: JourneyState, now: number) {
    if (now < state.noticeHoldUntil) return;
    if (state.pendingReward) {
        const message = state.pendingReward;
        state.pendingReward = null;
        announce(state, message, 2);
    } else if (state.pendingMilestone) {
        announce(state, state.pendingMilestone, 1);
    }
}

/** A new run: nothing is left of the last one. */
function openStory(state: JourneyState, hud: Hud) {
    hud.story = createStory();
    const place = voyageChapter(state);
    if (place) storyEnterChapter(hud.story, place.chapter);
}
