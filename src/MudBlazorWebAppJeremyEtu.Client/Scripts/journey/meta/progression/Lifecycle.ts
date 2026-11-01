import { DISTANCE_XP_CAP, DISTANCE_XP_METERS, MASTERY_ALL, chapterById, comboXp, missionById } from '../Catalog.ts';
import type { Save } from '../Save.ts';
import { checkMetaAchievements, settle } from './Achievements.ts';
import { epilogueEffect, chapterState, onChapterEnd, resolveChapter, resumeChapter } from './Chapters.ts';
import { addXp, epilogueAvailable, MODES } from './Core.ts';
import { commitLifetime } from './Lifetime.ts';
import { drawMissions, missionCards } from './Missions.ts';
import { createGoalState } from './Goals.ts';
import { commitRecords } from './Records.ts';
import { challengeXp, runChallenges } from './RunChallenges.ts';
import type { Chapter, GoalState, Mission, Model, Run, RunReport, RunSummary } from './Types.ts';

type RunMetrics = { distance: number; seconds: number; bestMultiplier: number; mastery: number };

function missionGoalState(save: Save, mission: Mission): GoalState {
    if (mission.scope !== 'cumul') return createGoalState();
    const stored = save.missions.cumul[mission.id] ?? (save.missions.cumul[mission.id] = { progress: 0, set: [] });
    // Only progress and set are persisted; the transient fields (streak, cursor, t0, faultX)
    // are filled in so every goal kind steps from a defined state.
    return Object.assign(stored, { ...createGoalState(), ...stored }) as GoalState;
}

function openMissionSlots(save: Save, run: Run) {
    save.missions.active.forEach((entry, slot) => {
        const mission = missionById(entry.id);
        if (!mission || entry.done) return;
        const st = missionGoalState(save, mission);
        run.missions.push({
            slot,
            mission,
            st,
            done: false,
            startProgress: st.progress,
            shown: Math.floor(st.progress),
        });
    });
}

function seedAchievementStates(model: Model, run: Run) {
    for (const list of model.index.achievementsByType.values()) {
        for (const achievement of list) {
            if (model.save.achievements[achievement.id] === undefined && !run.achievementState.has(achievement.id)) {
                run.achievementState.set(achievement.id, createGoalState());
            }
        }
    }
}

function createRun(
    save: Save,
    {
        mode,
        chapter,
        levelId,
        startX,
        startT,
    }: { mode: string; chapter: Chapter | null; levelId: string | null; startX: number; startT: number }
): Run {
    const runLevel = chapter ? chapter.levelId : levelId;
    return {
        mode,
        levelId: runLevel,
        chapterId: chapter?.id ?? null,
        inert: mode === 'zen',
        startX,
        startT,
        lastT: 0,
        maxX: 0,
        chapter: chapter?.id ?? null,
        chapterT0: startT,
        segment: { levelId: runLevel, startX },
        levels: runLevel ? [runLevel] : [],
        visited: chapter ? [chapter.id] : [],
        chapters: [],
        ending: false,
        epilogue: false,
        xpBefore: save.profile.xp,
        levelBefore: save.profile.level,
        xp: {
            distance: 0,
            mastery: 0,
            combo: 0,
            missions: 0,
            chapter: 0,
            memories: 0,
            achievements: 0,
            medals: 0,
            records: 0,
        },
        bestMultiplier: 0,
        bestBankPoints: 0,
        mastery: 0,
        flips: 0,
        wipeouts: 0,
        challengeIds: [],
        missions: [],
        achievementState: new Map(),
        completed: [],
        achievements: [],
        memories: [],
        unlocks: [],
        biomes: [],
    };
}

export function beginRun(
    model: Model,
    {
        mode = 'libre',
        levelId = null,
        chapterId = null,
        x = 0,
        t = 0,
    }: { mode?: string; levelId?: string | null; chapterId?: string | number | null; x?: number; t?: number } = {}
): Run {
    if (model.run) finishRun(model, { reason: 'dispose' });
    const runMode = MODES.includes(mode) ? mode : 'libre';
    // Voyage (R2b): one continuous descent from `chapterId` to the end. The
    // current chapter / level advance on every `chapter:end`.
    const chapter = runMode === 'voyage' ? resolveChapter(chapterId, levelId) : null;
    const startX = Number.isFinite(x) ? x : 0,
        startT = Number.isFinite(t) ? t : 0;
    const run = createRun(model.save, { mode: runMode, chapter, levelId, startX, startT });
    if (!run.inert) {
        openMissionSlots(model.save, run);
        seedAchievementStates(model, run);
    }
    model.run = run;
    return run;
}

