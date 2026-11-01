// In-run HUD: assembles the model from runtime state and writes it to the
// JS-owned DOM (HudView.js) at the Render loop's ~210 ms cadence, plus the
// per-level distance best in localStorage.
//
// Blazor contract (H2-007, replaces the 16-argument `Update(...)` that crossed
// the circuit ~4.8×/s): during play nothing is sent. `OnRunSummary(summary)` is
// invoked once per phase change to 'paused' or 'finished' only, carrying what
// the Razor pause/result cards display. `SetPaused` (orchestrator) is unchanged.
// Le modèle, le résumé et le diagnostic sont dans ./hud/ (découpés depuis ce fichier).
import type { JourneyState } from './State.ts';
import type { StoryChapter, StoryPayload } from './HudView.ts';
import type { HudState } from './hud/types.ts';
import { CHAPTERS } from '../meta/Catalog.ts';
import { announce } from './Feedback.ts';
import {
    mountHudView,
    unmountHudView,
    renderHud,
    setPhase,
    setLayout,
    setMode,
    renderStory,
    clearStory,
    storyEvent,
    storyEnterChapter,
} from './HudView.ts';
import { hudModel } from './hud/model.ts';
import { pushSummary } from './hud/summary.ts';
import { installHudDiagnostics } from './hud/diagnostics.ts';
import { frameOf, getBest, runMode, savedMemories, voyageStartChapter } from './hud/shared.ts';

export type { Chapter, VoyageWhere, HudModelData, HudState, HudFrame, HudRunStats, HudStorySave } from './hud/types.ts';
export { runMode } from './hud/shared.ts';
export { routeHint } from './hud/model.ts';
export { runSummaryStats } from './hud/summary.ts';

export function saveBest(state: JourneyState) {
    if (!state.level) return;
    try {
        const key = `journey-best-${state.level.id}`;
        localStorage.setItem(key, String(Math.max(getBest(state), Math.floor(state.x))));
    } catch {
        /* Storage can be disabled by the browser. */
    }
}

// Called by the orchestrator in initialize (before attachInput, which binds the
// touch button created here) with Razor's empty `.journey-hud-root` element.
export function mountHud(state: JourneyState, root: HTMLElement | null | undefined) {
    unmountHud(state);
    state.hud = mountHudView(state, root);
    if (!state.hud) return;
    installHudDiagnostics(state);
    subscribeStory(state);
}

export function unmountHud(state: JourneyState) {
    if (!state.hud) return;
    for (const off of state.hud.storyOff ?? []) off?.();
    unmountHudView(state.hud);
    state.hud = null;
}

// ---------------------------------------------------------------- Voyage story
// Listens to the bus (`state.events`, contracts-r2b.md) for the three story
// events. Listeners only update plain story state (no DOM, no Simulation calls);
// HudView renders it at the next HUD update.
const STORY_CHAPTERS: readonly StoryChapter[] = CHAPTERS;
const STORY_EVENTS = ['chapter:beat', 'chapter:end', 'memory:found'];

function subscribeStory(state: JourneyState) {
    const hud = state.hud;
    const bus = state.events;
    if (!hud) return;
    hud.storyOff = [];
    if (!bus || typeof bus.on !== 'function') return;
    const saved = savedMemories(state);
    for (const type of STORY_EVENTS) {
        hud.storyOff.push(
            bus.on(type, (payload) => {
                if (state.hud !== hud || runMode(state) !== 'voyage') return;
                storyEvent(hud.story, type, payload as StoryPayload, performance.now(), STORY_CHAPTERS, saved);
            })
        );
    }
}

function runPhase(state: JourneyState) {
    if (state.finished) return 'finished';
    if (!state.playing) return 'idle';
    return state.userPaused ? 'paused' : 'playing';
}

export function updateHud(state: JourneyState) {
    if (!state.level || state.disposed) return;
    const level = state.level;
    const now = performance.now();
    announcePending(state, now);
    const phase = runPhase(state);
    const hud = state.hud as HudState | null;
    if (hud) renderHudView(state, hud, level, phase, now);
    pushSummary(state, phase);
}

function announcePending(state: JourneyState, now: number) {
    if (state.pendingReward && now >= state.noticeHoldUntil) {
        const message = state.pendingReward;
        state.pendingReward = null;
        announce(state, message, 2);
    } else if (state.pendingMilestone && now >= state.noticeHoldUntil) {
        announce(state, state.pendingMilestone, 1);
    }
}

function renderHudView(
    state: JourneyState,
    hud: HudState,
    level: NonNullable<JourneyState['level']>,
    phase: string,
    now: number
) {
    // A new run starts from idle/finished: reset the per-run best combo and
    // the story layer (Voyage opens on its chapter title card).
    if (phase === 'playing' && (hud.phase === 'idle' || hud.phase === 'finished' || hud.phase === '')) {
        hud.bestCombo = 0;
        clearStory(hud);
        if (runMode(state) === 'voyage') storyEnterChapter(hud.story, voyageStartChapter(state), savedMemories(state));
    }
    setPhase(hud, phase, now);
    setMode(hud, runMode(state));
    const frame = frameOf(state);
    if (frame) setLayout(hud, frame.layout);
    if (phase === 'playing') {
        const model = hudModel(state, hud, level, now);
        if (hud.mode === 'voyage') renderStory(hud, now);
        renderHud(hud, model, now);
    }
}
