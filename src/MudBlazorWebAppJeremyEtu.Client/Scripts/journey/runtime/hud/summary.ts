// Résumé de run à basse fréquence pour les cartes pause et résultat du Razor (voir Hud.ts).
import { comboActive, comboMultiplier } from '../../Combo.ts';
import type { JourneyState } from '../State.ts';
import type { HudRunStats, HudState } from './types.ts';
import { getBest, runMode, statsOf, voyageChapter } from './shared.ts';

// Flow V3 run summary block (also used by tests): best trick, time survived,
// Flow count and seconds, end reason, close calls. Plain data, no allocation
// beyond the returned object (called on phase changes only).
export function runSummaryStats(state: JourneyState) {
    const stats = statsOf(state);
    const best = stats?.bestTrick ?? null;
    return {
        seconds: Math.max(0, Math.round((state.runSeconds ?? 0) * 10) / 10),
        endReason: stats?.endReason ?? null,
        ...bestTrickStats(best),
        tricks: stats?.tricks ?? 0,
        ...flowStats(state),
        ...countStats(stats),
        stormClosest: state.storm?.enabled ? Math.max(0, Math.round(state.storm.closest ?? 0)) : null,
    };
}

function countStats(stats: HudRunStats | null) {
    return {
        maxMultiplier: stats?.maxMultiplier ?? 0,
        closeCalls: stats?.closeCalls ?? 0,
        hazardClears: stats?.hazardClears ?? 0,
        perfects: stats?.perfects ?? 0,
    };
}

function bestTrickStats(best: { name: string; points: number } | null) {
    return { bestTrick: best ? best.name : null, bestTrickPoints: best ? best.points : 0 };
}

function flowStats(state: JourneyState) {
    return {
        flows: state.flow?.count ?? 0,
        flowSeconds: Math.round((state.flow?.total ?? 0) * 10) / 10,
    };
}

// `meta` is the progression run report (MetaBridge.endRun(), stored by the
// orchestrator as `state.metaReport`); if it lands after the first 'finished'
// summary, the summary is sent once more with it (still no traffic during play).
export function pushSummary(state: JourneyState, phase: string) {
    const meta = phase === 'finished' ? state.metaReport : null;
    const hud = state.hud as HudState | null;
    if (state.lastHudPayload === phase && (!hud || hud.summaryMeta === meta)) return;
    state.lastHudPayload = phase;
    if (hud) hud.summaryMeta = meta;
    if (!state.dotnet || (phase !== 'paused' && phase !== 'finished')) return;
    state.dotnet.invokeMethodAsync('OnRunSummary', summaryPayload(state, phase, hud, meta)).catch(() => {});
}

function summaryPayload(
    state: JourneyState,
    phase: string,
    hud: HudState | null,
    meta: JourneyState['metaReport'] | null
) {
    const combo = comboPayload(state);
    const chapter =
        runMode(state) === 'voyage' && hud
            ? voyageChapter(state, (hud.voyage ??= { chapter: null, progress: 0 })).chapter
            : null;
    const mask = chapter && hud && hud.story.chapter === chapter.id ? hud.story.mask : 0;
    const run = runSummaryStats(state);
    return {
        phase,
        mode: runMode(state),
        reason: phase === 'finished' ? endReason(state, meta, run) : null,
        chapterId: chapter?.id ?? null,
        memoriesFound: memoryCount(mask),
        bestComboMultiplier: Math.max(
            hud?.bestCombo ?? 0,
            combo.finalComboMultiplier,
            combo.comboMultiplier,
            run.maxMultiplier
        ),
        meta,
        distance: Math.floor(state.x),
        score: state.score,
        coins: state.coins,
        best: getBest(state),
        online: state.online,
        mastery: state.mastery,
        highPickups: state.highPickups,
        ...combo,
        // Flow V3: complete run data for the results card (records: ProgressionAgent, V4).
        seconds: run.seconds,
        bestTrick: run.bestTrick,
        bestTrickPoints: run.bestTrickPoints,
        tricks: run.tricks,
        flows: run.flows,
        flowSeconds: run.flowSeconds,
        maxComboMultiplier: run.maxMultiplier,
        closeCalls: run.closeCalls,
        stormClosest: run.stormClosest,
    };
}

function comboPayload(state: JourneyState) {
    const comboLive = comboActive(state.combo) && !state.finished;
    return {
        comboMultiplier: comboLive ? comboMultiplier(state.combo) : 0,
        comboPoints: comboLive ? state.combo.pending : 0,
        finalComboMultiplier: state.finished ? (state.finalCombo?.multiplier ?? 0) : 0,
        finalComboPoints: state.finished ? (state.finalCombo?.points ?? 0) : 0,
    };
}

// Why the run ended: 'arrival' (Voyage, after chapter V), 'storm' (Libre,
// Flow V3), 'quit', … and where it stands.
function endReason(
    state: JourneyState,
    meta: JourneyState['metaReport'] | null,
    run: ReturnType<typeof runSummaryStats>
) {
    if (state.voyageArrived) return 'arrival';
    return meta?.reason ?? run.endReason ?? 'quit';
}

function memoryCount(mask: number) {
    return (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1);
}
