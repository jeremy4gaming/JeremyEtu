// @ts-check
// Gameplay simulation: run reset, jump, 120 Hz fixed step (travel, air
// rotation, landing classification, route changes, pickups, combo tick,
// milestones and acts) and wipeout. Presentation calls go to Feedback/Audio/Hud.
// R2 mechanics (research/mechanics.md §3.1–3.3; rules in ../Features.js):
// - rails (grounded with state.rail set): latch from above, joints sing, hold
//   charges the hop (no brake), release hops, cadence in the last-joint window,
//   automatic exit at the rail end; the combo grace is held while on the rail;
// - grab: a short tap in the air near upright (state.grabs / state.grabPose);
// - wing: a new press inside a thermal column opens it; holding keeps gliding.
// Zen (state.mode === 'zen'): no score/combo/mastery/milestone points; a
// wipeout or a hard landing costs nothing. Events go to state.events (contract
// v1, .opencode/notes/agents/progression.md) in STEP_ORDER within a step.
// Voyage (state.mode === 'voyage' with state.sequence, R2b): ../Story.js lays out
// beats, chapter ends and 3 memories per chapter; step() emits chapter:beat,
// memory:found and chapter:end, and sets state.voyageArrived after the last
// chapter (the orchestrator ends the run). Act-local queries (skyway, rails,
// thermals, act names) go through Track course() (the sequence); Libre/Zen unchanged.
// R3 weather (contracts-r3, living-world §2): state.weather (written by the
// weather system, may be null) adds a gentle wind term on sand only — headwind
// ≤ WIND_HEAD_MAX u/s², tailwind ≤ WIND_TAIL_MAX, speed floor/cap unchanged,
// never in the air or on rails (jump reachability stays valid), never in Zen.
// ISS-030: Voyage and Zen notices carry words only, never numbers.
// R4 onboarding: the first rail / thermal / grab / cadence / wing of a run gets
// one short hint (see "Onboarding" below). R4 balance: rolling off a rail end
// onto the next rail is support (a hop or an air trick is needed for a grind trick).
// Horizons 3.0 V1 « Flow » (PhysicsAgent; rules and numbers in ../WorldSequence.js):
// - grounded hold = dive / pump (state.pumping): gains in descents, small cost on
//   climbs, never a brake; release = jump, carried along the up-face just ridden,
//   « parfait » inside the crest window (state.lastLaunch.perfect);
// - travel profile per mode (travelProfile: Zen keeps its old gentleness), live
//   cap = speedCap(profile, state.speedCapBonus) (hook for a later Flow mode);
// - touchdown converts the fall along the slope (landingSpeed); airborne gravity
//   floats fast riders (airGravity), unchanged at 7.2–20 m/s;
// - fork: only an actual jump before the ramp keeps the lower line.
// Hooks for later waves (read-only for them): state.speed, state.pumping,
// state.airTime, state.lastLaunch, state.lastLandingBoost, state.speedCapBonus.
// Horizons 3.0 V2 « Flow » terrain (WorldGenerationAgent; rules in ../Terrain.js
// and WorldSequence.actLayout), localized in the "Flow V2" blocks below:
// - forks are per act (forkAt: position, length, sometimes none); the fork
//   decision, passage events and the act:end report follow the act's own fork;
// - chasms: rolling onto the void leaves the lip; over the void there is no
//   ground; touching the pit (or the far wall from below) is a fall: wipeout,
//   respawn HAZARD.respawnAfter u past the far lip, speed × HAZARD.chasmKeep;
// - obstacles: touching one on the lower line is a wipeout (Libre) or a
//   stumble (Voyage); passing over it emits obstacle:clear (method jump / glide
//   / rail); each chasm and the first rocks are telegraphed by a notice;
// - state.difficultyTier / state.difficulty follow the act (for HUD / storm).
// Horizons 3.0 V3 « Flow » (GameplayAgent; pure rules in ../Combo.js,
// ../FlowMode.js and ../Storm.js), localized in the "Flow V3" blocks below:
// - one-button spin direction: the first spin of a jump turns forward (legacy
//   « salto ») when it starts while rising, backward (« salto arrière », Combo
//   kind 'reverse') when it starts after the apex (vy <= REVERSE_SPIN_VY); the
//   direction is locked for the rest of the air. A grab tap never locks it;
// - a grab tapped at the apex (|vy| <= STRETCH_VY) is a « saisie tendue »
//   (longer pose, Combo kind 'stretch'); a flip + grab in one air earns the
//   « … saisi » bonus (flipGrab); rotations escalate (Combo.rotationWeight);
// - style links: perfect launch, down-face landing boost, obstacles and chasms
//   cleared (« AU RAS ! » when close); named chains (Combo.chainCallout);
// - Flow (state.flow, flow:start / flow:end): gauge from tricks and style,
//   FLOW → state.speedCapBonus, extra acceleration, ×2 trick points (Libre),
//   relic magnet; Voyage keeps speed/feel only; Zen has none;
// - storm (state.storm, Libre only; storm:warn / storm:caught): pushed back by
//   tricks / perfect launches / Flow, surges on wipeouts; when it catches the
//   rider the step freezes and Render calls state.onStormCaught (endRun('storm'));
// - state.runStats (tricks, best trick, flows, max multiplier, close calls) and
//   state.trickCallout feed the HUD and the run summary.
// Trick events keep kind 'flip' for both directions (missions count turns) and
// add `direction` ('front' | 'back'), `name` and, for grabs, `variant`.
// Horizons 3.0 V4 « Flow » (ProgressionAgent; pure rules in ../meta/Challenges.js),
// localized in the "Flow V4" blocks below: in Libre, three run challenges drawn
// from the run seed (player level + level difficulty) replace the fixed mastery
// goals. They listen to this module's own events (emit) and to a per-step tick;
// a completion adds its score bonus, sets bit (1 << slot) of state.mastery and
// emits mastery:complete {flag, bonus, challengeId}; all three pay a set bonus.
// HUD channel: state.challenges = [{id, label, progress, target, done, unit…}] and
// state.challengeText (the masteryText line). Voyage keeps the legacy mastery.
import { worldAct, ACT_LENGTH, skywayHeight, skywayProfileHeight, nextTravelSpeed, landingRoute, forkAt, gapAt, actLayout,
    routeDecision, launchVelocity, launchSpeed, launchAheadSlope, FLOW, travelProfile, speedCap, landingSpeed, airGravity,
    isCrestRelease, CREST_EARLY, CREST_LATE, FACE_LOOKBACK, PERFECT_SPEED } from '../WorldSequence.js';
import { createCombo, comboActive, comboMultiplier, comboTrick, supportCombo, collectComboRelic, pauseGrace, resumeGrace, railAccrue,
    bankCombo, loseCombo, tickCombo, classifyLanding, wipeoutSpeed, tumbleSpan, SKYWAY_LINKS, WIPEOUT_DURATION,
    LATE_GRAB_TOLERANCE, styleCombo, chainCallout, trickName, STYLE } from '../Combo.js';
import { createFlow, resetFlow, flowRules, flowGain, flowBreak, flowTick, flowCapBonus, FLOW_GAIN } from '../FlowMode.js';
import { createStorm, resetStorm, updateStorm, pushStorm, surgeStorm, STORM, STORM_EVENT } from '../Storm.js';
import { actFeatures, railLatch, railY, railTravelSpeed, railHopVelocity, railExitVelocity, inCadenceWindow, cadenceWindow,
    jointIndex, jointNote, isGrabTap, thermalAt, thermalLift, thermalTelegraph, wingVertical, wingSpeed,
    RIDER_FOOT, GRAB_POSE, GRAB_REWIND, GRAB_MAX, GRAB_TAP, THERMAL_EDGE, WING_UPRIGHT_RATE } from '../Features.js';
import { CHUNK_SIZE } from './State.js';
import { terrainHeight, terrainSlope, pathHeight, pathSlope, course } from './Track.js';
import { resetInput } from './Input.js';
import { updateChunks, disposeObject } from './World.js';
import { updateRider } from './RiderPose.js';
import { landingFeedback, pickupFeedback, announce, noticeFree, grindFeedback, cadenceFeedback, grabFeedback,
    glideFeedback } from './Feedback.js';
import { playSfx, musicSting, musicAccent } from './Audio.js';
import { saveBest } from './Hud.js';
import { voyageChapters, buildStory, memoryReach } from '../Story.js';
import { CHAPTERS } from '../meta/Catalog.js';
import { drawChallenges, createChallengeRun, challengeEvent, challengeTick, challengeText } from '../meta/Challenges.js';

/** @typedef {import('./State.js').JourneyState} JourneyState */
/**
 * @typedef {import('../Features.js').Rail} Rail
 * @typedef {import('../WorldSequence.js').Chasm} Chasm
 * @typedef {import('../meta/Challenges.js').ChallengeRun} ChallengeRun
 * @typedef {{ tricks: number, bestTrick: { name: string, kind: string, turns: number, points: number } | null, flows: number, maxMultiplier: number, closeCalls: number, hazardClears: number, perfects: number, endReason: string | null }} SimRunStats
 * @typedef {{ text: string | null, t: number, points: number }} SimCallout
 * @typedef {{ t: number, x: number, speed: number, vy: number, face: number, charge: number, perfect: boolean, route: import('./State.js').TrackRoute }} SimLaunch
 * @typedef {{ skyway: boolean, skywayTricks: number, highTaken: number, lowTaken: number }} ActStats
 * @typedef {{ onboard: number, onboardAct: number, onboardFlow: number, rail: Rail | null, railJoint: number, railStartX: number,
 *   pressAir: boolean, pressAirTime: number, pressAngle: number, pressRotation: number, pressWing: boolean, diving: boolean, pressGround: number,
 *   grabRewind: number, grabRewindRate: number, grabHand: number, grabRewindDir: number, stretchGrabs: number, grabPoseTotal: number,
 *   wingTime: number, wingStartX: number, wingTarget: number, wingLift: number, glideLoopAt: number, thermalCue: number,
 *   forkAct: number, lastDistanceMark: number, speedTier: number, windLean: number, rollOff: boolean,
 *   achievement: { flips: number }, audio: import('./Audio.js').AudioState['audio'],
 *   obstacleHit: number, obstacleOver: number, obstacleMargin: number, gapCue: number, rockCue: number, rockCues: number,
 *   gapOver: Chasm | null, gapMargin: number, gapCleared: Chasm | null, flowEndPending: string | null,
 *   trickCallout: SimCallout, lastLaunch: SimLaunch, challengeRun: ChallengeRun | null,
 *   actStats: ActStats, pendingMastery: number[], challengeSetPaid: boolean, challengeNotice: string | null }} SimExtra
 * @typedef {Omit<JourneyState, keyof SimExtra> & SimExtra} SimState
 */

const TAU = Math.PI * 2;
const FLOW_GAIN_BY = /** @type {Readonly<Record<string, number | undefined>>} */ (FLOW_GAIN);
const SPEED_PEAKS = Object.freeze([16, 20, 24]);
const HIGH_PER_ACT = 5, LOW_PER_ACT = 3;   // World.buildChunk reward lines per act
const GLIDE_LOOP_INTERVAL = 0.6;
export const WIND_HEAD_MAX = 0.22;   // u/s², = flat ground friction ("slightly slower")
export const WIND_TAIL_MAX = 0.14;
// Air spin while held (after AIR_SPIN_DELAY s of air). A clean triple needs
// ≈ 2.7 s of air: reachable with a pumped, perfect launch (Flow V1).
export const AIR_SPIN_RATE = 7.4;
export const AIR_SPIN_DELAY = 0.23;
// Flow V1 onboarding thresholds (act 0 only; see teachPump).
const PUMP_HINT_SLOPE = -0.12, CREST_HINT_SLOPE = 0.1;
// Flow V3 trick grammar (see the header).
export const REVERSE_SPIN_VY = 0;       // u/s: a spin starting at or below this vy turns backward
export const STRETCH_VY = 2.5;          // u/s: a grab tapped with |vy| <= this is « tendue »
export const GRAB_POSE_STRETCH = 0.55;  // s of pose for a « saisie tendue » (GRAB_POSE = 0.4)
const GRAB_LOCK_SPIN = 0.3;             // rad spun before a grab tap: the direction stays locked
export const CLOSE_ROCK = 0.5;          // u of clearance over an obstacle's top that is « au ras »
export const CLOSE_GAP = 1;             // u above the far lip when crossing it, or …
export const CLOSE_GAP_LANDING = 3;     // … u past the far lip at touchdown: « au ras »
const BOOST_STYLE = 0.5;                // u/s of landing boost that counts as a style link
const MAGNET_X = 1.3, MAGNET_Y = 2.1;   // relic pickup reach in Flow (0.7 / 1.25 otherwise)
// Horizons 3.0 V6 (GameplayAgent, ISS-042): the first minute of Libre must feel
// fast for an average player (hold in the descents, release somewhere near the
// crests), measured through the real input API (tests/journey-bots.mjs 'human').
// - Libre starts with some élan instead of the old 8 u/s crawl;
// - « élan du calme »: over the hazard-free first CALM_ELAN.until u of Libre
//   (acts 0–1: the calm tier) a rider who holds on sand is pushed toward
//   CALM_ELAN.target (no effect above it, none for a passive rider, none
//   later, none in Voyage / Zen);
// - « plongée »: a press started in the air when the ground is less than
//   DIVE_WINDOW s away cannot finish a turn (a clean turn needs ≈ 0.78 s of
//   spin), so it never spins: it used to crash the landing (« Réception
//   difficile », wipeouts). Held longer than a grab tap it dives instead
//   (gravity × DIVE_GRAVITY) and keeps holding into the ground pump, like the
//   Tiny Wings dive. Taps are untouched (a grab, « trop tard » included), and
//   a press started with more air spins exactly as before. A press carried
//   from the ground into the air without a jump (rolling off a deck end or
//   gap, a chasm lip or a rail end while pumping) follows the same rule
//   (carriedDive): a low roll-off dives, a high one spins as before;
// - early hazards are forgiving (HAZARD.softUntil): see hitObstacle / fallIntoChasm.
export const LIBRE_START_SPEED = 12;    // u/s at the start of a Libre run (Voyage / Zen: 8)
export const CALM_ELAN = Object.freeze({ accel: 4, target: 22, until: 2 * ACT_LENGTH });   // u/s², u/s, u
export const DIVE_WINDOW = 0.75;        // s to touchdown under which an air press is a dive
export const DIVE_GRAVITY = 1.5;        // × air gravity while diving
const DIVE_STEP = 1 / 120;

