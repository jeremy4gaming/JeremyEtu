// Fabriques partagées par les tests journey-meta-*.test.ts : catalogue, modèle de progression, sauvegardes et événements.
import assert from 'node:assert/strict';
import type { EventContractEntry } from '../../Scripts/journey/meta/Events.ts';
import { EVENT_CONTRACT } from '../../Scripts/journey/meta/Events.ts';
import * as Catalog from '../../Scripts/journey/meta/Catalog.ts';
import * as P from '../../Scripts/journey/meta/Progression.ts';
import type { Effect, Goal, Model, Payload, RunReport, RunSummary } from '../../Scripts/journey/meta/Progression.ts';
import type { LoadResult, Save } from '../../Scripts/journey/meta/Save.ts';
import { createDefaultSave, loadSave } from '../../Scripts/journey/meta/Save.ts';

export const { LEVEL_IDS, MISSIONS, ACHIEVEMENTS, COSMETICS, CHAPTERS, BIOMES } = Catalog;
export const DUNES = LEVEL_IDS.dunes,
    CANYON = LEVEL_IDS.canyon,
    OASIS = LEVEL_IDS.oasis,
    RUINS = LEVEL_IDS.ruins;
export const ALL_ON = { grind: true, grab: true, glide: true, obstacles: true, reverse: true, voyage: true };
// R4: shipped mechanics + Voyage are ON by default; ALL_OFF reproduces a build without them.
export const ALL_OFF = { grind: false, grab: false, glide: false, obstacles: false, reverse: false, voyage: false };
export const CONTRACT: Record<string, EventContractEntry> = EVENT_CONTRACT;
export const asGoal = (goal: unknown) => goal as Goal;
export const now = () => 1_727_294_400_000;

export function missionOf(id: string) {
    const found = Catalog.missionById(id);
    assert.ok(found, id);
    return found;
}
export function load(...args: Parameters<typeof loadSave>): LoadResult & { save: Save } {
    const result = loadSave(...args);
    assert.ok(result.save);
    return result as LoadResult & { save: Save };
}
export function model(options: Parameters<typeof P.createModel>[1] = {}, save: unknown = null): Model {
    return P.createModel(save, { now, random: () => 0.25, ...options });
}
export function start(
    m: Model,
    mode = 'libre',
    levelId: string | null = DUNES,
    chapterId: string | number | null = null
) {
    return P.applyEvent(m, 'run:start', { mode, levelId, chapterId, t: 0, x: 2 } as Payload);
}
export function endOrNull(m: Model, summary: RunSummary = {}) {
    const effects = P.applyEvent(m, 'run:end', {
        reason: 'quit',
        distance: 0,
        score: 0,
        coins: 0,
        seconds: 0,
        mastery: 0,
        bestBank: { multiplier: 0, points: 0 },
        t: 0,
        x: 0,
        ...summary,
    });
    return (effects[0]?.['report'] ?? null) as RunReport | null;
}
export function end(m: Model, summary: RunSummary = {}): RunReport {
    const report = endOrNull(m, summary);
    assert.ok(report);
    return report;
}
export type GameEvent = [string, Payload];
export const trick = (t: number, x: number, extra: Payload = {}): GameEvent => [
    'trick',
    { kind: 'flip', turns: 1, route: 'ground', inPassage: false, points: 250, multiplier: 1, t, x, ...extra },
];
export const bank = (t: number, x: number, multiplier: number): GameEvent => [
    'combo:bank',
    { points: 500, multiplier, links: multiplier * 3, tricks: 2, final: false, t, x },
];
export function feed(m: Model, events: GameEvent[]) {
    const out: Effect[] = [];
    for (const [type, payload] of events) out.push(...P.applyEvent(m, type, payload));
    return out;
}
export function withLevel(level: number, extra: Partial<Save> = {}) {
    const save = createDefaultSave({ now, seed: 1234 });
    save.profile.xp = Catalog.xpToReachLevel(level);
    return Object.assign(save, extra);
}
export function forceMissions(m: Model, ids: string[]) {
    m.save.missions.active = ids.map((id) => ({ id, best: 0, idleRuns: 0, done: false, echo: false }));
}
