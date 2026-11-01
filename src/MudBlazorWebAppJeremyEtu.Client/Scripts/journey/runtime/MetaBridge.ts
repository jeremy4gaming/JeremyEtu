// Horizons 2.0 meta bridge (R2, ProgressionAgent). Wires the pure meta layer
// (meta/Progression.js + meta/Save.js) to the runtime: it listens to
// `state.events` ('*'), feeds `applyEvent`, and owns every meta side effect.
//
//   createMetaBridge(state, { onMeta, onNotice, storage })
//     -> { startRun(mode, levelId, chapterId?), endRun(reason) -> report, snapshot(), swapMission(id),
//          equip(slot, id), setFlag(name, on), markEpilogueSeen(), resetStory(), isChapterUnlocked(id),
//          ghostPlan(levelId, seed), record(levelId), flush(), dispose(), model }
//
// Flow V4 (Libre records): the run summary carries the seed, best trick, perfect
// launches and the run challenges; `finishRun` commits records / medals. When the
// run beats the level's score record, the bridge stores the ghost trace of that
// run (`state.ghostRecorder`, meta/GhostTrace.js) under `horizons-ghost-<levelId>`
// (≤ 60 KB, one per level) and marks the record. `ghostPlan(levelId, seed)` is
// read once at start(): the record-run ghost when `seed` is the record seed, and
// the best-distance flag (or the record run's distance on its own seed).
//
// Voyage (R2b): one run = one continuous descent from the chosen chapter to the
// end. The start chapter comes from `startRun(…, chapterId)`, else
// `state.voyage.startChapter` (id or index), `state.voyage.chapterIndex`,
// `state.chapterId`. Each `chapter:end` is committed (and saved) mid-run; an
// `endRun('quit')` while `state.voyageArrived` is set reports 'arrival'.
//
// State ownership: gameplay state stays in `state` (Simulation); the persistent
// meta model lives here only. The UI never mutates it: it reads `snapshot()`
// (or the `onMeta` push) and calls the commands above.
//
// Rates (everything is low frequency, nothing per frame):
//   - saves: ≤ 1 per SAVE_INTERVAL. During a run only important effects (mission,
//     achievement, unlock, memory, chapter) schedule a save; cumulative progress is
//     flushed at run end, on `pagehide` / hidden tab, and on dispose.
//   - onMeta(snapshot): ≤ 1 per META_INTERVAL while dirty; menu commands and run
//     end push at once.
//   - onNotice(message): in-run progression notices, ≤ 1 per NOTICE_INTERVAL,
//     queue capped; dropped at run end (the result card shows the report).
//
// `run:start` / `run:end` are owned by the bridge (the orchestrator calls
// startRun/endRun, the bridge emits them on the bus for other listeners). An
// external `run:end` (e.g. a Voyage arrival emitted by Simulation) finishes the
// run too; the following `endRun()` then returns that report.
//
// The sub-systems live in ./metabridge/: notices (text + queue), persistence (save
// throttle), metaPush (snapshot throttle), summary (run summary, Voyage chapter),
// ghosts (Flow V4 ghost plan / store).
import { createEventBus } from '../meta/Events.ts';
import { DEFAULT_FEATURES } from '../meta/Catalog.ts';
import {
    MODES,
    applyEvent,
    beginRun,
    finishRun,
    createModel,
    metaSnapshot,
    setFeatures,
    swapMission as swapSlot,
    equip as equipItem,
    markEpilogueSeen as markEpilogue,
    resetStory as resetStoryModel,
    isChapterUnlocked as chapterUnlocked,
    levelRecord,
} from '../meta/Progression.ts';
import { loadSave, resolveStorage } from '../meta/Save.ts';
import type { Effect as MetaEffect, Payload as MetaPayload, RunSummary, RunReport } from '../meta/Progression.ts';
import type { JourneyState } from './State.ts';
import { noticeFor, createNoticeQueue, NOTICE_INTERVAL } from './metabridge/notices.ts';
import { createSaver, SAVE_INTERVAL } from './metabridge/persistence.ts';
import { createMetaPush } from './metabridge/metaPush.ts';
import { runSummary, voyageChapter } from './metabridge/summary.ts';
import { ghostPlan as planGhost, storeGhost } from './metabridge/ghosts.ts';
import type { TimerHandle } from './metabridge/types.ts';

export { createEventBus };
export { SAVE_INTERVAL, NOTICE_INTERVAL, noticeFor, voyageChapter };
export type { TimerHandle };

// Mechanics shipped by GameplayAgent in R2: grind (+ cadence), grab, glide;
// Voyage (story mode) ships in R2b. Obstacles and reverse stay off. Since R4
// these are the Catalog defaults too; kept as an explicit, stable export.
// Flow V2: obstacles ship with the seeded terrain (M18 / M26 are live).
// Flow V4: the V3 back flip is mapped (trick direction 'back' → kind 'reverse').
export const LIVE_FEATURES = Object.freeze({
    grind: true,
    grab: true,
    glide: true,
    voyage: true,
    obstacles: true,
    reverse: true,
});