function settleVoyageArrival(model: Model, run: Run, info: RunSummary, reason: string) {
    if (run.mode !== 'voyage' || reason !== 'arrival' || !run.chapter || !chapterById(run.chapter)?.ending) return;
    // Safety net: the final arrival completes the last chapter even if its `chapter:end` was missed.
    const before = epilogueAvailable(model);
    if (
        onChapterEnd(model, run, {
            chapterId: run.chapter,
            t: typeof info.t === 'number' && Number.isFinite(info.t) ? info.t : run.lastT,
            x: typeof info.x === 'number' && Number.isFinite(info.x) ? info.x : run.maxX,
        })
    )
        epilogueEffect(model, run, before, null);
}

function createRunReport(model: Model, run: Run, info: RunSummary, reason: string, metrics: RunMetrics): RunReport {
    const save = model.save;
    return {
        mode: run.mode,
        levelId: run.levelId,
        chapterId: run.chapterId,
        reason,
        distance: metrics.distance,
        seconds: metrics.seconds,
        score: Number(info.score) || 0,
        coins: Number(info.coins) || 0,
        best: save.libre.best[String(run.levelId)] ?? 0,
        newBest: false,
        bestMultiplier: 0,
        mastery: 0,
        xp: { ...run.xp, total: 0 },
        xpBefore: run.xpBefore,
        xpAfter: run.xpBefore,
        levelBefore: run.levelBefore,
        levelAfter: run.levelBefore,
        levelUp: false,
        stars: save.profile.stars,
        missions: [],
        completedMissions: [],
        achievements: [],
        memories: [],
        unlocks: [],
        biomes: [],
        newMissions: [],
        chapter: null,
        chapters: [],
        nextChapter: null,
        arrival: false,
        ending: false,
        epilogue: false,
        // Flow V4 (Libre): records {score, distance, seconds, combo, comboPoints, trick}, medal, challenges, seed.
        records: null,
        medal: null,
        challenges: [],
        seed: 0,
        recordRun: false,
        anyRecord: false,
        ghost: false,
    };
}

function finishInertRun(model: Model, report: RunReport, seconds: number) {
    const save = model.save;
    // Zen: nothing is awarded. Only the hidden cumulative time is tracked.
    save.stats.zenSeconds = Math.min(1e12, save.stats.zenSeconds + seconds);
    model.dirty = true;
    checkMetaAchievements(model); // A16 « Silence » (0 XP), revealed later in the Carnet
    model.run = null;
    report.xpAfter = save.profile.xp;
    report.levelAfter = save.profile.level;
    return report;
}

function awardRunXp(model: Model, run: Run, info: RunSummary, metrics: RunMetrics) {
    addXp(model, Math.min(DISTANCE_XP_CAP, Math.floor(metrics.distance / DISTANCE_XP_METERS)), 'distance');
    if (run.mode === 'libre') addXp(model, challengeXp(run, info, metrics.mastery), 'mastery');
    addXp(model, comboXp(metrics.bestMultiplier), 'combo');
}

function updateRunStats(save: Save, run: Run, metrics: RunMetrics) {
    const stats = save.stats;
    stats.runs++;
    stats.distance = Math.min(1e12, stats.distance + metrics.distance);
    stats.playSeconds = Math.min(1e12, stats.playSeconds + metrics.seconds);
    stats.flips += run.flips;
    stats.wipeouts += run.wipeouts;
    stats.bestComboMultiplier = Math.max(stats.bestComboMultiplier, metrics.bestMultiplier);
}

