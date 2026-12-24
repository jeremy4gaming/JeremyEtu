// The HUD of a run: about five times a second, the loop has it written from the state of the run (./hud/ computes it,
// ./hud-view/ writes it). The page itself only hears of a pause and of the end, with a summary (./hud/summary.ts).
import { announce } from './feedback.ts';
import {
    clearStory,
    mountHudView,
    renderHud,
    renderStory,
    setLayout,
    setMode,
    setPhase,
    storyEnterChapter,
    unmountHudView,
    type Hud,
} from './hud-view.ts';
import { installHudDiagnostics } from './hud/diagnostics.ts';
import { hudModel } from './hud/model.ts';
import { followStory, savedMemories, voyageChapter } from './hud/voyage.ts';
import type { JourneyState } from './state.ts';

/** To call before the controls are attached: the HUD holds the button to jump. */
export function mountHud(state: JourneyState, root: HTMLElement | null) {
    unmountHud(state);
    if (!root) return;
    const hud = mountHudView(root, state.settings);
    state.hud = hud;
    hud.off.push(followStory(state, hud));
    installHudDiagnostics(state);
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
    if (state.hud) renderPhase(state, state.hud, runPhase(state), now);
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

function renderPhase(state: JourneyState, hud: Hud, phase: string, now: number) {
    if (phase === 'playing' && hud.phase !== 'playing' && hud.phase !== 'paused') openRun(state, hud);
    setPhase(hud, phase);
    setMode(hud, state.mode);
    if (state.cameraFrame) setLayout(hud, state.cameraFrame.layout);
    if (phase !== 'playing') return;
    if (hud.story.chapter !== null) renderStory(hud, state.runSeconds, savedMemories(state, hud.story.chapter));
    renderHud(hud, hudModel(state, now), now);
}

function openRun(state: JourneyState, hud: Hud) {
    clearStory(hud);
    const place = voyageChapter(state);
    if (place) storyEnterChapter(hud.story, place.chapter);
}