// Wind acceleration (u/s², negative = slowing) for a grounded rider on sand.
// Pure and bounded: a missing/partial weather object or Zen gives 0.
/**
 * @param {{ headwind?: unknown } | null | undefined} weather
 * @param {import('./State.js').RunMode} mode
 * @param {boolean} grounded
 */
export function windAcceleration(weather, mode, grounded) {
    if (!grounded || mode === 'zen' || !weather) return 0;
    const headwind = weather.headwind;
    if (!(headwind === headwind) || typeof headwind !== 'number' || headwind === 0) return 0;   // NaN / absent
    return headwind > 0 ? -WIND_HEAD_MAX * Math.min(1, headwind) : WIND_TAIL_MAX * Math.min(1, -headwind);
}

// Applies the wind to a travel speed; never pushes below the floor or above the cap
// (a speed already outside them, e.g. the floor itself, is left as it is).
// floor / cap: the run's travel profile (default: Libre / Voyage).
/**
 * @param {JourneyState} state
 * @returns {SimRunStats | null}
 */
function runStatsOf(state) { return /** @type {SimRunStats | null} */ (state.runStats); }

/**
 * @param {number} speed
 * @param {number} acceleration
 * @param {number} delta
 */
export function windSpeed(speed, acceleration, delta, floor = FLOW.floor, cap = FLOW.cap) {
    if (acceleration === 0) return speed;
    const next = speed + acceleration * delta;
    return acceleration < 0 ? Math.max(Math.min(speed, floor), next) : Math.min(Math.max(speed, cap), next);
}

// ISS-030: Voyage and Zen hide numbers (HUD and notices); Libre is unchanged.
/**
 * @param {import('./State.js').RunMode} mode
 */
export function quietNumbers(mode) {
    return mode === 'zen' || mode === 'voyage';
}

// Notice score suffix: « · +P ×M » (chain), « · +P » (direct), '' when quiet.
/**
 * @param {import('./State.js').RunMode} mode
 * @param {number} points
 */
export function noticePoints(mode, points, multiplier = 0) {
    if (quietNumbers(mode)) return '';
    return multiplier > 0 ? ` · +${points} ×${multiplier}` : ` · +${points}`;
}

// --- Onboarding (R4; research/mechanics.md §2.3) ---
// The first time a mechanic shows up in a run, one short hint names the gesture:
// rails and thermals are telegraphed ahead of the feature (route-aware), the grab
// on a take-off from act ONBOARD_GRAB_ACT, the cadence and the wing hold follow
// the first latch / wing. Priority 1 (above pickups, under landing results) and
// only when the notice line is free, so a result, a milestone or a memory is
// never cut or displaced (the hint simply waits). At most one new verb per act;
// each hint at most once per run, never when the save already knows the trick
// (stats.trickKinds), in Zen only on the very first run, and none after
// ONBOARD_RUN_LIMIT finished runs. Words only (Zen/Voyage rule).
// Flow V1: act 0 (verb-free until now) teaches the pump on its first descent,
// then the crest release on the next climb held (it follows, like the cadence).
export const ONBOARD = Object.freeze({ rail: 1, cadence: 2, grab: 4, thermal: 8, wing: 16, pump: 32, crest: 64 });
export const ONBOARD_ALL = 127;
export const ONBOARD_TEXT = Object.freeze({
    rail: 'RAIL · SAUTEZ, POSEZ-VOUS DESSUS',
    cadence: 'SAUTEZ SUR LA DERNIÈRE NOTE · CADENCE',
    grab: 'TAPOTEZ EN L\u2019AIR · SAISIE',
    thermal: 'SOUFFLE · SAUTEZ, PUIS APPUYEZ DEDANS',
    wing: 'GARDEZ L\u2019APPUI · L\u2019AILE PLANE',
    pump: 'DESCENTE · MAINTENEZ POUR PLONGER',   // Flow V4 UI: same verbs as the touch button
    crest: 'RELÂCHEZ AU SOMMET · SAUT PARFAIT'
});
export const ONBOARD_RUN_LIMIT = 6;
export const ONBOARD_GRAB_ACT = 2;
const ONBOARD_INTRO = ONBOARD.rail | ONBOARD.grab | ONBOARD.thermal | ONBOARD.pump;   // one new verb per act
/** @type {readonly (readonly [string, number])[]} */
const ONBOARD_TRICKS = Object.freeze([['grind', ONBOARD.rail], ['cadence', ONBOARD.cadence], ['grab', ONBOARD.grab]]);
const ONBOARD_HOLD = 1300, ONBOARD_SHOW = 2600;   // ms (a pickup cannot wipe it before it is read)
const RAIL_TELEGRAPH_TIME = 2, RAIL_TELEGRAPH_MIN = 20;   // s / u ahead of a rail start
const GRAB_HINT_VY = 9;                                  // a real jump (≥ 0.9 s of air), not a drop
const CADENCE_HINT_LEAD = 0.8;                           // s left before the window to read it

// Flow V4 UI (UiAgent): first-run hints for the arcade verbs, in their own mask
// (state.onboardFlow) so ONBOARD_ALL and every caller of state.onboard stay as
// they were. Back flip: on a real take-off once a flip has been landed; Flow:
// when the gauge is half full; storm (Libre): just before the chase starts.
// Same rules as above: priority 1, only on a free notice line, once per run,
// silenced after ONBOARD_RUN_LIMIT runs (and in Zen after the first).
export const ONBOARD_FLOW = Object.freeze({ back: 1, flow: 2, storm: 4 });
export const ONBOARD_FLOW_ALL = 7;
export const ONBOARD_FLOW_TEXT = Object.freeze({
    back: 'APPUI APRÈS LE SOMMET · SALTO ARRIÈRE',
    flow: 'ENCHAÎNEZ LES FIGURES · JAUGE FLOW',
    storm: 'FIGURES ET VITESSE REPOUSSENT LA TEMPÊTE'
});
const FLOW_HINT_GAUGE = 0.45, STORM_HINT_LEAD = 6;   // gauge share / s before the chase

/**
 * @param {{ stats?: { runs?: unknown, trickKinds?: unknown } } | null | undefined} save
 * @param {import('./State.js').RunMode} mode
 */
export function onboardingFlowMask(save, mode) {
    return onboardingMask(save, mode) === ONBOARD_ALL ? ONBOARD_FLOW_ALL : 0;
}

/**
 * @param {SimState} state
 * @param {number} bit
 * @param {string} text
 */
function teachFlow(state, bit, text) {
    if (((state.onboardFlow ?? ONBOARD_FLOW_ALL) & bit) || !noticeFree(state, 1)) return false;
    state.onboardFlow |= bit;
    announce(state, text, 1, false, ONBOARD_HOLD, ONBOARD_SHOW);
    return true;
}

/**
 * @param {SimState} state
 */
function onboardFlowScan(state) {
    if ((state.onboardFlow ?? ONBOARD_FLOW_ALL) === ONBOARD_FLOW_ALL || state.wipeout > 0) return;
    if (state.spinDir > 0) state.onboardFlow |= ONBOARD_FLOW.back;   // found it alone: no hint
    const flow = state.flow;
    if (flow?.active) state.onboardFlow |= ONBOARD_FLOW.flow;
    else if (flow?.enabled && state.grounded && flow.gauge >= FLOW_HINT_GAUGE
        && teachFlow(state, ONBOARD_FLOW.flow, ONBOARD_FLOW_TEXT.flow)) return;
    const storm = state.storm;
    if (!storm?.enabled) return;
    if (storm.warn > 0) state.onboardFlow |= ONBOARD_FLOW.storm;
    else if ((state.runSeconds ?? 0) >= (storm.params ?? STORM).grace - STORM_HINT_LEAD) {
        teachFlow(state, ONBOARD_FLOW.storm, ONBOARD_FLOW_TEXT.storm);
    }
}

// Bits already known (never hinted) from a save (meta/Save.js shape) and the mode. Pure.
/**
 * @param {{ stats?: { runs?: unknown, trickKinds?: unknown } } | null | undefined} save
 * @param {import('./State.js').RunMode} mode
 */
export function onboardingMask(save, mode) {
    const stats = save?.stats;
    if (!stats || typeof stats !== 'object') return 0;
    const runs = Number(stats.runs) || 0;
    if (runs >= ONBOARD_RUN_LIMIT || (mode === 'zen' && runs > 0)) return ONBOARD_ALL;
    const kinds = Array.isArray(stats.trickKinds) ? stats.trickKinds : [];
    let mask = 0;
    for (const [kind, bit] of ONBOARD_TRICKS) if (kinds.includes(kind)) mask |= bit;
    return mask;
}

/**
 * @param {SimState} state
 * @param {number} bit
 * @param {string} text
 */
function teach(state, bit, text) {
    if (state.onboard & bit) return false;
    const intro = (bit & ONBOARD_INTRO) !== 0;
    const act = Math.floor(state.x / ACT_LENGTH);
    if (intro && act === state.onboardAct) return false;
    if (!noticeFree(state, 1)) return false;
    state.onboard |= bit;
    if (intro) state.onboardAct = act;
    announce(state, text, 1, false, ONBOARD_HOLD, ONBOARD_SHOW);
    return true;
}

// Telegraphs, once per step until shown: the next rail start on the rider's
// route, or the next thermal column, within about 2 s / 1.5 s ahead.
/**
 * @param {SimState} state
 */
function onboardScan(state) {
    const pending = ~state.onboard & (ONBOARD.rail | ONBOARD.thermal);
    if (!pending || state.rail || state.wipeout > 0) return;
    const act = Math.floor(state.x / ACT_LENGTH);
    if (act === state.onboardAct) return;
    const route = state.grounded ? state.route : state.lastLandingRoute;
    const source = course(state);
    const fork = forkAt(source, state.x);
    const railReach = Math.max(RAIL_TELEGRAPH_MIN, RAIL_TELEGRAPH_TIME * state.speed);
    const thermalReach = thermalTelegraph(state.speed);
    for (let a = act; a <= act + 1; a++) {
        const features = actFeatures(source, a);
        if (pending & ONBOARD.rail) {
            const rails = features.rails;
            for (let i = 0; i < rails.length; i++) {
                const rail = rails[i], ahead = rail.x0 - state.x;
                if (ahead <= 0 || ahead > railReach || rail.route !== route) continue;
                // A lower rail under the deck waits until the fork is behind (the rider may still climb).
                if (rail.route === 'ground' && a === act && fork && state.x < fork.start + 4
                    && rail.x0 >= fork.start) continue;
                if (teach(state, ONBOARD.rail, ONBOARD_TEXT.rail)) return;
            }
        }
        if (pending & ONBOARD.thermal) {
            const thermals = features.thermals;
            for (let i = 0; i < thermals.length; i++) {
                const ahead = thermals[i].x0 - state.x;
                if (ahead > 0 && ahead <= thermalReach && teach(state, ONBOARD.thermal, ONBOARD_TEXT.thermal)) return;
            }
        }
    }
}

// Flow V1, act 0 only (grounded on sand): the first real descent names the dive,
// then the first climb taken while diving names the crest release.
/**
 * @param {SimState} state
 * @param {number} slope
 */
function teachPump(state, slope) {
    if (state.x >= ACT_LENGTH) {
        state.onboard |= ONBOARD.pump | ONBOARD.crest;   // past act 0: never shown mid-run
        return;
    }
    if (!(state.onboard & ONBOARD.pump)) {
        if (slope < PUMP_HINT_SLOPE && !state.pressed) teach(state, ONBOARD.pump, ONBOARD_TEXT.pump);
    } else if (state.pumping && slope > CREST_HINT_SLOPE) {
        teach(state, ONBOARD.crest, ONBOARD_TEXT.crest);
    }
}

// On the first rail: while there is time left to read it before the window.
/**
 * @param {SimState} state
 */
function teachCadence(state) {
    const rail = state.rail;
    if (!rail) return;
    if ((rail.x1 - state.x) - cadenceWindow(state.speed) < CADENCE_HINT_LEAD * state.speed) return;
    teach(state, ONBOARD.cadence, ONBOARD_TEXT.cadence);
}

/**
 * @param {JourneyState} base
 */
