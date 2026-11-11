// Fabriques partagées par les tests journey-progression-*.test.ts : sauvegardes v2, records, défis, fantômes et bots.
import assert from 'node:assert/strict';
import type { GhostRecorder } from '../../Scripts/journey/meta/GhostTrace.ts';
import type { ChallengeDef, ChallengeRun } from '../../Scripts/journey/meta/Challenges.ts';
import type {
    MedalReport,
    Model,
    Payload,
    RecordLines,
    RunReport,
    RunSummary,
} from '../../Scripts/journey/meta/Progression.ts';
import type { Save } from '../../Scripts/journey/meta/Save.ts';
import { makeRun } from './journey-bots.ts';
import type { BotState } from './journey-bots.ts';

const Catalog = await import('../../Scripts/journey/meta/Catalog.ts');
const P = await import('../../Scripts/journey/meta/Progression.ts');
const Ch = await import('../../Scripts/journey/meta/Challenges.ts');
const G = await import('../../Scripts/journey/meta/GhostTrace.ts');

export const DUNES = Catalog.LEVEL_IDS.dunes,
    CANYON = Catalog.LEVEL_IDS.canyon;
export const TAU = Math.PI * 2;
export const now = () => 1_790_000_000_000;

export type Fields = Record<string, unknown>;
export type GameEvent = [type: string, payload: Fields];
export const emit = (m: Model, type: string, payload: Fields) => P.applyEvent(m, type, payload as Payload);
export const recordOf = (save: Save, id: string) => {
    const record = save.records[id];
    assert.ok(record);
    return record;
};
export const withRecords = (report: RunReport) => {
    assert.ok(report.records && report.medal);
    return report as RunReport & { records: RecordLines; medal: MedalReport };
};
export const challengeDef = (id: string) => {
    const def = Ch.challengeById(id);
    assert.ok(def);
    return def;
};
export const challengeDefs = (ids: string[]): ChallengeDef[] => ids.map(challengeDef);
export const encoded = (recorder: GhostRecorder, meta: Parameters<typeof G.encodeGhost>[1]) => {
    const text = G.encodeGhost(recorder, meta);
    assert.ok(text);
    return text;
};
export const decoded = (text: string | null) => {
    const ghost = G.decodeGhost(text);
    assert.ok(ghost);
    return ghost;
};
export const sample = (array: Float32Array, i: number) => array[i] as number;
export const family = (def: ChallengeDef) => Ch.CHALLENGE_FAMILIES[def.type] as string;
export type ChallengeBot = BotState & { challengeRun: ChallengeRun };
export const botRun = (...args: Parameters<typeof makeRun>) => makeRun(...args) as ChallengeBot;
export const notices = () => (globalThis as unknown as { __notices: string[] }).__notices;

export function model(save: Save | null = null, features?: Record<string, unknown>) {
    return P.createModel(save, { now, random: () => 0.25, features });
}
export function start(m: Model, mode = 'libre', levelId: string = DUNES) {
    return emit(m, 'run:start', { mode, levelId, chapterId: null, t: 0, x: 2 });
}
export function end(m: Model, summary: RunSummary = {}) {
    const effects = emit(m, 'run:end', {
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
    const report = effects[0]?.['report'] as RunReport | undefined;
    assert.ok(report);
    return report;
}
export function feed(m: Model, events: GameEvent[]) {
    const out = [];
    for (const [type, payload] of events) out.push(...emit(m, type, payload));
    return out;
}
export const trick = (t: number, extra: Fields = {}): GameEvent => [
    'trick',
    { kind: 'flip', turns: 1, route: 'ground', inPassage: false, points: 250, multiplier: 1, t, x: 10 * t, ...extra },
];
