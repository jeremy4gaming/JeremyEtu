// What the page shows of a run when it pauses or ends: nothing crosses to .NET while it is played.
import { runResult } from '../meta-bridge/result.ts';
import type { MetaBridge } from '../meta-bridge.ts';
import { ridersOnTheWay } from '../network.ts';
import type { JourneyState } from '../state.ts';
import { comboView, goalRows } from './views.ts';
import { savedMemories, voyageChapter } from './voyage.ts';

export type RunEndReason = 'storm' | 'arrival' | 'quit';

/** How the run ended, what it brought, and where the player stands from now on. */
interface RunEnd {
    reason: RunEndReason;
    /** Null in Zen. */
    report: ReturnType<MetaBridge['endRun']>;
    progress: ReturnType<MetaBridge['progress']>;
}

/** Read as it is by the page: its types are in Islands/Journey/Models/JourneyRun.cs. */
export function runSummary(state: JourneyState, end: RunEnd | null) {
    const { score, distance, seconds, bestCombo, bestTrick } = runResult(state);
    const chain = comboView(state);
    const chapter = voyageChapter(state)?.chapter;
    return {
        score,
        distance,
        seconds,
        coins: state.coins,
        bestCombo,
        bestTrick,
        flows: state.flow.count,
        closeCalls: state.runStats.closeCalls,
        /** The three challenges of Libre, or the three goals of the Voyage. Zen has none. */
        goals: state.mode === 'zen' ? [] : goalRows(state),
        /** The chain under way, still at stake. */
        combo: chain && { multiplier: chain.multiplier, points: chain.points },
        /** Voyage: the chapter under the rider. */
        chapter: chapter
            ? { id: chapter.id, memoriesFound: savedMemories(state, chapter.id).filter(Boolean).length }
            : null,
        online: ridersOnTheWay(state),
        /** Null when the run is only paused. */
        end,
    };
}

export function sendSummary(state: JourneyState, end: RunEnd | null) {
    state.dotnet?.invokeMethodAsync('OnRunSummary', runSummary(state, end)).catch(() => {});
}