export interface BestTrick {
    name: string;
    points: number;
    turns: number;
}
export interface RunStatsView {
    bestTrick?: BestTrick | null;
    perfects?: number;
}
export interface MetaTarget {
    addEventListener?: (type: string, listener: () => void) => void;
    removeEventListener?: (type: string, listener: () => void) => void;
    document?: {
        hidden?: boolean;
        addEventListener?: (type: string, listener: () => void) => void;
        removeEventListener?: (type: string, listener: () => void) => void;
    };
}
export interface MetaBridgeOptions {
    onMeta?: ((snapshot: unknown) => unknown) | null;
    onNotice?: ((message: string) => void) | null;
    storage?: ReturnType<typeof resolveStorage>;
    features?: Record<string, boolean> | undefined;
    levelIds?: string[] | undefined;
    now?: (() => number) | undefined;
    clock?: () => number;
    random?: (() => number) | undefined;
    setTimeout?: ((handler: () => void, ms: number) => TimerHandle) | undefined;
    clearTimeout?: ((handle: TimerHandle) => void) | undefined;
    target?: MetaTarget | null;
}

const isFeatureName = (name: string): name is keyof typeof DEFAULT_FEATURES => Object.hasOwn(DEFAULT_FEATURES, name);

const IMPORTANT = new Set([
    'missionComplete',
    'achievement',
    'unlock',
    'memory',
    'chapterComplete',
    'biome',
    'epilogue',
]);