export function resetPlayer(base) {
    const state = /** @type {SimState} */ (base);
    state.x = 2;
    state.y = terrainHeight(state, state.x) + 0.45;
    state.vy = 0;
    state.speed = state.mode === 'libre' ? LIBRE_START_SPEED : 8;   // V6
    state.rotation = 0;
    state.airRotation = 0;
    state.grounded = true;
    state.route = 'ground';
    state.lastLandingRoute = 'ground';
    resetInput(state);
    state.coyote = 0;
    state.airTime = 0;
    state.skipSkywayRamp = false;
    // Flow V1 hooks (see the header). lastLaunch is one reused object.
    state.pumping = false;
    state.speedCapBonus = 0;
    state.lastLandingBoost = 0;
    const launch = state.lastLaunch ??= /** @type {SimLaunch} */ ({});
    launch.t = -1;
    launch.x = 0;
    launch.speed = 0;
    launch.vy = 0;
    launch.face = 0;
    launch.charge = 0;
    launch.perfect = false;
    launch.route = 'ground';
    state.accumulator = 0;
    state.hudFinished = false;
    state.coins = 0;
    state.score = 0;
    state.mastery = 0;
    state.highPickups = 0;
    state.highPickupAct = -1;
    state.lastMilestone = 0;
    state.lastAct = 0;
    state.achievement = { flips: 0 };
    state.combo = createCombo();
    state.finalCombo = null;
    state.musicIntensity = 0;
    state.wipeout = 0;
    state.wipeoutAngle = 0;
    state.wipeoutSpan = 0;
    // R2 mechanics and event bookkeeping (see the header).
    state.runSeconds = 0;
    state.rail = null;
    state.railJoint = 0;
    state.railStartX = 0;
    state.holdTime = 0;
    state.pressAir = false;
    state.pressAirTime = 0;
    state.pressAngle = 0;
    state.pressRotation = 0;
    state.pressWing = false;
    state.diving = false;    // V6 « plongée »: the current air press is a dive (no spin)
    state.pressGround = Infinity;   // V6: s to touchdown predicted at the air press
    state.grabs = 0;
    state.grabPose = 0;
    state.grabRewind = 0;
    state.grabRewindRate = 0;
    state.grabHand = 0;
    state.wing = false;
    state.wingAmount = 0;
    state.wingTime = 0;
    state.wingStartX = 0;
    state.wingTarget = 0;
    state.wingLift = 0;
    state.glideLoopAt = 0;
    state.thermalCue = -1;   // x0 of the last thermal announced by the wind cue
    state.forkAct = -1;
    state.lastDistanceMark = 0;
    state.speedTier = 0;
    state.windLean = 0;      // RiderPose gust lean (eased)
    state.gustCue = 0;       // Feedback gust dust edge (0 = armed)
    state.rollOff = false;   // airborne from a rail end / deck end without a hop
    state.onboard = onboardingMask(state.metaBridge?.model?.save ?? null, state.mode);
    state.onboardAct = -1;
    state.onboardFlow = onboardingFlowMask(state.metaBridge?.model?.save ?? null, state.mode);   // Flow V4 UI
    // Flow V2 hazards: last obstacle passed (ids grow with x), the one hit or
    // crossed in the current pass, telegraph memory and counters.
    state.obstacleCursor = -1;
    state.obstacleHit = -1;
    state.obstacleOver = -1;
    state.gapCue = -1;
    state.rockCue = -1;
    state.rockCues = 0;
    state.chasmFalls = 0;
    state.obstacleHits = 0;
    state.obstacleClears = 0;
    updateDifficulty(state);
    // Flow V3: spin direction, grabs, flow, storm, run stats (reused objects).
    state.spinDir = 0;
    state.grabRewindDir = -1;
    state.stretchGrabs = 0;
    state.grabPoseTotal = GRAB_POSE;
    state.obstacleMargin = Infinity;
    state.gapOver = null;
    state.gapMargin = Infinity;
    state.gapCleared = null;
    state.flowEndPending = null;
    state.flow = resetFlow(state.flow ?? createFlow(), flowRules(state.mode).enabled && !isZen(state));
    state.storm = resetStorm(state.storm ?? createStorm(), state.mode === 'libre', state.x);
    // V5 integration: no engulf hold or trick pose survives an instant restart
    // (« Encore une »); StormFx / Feedback also clear theirs on run:start.
    state.stormHold = 0;
    if (state.trickPose) state.trickPose.tuck = state.trickPose.layout = state.trickPose.stretch = 0;
    const stats = /** @type {SimRunStats} */ (state.runStats ??= {});
    stats.tricks = 0;
    stats.bestTrick = null;
    stats.flows = 0;
    stats.maxMultiplier = 0;
    stats.closeCalls = 0;
    stats.hazardClears = 0;
    stats.perfects = 0;
    stats.endReason = null;
    const callout = state.trickCallout ??= /** @type {SimCallout} */ ({});
    callout.text = null;
    callout.t = -10;
    callout.points = 0;
    state.actStats = { skyway: false, skywayTricks: 0, highTaken: 0, lowTaken: 0 };
    if (state.pendingMastery) state.pendingMastery.length = 0;
    else state.pendingMastery = [];
    state.collected = new Set();
    resetChallenges(state);   // Flow V4
    resetStory(state);
    state.notice = null;
    state.noticeUntil = 0;
    state.noticePriority = 0;
    state.lastHudPayload = null;
    state.noticeHoldUntil = 0;
    state.pendingMilestone = null;
    state.pendingReward = null;
    state.pulseGrowth = 0;
    state.pulseEllipse = false;
    state.pulseFade = 0;
    if (state.landingPulse) {
        state.landingPulse.material.opacity = 0;
        state.landingPulse.visible = false;
    }
    state.pickupTime = 0;
    if (state.pickupConfirmation) {
        state.pickupConfirmation.material.opacity = 0;
        state.pickupConfirmation.visible = false;
    }
    state.rider?.scale.setScalar(1.35);
    state.trailPool?.clear(false);
    for (const chunk of state.chunks.values()) disposeObject(state, chunk);
    state.chunks.clear();
    updateChunks(state);
    for (const chunk of state.chunks.values()) {
        for (const pickup of chunk.userData.pickups) pickup.mesh.visible = true;
    }
    for (const pickup of pickupsOf(state)) pickup.mesh.visible = true;
    updateRider(state, 0);
}

/**
 * @param {JourneyState} state
 * @returns {import('./World.js').ChunkPickup[]}
 */
function pickupsOf(state) { return state.collectibles; }

/**
 * @param {SimState} state
 */
function isZen(state) {
    return state.mode === 'zen';
}

// --- Voyage story (Story.js layout, built once per run) ---
/**
 * @param {SimState} state
 */
function resetStory(state) {
    state.voyageArrived = false;
    state.storyChapter = 0;
    state.storyBeat = 0;
    state.storyChapterT = 0;
    state.story = null;
    state.storyFound = null;
    if (state.mode !== 'voyage' || !state.sequence) return;
    const voyage = state.voyage;
    const entries = voyageChapters(/** @type {Parameters<typeof voyageChapters>[0]} */ (/** @type {unknown} */ (state.sequence.segments)), CHAPTERS,
        voyage?.startChapter ?? voyage?.chapterIndex ?? state.chapterId ?? null);
    const world = {
        ground: (/** @type {number} */ x) => terrainHeight(state, x),
        deck: (/** @type {number} */ x) => skywayHeight(course(state), x, terrainHeight(state, x)),
        features: (/** @type {number} */ act) => actFeatures(course(state), act),
        fork: (/** @type {number} */ act) => actLayout(course(state), act)?.fork ?? null
    };
    state.story = buildStory(entries, world);
    state.storyFound = new Uint8Array(state.story.slots);
}

// Memories of the current and next chapter: route-aware proximity like shards.
/**
 * @param {SimState} state
 */
function collectMemories(state) {
    const story = state.story, found = state.storyFound;
    if (!story || !found) return;
    const chapters = story.chapters;
    const last = Math.min(chapters.length - 1, state.storyChapter + 1);
    for (let c = state.storyChapter; c <= last; c++) {
        const chapter = chapters[c], memories = chapter.memories;
        for (let m = 0; m < memories.length; m++) {
            const memory = memories[m];
            if (found[memory.slot] || !memoryReach(memory, state.x, state.y, state.route)) continue;
            found[memory.slot] = 1;
            pickupFeedback(state, memory);
            // Voyage only (quiet): the HUD story layer shows the count itself.
            announce(state, 'SOUVENIR RETROUVÉ', 1);
            playSfx(state, 'milestone');
            emit(state, 'memory:found', { chapterId: chapter.id, index: memory.index, memoryId: memory.id,
                kind: memory.kind });
        }
    }
}

// Beat crossings, chapter ends (memories found, seconds in the chapter), arrival.
/**
 * @param {SimState} state
 */
function storyEvents(state) {
    const story = state.story, found = state.storyFound;
    if (!story || !found) return;
    const beats = story.beats, chapters = story.chapters;
    while (state.storyBeat < beats.length && state.x >= beats[state.storyBeat].x) {
        const beat = beats[state.storyBeat++];
        emit(state, 'chapter:beat', { chapterId: beat.chapterId, beat: beat.beat, kind: beat.kind });
    }
    while (!state.voyageArrived && state.storyChapter < chapters.length && state.x >= chapters[state.storyChapter].end) {
        const chapter = chapters[state.storyChapter];
        const memories = [false, false, false];
        for (const memory of chapter.memories) memories[memory.index] = found[memory.slot] === 1;
        emit(state, 'chapter:end', { chapterId: chapter.id, memories,
            seconds: Math.max(0, state.runSeconds - state.storyChapterT) });
        state.storyChapterT = state.runSeconds;
        state.storyChapter++;
        if (state.storyChapter >= chapters.length) state.voyageArrived = true;
    }
}

// Contract v1: every payload carries t (run seconds) and x. Discrete events only.
/**
 * @param {SimState} state
 * @param {string} type
 * @param {Record<string, unknown>} payload
 */
function emit(state, type, payload) {
    const bus = state.events;
    payload.t = state.runSeconds ?? 0;
    payload.x = state.x;
    // Flow V4: the run challenges read the same events (Libre only; no bus needed).
    if (state.challengeRun && type !== 'mastery:complete') {
        const done = challengeEvent(state.challengeRun, type, payload);
        if (done) challengeDone(state, done);
    }
    if (!bus) return;
    bus.emit(type, payload);
}

// --- Flow V4: run challenges (Libre) ---
/**
 * @param {SimState} state
 */
function resetChallenges(state) {
    state.challengeSetPaid = false;
    state.challengeNotice = null;
    if (state.mode !== 'libre') {
        state.challengeRun = null;
        state.challenges = null;
        state.challengeText = null;
        state.challengeVersion = -1;
        return;
    }
    const model = state.metaBridge?.model;
    const defs = drawChallenges(state.runSeed ?? 0, { level: model?.save?.profile?.level ?? 1,
        difficulty: (state.baseLevel ?? state.level)?.difficulty ?? 1, features: model?.features ?? null });
    state.challengeRun = createChallengeRun(defs, { startX: state.x });
    state.challenges = state.challengeRun.items;
    state.challengeText = challengeText(state.challengeRun);
    state.challengeVersion = state.challengeRun.version;
}

// Completed slots (bitmask): bonus, legacy bit, deferred mastery:complete, one notice.
/**
 * @param {SimState} state
 * @param {number} mask
 */
function challengeDone(state, mask) {
    const run = state.challengeRun;
    if (!run) return;
    let bonus = 0, label = '', count = 0;
    for (let i = 0; i < run.items.length; i++) {
        if (!(mask & (1 << i))) continue;
        const item = run.items[i];
        state.mastery |= 1 << i;
        bonus += item.bonus;
        label = item.label;
        count++;
        state.pendingMastery?.push(1 << i, item.bonus);
    }
    if (run.allDone && !state.challengeSetPaid) {
        state.challengeSetPaid = true;
        bonus += run.setBonus;
    }
    state.score += bonus;
    const head = count > 1 ? `DÉFIS RÉUSSIS ×${count}` : `DÉFI RÉUSSI · ${label.toUpperCase()}`;
    // Announced by the step's tick, after this step's landing result (never cut by it).
    state.challengeNotice = `${head}${run.allDone ? ' · TOUS LES DÉFIS' : ''} · +${bonus}`;
    playSfx(state, 'milestone');
    syncChallengeText(state);
    state.lastHud = 0;
}

/**
 * @param {SimState} state
 */
function syncChallengeText(state) {
    const run = state.challengeRun;
    if (!run) return;
    if (run.version === state.challengeVersion) return;
    state.challengeVersion = run.version;
    state.challengeText = challengeText(run);
}

/**
 * @param {SimState} state
 */
function tickChallenges(state) {
    const done = challengeTick(state.challengeRun, /** @type {import('../meta/Challenges.js').ChallengeSample} */ (/** @type {unknown} */ (state)));
    if (done) challengeDone(state, done);
    else syncChallengeText(state);
    if (state.challengeNotice) {
        announce(state, state.challengeNotice, 2, true);
        state.challengeNotice = null;
    }
}

/**
 * @param {number} rotation
 */
function alignmentOf(rotation) {
    return Math.abs(Math.atan2(Math.sin(rotation), Math.cos(rotation)));
}

/**
 * @param {SimState} state
 */
function clearAirTricks(state) {
    state.grabs = 0;
    state.grabPose = 0;
    state.grabRewind = 0;
    // Flow V3: a new air decides its spin direction afresh.
    state.spinDir = 0;
    state.stretchGrabs = 0;
}

