// Run summary handed to Progression.finishRun at run end (read once, never per frame),
// and the Voyage start chapter.
import type { JourneyState } from '../State.ts';

// Start chapter of a Voyage run: explicit id/index, else the orchestrator's state.
export function voyageChapter(
    state: JourneyState,
    chapterId: string | number | null | undefined
): string | number | null {
    if (chapterId !== undefined && chapterId !== null) return chapterId;
    const voyage = state.voyage;
    if (voyage && (typeof voyage.startChapter === 'string' || Number.isInteger(voyage.startChapter)))
        return voyage.startChapter;
    if (voyage && Number.isInteger(voyage.chapterIndex)) return voyage.chapterIndex;
    return state.chapterId ?? null;
}

const toNumber = (value: unknown) => Number(value) || 0;

function challengeSummary(state: JourneyState) {
    return Array.isArray(state.challenges)
        ? state.challenges.map((item) => ({
              id: item.id,
              done: item.done === true,
              progress: item.progress,
              target: item.target,
          }))
        : null;
}

// `runMode`: the mode of the active meta run (`model.run?.mode`).
export function runSummary(state: JourneyState, reason: string, runMode: string | undefined) {
    const seconds = Number.isFinite(state.runSeconds) ? state.runSeconds : 0;
    // The orchestrator ends every run with 'quit'; a Voyage arrival flag upgrades it.
    const why = reason === 'quit' && runMode === 'voyage' && state.voyageArrived === true ? 'arrival' : reason;
    const stats = state.runStats;
    const best = stats?.bestTrick;
    return {
        reason: why,
        distance: Math.max(0, Math.floor(toNumber(state.x))),
        score: toNumber(state.score),
        coins: toNumber(state.coins),
        seconds,
        mastery: toNumber(state.mastery),
        bestBank: { multiplier: state.finalCombo?.multiplier ?? 0, points: state.finalCombo?.points ?? 0 },
        t: seconds,
        x: toNumber(state.x),
        // Flow V4: records and challenges (read at run end only).
        seed: Number(state.runSeed) >>> 0,
        bestTrick: best ? { name: best.name, points: best.points, turns: best.turns } : null,
        perfects: stats?.perfects ?? 0,
        challenges: challengeSummary(state),
    };
}
