// The end of a run of Libre: its challenges, its medal, and the records of its landscape.
import { CHALLENGE_SET_XP, CHALLENGE_XP, MEDALS, RECORD_XP, medalForScore, medalOf } from '../catalog.ts';
import { CHALLENGE_COUNT, formatProgress, type Challenge } from '../challenges.ts';
import { recordOf, type LevelRecord } from '../save/shape.ts';
import { earn, type Model, type Run } from './model.ts';

/** What a run was worth. */
export interface RunResult {
    score: number;
    distance: number;
    seconds: number;
    /** Multiplier of the best chain put in the bank, or 0. */
    bestCombo: number;
    bestTrick: { name: string; points: number } | null;
    /** Perfect launches. */
    perfects: number;
    /** Of the terrain, and the challenges that came with it: none out of Libre. */
    seed: number;
    challenges: readonly Challenge[];
}

export function finishLibre(model: Model, run: Run, result: RunResult) {
    const { challenges, seed } = result;
    const record = recordOf(model.save, run.leg.levelId);
    const previous = recordView(record);
    const done = challenges.filter((challenge) => challenge.done);
    const mastered = done.length === CHALLENGE_COUNT;
    const xp = done.reduce((sum, { def }) => sum + CHALLENGE_XP[def.tier], 0);
    earn(model, 'challenges', mastered ? xp + CHALLENGE_SET_XP : xp);
    updateRecord(model, record, result);
    record.mastered ||= mastered;
    updateLogbook(model, result, done.length, mastered);
    return {
        seed,
        /** The record as it was before this run. */
        previous,
        challenges: challenges.map((challenge) => ({
            label: challenge.def.label,
            done: challenge.done,
            progress: challenge.done || challenge.def.goal.target === 1 ? null : formatProgress(challenge),
            xp: CHALLENGE_XP[challenge.def.tier],
        })),
    };
}

function updateRecord(model: Model, record: LevelRecord, result: RunResult) {
    const { score, distance, seconds, bestCombo, bestTrick, seed } = result;
    if (score > record.score) {
        if (record.score > 0) earn(model, 'records', RECORD_XP);
        Object.assign(record, { score, seed, ghost: false });
    }
    const medal = medalForScore(score);
    for (const { tier, xp } of MEDALS) if (tier > record.medal && tier <= medal) earn(model, 'medals', xp);
    record.medal = Math.max(record.medal, medal);
    record.distance = Math.max(record.distance, distance);
    record.seconds = Math.max(record.seconds, seconds);
    record.combo = Math.max(record.combo, bestCombo);
    if (bestTrick && bestTrick.points > (record.trick?.points ?? 0)) record.trick = bestTrick;
}

function updateLogbook({ save: { lifetime } }: Model, result: RunResult, challenges: number, mastered: boolean) {
    lifetime.libreRuns++;
    lifetime.stormSeconds += result.seconds;
    lifetime.longestStorm = Math.max(lifetime.longestStorm, result.seconds);
    lifetime.bestScore = Math.max(lifetime.bestScore, result.score);
    lifetime.perfects += result.perfects;
    lifetime.challenges += challenges;
    if (mastered) lifetime.challengeSets++;
}

/** Null until the first run in the landscape. */
export function recordView({ score, distance, seconds, combo, trick, medal, seed, ghost }: LevelRecord) {
    if (score === 0 && distance === 0) return null;
    return { score, distance, seconds, combo, trick, medal: medalOf(medal), seed, ghost };
}
