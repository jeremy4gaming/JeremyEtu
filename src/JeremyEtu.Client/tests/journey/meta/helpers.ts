// What the tests of the progression share: players, and runs told event by event.
import * as Catalog from '../../../Scripts/journey/meta/catalog.ts';
import type { RunEvent } from '../../../Scripts/journey/meta/events.ts';
import {
    applyEvent,
    beginRun,
    createModel,
    finishRun,
    type Effect,
    type RunResult,
} from '../../../Scripts/journey/meta/progression.ts';
import { createSave, loadSave } from '../../../Scripts/journey/meta/save.ts';
import type { RunMode } from '../../../Scripts/journey/run-mode.ts';
import { required } from '../../../Scripts/shared/required.ts';
import { memoryStorage } from '../support/memory-storage.ts';
import type { Model } from '../../../Scripts/journey/meta/progression/model.ts';

export const { dunes: DUNES, canyon: CANYON, oasis: OASIS, ruins: RUINS, finale: FINALE } = Catalog.LEVEL_IDS;
const SEED = 1234;

/** Has the experience of this level, and has done nothing yet. */
export function playerAt(level: number, { seed = SEED, everywhere = false } = {}) {
    const save = createSave(seed);
    save.profile.xp = Catalog.xpToReachLevel(level);
    if (everywhere) save.unlocks.biomes = [...Catalog.ORIGINAL_LEVEL_IDS];
    return createModel(save);
}

export const newPlayer = () => playerAt(1);

export function giveMissions({ save }: Pick<Model, 'save'>, ...ids: string[]) {
    save.missions.active = ids.map((id) => ({ id, idleRuns: 0, done: false, echo: false }));
}

/** Tells the run under way what happens. Returns what it earned. */
export const tell = (model: Model, ...events: RunEvent[]) => events.flatMap((event) => applyEvent(model, event));

export const earned = (effects: readonly Effect[], kind: Effect['kind']) =>
    effects.filter((effect) => effect.kind === kind);

export const end = (model: Model, result: Partial<RunResult> = {}) =>
    finishRun(model, required(model.run, 'run'), {
        score: 0,
        distance: 0,
        seconds: 0,
        bestCombo: 0,
        bestTrick: null,
        perfects: 0,
        seed: SEED,
        challenges: [],
        ...result,
    });

interface Ride extends Partial<RunResult> {
    mode?: Exclude<RunMode, 'zen'>;
    levelId?: string;
    events?: readonly RunEvent[];
}

/** A whole run. Returns its report. */
export function ride(model: Model, { mode = 'libre', levelId = DUNES, events = [], ...result }: Ride = {}) {
    beginRun(model, mode, levelId);
    tell(model, ...events);
    return required(end(model, result), 'report');
}

/** The player closes the page, and comes back. */
export function nextVisit({ save }: Model) {
    const storage = memoryStorage({ 'horizons-save': JSON.stringify(save) });
    return createModel(loadSave(storage).save);
}