/**
 * @param {JourneyState} base
 */
export function jump(base) {
    const state = /** @type {SimState} */ (base);
    if ((!state.grounded && state.coyote <= 0) || state.wipeout > 0) return;
    if (state.rail) {
        hopOffRail(state);
        return;
    }
    state.grounded = false;
    const launchRoute = state.route;
    // A jump deliberately made before the fork selects the lower line; a
    // later airborne crossing still lands on the visible upper platform.
    // Flow V2: the act's own fork (forks move per act).
    const fork = forkAt(course(state), state.x);
    const forkDistance = fork ? fork.start - state.x : Infinity;
    state.skipSkywayRamp = launchRoute === 'ground' && forkDistance >= -4 && forkDistance <= 32;
    state.coyote = 0;
    state.airTime = 0;
    state.pumping = false;
    state.diving = false;
    const charge = state.charge, x = state.x, speed = state.speed;
    const cap = liveCap(state);
    const slope = launchSlope(state, x, launchRoute);
    // Look a few steps ahead so the foot of a terrace cannot outrun the jump
    // (two samples above 20 m/s; one closure per jump, never per step).
    const aheadSlope = launchAheadSlope(at => launchSlope(state, at, launchRoute), x, launchSpeed(speed, charge, cap));
    // Flow V1: carry the up-face just ridden; a release in the crest window is perfect.
    const face = faceSlope(state, x, speed, launchRoute, slope);
    const perfect = crestWindow(state, x, speed, launchRoute);
    state.vy = launchVelocity(speed, slope, charge, aheadSlope, face, perfect);
    state.speed = launchSpeed(speed, charge, cap);
    if (perfect) state.speed = Math.max(state.speed, Math.min(cap, state.speed + PERFECT_SPEED));
    const launch = state.lastLaunch;
    if (launch) {
        launch.t = state.runSeconds ?? 0;
        launch.x = x;
        launch.speed = state.speed;
        launch.vy = state.vy;
        launch.face = face;
        launch.charge = charge;
        launch.perfect = perfect;
        launch.route = launchRoute;
    }
    // Flow V3: the pump rhythm feeds the chain, the gauge and the storm.
    const runStats = runStatsOf(state);
    if (perfect && runStats) {
        runStats.perfects++;
        creditStyle(state, 'perfect');
    }
    state.charge = 0;
    state.airRotation = 0;
    state.rotation = 0;
    state.rollOff = false;
    clearAirTricks(state);
    musicAccent(state);
    playSfx(state, 'jump', { charge, perfect }); // Flow V4 audio: perfect adds the crest chime
    if (!(state.onboard & ONBOARD.grab) && state.vy >= GRAB_HINT_VY
        && Math.floor(state.x / ACT_LENGTH) >= ONBOARD_GRAB_ACT) teach(state, ONBOARD.grab, ONBOARD_TEXT.grab);
    // Flow V4 UI: once a flip has been landed, a real take-off names the back flip.
    if (state.vy >= GRAB_HINT_VY && state.achievement?.flips > 0) teachFlow(state, ONBOARD_FLOW.back, ONBOARD_FLOW_TEXT.back);
}

// Orchestrator hook (optional): a release while airborne, before resetInput.
// Evaluates a grab tap / wing fold at once, so a tap shorter than one fixed
// step still counts. Without it the next step sees the release edge instead.
/**
 * @param {JourneyState} base
 */
export function releaseInAir(base) {
    const state = /** @type {SimState} */ (base);
    if (state.grounded || state.rail || !state.playing || state.finished) return;
    if (state.holdTime === 0) {
        if (!state.pressed) return;
        beginPress(state, false);
    }
    endPress(state);
}

/**
 * @param {SimState} state
 * @param {number} x
 * @param {import('./State.js').TrackRoute} route
 */
function launchSlope(state, x, route) {
    if (route === 'skyway') return (pathHeight(state, x + .25, route) - pathHeight(state, x - .25, route)) * 2;
    // Flow V2: a chasm's void is no ground to climb (its far wall would read as
    // a cliff ahead and launch a rocket); the look-ahead sees it as level.
    return gapAt(course(state), x) ? 0 : terrainSlope(state, x);
}

// --- Flow V1 launch helpers (pure reads of the route profile) ---
// Live speed cap for this run (profile cap + the later Flow-mode bonus).
/**
 * @param {SimState} state
 */
function liveCap(state) {
    return speedCap(travelProfile(state.mode), state.speedCapBonus ?? 0);
}

// Steepest climb over the last FACE_LOOKBACK s: the up-face carried by a release.
/**
 * @param {SimState} state
 * @param {number} x
 * @param {number} speed
 * @param {import('./State.js').TrackRoute} route
 */
function faceSlope(state, x, speed, route, slope = launchSlope(state, x, route)) {
    const back = speed * FACE_LOOKBACK;
    return Math.max(0, slope, launchSlope(state, x - back * .5, route), launchSlope(state, x - back, route));
}

// True while a release now would be « parfait »: a crest within CREST_EARLY s
// ahead or CREST_LATE s behind on the rider's route. Exported for bots, tests
// and later feedback (a « now » cue); allocation-free.
/**
 * @param {JourneyState} base
 * @param {number} [x]
 * @param {number} [speed]
 * @param {import('./State.js').TrackRoute} [route]
 */
export function crestWindow(base, x = base.x, speed = base.speed, route = base.route) {
    const state = /** @type {SimState} */ (base);
    return isCrestRelease(launchSlope(state, x - speed * CREST_LATE, route),
        launchSlope(state, x + speed * CREST_EARLY, route));
}

// --- Press grammar (mechanics.md §2.1) ---
/**
 * @param {SimState} state
 * @param {number} delta
 */
function trackPress(state, delta) {
    if (state.pressed) {
        if (state.holdTime === 0) beginPress(state, true);
        state.holdTime += delta;
    } else if (state.holdTime > 0) {
        endPress(state);
    }
}

/**
 * @param {SimState} state
 * @param {boolean} allowWing
 */
function beginPress(state, allowWing) {
    state.pressAir = !state.grounded;
    state.pressWing = false;
    state.diving = false;
    state.pressGround = Infinity;
    if (!state.pressAir) return;
    state.pressAirTime = state.airTime;
    state.pressRotation = state.rotation;
    state.pressAngle = Math.atan2(Math.sin(state.rotation), Math.cos(state.rotation));
    // A new press cancels a grab pose (and its rewind) and spins as before.
    state.grabPose = 0;
    state.grabRewind = 0;
    if (state.wing) return;
    // Only a press made inside a column opens the wing (rule 1).
    const thermal = allowWing ? thermalNear(state, THERMAL_EDGE) : null;
    if (thermal) {
        openWing(state, thermal);
        state.pressWing = true;
        return;
    }
    // V6 « plongée »: too close to the ground to finish a turn → a dive.
    state.pressGround = timeToGround(state, DIVE_WINDOW);
    if (state.pressGround < DIVE_WINDOW) state.diving = true;
}

// V6: a press held from the ground into the air without a jump (roll-off) is
// judged like an air press made now: a dive when touchdown is under DIVE_WINDOW.
/**
 * @param {SimState} state
 */
function carriedDive(state) {
    if (state.pressed) state.diving = timeToGround(state, DIVE_WINDOW) < DIVE_WINDOW;
}

// V6: seconds until the current ballistic arc touches the surface under the
// rider (ground, or the deck it is above), or Infinity beyond `limit` s. Once
// per air press (≤ 90 terrain samples), never per step.
/**
 * @param {SimState} state
 * @param {number} limit
 */
function timeToGround(state, limit) {
    const source = course(state);
    let x = state.x, y = state.y, vy = state.vy;
    const speed = state.speed, gravity = airGravity(speed);
    const start = terrainHeight(state, x);
    const deckStart = skywayProfileHeight(source, x, start);
    const onDeck = deckStart !== null && state.y >= deckStart + RIDER_FOOT - .05;
    for (let t = 0; t < limit; t += DIVE_STEP) {
        vy -= gravity * DIVE_STEP;
        y += vy * DIVE_STEP;
        x += speed * DIVE_STEP;
        if (gapAt(source, x)) continue;
        const ground = terrainHeight(state, x);
        const deck = onDeck ? skywayHeight(source, x, ground) : null;
        if (y <= (deck ?? ground) + RIDER_FOOT) return t + DIVE_STEP;
    }
    return Infinity;
}

/**
 * @param {SimState} state
 */
function endPress(state) {
    const held = state.holdTime;
    state.holdTime = 0;
    state.diving = false;
    if (state.grounded || !state.pressAir) return;
    if (state.wing) {
        const glide = closeWing(state);
        emit(state, 'glide:end', glide);
        return;
    }
    if (!state.pressWing && state.grabs < GRAB_MAX && isGrabTap(state.pressAirTime, state.pressAngle, held)) startGrab(state);
}

/**
 * @param {SimState} state
 */
function startGrab(state) {
    state.onboard |= ONBOARD.grab;
    state.grabs++;
    // Flow V3: a grab at the apex is « tendue » (held longer: more risk, more points).
    const stretch = Math.abs(state.vy) <= STRETCH_VY;
    if (stretch) state.stretchGrabs++;
    state.grabPose = stretch ? GRAB_POSE_STRETCH : GRAB_POSE;
    state.grabPoseTotal = state.grabPose;
    // The spin gained during the tap is eased back to the angle at the press
    // (in the tap's own direction); a tap that was the first spin of the air
    // does not lock the direction.
    const dir = state.spinDir || -1;
    state.grabRewindDir = dir;
    state.grabRewind = Math.max(0, dir * (state.rotation - state.pressRotation));
    state.grabRewindRate = state.grabRewind / GRAB_REWIND;
    if (state.airRotation - state.grabRewind < GRAB_LOCK_SPIN) state.spinDir = 0;
    state.grabHand ^= 1;
    grabFeedback(state);
    playSfx(state, 'grab', { hand: state.grabHand, stretch }); // Flow V4 audio
}

// --- Thermals and the wing ---
/**
 * @param {SimState} state
 * @param {number} tolerance
 */
function thermalNear(state, tolerance) {
    const act = Math.floor(state.x / ACT_LENGTH);
    const thermals = actFeatures(course(state), act).thermals;
    for (let i = 0; i < thermals.length; i++) {
        if (thermalAt(thermals[i], state.x, state.y, tolerance)) return thermals[i];
    }
    return null;
}

/**
 * @param {SimState} state
 * @param {import('../Features.js').Thermal} thermal
 */
function openWing(state, thermal) {
    state.wing = true;
    state.wingTime = 0;
    state.wingStartX = state.x;
    state.wingLift = 1;
    state.glideLoopAt = state.runSeconds + GLIDE_LOOP_INTERVAL;
    // Completed turns stay; the partial rotation is discarded (not scored) and
    // the rider eases to the nearest upright pose.
    const turns = Math.max(0, Math.floor((state.airRotation + 0.5) / TAU));
    state.airRotation = turns * TAU;
    state.wingTarget = Math.round(state.rotation / TAU) * TAU;
    state.grabPose = 0;
    state.grabRewind = 0;
    // Support only (never opens a chain); the wing itself earns nothing.
    if (!isZen(state)) supportCombo(state.combo, 1);
    glideFeedback(state);
    playSfx(state, 'glideOpen');
    emit(state, 'glide:start', { thermalId: thermal.id });
    state.onboard |= ONBOARD.thermal;
    teach(state, ONBOARD.wing, ONBOARD_TEXT.wing);
}

// Folds the wing; returns the glide:end payload for the caller to emit in order.
/**
 * @param {SimState} state
 */
function closeWing(state) {
    state.wing = false;
    state.onboard |= ONBOARD.wing;
    playSfx(state, 'glideClose');
    return { seconds: state.wingTime, distance: Math.max(0, state.x - state.wingStartX) };
}

/**
 * @param {SimState} state
 */
function cueThermal(state) {
    const act = Math.floor(state.x / ACT_LENGTH);
    const reach = thermalTelegraph(state.speed);
    for (let a = act; a <= act + 1; a++) {
        const thermals = actFeatures(course(state), a).thermals;
        for (let i = 0; i < thermals.length; i++) {
            const thermal = thermals[i];
            const ahead = thermal.x0 - state.x;
            if (ahead > 0 && ahead <= reach && thermal.x0 > state.thermalCue) {
                state.thermalCue = thermal.x0;
                playSfx(state, 'thermalNear', { distance: ahead });
                return;
            }
        }
    }
}

// --- Rails ---
/**
 * @param {SimState} state
 * @param {number} previousX
 * @param {number} previousY
 */
function latchRail(state, previousX, previousY) {
    const act = Math.floor(state.x / ACT_LENGTH);
    const rails = actFeatures(course(state), act).rails;
    if (!rails.length) return false;
    const alignment = alignmentOf(state.rotation);
    for (let i = 0; i < rails.length; i++) {
        if (railLatch(rails[i], previousX, previousY, state.x, state.y, state.vy, alignment)) {
            enterRail(state, rails[i], alignment);
            return true;
        }
    }
    return false;
}

/**
 * @param {SimState} state
 * @param {Rail} rail
 * @param {number} alignment
 */
