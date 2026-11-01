// Flow V4 ghosts: the plan read at run start (Libre) and the trace stored on a new
// score record (≤ 60 KB, one per level).
import { levelRecord, markGhost } from '../../meta/Progression.ts';
import type { createModel, RunReport } from '../../meta/Progression.ts';
import { encodeGhost, saveGhostText, loadGhost } from '../../meta/GhostTrace.ts';
import type { Ghost } from '../../meta/GhostTrace.ts';
import type { resolveStorage } from '../../meta/Save.ts';
import type { JourneyState } from '../State.ts';

type Model = ReturnType<typeof createModel>;
type Store = ReturnType<typeof resolveStorage>;

// -> { ghost | null, flagX, flag: 'best' | 'record' | null, record }
// The flag sits at the best distance; on the record seed, the record-run ghost with its own distance.
export function ghostPlan(model: Model, store: Store, levelId: string, seed: number) {
    const record = levelRecord(model, levelId);
    const best = Math.max(record?.distance ?? 0, model.save.libre.best[levelId] ?? 0);
    const plan: {
        ghost: Ghost | null;
        flagX: number | null;
        flag: 'best' | 'record' | null;
        record: ReturnType<typeof levelRecord>;
    } = { ghost: null, flagX: best > 0 ? best : null, flag: best > 0 ? 'best' : null, record };
    if (record && record.ghost && record.seed > 0 && seed >>> 0 === record.seed) {
        const ghost = loadGhost(store, levelId);
        if (ghost && ghost.seed === record.seed) {
            plan.ghost = ghost;
            plan.flagX = record.ghostDistance || ghost.distance || plan.flagX;
            plan.flag = 'record';
        }
    }
    return plan;
}

// Stores the trace of a new score record (Libre) as the level's ghost.
export function storeGhost(
    model: Model,
    store: Store,
    state: JourneyState,
    report: RunReport | null,
    readOnly: boolean
) {
    if (!report?.recordRun || !report.levelId || !(report.seed > 0) || readOnly) return false;
    const text = encodeGhost(state.ghostRecorder, {
        seed: report.seed,
        levelId: report.levelId,
        score: report.records?.score?.value ?? 0,
        distance: report.distance,
        seconds: report.seconds,
    });
    if (!text || !saveGhostText(store, report.levelId, text)) return false;
    report.ghost = markGhost(model, report.levelId, report.seed);
    return report.ghost;
}
