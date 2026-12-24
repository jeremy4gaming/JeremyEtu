// What the bots share (a helper, not a test file): presentation stubs, types, a run factory and the report of a run.
// Import it before any other module of the simulator: it registers the stubs when it is evaluated.
import type { RunEvent } from '../../../Scripts/journey/meta/events.ts';
import type { RunMode } from '../../../Scripts/journey/run-mode.ts';
import type { JourneyState } from '../../../Scripts/journey/runtime/state.ts';
import { eventsOf, only } from '../support/events.ts';
import { levelIds, readLevel } from '../support/level-files.ts';
import { stubPresentation } from '../support/stub-modules.ts';

export type Policy = 'passive' | 'hold' | 'crest' | 'tricks' | 'singles' | 'human';
export type BotState = JourneyState & { recorded: RunEvent[] };
export type StepObserver = ((state: BotState) => void) | null;
export interface RideOptions {
    stopOnCatch?: boolean;
    onStep?: StepObserver;
}
export interface HumanOptions extends RideOptions {
    seed?: number;
}
export interface RideSummary {
    /** Seconds of the run when the storm caught the rider. */
    caughtAt: number | null;
    /** Average speed. */
    average: number;
    wipeouts: number;
}

stubPresentation();

export const T = await import('../../../Scripts/journey/terrain.ts');
export const W = await import('../../../Scripts/journey/world-sequence.ts');
export const Sim = await import('../../../Scripts/journey/runtime/simulation.ts');
export const Input = await import('../../../Scripts/journey/runtime/input.ts');
const { createState } = await import('../../../Scripts/journey/runtime/state.ts');
const { ONBOARD_ALL } = await import('../../../Scripts/journey/runtime/onboarding.ts');

export const DT = W.STEP;
export const TAU = Math.PI * 2;
export const FOOT = W.RIDER_FOOT;
export const IDS = levelIds;
export const RAW = Object.fromEntries(await Promise.all(IDS.map(async (id) => [id, await readLevel(id)])));

/** A run under way on the terrain of its seed, without hints, that keeps its events. */
export function makeRun(id: string, seed: number, mode: RunMode = 'libre'): BotState {
    const state = createState();
    state.level = mode === 'voyage' ? RAW[id] : T.seededLevel(RAW[id], seed, mode);
    state.mode = mode;
    const recorded = eventsOf(state);
    Sim.resetPlayer(state);
    state.onboard = ONBOARD_ALL;
    state.playing = true;
    return Object.assign(state, { recorded });
}

// Counters of a run, fed at each fixed step by both pilots.
export interface Tally {
    steps: number;
    speedSum: number;
    caughtAt: number | null;
}
export const newTally = (): Tally => ({ steps: 0, speedSum: 0, caughtAt: null });
export function tallyStep(tally: Tally, state: BotState) {
    tally.steps++;
    tally.speedSum += state.speed;
}
// Remembers when the storm caught the rider; true when the run must stop.
export function noteCatch(tally: Tally, state: BotState, stopOnCatch: boolean) {
    if (!state.storm.caught) return false;
    tally.caughtAt = state.runSeconds;
    return stopOnCatch;
}

export const summarize = (state: BotState, tally: Tally): RideSummary => ({
    caughtAt: tally.caughtAt,
    average: tally.speedSum / Math.max(1, tally.steps),
    wipeouts: only(state.recorded, 'wipeout').length,
});