function enterRail(state, rail, alignment) {
    const zen = isZen(state);
    const turns = Math.floor((state.airRotation + 0.5) / TAU);
    const grabs = state.grabs, grabLeft = state.grabPose;
    const winged = state.wing;
    const kind = winged ? 'ordinary' : classifyLanding(turns, alignment, grabs, grabLeft);
    // Rolled off a rail (or deck) end onto this one with no trick in the air:
    // support only, like landing again on a known rail (passive riding never pays).
    const passive = state.rollOff && kind !== 'clean';
    state.rollOff = false;
    const glide = winged ? closeWing(state) : null;
    state.y = railY(rail, state.x) + RIDER_FOOT;
    state.vy = 0;
    state.grounded = true;
    state.rail = rail;
    state.railJoint = jointIndex(rail, state.x);
    state.railStartX = state.x;
    state.route = /** @type {import('./State.js').TrackRoute} */ (rail.route);
    state.lastLandingRoute = state.route;
    if (rail.route === 'skyway') state.actStats.skyway = true;
    state.charge = 0;
    emit(state, 'grind:start', { railId: rail.id, surface: rail.surface, fromAir: !passive });
    // A late grab loses the old chain first; the grind then opens a fresh one.
    const lost = kind === 'difficult' && !zen ? loseCombo(state.combo) : null;
    let summary = null;
    if (kind === 'clean') {
        summary = scoreAirTricks(state, turns, grabs, false);
        state.achievement.flips += turns;
        state.speed = Math.max(state.speed, Math.min(liveCap(state), state.speed + 2));
        if (turns > 0) completeMastery(state, 1, 250);
    }
    let grind = null;
    if (passive) {
        if (!zen && comboActive(state.combo)) {
            supportCombo(state.combo, 1);
            pauseGrace(state.combo);
        }
    } else {
        grind = zen ? null : comboTrick(state.combo, 'grind', { railId: rail.id, scale: flowScale(state) });
        if (zen || grind?.trick) {
            emitTrick(state, 'grind', 0, grind?.points ?? 0, grind?.multiplier ?? 0, trickName('grind'));
            creditTrick(state, 'grind', 0, grind?.points ?? 0, trickName('grind'));
            if (!summary) setCallout(state, 'CHANT DE PIERRE', grind?.points ?? 0);
        }
    }
    if (summary) {
        const points = summary.points + (grind?.trick ? grind.points : 0);
        announce(state, `${summary.label} · CHANT DE PIERRE${zen ? '' : noticePoints(state.mode, points, comboMultiplier(state.combo))}`, 2);
    } else if (kind === 'difficult') {
        announce(state, lost?.links ? 'SAISIE TROP TARD · COMBO PERDU' : 'SAISIE TROP TARD', 2);
    }
    grindFeedback(state, 'start');
    playSfx(state, 'grindStart', { railId: rail.id });
    if (lost?.links) {
        playSfx(state, 'comboLost');
        emit(state, 'combo:lost', { points: lost.points, multiplier: lost.multiplier, links: lost.links, cause: 'lateGrab' });
    }
    state.rotation = 0;
    state.airRotation = 0;
    clearAirTricks(state);
    if (glide) emit(state, 'glide:end', glide);
    state.onboard |= ONBOARD.rail;
    if (!(state.onboard & ONBOARD.cadence)) teachCadence(state);
}

/**
 * @param {SimState} state
 * @param {number} delta
 */
function rideRail(state, delta) {
    const rail = state.rail;
    if (!rail) return;
    if (state.x >= rail.x1) {
        leaveRailAtEnd(state);
        return;
    }
    state.y = railY(rail, state.x) + RIDER_FOOT;
    const joint = jointIndex(rail, state.x);
    while (state.railJoint < joint) {
        state.railJoint++;
        emit(state, 'grind:joint', { railId: rail.id, index: state.railJoint });
        playSfx(state, 'grindJoint', { index: state.railJoint, noteIndex: jointNote(rail, state.railJoint) });
        grindFeedback(state, 'joint');
    }
    if (!isZen(state)) railAccrue(state.combo, delta);
    if (!(state.onboard & ONBOARD.cadence)) teachCadence(state);
}

// Late hop past the end: just the automatic exit (no coyote hop from a rail).
/**
 * @param {SimState} state
 */
function leaveRailAtEnd(state) {
    const rail = state.rail;
    if (!rail) return;
    state.y = railY(rail, rail.x1) + RIDER_FOOT;
    state.grounded = false;
    state.vy = railExitVelocity(rail, state.speed);
    state.coyote = 0;
    state.airTime = 0;
    state.rotation = 0;
    state.airRotation = 0;
    clearAirTricks(state);
    state.rail = null;
    state.rollOff = true;
    carriedDive(state);
    if (!isZen(state)) resumeGrace(state.combo);
    emit(state, 'grind:end', { railId: rail.id, surface: rail.surface,
        length: Math.max(0, rail.x1 - state.railStartX), cadence: false, exit: 'end' });
}

/**
 * @param {SimState} state
 */
function hopOffRail(state) {
    const rail = state.rail, charge = state.charge, zen = isZen(state);
    if (!rail) return;
    const cadence = inCadenceWindow(rail, state.x, state.speed);
    state.grounded = false;
    state.coyote = 0;
    state.airTime = 0;
    state.skipSkywayRamp = false;
    state.vy = railHopVelocity(charge, state.speed);
    state.charge = 0;
    state.rotation = 0;
    state.airRotation = 0;
    state.rollOff = false;
    clearAirTricks(state);
    state.rail = null;
    if (cadence) {
        state.onboard |= ONBOARD.cadence;
        const result = zen ? null : comboTrick(state.combo, 'cadence', { railId: rail.id, scale: flowScale(state) });
        if (zen || result?.trick) {
            emitTrick(state, 'cadence', 0, result?.points ?? 0, result?.multiplier ?? 0, trickName('cadence'));
            creditTrick(state, 'cadence', 0, result?.points ?? 0, trickName('cadence'));
            setCallout(state, 'CADENCE', result?.points ?? 0);
            announce(state, zen ? 'CADENCE' : `CADENCE${noticePoints(state.mode, result?.points ?? 0, result?.multiplier ?? 0)}`, 2);
        }
        cadenceFeedback(state);
        playSfx(state, 'cadence', { railId: rail.id });
    } else if (!zen) {
        resumeGrace(state.combo);
    }
    emit(state, 'grind:end', { railId: rail.id, surface: rail.surface,
        length: Math.max(0, state.x - state.railStartX), cadence, exit: 'hop' });
    musicAccent(state);
    playSfx(state, 'jump', { charge });
}

// --- Scoring helpers ---
// Flow V3: `extra` (optional) adds direction ('front' | 'back'), name and
// variant ('stretch') to the contract fields; kind stays in the v1 set.
/**
 * @param {SimState} state
 * @param {string} kind
 * @param {number} turns
 * @param {number} points
 * @param {number} multiplier
 * @param {string | null} [name]
 * @param {string | null} [direction]
 * @param {string | null} [variant]
 */
function emitTrick(state, kind, turns, points, multiplier, name = null, direction = null, variant = null) {
    const fork = forkAt(course(state), state.x);
    if (state.route === 'skyway') state.actStats.skywayTricks++;
    /** @type {Record<string, unknown>} */
    const payload = { kind, turns, route: state.route,
        inPassage: fork !== null && state.x >= fork.start && state.x <= fork.end, points, multiplier };
    if (name) payload.name = name;
    if (direction) payload.direction = direction;
    if (variant) payload.variant = variant;
    emit(state, 'trick', payload);
}

const QUIET_GRABS = Object.freeze(['', 'SAISIE', 'DOUBLE SAISIE', 'TRIPLE SAISIE']);

// Flow V3 named label of one air (upper case). back: the spin turned backward;
// stretches: grabs of the air that were « tendues ». Voyage / Zen: words only.
/**
 * @param {number} turns
 * @param {number} grabs
 * @param {import('./State.js').RunMode} mode
 */
export function trickLabel(turns, grabs, mode, back = false, stretches = 0) {
    const quiet = quietNumbers(mode);
    if (turns > 0) {
        let label = trickName(back ? 'reverse' : 'flip', turns, grabs > 0, quiet).toUpperCase();
        if (grabs > 1) label += quiet ? ' · SAISIES MULTIPLES' : ` · SAISIE ×${grabs}`;
        return label;
    }
    if (grabs <= 0) return '';
    if (grabs === 1) return stretches > 0 ? 'SAISIE TENDUE' : 'SAISIE';
    const label = quiet ? (grabs > 3 ? 'SAISIES EN CASCADE' : QUIET_GRABS[grabs]) : `SAISIE ×${grabs}`;
    return stretches > 0 ? `${label} · TENDUE` : label;
}

// Flow V3: the storm's push / surge table (Storm.STORM, or a tuning copy).
/**
 * @param {SimState} state
 */
function stormPush(state) { return (state.storm?.params ?? STORM).push; }
/**
 * @param {SimState} state
 */
function stormSurge(state) { return (state.storm?.params ?? STORM).surge; }

// Flow V3: trick points × 2 during Flow in Libre (FLOW_RULES score), else × 1.
/**
 * @param {SimState} state
 */
function flowScale(state) {
    const flow = state.flow;
    return flow?.active ? flowRules(state.mode).score : 1;
}

// Flow V3: a landed trick feeds the gauge, pushes the storm back, counts in
// the run stats (best trick by points) and becomes the HUD callout.
/**
 * @param {SimState} state
 * @param {string} kind
 * @param {number} turns
 * @param {number} points
 * @param {string} name
 */
function creditTrick(state, kind, turns, points, name) {
    const extra = Math.max(0, turns - 1);
    if (state.flow) flowGain(state.flow, (FLOW_GAIN_BY[kind] ?? 0) + extra * FLOW_GAIN.turn);
    if (state.storm) pushStorm(state.storm, stormPush(state).trick + extra * stormPush(state).turn, state.x, state.runSeconds);
    const stats = runStatsOf(state);
    if (!stats) return;
    stats.tricks++;
    const best = stats.bestTrick;
    if (!best || points > best.points || (points === best.points && turns > best.turns)) {
        stats.bestTrick = { name, kind, turns, points };
    }
}

// Flow V3: a style source (Combo.STYLE: perfect / boost / hazard / close). A
// live chain takes a capped style link; outside a chain hazards score
// directly (Libre / Voyage), the rest only feeds the gauge and the storm.
/**
 * @param {SimState} state
 * @param {'perfect' | 'boost' | 'hazard' | 'close'} source
 */
function creditStyle(state, source) {
    if (isZen(state)) return 0;
    const scale = flowScale(state);
    let multiplier = styleCombo(state.combo, source, scale);
    if (!multiplier && (source === 'hazard' || source === 'close')) {
        state.score += Math.round(STYLE[source].points * scale);
        multiplier = 0;
    }
    if (state.flow) flowGain(state.flow, FLOW_GAIN_BY[source] ?? 0);
    if (state.storm) pushStorm(state.storm, (/** @type {Readonly<Record<string, number | undefined>>} */ (stormPush(state)))[source] ?? 0, state.x, state.runSeconds);
    return multiplier;
}

/**
 * @param {SimState} state
 * @param {string} text
 * @param {number} points
 */
function setCallout(state, text, points) {
    const callout = state.trickCallout;
    if (!callout || !text) return;
    callout.text = text;
    callout.t = state.runSeconds ?? 0;
    callout.points = points;
}

// Flip then grabs of a clean landing, per the Combo call contract (the skyway
// link rides on exactly one trick). Emits one `trick` per scored trick.
// Flow V3: direction (state.spinDir), « tendue » grabs, the « saisi » bonus,
// named chains, Flow scale, gauge / storm credit and the HUD callout.
/**
 * @param {SimState} state
 * @param {number} turns
 * @param {number} grabs
 * @param {boolean} skyway
 */
function scoreAirTricks(state, turns, grabs, skyway) {
    const zen = isZen(state), combo = state.combo;
    const live = comboActive(combo);
    const quiet = quietNumbers(state.mode);
    const scale = flowScale(state);
    const back = turns > 0 && state.spinDir > 0;
    const spin = back ? 'reverse' : 'flip';
    const stretches = Math.min(grabs, state.stretchGrabs ?? 0);
    let points = 0, variety = false;
    if (turns > 0) {
        const result = zen ? null : comboTrick(combo, spin, { turns, skyway, scale });
        skyway = false;
        if (result) {
            points += result.points;
            variety ||= result.variety;
        }
        const name = trickName(spin, turns, grabs > 0, quiet);
        emitTrick(state, 'flip', turns, result?.points ?? 0, result?.multiplier ?? 0, name, back ? 'back' : 'front');
        creditTrick(state, spin, turns, result?.points ?? 0, name);
    }
    for (let grab = 0; grab < grabs; grab++) {
        const kind = grab < stretches ? 'stretch' : 'grab';
        const result = zen ? null : comboTrick(combo, kind, { skyway, scale });
        skyway = false;
        if (result) {
            points += result.points;
            variety ||= result.variety;
        }
        const name = trickName(kind);
        emitTrick(state, 'grab', 0, result?.points ?? 0, result?.multiplier ?? 0, name, null, kind === 'stretch' ? 'stretch' : null);
        creditTrick(state, kind, 0, result?.points ?? 0, name);
    }
    if (turns > 0 && grabs > 0 && !zen) {
        const bonus = comboTrick(combo, 'flipGrab', { scale });
        if (bonus) points += bonus.points;
        if (state.flow) flowGain(state.flow, FLOW_GAIN.flipGrab);
    }
    let label = trickLabel(turns, grabs, state.mode, back, stretches);
    const callout = zen ? null : chainCallout(combo, scale);
    if (callout) {
        points += callout.bonus;
        if (callout.special) {
            if (state.flow) flowGain(state.flow, FLOW_GAIN.named);
            if (state.storm) pushStorm(state.storm, stormPush(state).named, state.x, state.runSeconds);
        }
        label += ` · ${callout.special ? callout.name.toUpperCase() : quiet ? 'ENCHAÎNEMENT' : `ENCHAÎNEMENT ×${callout.count}`}`;
        playSfx(state, 'chain', { count: callout.count, special: !!callout.special }); // Flow V4 audio
    }
    // « VARIÉTÉ » only when a new kind joins a chain that was already live.
    if (variety && live && !callout?.special) label += ' · VARIÉTÉ';
    setCallout(state, label, points);
    return { points, label, multiplier: zen ? 0 : comboMultiplier(combo) };
}