function defaultNow() {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

// Loads the save (or recovers one) and builds the meta model with the live features.
function openMetaModel({
    storage,
    levelIds,
    features,
    clock,
    random,
}: {
    storage: MetaBridgeOptions['storage'];
    levelIds: MetaBridgeOptions['levelIds'];
    features: MetaBridgeOptions['features'];
    clock: () => number;
    random: MetaBridgeOptions['random'];
}) {
    const store = storage === undefined ? resolveStorage() : storage;
    const loaded = loadSave(store, { levelIds, now: clock, random });
    const model = createModel(loaded.save, { features: { ...LIVE_FEATURES, ...features }, now: clock, random });
    // A fresh / migrated / recovered save is persisted once the first time it matters.
    if (loaded.status !== 'loaded') model.dirty = true;
    return { store, loaded, model };
}

// Flushes on `pagehide` and on a hidden tab; returns the detach function.
function watchPageLifecycle(target: MetaTarget | null | undefined, flush: () => unknown) {
    const onPageHide = () => flush();
    const onVisibility = () => {
        if (target?.document?.hidden) flush();
    };
    target?.addEventListener?.('pagehide', onPageHide);
    target?.document?.addEventListener?.('visibilitychange', onVisibility);
    return () => {
        target?.removeEventListener?.('pagehide', onPageHide);
        target?.document?.removeEventListener?.('visibilitychange', onVisibility);
    };
}

export function createMetaBridge(
    state: JourneyState,
    {
        onMeta = null,
        onNotice = null,
        storage,
        features,
        levelIds,
        now = defaultNow,
        clock = Date.now,
        random,
        setTimeout: setTimer = globalThis.setTimeout?.bind(globalThis),
        clearTimeout: clearTimer = globalThis.clearTimeout?.bind(globalThis),
        target = typeof window !== 'undefined' ? window : null,
    }: MetaBridgeOptions = {}
) {
    const bus = state.events ?? (state.events = createEventBus());
    const { store, loaded, model } = openMetaModel({ storage, levelIds, features, clock, random });
    const readOnly = loaded.readOnly;
    let mode = 'libre';
    let selfEmit = false;
    let disposed = false;
    let lastReport: RunReport | null = null; // report of a run finished by an external `run:end`
    const isDisposed = () => disposed;
    const saver = createSaver({
        model,
        store,
        readOnly,
        status: loaded.status,
        clock,
        now,
        setTimer,
        clearTimer,
        isDisposed,
    });
    const notices = createNoticeQueue({ onNotice, now, setTimer, clearTimer, isDisposed });
    const metaPush = createMetaPush({ onMeta, now, setTimer, clearTimer, isDisposed, snapshot });
    const flush = saver.flush;

    // ------------------------------------------------------------ meta push
    function snapshot() {
        return Object.assign(metaSnapshot(model), {
            mode,
            features: { ...model.features },
            save: { status: saver.status(), readOnly },
        });
    }

    // ------------------------------------------------------------ events
    function handleEffects(effects: readonly MetaEffect[]) {
        let important = false;
        const quiet = model.save.options.quietNotices === true;
        const words = model.run?.mode === 'voyage' || model.run?.mode === 'zen';
        for (let i = 0; i < effects.length; i++) {
            const effect = effects[i];
            if (effect.kind === 'runReport') {
                lastReport = effect.report as RunReport;
                continue;
            }
            if (IMPORTANT.has(effect.kind)) important = true;
            if (model.run) notices.queue(noticeFor(effect, { quiet, words }));
        }
        if (important) saver.schedule();
        metaPush.push();
    }

    const off = bus.on('*', (payload, type) => {
        // The bus carries unvalidated payloads; the Progression reducer treats them as partial records.
        const data = payload as MetaPayload | null | undefined;
        if (selfEmit || disposed) return;
        if (type === 'run:start') {
            // Only when nobody called startRun (tests, future Simulation-driven runs).
            if (!model.run) {
                lastReport = null;
                beginRun(model, {
                    mode,
                    levelId: state.level?.id ?? null,
                    chapterId: voyageChapter(state, null),
                    x: state.x,
                    t: 0,
                    ...data,
                });
                metaPush.push();
            }
            return;
        }
        if (type === 'run:end') {
            if (model.run) finish(finishRun(model, payload as RunSummary | undefined));
            return;
        }
        const effects = applyEvent(model, type, data);
        if (effects.length) handleEffects(effects);
    });

    function emit(type: string, payload: unknown) {
        selfEmit = true;
        try {
            bus.emit(type, payload);
        } finally {
            selfEmit = false;
        }
    }

    function finish(report: RunReport | null) {
        lastReport = report;
        notices.clear();
        saver.schedule();
        metaPush.push(true);
        return report;
    }

    // ------------------------------------------------------------ lifecycle
    function startRun(
        runMode: string = state.mode ?? 'libre',
        levelId: string | null = state.level?.id ?? null,
        chapterId?: string | number | null
    ) {
        if (disposed) return null;
        if (model.run) endRun('dispose');
        mode = MODES.includes(runMode) ? runMode : 'libre';
        lastReport = null;
        notices.clear();
        const payload: {
            mode: string;
            levelId: string | null;
            chapterId: string | number | null;
            t: number;
            x: number;
        } = {
            mode,
            levelId,
            chapterId: mode === 'voyage' ? voyageChapter(state, chapterId) : null,
            t: 0,
            x: Number(state.x) || 0,
        };
        const run = beginRun(model, payload);
        // Normalised ids for other listeners (Hud, Audio): the start chapter and its level.
        payload.chapterId = run.chapterId;
        payload.levelId = run.levelId;
        emit('run:start', payload);
        metaPush.push();
        return { mode, levelId: run.levelId, chapterId: run.chapterId };
    }

    // -> report (see Progression.finishRun), or null when no run was active.
    function endRun(reason = 'quit') {
        if (!model.run) {
            const report = lastReport;
            lastReport = null;
            return report;
        }
        const payload = runSummary(state, reason, model.run.mode);
        emit('run:end', payload);
        const report = finishRun(model, payload);
        storeGhost(model, store, state, report, readOnly);
        finish(report);
        lastReport = null;
        return report;
    }

    // At start() (Libre): see ghosts.ts.
    function ghostPlan(levelId: string, seed: number) {
        return planGhost(model, store, levelId, seed);
    }

    const record = (levelId: string) => levelRecord(model, levelId);

    // ------------------------------------------------------------ commands (menu)
    // `id`: mission id ('M07') or slot index. Never mid-run (Progression rule).
    function swapMission(id: string | number) {
        const active = model.save.missions.active;
        const slot = Number.isInteger(id) ? (id as number) : active.findIndex((entry) => entry?.id === id);
        if (slot < 0) return { ok: false, id: null };
        const result = swapSlot(model, slot);
        if (result.ok) {
            saver.schedule();
            metaPush.push(true);
        }
        return result;
    }

    function equip(slot: string, id: string) {
        const ok = equipItem(model, slot, id);
        if (ok) {
            saver.schedule();
            metaPush.push(true);
        }
        return ok;
    }

    function setFlag(name: string, on: boolean) {
        if (!isFeatureName(name) || typeof on !== 'boolean') return false;
        if (model.features[name] === on) return true;
        const ok = setFeatures(model, { ...model.features, [name]: on });
        if (ok) {
            saver.schedule();
            metaPush.push(true);
        }
        return ok;
    }

    // Voyage menu commands (never mid-run).
    function markEpilogueSeen() {
        const ok = markEpilogue(model);
        if (ok) {
            saver.schedule();
            metaPush.push(true);
        }
        return ok;
    }

    function resetStory() {
        const ok = resetStoryModel(model);
        if (ok) {
            saver.schedule();
            metaPush.push(true);
        }
        return ok;
    }

    const isChapterUnlocked = (id: string) => chapterUnlocked(model, id);

    const detachPage = watchPageLifecycle(target, flush);

    // Ends an active run ('dispose', rewards kept) and flushes. No onMeta: the
    // circuit may already be gone.
    function dispose() {
        if (disposed) return;
        if (model.run) {
            const payload = runSummary(state, 'dispose', model.run.mode);
            emit('run:end', payload);
            finishRun(model, payload);
        }
        notices.clear();
        metaPush.cancel();
        flush();
        disposed = true;
        off();
        detachPage();
    }

    return {
        startRun,
        endRun,
        snapshot,
        swapMission,
        equip,
        setFlag,
        markEpilogueSeen,
        resetStory,
        isChapterUnlocked,
        ghostPlan,
        record,
        flush,
        dispose,
        model,
        get inRun() {
            return model.run !== null;
        },
    };
}
