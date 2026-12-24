// Gameplay simulation: run reset, jump, 120 Hz fixed step (travel, air
// rotation, landing classification, route changes, pickups, combo tick,
// milestones and acts) and wipeout. Presentation calls go to Feedback/Audio/Hud.
// Mechanics (rules in ../features.ts):
// - rails (grounded with state.rail set): latch from above, joints sing, hold
//   charges the hop (no brake), release hops, cadence in the last-joint window,
//   automatic exit at the rail end; the combo grace is held while on the rail;
// - grab: a short tap in the air near upright (state.grabs / state.grabPose);
// - wing: a new press inside a thermal column opens it; holding keeps gliding.
// Zen (state.mode === 'zen'): no score/combo/mastery/milestone points; a
// wipeout or a hard landing costs nothing. Events go to state.events
// (../meta/events.ts) in STEP_ORDER within a step.
// Voyage (state.mode === 'voyage' with state.sequence): ../story.ts lays out
// beats, chapter ends and 3 memories per chapter; step() emits chapter:beat,
// memory:found and chapter:end, and sets state.voyageArrived after the last
// chapter (the loop ends the run). Act-local queries (skyway, rails,
// thermals, act names) go through Track course() (the sequence); Libre/Zen unchanged.
// Weather: state.weather (written by the
// weather system, may be null) adds a gentle wind term on sand only — headwind
// ≤ WIND_HEAD_MAX u/s², tailwind ≤ WIND_TAIL_MAX, speed floor/cap unchanged,
// never in the air or on rails (jump reachability stays valid), never in Zen.
// Voyage and Zen notices carry words only, never numbers.
// Onboarding: the first rail / thermal / grab / cadence / wing of a run gets
// one short hint (see "Onboarding" below). Rolling off a rail end
// onto the next rail is support (a hop or an air trick is needed for a grind trick).
// « Flow » (rules and numbers in ../world-sequence.ts):
// - grounded hold = dive / pump (state.pumping): gains in descents, small cost on
//   climbs, never a brake; release = jump, carried along the up-face just ridden,
//   « parfait » inside the crest window (state.lastLaunch.perfect);
// - travel profile per mode (travelProfile: Zen keeps its old gentleness), live
//   cap = speedCap(profile, state.speedCapBonus) (raised by Flow);
// - touchdown converts the fall along the slope (landingSpeed); airborne gravity
//   floats fast riders (airGravity), unchanged at 7.2–20 m/s;
// - fork: only an actual jump before the ramp keeps the lower line.
// Read by the other systems, never written: state.speed, state.pumping,
// state.airTime, state.lastLaunch, state.lastLandingBoost, state.speedCapBonus.
// « Flow » terrain (rules in ../terrain.ts
// and actLayout of world-sequence.ts):
// - forks are per act (forkAt: position, length, sometimes none); the fork
//   decision, passage events and the act:end report follow the act's own fork;
// - chasms: rolling onto the void leaves the lip; over the void there is no
//   ground; touching the pit (or the far wall from below) is a fall: wipeout,
//   respawn HAZARD.respawnAfter u past the far lip, speed × HAZARD.chasmKeep;
// - obstacles: touching one on the lower line is a wipeout (Libre) or a
//   stumble (Voyage); passing over it emits obstacle:clear (method jump / glide
//   / rail); each chasm and the first rocks are telegraphed by a notice;
// - state.difficultyTier / state.difficulty follow the act (for HUD / storm).
// « Flow » (pure rules in ../combo.ts,
// ../flow-mode.ts and ../storm.ts):
// - one-button spin direction: the first spin of a jump turns forward (legacy
//   « salto ») when it starts while rising, backward (« salto arrière », Combo
//   kind 'reverse') when it starts after the apex (vy <= REVERSE_SPIN_VY); the
//   direction is locked for the rest of the air. A grab tap never locks it;
// - a grab tapped at the apex (|vy| <= STRETCH_VY) is a « saisie tendue »
//   (longer pose, Combo kind 'stretch'); a flip + grab in one air earns the
//   « … saisi » bonus (flipGrab); rotations escalate (rotationWeight of combo.ts);
// - style links: perfect launch, down-face landing boost, obstacles and chasms
//   cleared (« AU RAS ! » when close); named chains (chainCallout of combo.ts);
// - Flow (state.flow, flow:start / flow:end): gauge from tricks and style,
//   FLOW → state.speedCapBonus, extra acceleration, ×2 trick points (Libre),
//   relic magnet; Voyage keeps speed/feel only; Zen has none;
// - storm (state.storm, Libre only; storm:warn / storm:caught): pushed back by
//   tricks / perfect launches / Flow, surges on wipeouts; when it catches the
//   rider nothing moves any more, and the loop ends the run once the sand has covered them;
// - state.runStats (tricks, best trick, flows, max multiplier, close calls) and
//   state.trickCallout feed the HUD and the run summary.
// Trick events keep kind 'flip' for both directions (missions count turns) and
// add `direction` ('front' | 'back'), `name` and, for grabs, `variant`.
// Challenges (pure rules in ../meta/challenges.ts): in Libre, three run challenges drawn
// from the run seed (player level + level difficulty) replace the fixed mastery
// goals. They listen to this module's own events (emit) and to a per-step tick;
// a completion adds its score bonus, sets bit (1 << slot) of state.mastery and
// emits mastery:complete {flag, bonus, challengeId}; all three pay a set bonus.
// HUD channel: state.challenges = [{id, label, progress, target, done, unit…}] and
// state.challengeText (the masteryText line). Voyage keeps the legacy mastery.

export type { Run } from './simulation/run.ts';
export { WIND_HEAD_MAX, WIND_TAIL_MAX, windAcceleration, windSpeed } from './simulation/wind.ts';
export {
    AIR_SPIN_RATE,
    AIR_SPIN_DELAY,
    CALM_ELAN,
    CLOSE_GAP,
    CLOSE_GAP_LANDING,
    CLOSE_ROCK,
    DIVE_GRAVITY,
    DIVE_WINDOW,
    GRAB_POSE_STRETCH,
    LIBRE_START_SPEED,
} from './simulation/constants.ts';
export { clearAirTricks, isZen, noticePoints } from './simulation/common.ts';
export { emit } from './simulation/events.ts';
export { closeWing } from './simulation/wing.ts';
export { crestWindow, jump } from './simulation/launch.ts';
export { release } from './simulation/release.ts';
export { startWipeout } from './simulation/wipeout.ts';
export { creditStyle, flowScale, surge, trickLabel } from './simulation/scoring.ts';
export { resetPlayer } from './simulation/reset.ts';
export { bankLiveCombo } from './simulation/progress.ts';
export { step } from './simulation/step.ts';
export {
    ONBOARD,
    ONBOARD_ALL,
    ONBOARD_TEXT,
    ONBOARD_RUN_LIMIT,
    ONBOARD_GRAB_ACT,
    ONBOARD_FLOW,
    ONBOARD_FLOW_ALL,
    ONBOARD_FLOW_TEXT,
    onboardingFlowMask,
    onboardingMask,
} from './onboarding.ts';
export { HAZARD } from './hazards.ts';
