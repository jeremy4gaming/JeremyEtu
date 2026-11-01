// Horizons 3.0 Flow V4 — run challenges (« défis de course », Libre only). Pure:
// frozen pool, a deterministic draw per run seed, and a tiny evaluator driven by
// the event bus (Simulation's emit) plus a per-step tick for continuous goals
// (time survived, speed, clean distance, score, perfect launches).
//
// They replace the three fixed mastery goals in Libre. The runtime keeps the
// legacy channel: slot i done = bit (1 << i) of `state.mastery`, and
// `mastery:complete {flag, bonus, challengeId}` is emitted, so M08 / A10 and the
// HUD dots keep working. Voyage keeps its legacy mastery; Zen has none.
//
// Draw: 3 challenges from the pool, seeded by the run seed; the player level
// sets the highest tier (Catalog tierForLevel: 1, 3, 7, 12), the level's
// difficulty (1..5) leans the weights toward it; slot 0 always comes from the
// highest tier; the 3 types are distinct and one family (air / flow / hazard /
// endurance) never takes all three. Targets were tuned on the V3 bots
// (progression.md « Benchmark »).
export type {
    Condition,
    Where,
    SequenceStep,
    CountGoal,
    SequenceGoal,
    TickGoal,
    ChallengeDef,
    ChallengeItem,
    ChallengeGoalState,
    ChallengeRun,
    ChallengePayload,
    ChallengeSample,
} from './challenges/Types.ts';
export { CHALLENGE_COUNT, CHALLENGE_FAMILIES, CHALLENGES, challengeById } from './challenges/Pool.ts';
export { drawChallenges } from './challenges/Draw.ts';
export { createChallengeRun } from './challenges/Run.ts';
export { matches, challengeEvent, challengeTick } from './challenges/Evaluate.ts';
export { challengeText, formatProgress } from './challenges/Text.ts';
