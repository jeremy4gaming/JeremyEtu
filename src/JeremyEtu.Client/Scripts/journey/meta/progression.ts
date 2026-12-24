// The progression of the player: experience, missions, achievements, cosmetics, landscapes, records and story.
//
// It only knows the save and the events of the run: no clock, no storage, no page. The bridge gives it both
// (runtime/meta-bridge.ts). The score itself gives no experience, and the distance little: skill does.
import type { Save } from './save.ts';
import { settle } from './progression/feats.ts';
import { drawMissions } from './progression/missions.ts';
import type { Model } from './progression/model.ts';

export type { Effect, Model } from './progression/model.ts';
export type { RunResult } from './progression/libre.ts';
export { applyEvent, beginRun, finishRun, type RunReport } from './progression/run.ts';
export { equip } from './progression/cosmetics.ts';
export { swapMission } from './progression/missions.ts';
export { collectionView, progressView } from './progression/views.ts';

/** Begins with what the save deserves: the rules may have changed since it was written. */
export function createModel(save: Save): Model {
    const model: Model = { save, run: null };
    settle(model);
    drawMissions(save);
    return model;
}
