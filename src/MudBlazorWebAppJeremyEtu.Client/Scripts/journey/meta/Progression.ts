// Horizons 2.0 progression reducer (H2-008). Pure: no I/O, no timers, no
// globals; time is injected (`now`), randomness only through the save seed.
// Like Combo.js it mutates the model it owns (no per-event cloning) and
// returns small effect lists; `EMPTY` (frozen, shared) when nothing happened.
//
// Loop protected: Play → Master → Take risks → Be rewarded → Unlock → Replay.
// XP never comes from raw score; distance XP is capped per run; Zen is inert
// (no XP, no missions, no achievements progress; only `stats.zenSeconds`).
//
// Runtime wiring (R2, not done here): a bridge subscribes `applyEvent` to
// `state.events` ('*'), persists with Save.writeSave when `model.dirty`, and
// forwards effects/report to the HUD/Razor through a low-frequency channel.
//
// Implementation lives in ./progression/ (one module per domain); this file is
// the public entry point and keeps the historical export list.
export { xpForLevel, xpToReachLevel, levelForXp, starsForXp, tierForLevel } from './Catalog.ts';
export { achievementById, missionById, cosmeticById, chapterById } from './Catalog.ts';
export { MODES, EMPTY, levelProgress } from './progression/Core.ts';
export { trickKindOf, matches, stepGoal, goalTypes } from './progression/Goals.ts';
export { createModel, setFeatures, reconcile, setOption, metaSnapshot } from './progression/Model.ts';
export { equip, cosmeticList } from './progression/Cosmetics.ts';
export { achievementList } from './progression/Achievements.ts';
export { swapMission, missionCards } from './progression/Missions.ts';
export { isChapterUnlocked, markEpilogueSeen, resetStory, storySnapshot } from './progression/Chapters.ts';
export { markGhost, levelRecord } from './progression/Records.ts';
export { beginRun, finishRun } from './progression/Lifecycle.ts';
export { applyEvent } from './progression/Reducer.ts';
export type {
    Mission,
    Biome,
    Cosmetic,
    Chapter,
    Achievement,
    Condition,
    Where,
    GoalStep,
    Goal,
    GoalState,
    GoalContext,
    Payload,
    Effect,
    CosmeticSource,
    AchievementMeta,
    LevelRecord,
    RecordTrick,
    ChapterEntry,
    RunMission,
    Run,
    ProgressionIndex,
    Model,
    RecordLine,
    TrickLine,
    RecordLines,
    MedalReport,
    ChallengeReport,
    MissionCard,
    RunReport,
    ChallengeInfo,
    RunSummary,
} from './progression/Types.ts';
