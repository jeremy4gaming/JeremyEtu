// The ghost of the best run of Libre in a landscape: read when a run starts, replaced when one does better.
import { encodeGhost, loadGhost, saveGhost, type Ghost, type GhostTrace } from '../../meta/ghost-trace.ts';
import { recordOf, type Save, type SaveStorage } from '../../meta/save.ts';

export interface GhostPlan {
    /** Null when there is none, or on another terrain. */
    ghost: Ghost | null;
    /** The flag is where the ghost ends, or at the best distance. */
    flag: 'record' | 'best';
    flagX: number;
}

export function ghostPlan(save: Save, storage: SaveStorage | null, levelId: string, seed: number): GhostPlan {
    const record = recordOf(save, levelId);
    const ghost = storage && record.ghost && record.seed === seed ? loadGhost(storage, levelId) : null;
    // The storage may have been too full for the ghost of this record: the one of an earlier terrain is still there.
    return ghost?.seed === seed
        ? { ghost, flag: 'record', flagX: ghost.distance }
        : { ghost: null, flag: 'best', flagX: record.distance };
}

/** Keeps the trace of the run that has just made the record. */
export function storeGhost(save: Save, storage: SaveStorage | null, levelId: string, trace: GhostTrace) {
    const record = recordOf(save, levelId);
    if (!storage || trace.count < 2) return;
    // The distance of the record can be the one of another run.
    const distance = Math.floor(trace.x[trace.count - 1] ?? 0);
    record.ghost = saveGhost(storage, levelId, encodeGhost(trace, record.seed, distance));
}