/**
 * @param {JourneyState} base
 * @param {number} delta
 */
export function step(base, delta) {
    const state = /** @type {SimState} */ (base);
    if (!state.playing || state.finished || !state.level) return;
    // Flow V3: once the storm caught the rider the run is over (the render loop
    // calls state.onStormCaught → endRun('storm')); nothing moves meanwhile.
    if (state.storm?.caught) return;
    const comboLinks = state.combo.links, recovering = state.wipeout > 0;
    const zen = isZen(state);
    state.runSeconds = (state.runSeconds ?? 0) + delta;
    if (state.wipeout > 0) state.wipeout = Math.max(0, state.wipeout - delta);
    trackPress(state, delta);
    const rail = state.rail;
    const slope = rail ? rail.slope : state.grounded ? pathSlope(state, state.x) : 0;
    const profile = travelProfile(state.mode), capBonus = state.speedCapBonus ?? 0;
    if (state.grounded) {
        state.coyote = 0.13;
        if (state.pressed) state.charge = Math.min(1, state.charge + delta * 1.8);
    } else {
        state.coyote = Math.max(0, state.coyote - delta);
        state.airTime += delta;
    }
    // Flow V1: holding on sand (not on a rail, not in a recovery) dives / pumps.
    state.pumping = state.grounded && !rail && state.pressed && state.wipeout === 0;
    // Stone rails: lower friction and holding never brakes (it charges the hop).
    state.speed = rail ? railTravelSpeed(state.speed, slope, delta, speedCap(profile, capBonus))
        : nextTravelSpeed(state.speed, slope, state.grounded, delta, state.pumping, profile, capBonus);
    // Weather wind: sand only (not rails, not air), bounded, off in Zen.
    if (!rail) state.speed = windSpeed(state.speed, windAcceleration(state.weather, state.mode, state.grounded), delta,
        profile.floor, speedCap(profile, capBonus));
    // Flow V3: Flow mode pushes the grounded rider on sand toward its raised cap.
    if (state.flow?.active && state.grounded && !rail && state.wipeout === 0) {
        const cap = speedCap(profile, capBonus);
        if (state.speed < cap) state.speed = Math.min(cap, state.speed + flowRules(state.mode).accel * delta);
    }
    // V6 « élan du calme » (Libre, first acts only): holding on sand pushes toward CALM_ELAN.target.
    if (state.pumping && state.mode === 'libre' && state.x < CALM_ELAN.until && state.speed < CALM_ELAN.target) {
        state.speed = Math.min(CALM_ELAN.target, state.speed + CALM_ELAN.accel * delta);
    }
    const thermal = state.wing ? thermalNear(state, 0) : null;
    if (state.wing) state.speed = wingSpeed(state.speed, thermal !== null, delta);
    const previousX = state.x;
    state.x += state.speed * delta;
    if (Math.floor((state.x - state.speed * delta) / CHUNK_SIZE) !== Math.floor(state.x / CHUNK_SIZE)) updateChunks(state);
    let enteredVia = null;
    if (!state.grounded) {
        let prevY, gravity;
        if (state.wing) {
            const previous = state.y;
            state.wingLift = thermal ? thermalLift(thermal, state.y) : 0;
            state.vy = wingVertical(state.vy, thermal !== null, state.wingLift, delta);
            state.y += state.vy * delta;
            prevY = previous;
            const difference = state.wingTarget - state.rotation, ease = WING_UPRIGHT_RATE * delta;
            state.rotation += Math.max(-ease, Math.min(ease, difference));
            state.wingTime += delta;
            if (!(state.onboard & ONBOARD.wing)) teach(state, ONBOARD.wing, ONBOARD_TEXT.wing);
            if (state.runSeconds >= state.glideLoopAt) {
                state.glideLoopAt = state.runSeconds + GLIDE_LOOP_INTERVAL;
                playSfx(state, 'glideLoop', { lift: state.wingLift });
            }
        } else {
            // Flow V1: fast riders float (20 u/s² up to 20 m/s, see airGravity).
            // V6: a dive press (« plongée ») never spins; held past a tap it falls a little faster.
            const diving = state.diving && state.pressed;
            gravity = airGravity(state.speed) * (diving && state.holdTime > GRAB_TAP ? DIVE_GRAVITY : 1);
            state.vy -= gravity * delta;
            state.y += state.vy * delta;
            if (state.pressed && !diving && state.airTime > AIR_SPIN_DELAY) {
                // Flow V3: rising = forward (legacy), after the apex = backward; locked per air.
                if (state.spinDir === 0) state.spinDir = state.vy > REVERSE_SPIN_VY ? -1 : 1;
                const turn = AIR_SPIN_RATE * delta;
                state.rotation += state.spinDir * turn;
                state.airRotation += turn;
            }
            if (state.grabRewind > 0) {
                const back = Math.min(state.grabRewind, state.grabRewindRate * delta);
                state.grabRewind -= back;
                state.rotation -= state.grabRewindDir * back;
                state.airRotation -= back;
            }
            prevY = state.y - (state.vy + gravity * delta) * delta;
        }
        if (state.grabPose > 0) state.grabPose = Math.max(0, state.grabPose - delta);
        const lower = terrainHeight(state, state.x) + .45;
        // Flow V2: over a chasm there is no ground to land on; touching the pit,
        // or reaching the far lip from under it, is a fall.
        const chasm = gapAt(course(state), state.x);
        const fall = chasm ? (state.y <= lower ? chasm : null) : farWallHit(state, previousX);
        // Flow V3: remember the chasm flown over and the clearance at its far lip.
        if (chasm && !fall) state.gapOver = chasm;
        if (state.gapOver && previousX < state.gapOver.x1 && state.x >= state.gapOver.x1) {
            state.gapMargin = state.y - RIDER_FOOT - state.gapOver.lipY1;
        }
        // Rails are checked before the ground and the deck (they sit above both).
        const latched = chasm || fall ? false : latchRail(state, previousX, prevY);
        const landing = latched || chasm || fall ? null : landingRoute(course(state), state.x, prevY, state.y, state.vy, lower - .45, {
            previousX, previousGroundHeight: terrainHeight(state, previousX), skipSkywayRamp: state.skipSkywayRamp
        });
        if (fall) {
            fallIntoChasm(state, fall);
        } else if (landing) {
            const ground = landing === 'skyway'
                ? (skywayHeight(course(state), state.x, lower - .45) ?? 0) + .45 : lower;
            const enteredSkyway = landing === 'skyway' && state.route !== 'skyway';
            const fallVy = state.vy;
            state.y = ground;
            state.vy = 0;
            state.grounded = true;
            state.route = landing;
            state.lastLandingRoute = landing;
            const turns = Math.floor((state.airRotation + 0.5) / (Math.PI * 2));
            const alignment = alignmentOf(state.rotation);
            const grabs = state.grabs, grabLeft = state.grabPose;
            // Any landing with the wing open is a soft, ordinary landing.
            const glide = state.wing ? closeWing(state) : null;
            const kind = glide ? 'ordinary' : classifyLanding(turns, alignment, grabs, grabLeft);
            emit(state, 'landing', { kind, route: landing, turns, tricks: kind === 'clean' ? (turns > 0 ? 1 : 0) + grabs : 0,
                airTime: state.airTime, enteredSkyway });
            if (kind === 'clean') {
                landingFeedback(state, 'clean', ground);
                state.achievement.flips += turns;
                // Flips and grabs join the live chain (or start one); a clean
                // landing onto the skyway carries its uncapped skyway link.
                const summary = scoreAirTricks(state, turns, grabs, enteredSkyway);
                // Flow V3: any clean landing feeds the gauge and nudges the storm back.
                if (state.flow) flowGain(state.flow, FLOW_GAIN.clean);
                if (state.storm) pushStorm(state.storm, stormPush(state).clean, state.x, state.runSeconds);
                state.speed = Math.max(state.speed, Math.min(speedCap(profile, capBonus), state.speed + 2));
                let masteryBonus = 0;
                if (turns > 0) masteryBonus += completeMastery(state, 1, 250);
                if (landing === 'skyway') masteryBonus += completeMastery(state, 2, 400);
                const challenge = !masteryBonus ? '' : quietNumbers(state.mode) ? ' · DÉFI' : ` · DÉFI +${masteryBonus}`;
                announce(state, zen ? summary.label
                    : `${summary.label}${noticePoints(state.mode, summary.points, summary.multiplier)}${challenge}`, 2);
                playSfx(state, 'landClean', { turns });
                if (enteredSkyway) playSfx(state, 'skyway');
            } else if (kind === 'wipeout') {
                startWipeout(state, ground);
            } else if (kind === 'difficult') {
                landingFeedback(state, 'difficult', ground);
                const late = grabLeft > LATE_GRAB_TOLERANCE;
                const lost = zen ? null : loseCombo(state.combo);
                if (!zen) state.speed = Math.max(profile.floor, state.speed - 3);
                const label = late ? 'SAISIE TROP TARD' : 'RÉCEPTION DIFFICILE';
                announce(state, lost?.links ? `${label} · COMBO PERDU` : label, 2);
                // Flow V3: a hard landing drains the gauge (or Flow time) and lets the storm surge.
                if (state.flow) flowBreak(state.flow, 'difficult');
                if (state.storm) surgeStorm(state.storm, stormSurge(state).difficult, state.x);
                playSfx(state, 'landDifficult');
                if (lost?.links) {
                    playSfx(state, 'comboLost');
                    emit(state, 'combo:lost', { points: lost.points, multiplier: lost.multiplier, links: lost.links,
                        cause: late ? 'lateGrab' : 'difficult' });
                }
            } else {
                landingFeedback(state, 'ordinary', ground);
                // Support only: extends a live chain, never opens one.
                if (enteredSkyway) supportCombo(state.combo, SKYWAY_LINKS);
                playSfx(state, 'landOrdinary');
                if (enteredSkyway) playSfx(state, 'skyway');
            }
            // Flow V1: a clean or ordinary touchdown converts the fall along the
            // slope under the board (down-face = speed, up-face = loss; Zen never loses).
            state.lastLandingBoost = 0;
            if (kind === 'clean' || kind === 'ordinary') {
                const before = state.speed;
                state.speed = landingSpeed(before, fallVy, pathSlope(state, state.x), profile, capBonus);
                state.lastLandingBoost = state.speed - before;
                // Flow V3: riding the landing down the face is a style link.
                if (state.lastLandingBoost >= BOOST_STYLE) creditStyle(state, 'boost');
                if (state.lastLandingBoost >= BOOST_STYLE) playSfx(state, 'boost', { amount: state.lastLandingBoost }); // Flow V4 audio
            }
            // Flow V3: touching down past a chasm flown over clears it.
            if (state.gapOver && state.x >= state.gapOver.x1 && kind !== 'wipeout') state.gapCleared = state.gapOver;
            state.gapOver = null;
            if (enteredSkyway) enteredVia = 'landing';
            if (glide) emit(state, 'glide:end', glide);
            state.rotation = 0;
            state.airRotation = 0;
            state.charge = 0;
            state.rollOff = false;
            clearAirTricks(state);
            // Keep the lower-line decision until past the ramp entrance; an
            // early short jump can land while the entrance is still underfoot.
            if (pastForkEntrance(state)) state.skipSkywayRamp = false;
        } else if (!latched && !chasm && state.route === 'skyway'
            && skywayHeight(course(state), state.x, terrainHeight(state, state.x)) === null) {
            state.route = 'ground';
        }
    } else if (state.rail) {
        rideRail(state, delta);
    } else {
        // Flow V1: holding is a dive now, so only an actual jump before the
        // ramp (skipSkywayRamp, set by jump()) keeps the lower line.
        if (state.route === 'ground'
            && routeDecision(course(state), state.x, terrainHeight(state, state.x), state.y,
                state.skipSkywayRamp) === 'skyway') {
            state.route = 'skyway';
            state.lastLandingRoute = 'skyway';
            // Rolling into the upper passage only extends a live chain (support).
            supportCombo(state.combo, SKYWAY_LINKS);
            announce(state, 'PASSAGE HAUT · SUIVEZ LES ÉCLATS');
            playSfx(state, 'skyway');
            enteredVia = 'ramp';
        }
        const ground = terrainHeight(state, state.x);
        if (state.route === 'skyway' && skywayHeight(course(state), state.x, ground) === null) {
            // Flow V2: a deck gap drops the rider along the deck's slope (jump it
            // to stay high); the deck's end keeps its little release lift.
            const overGap = skywayProfileHeight(course(state), state.x, ground) !== null;
            state.route = 'ground';
            state.grounded = false;
            state.rollOff = true;
            state.vy = overGap ? slope * state.speed : Math.max(1.5, state.speed * .12);
            carriedDive(state);
        } else if (state.route === 'ground' && gapAt(course(state), state.x)) {
            // Flow V2: the lip ends under the board: leave it along its slope
            // (the coyote window still allows the jump).
            state.grounded = false;
            state.rollOff = true;
            state.vy = Math.max(0, slope) * state.speed;
            carriedDive(state);
        } else {
            state.y = pathHeight(state, state.x) + .45;
        }
        if (pastForkEntrance(state)) state.skipSkywayRamp = false;
        if ((state.onboard & (ONBOARD.pump | ONBOARD.crest)) !== (ONBOARD.pump | ONBOARD.crest)) teachPump(state, slope);
    }
    routeEvents(state, enteredVia);
    if (!state.rail) obstacleContact(state);
    if (state.gapCleared) clearGap(state);
    updateRider(state, delta);
    state.trailPool?.update(delta, state.x, state.rail ? state.y - RIDER_FOOT : /** @type {NonNullable<JourneyState['track']>} */ (state.track).pathHeight);
    // Flow V3: relics are slightly magnetized during Flow.
    const magnet = state.flow?.active && flowRules(state.mode).magnet;
    const reachX = magnet ? MAGNET_X : .7, reachY = magnet ? MAGNET_Y : 1.25;
    for (const pickup of pickupsOf(state)) {
        if (state.collected.has(pickup.id) || Math.abs(pickup.x - state.x) > reachX
            || Math.abs(pickup.y - state.y) > reachY
            || (state.grounded && pickup.route && state.route !== pickup.route)) continue;
        state.collected.add(pickup.id);
        pickup.mesh.visible = false;
        // The landing ring wins when both events occur on the same step (or while it fades).
        pickupFeedback(state, pickup);
        state.coins++;
        // A relic taken during a live chain is at stake and supports it (capped
        // link + partial grace top-up); outside a chain it scores directly.
        const relic = zen ? null : collectComboRelic(state.combo, pickup.points);
        if (zen) {
            announce(state, 'ÉCLAT TROUVÉ');
        } else if (relic) {
            announce(state, `ÉCLAT TROUVÉ${noticePoints(state.mode, pickup.points, relic.multiplier)}`);
        } else {
            state.score += pickup.points;
            announce(state, `ÉCLAT TROUVÉ${noticePoints(state.mode, pickup.points)}`);
        }
        const pickupKind = pickup.id.startsWith('high:') ? 'high' : pickup.id.startsWith('low:') ? 'low'
            : pickup.id.startsWith('guide:') ? 'guide' : 'level';
        if (pickupKind === 'high') state.actStats.highTaken++;
        else if (pickupKind === 'low') state.actStats.lowTaken++;
        if (!zen && pickup.route === 'skyway' && state.route === 'skyway' && !(state.mastery & 4)) {
            const pickupAct = Math.floor(pickup.x / ACT_LENGTH);
            if (pickupAct !== state.highPickupAct) {
                state.highPickupAct = pickupAct;
                state.highPickups = 0;
            }
            state.highPickups++;
            if (state.highPickups >= 2) {
                const bonus = completeMastery(state, 4, 450);
                if (bonus) announce(state, `VOIE HAUTE MAÎTRISÉE${noticePoints(state.mode, bonus)}`, 2, true);
            }
        }
        playSfx(state, 'pickup', relic ? { chainIndex: relic.chainIndex } : undefined);
        emit(state, 'pickup', { kind: pickupKind, route: state.route, points: zen ? 0 : pickup.points,
            inChain: relic !== null, act: Math.floor(pickup.x / ACT_LENGTH) });
    }
    if (state.story) collectMemories(state);
    if (state.challengeRun) tickChallenges(state);   // Flow V4
    flushMastery(state);
    // Grounded time without a new trick closes the chain and banks it. Chains
    // only open on a trick, so the notice/SFX always follows a player trick.
    // A rail holds the grace (Combo pauseGrace) until the rider leaves it.
    const hadTrick = state.combo.tricks > 0, tricks = state.combo.tricks;
    const banked = tickCombo(state.combo, delta, state.grounded);
    if (banked && banked.points > 0 && hadTrick) {
        state.score += banked.points;
        announce(state, quietNumbers(state.mode) ? 'COMBO RÉUSSI' : `COMBO ×${banked.multiplier} · +${banked.points}`, 2, true);
        playSfx(state, 'comboBank', { multiplier: banked.multiplier });
        if (banked.multiplier >= 2) musicSting(state, 'comboBank');
        emit(state, 'combo:bank', { points: banked.points, multiplier: banked.multiplier, links: banked.links,
            tricks, final: false });
    }
    speedEvents(state);
    const hundred = Math.floor(state.x / 100);
    if (hundred > state.lastDistanceMark) {
        state.lastDistanceMark = hundred;
        emit(state, 'distance', { meters: hundred * 100 });
    }
    const milestone = Math.floor(state.x / 500);
    if (milestone > state.lastMilestone) {
        state.lastMilestone = milestone;
        const bonus = zen ? 0 : 300;
        state.score += bonus;
        if (!zen) saveBest(state);
        announce(state, quietNumbers(state.mode) ? 'LE CHEMIN CONTINUE' : `${milestone * 500} MÈTRES · +300`, 1);
        playSfx(state, 'milestone');
        emit(state, 'milestone', { meters: milestone * 500, bonus });
    }
    // Voyage: the segment's own act mood (global index), Libre/Zen: the level's.
    const act = state.sequence ? state.sequence.actAt(state.x) : worldAct(state.level.id, state.x);
    if (act.index > state.lastAct) {
        const stats = state.actStats;
        // Flow V2: an act without a fork offers no route choice: it reports
        // nothing and its stats carry into the next act (route streaks survive).
        if (actLayout(course(state), state.lastAct)?.fork) {
            emit(state, 'act:end', { index: state.lastAct, skyway: stats.skyway, skywayTricks: stats.skywayTricks,
                highTaken: stats.highTaken, highTotal: HIGH_PER_ACT, lowTaken: stats.lowTaken, lowTotal: LOW_PER_ACT,
                lowComplete: stats.lowTaken >= LOW_PER_ACT });
            stats.skyway = state.route === 'skyway';
            stats.skywayTricks = 0;
            stats.highTaken = 0;
            stats.lowTaken = 0;
        }
        state.lastAct = act.index;
        updateDifficulty(state);
        if (state.highPickupAct !== act.index) state.highPickups = 0;
        announce(state, `NOUVEL HORIZON · ${act.name.toUpperCase()}`);
        musicAccent(state);
        playSfx(state, 'act');
        emit(state, 'act:enter', { index: act.index, name: act.name, variant: act.variant });
    }
    if (state.story) storyEvents(state);
    cueThermal(state);
    telegraphHazards(state);
    onboardScan(state);
    onboardFlowScan(state);   // Flow V4 UI
    flowStep(state, delta);
    stormStep(state, delta);
    // Chain start/extend/bank/loss and wipeout start/end are rare: refresh the
    // HUD on the next frame instead of waiting for the 210 ms throttle.
    if (state.combo.links !== comboLinks || (state.wipeout > 0) !== recovering) state.lastHud = 0;
}

