import { createCombo } from '../../Combo.ts';
import { createFlow, flowRules, resetFlow } from '../../FlowMode.ts';
import { createStorm, resetStorm } from '../../Storm.ts';
import { GRAB_POSE } from '../../Features.ts';
import { terrainHeight } from '../Track.ts';
import { resetInput } from '../Input.ts';
import { disposeObject, updateChunks } from '../World.ts';
import { updateRider } from '../RiderPose.ts';
import { onboardingFlowMask, onboardingMask } from '../Onboarding.ts';
import type { JourneyState } from '../State.ts';
import { LIBRE_START_SPEED } from './constants.ts';
import { isZen } from './common.ts';
import { resetChallenges } from './challenges.ts';
import { updateDifficulty } from './route.ts';
import { resetStory } from './story.ts';
import { pickupsOf } from './pickups.ts';
import type { SimCallout, SimLaunch, SimRunStats, SimState } from './types.ts';

export function resetPlayer(base: JourneyState) {
    const state = base as SimState;
    resetMotion(state);
    resetLaunchHooks(state);
    resetCounters(state);
    resetMechanics(state);
    resetObstacles(state);
    resetFlowGrammar(state);
    resetRunTracking(state);
    resetNotices(state);
    resetVisuals(state);
}

function resetMotion(state: SimState) {
    state.x = 2;
    state.y = terrainHeight(state, state.x) + 0.45;
    state.vy = 0;
    state.speed = state.mode === 'libre' ? LIBRE_START_SPEED : 8; // V6
    state.rotation = 0;
    state.airRotation = 0;
    state.grounded = true;
    state.route = 'ground';
    state.lastLandingRoute = 'ground';
    resetInput(state);
    state.coyote = 0;
    state.airTime = 0;
    state.skipSkywayRamp = false;
}

// Flow V1 hooks (see the header). lastLaunch is one reused object.
function resetLaunchHooks(state: SimState) {
    state.pumping = false;
    state.speedCapBonus = 0;
    state.lastLandingBoost = 0;
    const launch = (state.lastLaunch ??= {} as SimLaunch);
    launch.t = -1;
    launch.x = 0;
    launch.speed = 0;
    launch.vy = 0;
    launch.face = 0;
    launch.charge = 0;
    launch.perfect = false;
    launch.route = 'ground';
}

function resetCounters(state: SimState) {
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
}

// R2 mechanics and event bookkeeping (see the header).
function resetMechanics(state: SimState) {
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
    state.diving = false; // V6 « plongée »: the current air press is a dive (no spin)
    state.pressGround = Infinity; // V6: s to touchdown predicted at the air press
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
    state.thermalCue = -1; // x0 of the last thermal announced by the wind cue
    state.forkAct = -1;
    state.lastDistanceMark = 0;
    state.speedTier = 0;
    state.windLean = 0; // RiderPose gust lean (eased)
    state.gustCue = 0; // Feedback gust dust edge (0 = armed)
    state.rollOff = false; // airborne from a rail end / deck end without a hop
    state.onboard = onboardingMask(state.metaBridge?.model?.save ?? null, state.mode);
    state.onboardAct = -1;
    state.onboardFlow = onboardingFlowMask(state.metaBridge?.model?.save ?? null, state.mode); // Flow V4 UI
}

// Flow V2 hazards: last obstacle passed (ids grow with x), the one hit or
// crossed in the current pass, telegraph memory and counters.
function resetObstacles(state: SimState) {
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
}

// Flow V3: spin direction, grabs, flow, storm (reused objects).
function resetFlowGrammar(state: SimState) {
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
}

function resetRunTracking(state: SimState) {
    const stats = (state.runStats ??= {} as SimRunStats);
    stats.tricks = 0;
    stats.bestTrick = null;
    stats.flows = 0;
    stats.maxMultiplier = 0;
    stats.closeCalls = 0;
    stats.hazardClears = 0;
    stats.perfects = 0;
    stats.endReason = null;
    const callout = (state.trickCallout ??= {} as SimCallout);
    callout.text = null;
    callout.t = -10;
    callout.points = 0;
    state.actStats = { skyway: false, skywayTricks: 0, highTaken: 0, lowTaken: 0 };
    if (state.pendingMastery) state.pendingMastery.length = 0;
    else state.pendingMastery = [];
    state.collected = new Set();
    resetChallenges(state); // Flow V4
    resetStory(state);
}

function resetNotices(state: SimState) {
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
}

function resetVisuals(state: SimState) {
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
        for (const pickup of chunk.userData['pickups']) pickup.mesh.visible = true;
    }
    for (const pickup of pickupsOf(state)) pickup.mesh.visible = true;
    updateRider(state, 0);
}
