import type { RunResult } from '../../meta/progression.ts';
import type { JourneyState } from '../state.ts';

/** What the run is worth so far: for the records when it ends, and for the page. */
export function runResult(state: JourneyState): RunResult {
    const { runStats } = state;
    return {
        score: state.score,
        distance: Math.floor(state.x),
        seconds: Math.round(state.runSeconds * 10) / 10,
        bestCombo: state.bestCombo,
        bestTrick: runStats.bestTrick && { name: runStats.bestTrick.name, points: runStats.bestTrick.points },
        perfects: runStats.perfects,
        seed: state.runSeed,
        challenges: state.challenges ?? [],
    };
}
