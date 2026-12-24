// The simulation of a run: reset, jump, and the fixed step of 1/120 s (travel, turns, landings, routes, pickups, combo,
// acts). The rules and their numbers are pure and elsewhere: ../world-sequence.ts (momentum, launch), ../features.ts
// (rails, grab, wing), ../combo.ts, ../flow-mode.ts, ../storm.ts, ../meta/challenges.ts. What happens goes to state.events
// (../meta/events.ts), in STEP_ORDER within a step.
//
// One button:
//   - on the ground, holding dives and charges, letting go jumps; on a rail, it charges the hop;
//   - in the air, holding turns: forward if the turn starts on the way up, backward after the apex, and the direction is
//     kept until the landing. A short press grabs the board, a press inside a thermal opens the wing;
//   - a press too close to the ground for a turn dives.
//
// Three modes:
//   - Libre: score, Flow, storm, three challenges drawn from the seed. Touching an obstacle is a fall;
//   - Voyage: beats, memories and ends of chapters (../story.ts). No storm, an obstacle only makes the rider stumble, and
//     no notice carries a number;
//   - Zen: no score, no loss, no wind.
//
// The wind of state.weather only pushes on sand, never in the air nor on a rail: what is within reach stays so.
// The parts are in ./simulation/.

export type { Run } from './simulation/run.ts';
export { CLOSE_GAP, CLOSE_GAP_LANDING, CLOSE_ROCK } from './simulation/constants.ts';
export { clearAirTricks, noticePoints } from './simulation/common.ts';
export { emit } from './simulation/events.ts';
export { closeWing } from './simulation/wing.ts';
export { release } from './simulation/release.ts';
export { startWipeout } from './simulation/wipeout.ts';
export { creditStyle, flowScale, surge } from './simulation/scoring.ts';
export { resetPlayer } from './simulation/reset.ts';
export { bankLiveCombo } from './simulation/progress.ts';
export { step } from './simulation/step.ts';