// route:enter once per act: the ramp, a landing on the deck, or the fork kept low.
/**
 * @param {SimState} state
 * @param {string | null} via
 */
function routeEvents(state, via) {
    const act = Math.floor(state.x / ACT_LENGTH);
    if (via) {
        state.forkAct = act;
        state.actStats.skyway = true;
        emit(state, 'route:enter', { route: 'skyway', act, via });
        return;
    }
    const fork = forkAt(course(state), state.x);
    if (fork && state.forkAct !== act && state.grounded && state.route === 'ground'
        && state.x >= fork.start + fork.ramp && state.x < fork.end) {
        state.forkAct = act;
        emit(state, 'route:enter', { route: 'ground', act, via: 'keptLow' });
    }
}

/**
 * @param {SimState} state
 */
function speedEvents(state) {
    const tier = state.speedTier;
    if (tier < SPEED_PEAKS.length && state.speed >= SPEED_PEAKS[tier]) {
        state.speedTier = tier + 1;
        emit(state, 'speed:peak', { speed: Math.round(state.speed * 10) / 10 });
    } else if (tier > 0 && state.speed < SPEED_PEAKS[tier - 1] - 1) {
        state.speedTier = tier - 1;
    }
}

/**
 * @param {SimState} state
 * @param {number} flag
 * @param {number} bonus
 */
function completeMastery(state, flag, bonus) {
    // Flow V4: in Libre the run challenges own the three bits.
    if (isZen(state) || state.challengeRun || (state.mastery & flag)) return 0;
    state.mastery |= flag;
    state.score += bonus;
    // Emitted after the step's pickups (STEP_ORDER).
    state.pendingMastery?.push(flag, bonus);
    return bonus;
}

/**
 * @param {SimState} state
 */
function flushMastery(state) {
    const pending = state.pendingMastery;
    if (!pending?.length) return;
    for (let i = 0; i < pending.length; i += 2) {
        /** @type {Record<string, unknown>} */
        const payload = { flag: pending[i], bonus: pending[i + 1] };
        // Flow V4: the challenge behind a Libre bit.
        const item = state.challengeRun?.items[31 - Math.clz32(pending[i])];
        if (item) payload.challengeId = item.id;
        emit(state, 'mastery:complete', payload);
    }
    pending.length = 0;
}

// Severe landing: recoverable, never a game over. The chain is lost, speed drops
// (above the travel floor), the rider tumbles to upright in updateRider and jump
// input is refused until the recovery ends. Held input is dropped, so a key or
// finger still down afterwards cannot launch without a fresh press. Zen: the
// tumble stays, nothing is lost.
// Flow V2: hazards pass `keep` (speed × keep, never under the run's floor) and
// a `cause` ('chasm' | 'rock' | 'pillar', added to the wipeout payload).
/**
 * @param {SimState} state
 * @param {number} ground
 * @param {number | null} [keep]
 * @param {string | null} [cause]
 */
function startWipeout(state, ground, keep = null, cause = null) {
    const zen = isZen(state);
    const lost = zen ? { points: 0, multiplier: 1, links: 0 } : loseCombo(state.combo);
    landingFeedback(state, 'wipeout', ground);
    if (!zen) state.speed = keep === null ? wipeoutSpeed(state.speed)
        : Math.max(travelProfile(state.mode).floor, state.speed * keep);
    const angle = Math.atan2(Math.sin(state.rotation), Math.cos(state.rotation));
    state.wipeout = WIPEOUT_DURATION;
    state.wipeoutAngle = angle;
    state.wipeoutSpan = tumbleSpan(angle);
    resetInput(state);
    state.holdTime = 0;
    const label = cause === 'chasm' ? 'DANS LE RAVIN' : cause ? 'OBSTACLE' : 'CHUTE';
    announce(state, lost.links ? `${label} · COMBO PERDU · ON SE RELÈVE` : `${label} · ON SE RELÈVE`, 2);
    // The wipeout cue already carries the loss; no separate comboLost on this step.
    playSfx(state, 'wipeout', cause ? { cause } : undefined); // Flow V4 audio: rock / chasm impacts
    musicSting(state, 'wipeout');
    /** @type {Record<string, unknown>} */
    const payload = { lost: { points: lost.points, multiplier: lost.multiplier, links: lost.links } };
    if (cause) payload.cause = cause;
    emit(state, 'wipeout', payload);
    if (lost.links) emit(state, 'combo:lost', { points: lost.points, multiplier: lost.multiplier, links: lost.links, cause: 'wipeout' });
    // Flow V3: a wipeout collapses the gauge and ends Flow (flow:end is emitted
    // with the step's other Flow events, in STEP_ORDER); the storm surges.
    if (state.flow && flowBreak(state.flow, 'wipeout')) state.flowEndPending = 'wipeout';
    if (state.storm) surgeStorm(state.storm, stormSurge(state).wipeout, state.x);
}

// --- Flow V2 (WorldGenerationAgent): hazards -------------------------------
// Chasms (Libre) and obstacles (Libre full, Voyage gentle; Zen has none) come
// from the course layout (WorldSequence.actLayout, Terrain.js placement rules).
export const HAZARD = Object.freeze({
    respawnAfter: 2,      // u past the far lip where a fallen rider reappears
    chasmKeep: 0.45,      // speed × this after a fall (heavy), never under the floor
    lipCatch: 0.6,        // u: feet this far under the far lip still land on it
    rockKeep: 0.6,        // Libre: an obstacle is a wipeout at speed × this
    stumbleKeep: 0.8,     // Voyage: a stumble (short, chain kept) at speed × this
    stumble: 0.35,        // s of stumble (jump input refused like a wipeout)
    hitbox: 0.8,          // share of the visual width that collides
    clearTolerance: 0.1,  // feet above top − this pass over
    risingGrace: 0.3,     // u: rising within this of the front face passes
    telegraphTime: 1.6,   // s ahead (and at least telegraphMin u) for the notice
    telegraphMin: 24,
    rockCues: 3,          // first obstacles of a run named by a notice
    // V6 (ISS-042): the first softUntil u of a Libre run forgive hazards. A rock
    // is a stumble (speed × softKeep, the chain is lost, no wipeout, the storm
    // surges like a hard landing) and a chasm fall keeps softChasmKeep. Hazards
    // only start at act 2 (480 u, Terrain.js), so this covers ~2 acts of them.
    softUntil: 1000,
    softKeep: 0.85,
    softChasmKeep: 0.7
});