// Libre bests and records of the level, then its records / medal XP.
function commitLevelBests(model: Model, run: Run, info: RunSummary, report: RunReport, metrics: RunMetrics) {
    const levelId = run.levelId;
    if (!levelId) return;
    const save = model.save;
    const { distance, bestMultiplier, mastery } = metrics;
    const previous = save.libre.best[levelId] ?? 0;
    if (distance > previous) {
        save.libre.best[levelId] = distance;
        report.newBest = previous > 0;
    }
    report.best = Math.max(previous, distance);
    if (bestMultiplier > (save.libre.bestCombo[levelId] ?? 0)) save.libre.bestCombo[levelId] = bestMultiplier;
    if (mastery === MASTERY_ALL) save.libre.masteryAll[levelId] = true;
    // Flow V4: records, medal and their skill XP (never raw score).
    commitRecords(model, run, info, metrics, report);
}

function updateMissionIdle(save: Save, run: Run) {
    for (const running of run.missions) {
        const entry = save.missions.active[running.slot];
        if (!entry || running.done) continue;
        const inScope = !running.mission.biome || run.levels.includes(running.mission.biome);
        if (!inScope) continue;
        entry.idleRuns = running.st.progress > running.startProgress ? 0 : entry.idleRuns + 1;
        entry.best = Math.max(entry.best, running.st.progress);
    }
}

function fillRunOutcome(model: Model, run: Run, report: RunReport, reason: string) {
    report.completedMissions = [...run.completed];
    report.achievements = [...run.achievements];
    report.memories = [...run.memories];
    report.unlocks = [...run.unlocks];
    report.biomes = [...run.biomes];
    report.chapter = run.chapters.at(-1)?.chapterId ?? null;
    if (run.mode === 'voyage') {
        report.chapters = run.chapters.map((entry) => ({ ...entry }));
        report.nextChapter = resumeChapter(model);
        report.arrival = reason === 'arrival';
        report.ending = run.ending;
        report.epilogue = run.epilogue;
    }
}

function runMetrics(run: Run, info: RunSummary): RunMetrics {
    return {
        distance: Math.max(0, Math.floor(Math.max(Number(info.distance) || 0, run.maxX))),
        seconds: Math.max(0, Number(info.seconds) || 0, run.lastT - run.startT),
        bestMultiplier: Math.min(5, Math.max(run.bestMultiplier, Number(info.bestBank?.multiplier) || 0)),
        mastery: (run.mastery | (Number(info.mastery) || 0)) & MASTERY_ALL,
    };
}

// Ends the run: run XP (distance capped, mastery, best combo), stats, bests,
// meta achievements, unlocks, idle counters and new mission draws.
export function finishRun(model: Model, summary: RunSummary | null = {}): RunReport | null {
    const run = model.run;
    if (!run) return null;
    const save = model.save;
    const info = summary ?? {};
    const reason = info.reason ?? 'quit';
    settleVoyageArrival(model, run, info, reason);
    const metrics = runMetrics(run, info);
    const report = createRunReport(model, run, info, reason, metrics);
    if (run.inert) return finishInertRun(model, report, metrics.seconds);
    awardRunXp(model, run, info, metrics);
    updateRunStats(save, run, metrics);
    if (run.mode === 'libre' && run.levelId) commitLevelBests(model, run, info, report, metrics);
    // Flow V4: run challenges (Libre) and run-level lifetime stats.
    report.challenges = runChallenges(run, info);
    if (run.mode === 'libre') commitLifetime(save, run, info, report, metrics.seconds);
    report.seed = Number.isFinite(Number(info.seed)) ? Number(info.seed) >>> 0 : 0;
    for (const id of run.visited) chapterState(save.story, id).runs++;
    updateMissionIdle(save, run);
    report.missions = missionCards(model);
    settle(model);
    fillRunOutcome(model, run, report, reason);
    report.bestMultiplier = metrics.bestMultiplier;
    report.mastery = metrics.mastery;
    report.xp = { ...run.xp, total: save.profile.xp - run.xpBefore };
    model.run = null;
    report.newMissions = drawMissions(model);
    report.xpAfter = save.profile.xp;
    report.levelAfter = save.profile.level;
    report.levelUp = report.levelAfter > report.levelBefore;
    report.stars = save.profile.stars;
    model.dirty = true;
    return report;
}
