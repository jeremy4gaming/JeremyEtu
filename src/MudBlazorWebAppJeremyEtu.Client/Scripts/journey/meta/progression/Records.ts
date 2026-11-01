import { MEDALS, MEDAL_NAMES, RECORD_XP, medalForScore } from '../Catalog.ts';
import { emptyRecord } from '../Save.ts';
import { addXp, stamp } from './Core.ts';
import type {
    LevelRecord,
    Model,
    RecordLine,
    RecordLines,
    RecordTrick,
    Run,
    RunReport,
    RunSummary,
    TrickLine,
} from './Types.ts';

const RECORD_KEYS: Array<keyof RecordLines> = ['score', 'distance', 'seconds', 'combo', 'comboPoints', 'trick'];

const recordLine = (value: number, previous: number): RecordLine => ({
    value,
    previous,
    delta: value - previous,
    isNew: value > previous && value > 0,
    first: !(previous > 0) && value > 0,
});

function runTrick(raw: RunSummary['bestTrick']): RecordTrick | null {
    if (!raw || typeof raw.name !== 'string' || !raw.name.trim()) return null;
    return {
        name: raw.name.trim().slice(0, 64),
        points: Math.max(0, Math.floor(Number(raw.points) || 0)),
        turns: Math.max(0, Math.floor(Number(raw.turns) || 0)),
    };
}

// Next medal above `score` (the results card's « prochaine médaille »), or null.
export function nextMedal(score: unknown) {
    const next = MEDALS.find((medal) => medal.score > (Number(score) || 0));
    return next
        ? {
              tier: next.tier,
              name: next.name,
              score: next.score,
              remaining: next.score - Math.floor(Number(score) || 0),
          }
        : null;
}

function trickLine(record: LevelRecord, trick: RecordTrick | null): TrickLine {
    const previous = record.trick;
    const points = trick?.points ?? 0;
    const previousPoints = previous?.points ?? 0;
    return {
        name: trick?.name ?? null,
        points,
        previousName: previous?.name ?? null,
        previous: previousPoints,
        delta: points - previousPoints,
        isNew: !!trick && points > previousPoints,
        first: !!trick && !previous,
    };
}

function buildRecordLines(
    record: LevelRecord,
    inputs: {
        score: number;
        distance: number;
        time: number;
        bestMultiplier: number;
        bankPoints: number;
        trick: RecordTrick | null;
    }
): RecordLines {
    const { score, distance, time, bestMultiplier, bankPoints, trick } = inputs;
    return {
        score: recordLine(score, record.score),
        distance: recordLine(distance, record.distance),
        seconds: recordLine(time, record.seconds),
        combo: recordLine(bestMultiplier, record.combo),
        comboPoints: recordLine(bankPoints, record.comboPoints),
        trick: trickLine(record, trick),
    };
}

// The record run (best score) keeps its seed: « Défier mon record » / the ghost.
function commitScoreRecord(
    model: Model,
    record: LevelRecord,
    first: boolean,
    inputs: { score: number; distance: number; seed: number },
    report: RunReport
) {
    record.score = inputs.score;
    record.seed = inputs.seed;
    record.ghost = false;
    record.ghostDistance = inputs.distance;
    report.recordRun = inputs.seed > 0;
    if (!first) addXp(model, RECORD_XP, 'records');
}

function commitMedal(model: Model, record: LevelRecord, score: number, report: RunReport) {
    const tier = medalForScore(score);
    const previous = record.medal;
    if (tier > previous) {
        record.medal = tier;
        let xp = 0;
        for (const medal of MEDALS) if (medal.tier > previous && medal.tier <= tier) xp += medal.xp;
        addXp(model, xp, 'medals');
    }
    report.medal = {
        tier,
        name: MEDAL_NAMES[tier] || null,
        previous,
        previousName: MEDAL_NAMES[previous] || null,
        best: Math.max(tier, previous),
        isNew: tier > previous,
        next: nextMedal(score),
    };
}

// Libre run end: records of the level, its medal, the record-run seed (ghost),
// and the skill XP (first time each medal tier on the level, a beaten score record).
export function commitRecords(
    model: Model,
    run: Run,
    info: RunSummary,
    { distance, seconds, bestMultiplier }: { distance: number; seconds: number; bestMultiplier: number },
    report: RunReport
) {
    const save = model.save;
    const levelKey = String(run.levelId);
    const record = save.records[levelKey] ?? (save.records[levelKey] = emptyRecord());
    const score = Math.max(0, Math.floor(Number(info.score) || 0));
    const time = Math.round(Math.max(0, seconds) * 10) / 10;
    const bankPoints = Math.max(run.bestBankPoints, Math.floor(Number(info.bestBank?.points) || 0));
    const trick = runTrick(info.bestTrick);
    const seed = Number.isFinite(Number(info.seed)) ? Number(info.seed) >>> 0 : 0;
    const records = buildRecordLines(record, { score, distance, time, bestMultiplier, bankPoints, trick });
    if (records.score.isNew) {
        commitScoreRecord(model, record, records.score.first, { score, distance, seed }, report);
    }
    if (records.distance.isNew) record.distance = distance;
    if (records.seconds.isNew) record.seconds = time;
    if (records.combo.isNew) record.combo = bestMultiplier;
    if (records.comboPoints.isNew) record.comboPoints = bankPoints;
    if (records.trick.isNew) record.trick = trick;
    record.runs++;
    record.at = stamp(model);
    commitMedal(model, record, score, report);
    report.records = records;
    report.anyRecord = RECORD_KEYS.some((key) => records[key].isNew && !records[key].first);
    model.dirty = true;
}

// Bridge command after the ghost trace of the record run was stored.
export function markGhost(model: Model, levelId: string, seed: number) {
    const record = model.save.records?.[levelId];
    if (!record || !(seed > 0) || record.seed !== seed >>> 0) return false;
    record.ghost = true;
    model.dirty = true;
    return true;
}

export function recordView(record: LevelRecord | null | undefined) {
    if (!record) return null;
    return {
        score: record.score,
        distance: record.distance,
        seconds: record.seconds,
        combo: record.combo,
        comboPoints: record.comboPoints,
        trick: record.trick ? { ...record.trick } : null,
        medal: record.medal,
        medalName: MEDAL_NAMES[record.medal] || null,
        seed: record.seed,
        ghost: record.ghost === true,
        ghostDistance: record.ghostDistance,
        runs: record.runs,
    };
}

export function levelRecord(model: Model, levelId: string) {
    return recordView(model.save.records?.[levelId] ?? null);
}
