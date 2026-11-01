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
import { createEventBus } from '../meta/Events.ts';
import { DEFAULT_FEATURES, biomeById } from '../meta/Catalog.ts';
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
    cosmeticById,
    markEpilogueSeen as markEpilogue,
    resetStory as resetStoryModel,
    isChapterUnlocked as chapterUnlocked,
    markGhost,
    levelRecord,
} from '../meta/Progression.ts';
import { loadSave, writeSave, resolveStorage } from '../meta/Save.ts';
import { encodeGhost, saveGhostText, loadGhost } from '../meta/GhostTrace.ts';
import type { Ghost } from '../meta/GhostTrace.ts';
import type { Effect as MetaEffect, Payload as MetaPayload, RunSummary, RunReport } from '../meta/Progression.ts';
import type { JourneyState } from './State.ts';

export { createEventBus };

export const SAVE_INTERVAL = 1000;
const META_INTERVAL = 2000;
export const NOTICE_INTERVAL = 4000;
const NOTICE_QUEUE = 3;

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

export type TimerHandle = ReturnType<typeof setTimeout>;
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

function defaultNow() {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

// French in-run notice for one effect, or null (progress ticks go to the tracker).
// `quiet`: the player's « notices discrètes » option. `words`: Voyage / Zen show
// words only, never numbers (ISS-030). Memories and chapter ends are voiced by
// Simulation / the HUD story layer in Voyage, so the bridge stays silent on them.
export function noticeFor(
    effect: MetaEffect,
    { quiet = false, words = false }: { quiet?: boolean; words?: boolean } = {}
): string | null {
    switch (effect.kind) {
        case 'missionComplete': {
            const label = effect.echo ? 'ÉCHO ACCOMPLI' : 'MISSION ACCOMPLIE';
            return words || !(typeof effect.xp === 'number' && effect.xp > 0) ? label : `${label} · +${effect.xp} XP`;
        }
        case 'achievement':
            return quiet ? null : `SUCCÈS · ${String(effect.name).toUpperCase()}`;
        case 'unlock': {
            if (quiet) return null;
            const item = typeof effect.id === 'string' ? cosmeticById(effect.id) : null;
            return item ? `NOUVEL OBJET · ${item.name.toUpperCase()}` : null;
        }
        case 'epilogue':
            return 'TOUS LES SOUVENIRS · ÉPILOGUE';
        case 'biome': {
            if (quiet) return null;
            const biome = typeof effect.levelId === 'string' ? biomeById(effect.levelId) : null;
            return biome ? `UN HORIZON S'OUVRE · ${biome.name.toUpperCase()}` : "UN HORIZON S'OUVRE";
        }
        default:
            return null;
    }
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
    const store = storage === undefined ? resolveStorage() : storage;
    const loaded = loadSave(store, { levelIds, now: clock, random });
    const model = createModel(loaded.save, { features: { ...LIVE_FEATURES, ...features }, now: clock, random });
    // A fresh / migrated / recovered save is persisted once the first time it matters.
    if (loaded.status !== 'loaded') model.dirty = true;
    let saveStatus = loaded.status;
    const readOnly = loaded.readOnly;
    let mode = 'libre';
    let selfEmit = false;
    let disposed = false;
    let lastReport: RunReport | null = null; // report of a run finished by an external `run:end`
    let saveTimer: TimerHandle | null = null;
    let metaTimer: TimerHandle | null = null;
    let noticeTimer: TimerHandle | null = null;
    let lastSave = -Infinity;
    let lastMeta = -Infinity,
        metaDirty = false;
    let lastNotice = -Infinity;
    const notices: string[] = [];

    // ------------------------------------------------------------ persistence
    function flush() {
        if (saveTimer !== null) {
            clearTimer?.(saveTimer);
            saveTimer = null;
        }
        if (!model.dirty) return saveStatus;
        const result = writeSave(store, model.save, { now: clock, readOnly });
        saveStatus = result.status;
        lastSave = now();
        // Refused writes (read-only / newer tab / unavailable) are not retried in a loop.
        model.dirty = false;
        return saveStatus;
    }

    function scheduleSave() {
        if (disposed || saveTimer !== null || !model.dirty) return;
        const wait = Math.max(0, lastSave + SAVE_INTERVAL - now());
        if (wait === 0 || !setTimer) {
            flush();
            return;
        }
        saveTimer = setTimer(() => {
            saveTimer = null;
            flush();
        }, wait);
    }

    // ------------------------------------------------------------ meta push
    function snapshot() {
        return Object.assign(metaSnapshot(model), {
            mode,
            features: { ...model.features },
            save: { status: saveStatus, readOnly },
        });
    }

    function sendMeta() {
        if (metaTimer !== null) {
            clearTimer?.(metaTimer);
            metaTimer = null;
        }
        metaDirty = false;
        lastMeta = now();
        if (typeof onMeta === 'function') {
            try {
                onMeta(snapshot());
            } catch (error) {
                console.error('[meta] onMeta failed', error);
            }
        }
    }

    function pushMeta(immediate = false) {
        if (disposed) return;
        metaDirty = true;
        if (immediate) {
            sendMeta();
            return;
        }
        if (metaTimer !== null) return;
        const wait = Math.max(0, lastMeta + META_INTERVAL - now());
        if (wait === 0 || !setTimer) {
            sendMeta();
            return;
        }
        metaTimer = setTimer(() => {
            metaTimer = null;
            if (metaDirty && !disposed) sendMeta();
        }, wait);
    }

    // ------------------------------------------------------------ notices
    function showNext() {
        noticeTimer = null;
        if (disposed || !notices.length) return;
        const message = notices.shift() as string;
        lastNotice = now();
        try {
            onNotice?.(message);
        } catch (error) {
            console.error('[meta] onNotice failed', error);
        }
        if (notices.length && setTimer) noticeTimer = setTimer(showNext, NOTICE_INTERVAL);
    }

    function queueNotice(message: string | null) {
        if (!message || typeof onNotice !== 'function') return;
        if (notices.length >= NOTICE_QUEUE) notices.shift(); // keep the freshest
        notices.push(message);
        if (noticeTimer !== null) return;
        const wait = Math.max(0, lastNotice + NOTICE_INTERVAL - now());
        if (wait === 0 || !setTimer) showNext();
        else noticeTimer = setTimer(showNext, wait);
    }

    function clearNotices() {
        notices.length = 0;
        if (noticeTimer !== null) {
            clearTimer?.(noticeTimer);
            noticeTimer = null;
        }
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
            if (model.run) queueNotice(noticeFor(effect, { quiet, words }));
        }
        if (important) scheduleSave();
        pushMeta();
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
                pushMeta();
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
        clearNotices();
        scheduleSave();
        pushMeta(true);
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
        clearNotices();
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
        pushMeta();
        return { mode, levelId: run.levelId, chapterId: run.chapterId };
    }

    function runSummary(reason: string) {
        const seconds = Number.isFinite(state.runSeconds) ? state.runSeconds : 0;
        // The orchestrator ends every run with 'quit'; a Voyage arrival flag upgrades it.
        const why =
            reason === 'quit' && model.run?.mode === 'voyage' && state.voyageArrived === true ? 'arrival' : reason;
        const stats = state.runStats;
        const best = stats?.bestTrick;
        return {
            reason: why,
            distance: Math.max(0, Math.floor(Number(state.x) || 0)),
            score: Number(state.score) || 0,
            coins: Number(state.coins) || 0,
            seconds,
            mastery: Number(state.mastery) || 0,
            bestBank: { multiplier: state.finalCombo?.multiplier ?? 0, points: state.finalCombo?.points ?? 0 },
            t: seconds,
            x: Number(state.x) || 0,
            // Flow V4: records and challenges (read at run end only).
            seed: Number(state.runSeed) >>> 0,
            bestTrick: best ? { name: best.name, points: best.points, turns: best.turns } : null,
            perfects: stats?.perfects ?? 0,
            challenges: Array.isArray(state.challenges)
                ? state.challenges.map((item) => ({
                      id: item.id,
                      done: item.done === true,
                      progress: item.progress,
                      target: item.target,
                  }))
                : null,
        };
    }

    // -> report (see Progression.finishRun), or null when no run was active.
    function endRun(reason = 'quit') {
        if (!model.run) {
            const report = lastReport;
            lastReport = null;
            return report;
        }
        const payload = runSummary(reason);
        emit('run:end', payload);
        const report = finishRun(model, payload);
        storeGhost(report);
        finish(report);
        lastReport = null;
        return report;
    }

    // Flow V4: the trace of a new score record (Libre) becomes the level's ghost.
    function storeGhost(report: RunReport | null) {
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

    // At start() (Libre): the flag at the best distance, and on the record seed the
    // record-run ghost with its own distance. -> { ghost | null, flagX, flag: 'best' | 'record' | null, record }
    function ghostPlan(levelId: string, seed: number) {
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

    const record = (levelId: string) => levelRecord(model, levelId);

    // ------------------------------------------------------------ commands (menu)
    // `id`: mission id ('M07') or slot index. Never mid-run (Progression rule).
    function swapMission(id: string | number) {
        const active = model.save.missions.active;
        const slot = Number.isInteger(id) ? (id as number) : active.findIndex((entry) => entry?.id === id);
        if (slot < 0) return { ok: false, id: null };
        const result = swapSlot(model, slot);
        if (result.ok) {
            scheduleSave();
            pushMeta(true);
        }
        return result;
    }

    function equip(slot: string, id: string) {
        const ok = equipItem(model, slot, id);
        if (ok) {
            scheduleSave();
            pushMeta(true);
        }
        return ok;
    }

    function setFlag(name: string, on: boolean) {
        if (!isFeatureName(name) || typeof on !== 'boolean') return false;
        if (model.features[name] === on) return true;
        const ok = setFeatures(model, { ...model.features, [name]: on });
        if (ok) {
            scheduleSave();
            pushMeta(true);
        }
        return ok;
    }

    // Voyage menu commands (never mid-run).
    function markEpilogueSeen() {
        const ok = markEpilogue(model);
        if (ok) {
            scheduleSave();
            pushMeta(true);
        }
        return ok;
    }

    function resetStory() {
        const ok = resetStoryModel(model);
        if (ok) {
            scheduleSave();
            pushMeta(true);
        }
        return ok;
    }

    const isChapterUnlocked = (id: string) => chapterUnlocked(model, id);

    const onPageHide = () => flush();
    const onVisibility = () => {
        if (target?.document?.hidden) flush();
    };
    target?.addEventListener?.('pagehide', onPageHide);
    target?.document?.addEventListener?.('visibilitychange', onVisibility);

    // Ends an active run ('dispose', rewards kept) and flushes. No onMeta: the
    // circuit may already be gone.
    function dispose() {
        if (disposed) return;
        if (model.run) {
            const payload = runSummary('dispose');
            emit('run:end', payload);
            finishRun(model, payload);
        }
        clearNotices();
        if (metaTimer !== null) {
            clearTimer?.(metaTimer);
            metaTimer = null;
        }
        flush();
        disposed = true;
        off();
        target?.removeEventListener?.('pagehide', onPageHide);
        target?.document?.removeEventListener?.('visibilitychange', onVisibility);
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
