// Deterministic rider bots over the real runtime step()
// (shared by storm.test.ts and flow/human.test.ts; not a test
// file itself). Presentation imports of simulation.ts are replaced by stubs, so
// the whole motion, scoring, Flow and storm come from the runtime modules.
//
// Policies (only *when to press* is decided here, like a player's thumb):
// - 'passive': never presses.
// - 'hold':    holds whenever grounded (dives everywhere) and never times a
//              release: it lets go only once airborne past the coyote window, so
//              it never jumps (rocks and chasms catch it) and never spins.
// - 'crest':   holds in the dips, releases in the crest window, at chasm lips
//              and before rocks; lets go in the air (no tricks).
// - 'tricks':  'crest' + air tricks planned from a ballistic prediction of the
//              landing: as many clean turns as the air allows (front when the
//              spin can start rising, alternating with back flips started after
//              the apex when the descent is long enough), then a grab tap if
//              there is still time, else a grab alone on short airs.
// - 'singles': 'tricks' capped at one forward turn per air (a casual trickster).
//
// runtime.ts holds the environment, the types and the report, policy.ts the policies, human.ts the average human.
// This file exports all of them.
export type { BotState, HumanOptions, Policy, RideOptions, RideSummary, StepObserver } from './runtime.ts';
export { DT, IDS, Input, makeRun, RAW, Sim, T, W } from './runtime.ts';
export { ride } from './policy.ts';
export { HUMAN, rideHuman } from './human.ts';