// V6: a Libre hazard in the forgiving opening (Voyage has its own gentle rules).
/**
 * @param {SimState} state
 */
function softHazard(state) {
    return state.mode === 'libre' && state.x < HAZARD.softUntil;
}

// Crossing the far lip of the previous step's chasm from under it.
/**
 * @param {SimState} state
 * @param {number} previousX
 */
function farWallHit(state, previousX) {
    const gap = gapAt(course(state), previousX);
    if (!gap || state.x < gap.x1) return null;
    return state.y - RIDER_FOOT < gap.lipY1 - HAZARD.lipCatch ? gap : null;
}

// Fall into a chasm: wipeout, then back on the far side (no game over).
/**
 * @param {SimState} state
 * @param {Chasm} gap
 */
function fallIntoChasm(state, gap) {
    const glide = state.wing ? closeWing(state) : null;
    if (glide) emit(state, 'glide:end', glide);
    const x = gap.x1 + HAZARD.respawnAfter;
    const chunk = Math.floor(state.x / CHUNK_SIZE);
    state.x = x;
    state.route = 'ground';
    state.lastLandingRoute = 'ground';
    state.y = terrainHeight(state, x) + RIDER_FOOT;
    state.vy = 0;
    state.grounded = true;
    state.charge = 0;
    state.rollOff = false;
    state.skipSkywayRamp = false;
    state.gapOver = null;
    state.chasmFalls++;
    startWipeout(state, state.y, softHazard(state) ? HAZARD.softChasmKeep : HAZARD.chasmKeep, 'chasm');
    state.airRotation = 0;
    clearAirTricks(state);
    if (Math.floor(x / CHUNK_SIZE) !== chunk) updateChunks(state);
}

// Obstacles of the act under the rider: hit (feet under the top inside the
// 80 % hitbox, not rising at the front face) or cleared once passed.
/**
 * @param {SimState} state
 */
function obstacleContact(state) {
    const rocks = actLayout(course(state), Math.floor(state.x / ACT_LENGTH))?.rocks;
    if (!rocks?.length) return;
    for (let i = 0; i < rocks.length; i++) {
        const rock = rocks[i];
        if (rock.id <= state.obstacleCursor) continue;
        if (state.x < rock.x0) break;
        if (state.x > rock.x1) {
            state.obstacleCursor = rock.id;
            if (state.obstacleOver === rock.id && state.obstacleHit !== rock.id) {
                state.obstacleClears++;
                const close = state.obstacleMargin < CLOSE_ROCK;
                emit(state, 'obstacle:clear', { kind: rock.kind, method: state.wing ? 'glide' : 'jump', close,
                    margin: Math.round(state.obstacleMargin * 100) / 100 });
                clearedHazard(state, close, rock.kind === 'pillar' ? 'COLONNE' : 'ROCHER');
            }
            state.obstacleMargin = Infinity;
            continue;
        }
        if (state.obstacleHit === rock.id || state.wipeout > 0 || state.route === 'skyway') continue;
        const half = rock.width * HAZARD.hitbox / 2;
        const front = rock.x - half;
        if (state.x < front || state.x > rock.x + half) continue;
        const feet = state.y - RIDER_FOOT;
        if (feet >= rock.top - HAZARD.clearTolerance || (state.vy > 0 && state.x < front + HAZARD.risingGrace)) {
            state.obstacleOver = rock.id;
            // Flow V3: smallest clearance over the top (« au ras » below CLOSE_ROCK).
            state.obstacleMargin = Math.min(state.obstacleMargin ?? Infinity, Math.max(0, feet - rock.top));
            continue;
        }
        hitObstacle(state, rock);
    }
}

/**
 * @param {SimState} state
 * @param {import('../WorldSequence.js').Obstacle} rock
 */
function hitObstacle(state, rock) {
    state.obstacleHit = rock.id;
    state.obstacleHits++;
    state.rotation = 0;
    state.airRotation = 0;
    clearAirTricks(state);
    if (state.mode === 'voyage' || softHazard(state)) {
        // Gentle: a stumble; Voyage keeps the chain and the line. V6: an early
        // Libre rock (softHazard) also stumbles, but the chain is lost and the
        // storm surges like a hard landing.
        const soft = state.mode !== 'voyage';
        const lost = soft ? loseCombo(state.combo) : null;
        state.speed = Math.max(travelProfile(state.mode).floor, state.speed * (soft ? HAZARD.softKeep : HAZARD.stumbleKeep));
        state.wipeout = HAZARD.stumble;
        state.wipeoutAngle = 0;
        state.wipeoutSpan = 0;
        resetInput(state);
        state.holdTime = 0;
        state.diving = false;
        landingFeedback(state, 'difficult', terrainHeight(state, state.x) + RIDER_FOOT);
        announce(state, lost?.links ? 'TRÉBUCHÉ · COMBO PERDU' : 'TRÉBUCHÉ · ON REPART', 2);
        if (state.flow) flowBreak(state.flow, 'difficult');   // Flow V3
        if (soft && state.storm) surgeStorm(state.storm, stormSurge(state).difficult, state.x);
        playSfx(state, 'rockHit', { kind: rock.kind }); // Flow V4 audio
        if (lost?.links) emit(state, 'combo:lost', { points: lost.points, multiplier: lost.multiplier, links: lost.links, cause: 'obstacle' });
    } else {
        startWipeout(state, terrainHeight(state, state.x) + RIDER_FOOT, HAZARD.rockKeep, rock.kind);
    }
    emit(state, 'obstacle:hit', { kind: rock.kind });
}

// One notice per chasm (and for the first few obstacles of a run), 1.6 s /
// 24 u ahead, only when the notice line is free. Words only (all modes).
/**
 * @param {SimState} state
 */
function telegraphHazards(state) {
    const reach = Math.max(HAZARD.telegraphMin, HAZARD.telegraphTime * state.speed);
    const act = Math.floor(state.x / ACT_LENGTH);
    for (let a = act; a <= act + 1; a++) {
        const layout = actLayout(course(state), a);
        if (!layout) continue;
        const gaps = layout.gaps;
        for (let i = 0; i < gaps.length; i++) {
            const ahead = gaps[i].x0 - state.x;
            if (ahead > 0 && ahead <= reach && gaps[i].id > state.gapCue && noticeFree(state, 1)) {
                state.gapCue = gaps[i].id;
                announce(state, 'RAVIN · SAUTEZ AU BORD', 1);
                return;
            }
        }
        if (state.rockCues >= HAZARD.rockCues) continue;
        const rocks = layout.rocks;
        for (let i = 0; i < rocks.length; i++) {
            const ahead = rocks[i].x0 - state.x;
            if (ahead > 0 && ahead <= reach && rocks[i].id > state.rockCue && noticeFree(state, 1)) {
                state.rockCue = rocks[i].id;
                state.rockCues++;
                announce(state, rocks[i].kind === 'pillar' ? 'COLONNE · SAUTEZ' : 'ROCHER · SAUTEZ', 1);
                return;
            }
        }
    }
}

// --- Flow V3: hazards cleared, Flow and the storm ----------------------------
// A chasm flown over and landed past: gap:clear, a style link (« au ras » when
// the far lip was crossed low or the touchdown was just past it).
/**
 * @param {SimState} state
 */
function clearGap(state) {
    const gap = state.gapCleared;
    if (!gap) return;
    state.gapCleared = null;
    const margin = Number.isFinite(state.gapMargin) ? state.gapMargin : 0;
    const close = margin < CLOSE_GAP || state.x - gap.x1 < CLOSE_GAP_LANDING;
    state.gapMargin = Infinity;
    emit(state, 'gap:clear', { gapId: gap.id, width: Math.round((gap.x1 - gap.x0) * 10) / 10, close,
        margin: Math.round(margin * 100) / 100 });
    clearedHazard(state, close, 'RAVIN');
}

/**
 * @param {SimState} state
 * @param {boolean} close
 * @param {string} what
 */
function clearedHazard(state, close, what) {
    const runStats = runStatsOf(state);
    if (runStats) {
        runStats.hazardClears++;
        if (close) runStats.closeCalls++;
    }
    const multiplier = creditStyle(state, close ? 'close' : 'hazard');
    if (!close) return;
    // Words only in Voyage / Zen (the points ride on the chain or score directly).
    const points = Math.round(STYLE.close.points * flowScale(state));
    announce(state, isZen(state) ? `AU RAS ! · ${what}` : `AU RAS ! · ${what}${noticePoints(state.mode, points, multiplier)}`, 1);
}

// Flow gauge / mode, once per step: triggers, time, effects, events.
/**
 * @param {SimState} state
 * @param {number} delta
 */
function flowStep(state, delta) {
    const flow = state.flow;
    if (!flow) return;
    const multiplier = comboActive(state.combo) ? comboMultiplier(state.combo) : 0;
    const runStats = runStatsOf(state);
    if (runStats && multiplier > runStats.maxMultiplier) runStats.maxMultiplier = multiplier;
    if (state.flowEndPending) {
        emit(state, 'flow:end', { reason: state.flowEndPending, seconds: flow.seconds, count: flow.count });
        state.flowEndPending = null;
        state.speedCapBonus = 0;
    }
    if (!flow.enabled) return;
    const level = flow.level;
    const edge = flowTick(flow, delta, multiplier);
    const rules = flowRules(state.mode);
    state.speedCapBonus = flowCapBonus(flow, rules);
    if (edge === 'start') {
        const runStats = runStatsOf(state);
        if (runStats) runStats.flows = flow.count;
        if (state.storm) pushStorm(state.storm, stormPush(state).flowStart, state.x, state.runSeconds);
        announce(state, rules.score > 1 && !quietNumbers(state.mode) ? `FLOW · POINTS ×${rules.score}` : 'FLOW', 2);
        // Flow V4 audio: the rising sting and Flow layer play from Audio.js (flow:start).
        emit(state, 'flow:start', { level: flow.level, trigger: flow.trigger, count: flow.count, multiplier });
    } else if (edge === 'end') {
        announce(state, 'LE FLOW RETOMBE', 1);
        emit(state, 'flow:end', { reason: 'timeout', seconds: flow.seconds, count: flow.count });
    } else if (flow.active && flow.level > level) {
        announce(state, flow.level >= 3 ? 'FLOW ABSOLU' : 'FLOW INTENSE', 1);
    }
}

// Libre storm, once per step: advance, telegraph, catch.
const STORM_TEXT = Object.freeze(['', 'LA TEMPÊTE APPROCHE', 'LA TEMPÊTE GAGNE DU TERRAIN · FIGURES !']);

/**
 * @param {SimState} state
 * @param {number} delta
 */
function stormStep(state, delta) {
    const storm = state.storm;
    if (!storm?.enabled) return;
    const code = updateStorm(storm, delta, state.x, state.speed, state.runSeconds, state.difficultyTier ?? 0,
        state.flow?.active === true);
    if (code === STORM_EVENT.none) return;
    if (code === STORM_EVENT.caught) {
        const runStats = runStatsOf(state);
        if (runStats) runStats.endReason = 'storm';
        announce(state, 'LA TEMPÊTE T\u2019A RATTRAPÉE', 2);
        // Flow V4 audio: the engulf cue plays from Audio.js (storm:caught).
        emit(state, 'storm:caught', { seconds: state.runSeconds, distance: Math.floor(state.x) });
        return;
    }
    if (code === STORM_EVENT.calm) {
        announce(state, 'LA TEMPÊTE RECULE', 1);
        emit(state, 'storm:warn', { level: 0, gap: Math.round(storm.gap), danger: storm.danger, lastChance: false });
        return;
    }
    const last = code === STORM_EVENT.lastChance;
    announce(state, last ? 'DERNIÈRE CHANCE · FILEZ, FIGUREZ !' : STORM_TEXT[storm.warn] ?? STORM_TEXT[2], last || storm.warn >= 2 ? 2 : 1);
    emit(state, 'storm:warn', { level: storm.warn, gap: Math.round(storm.gap), danger: storm.danger, lastChance: last });
}

// Difficulty of the act under the rider (hooks for the storm / HUD waves).
/**
 * @param {SimState} state
 */
function updateDifficulty(state) {
    const layout = state.level ? actLayout(course(state), Math.max(0, Math.floor(state.x / ACT_LENGTH))) : null;
    state.difficulty = layout?.difficulty ?? 0;
    state.difficultyTier = layout?.tier ?? 0;
}

// Past the entrance of the act's own fork (or no fork): the lower-line
// decision (skipSkywayRamp) is over.
/**
 * @param {SimState} state
 */
function pastForkEntrance(state) {
    const fork = forkAt(course(state), state.x);
    return !fork || state.x >= fork.start + 4;
}

// Ending a run commits a live chain; a recovery ends quietly. The result card
// shows what was banked (state.finalCombo -> Update payload).
/**
 * @param {JourneyState} base
 */
export function bankLiveCombo(base) {
    const state = /** @type {SimState} */ (base);
    if (comboActive(state.combo)) {
        const tricks = state.combo.tricks;
        const banked = bankCombo(state.combo);
        state.score += banked.points;
        if (banked.points > 0) {
            state.finalCombo = { multiplier: banked.multiplier, points: banked.points };
            playSfx(state, 'comboBank', { multiplier: banked.multiplier });
        }
        emit(state, 'combo:bank', { points: banked.points, multiplier: banked.multiplier, links: banked.links,
            tricks, final: true });
    }
}
