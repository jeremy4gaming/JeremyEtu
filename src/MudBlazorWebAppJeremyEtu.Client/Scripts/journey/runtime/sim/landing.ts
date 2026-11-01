import { landingRoute, landingSpeed, skywayHeight, speedCap, gapAt } from '../../WorldSequence.ts';
import { classifyLanding, loseCombo, supportCombo, LATE_GRAB_TOLERANCE, SKYWAY_LINKS } from '../../Combo.ts';
import { flowBreak, flowGain, FLOW_GAIN } from '../../FlowMode.ts';
import { pushStorm, surgeStorm } from '../../Storm.ts';
import { RIDER_FOOT } from '../../Features.ts';
import { course, pathSlope, terrainHeight } from '../Track.ts';
import { announce, landingFeedback } from '../Feedback.ts';
import { playSfx } from '../Audio.ts';
import { farWallHit, fallIntoChasm } from '../Hazards.ts';
import type { TrackRoute } from '../State.ts';
import { TAU } from './constants.ts';
import { alignmentOf, clearAirTricks, quietNumbers, noticePoints } from './common.ts';
import { emit } from './events.ts';
import { completeMastery } from './mastery.ts';
import { closeWing } from './wing.ts';
import { latchRail } from './rail.ts';
import { pastForkEntrance } from './route.ts';
import { startWipeout } from './wipeout.ts';
import { announceComboLost, creditStyle, scoreAirTricks, stormPush, stormSurge } from './scoring.ts';
import type { SimState, StepFrame } from './types.ts';

const BOOST_STYLE = 0.5; // u/s of landing boost that counts as a style link

interface Touchdown {
    ground: number;
    landing: TrackRoute;
    enteredSkyway: boolean;
    turns: number;
    grabs: number;
    grabLeft: number;
}

// Airborne contact: chasm falls, rail latches, touchdowns on the ground or the
// deck, and leaving the deck. Returns the route entry to report (or null).
export function airContact(state: SimState, frame: StepFrame, prevY: number): string | null {
    const previousX = frame.previousX;
    const lower = terrainHeight(state, state.x) + 0.45;
    const chasm = gapAt(course(state), state.x);
    // Flow V2: over a chasm there is no ground to land on; touching the pit,
    // or reaching the far lip from under it, is a fall.
    const fall = chasm ? (state.y <= lower ? chasm : null) : farWallHit(state, previousX);
    // Flow V3: remember the chasm flown over and the clearance at its far lip.
    if (chasm && !fall) state.gapOver = chasm;
    trackGapMargin(state, previousX);
    // Rails are checked before the ground and the deck (they sit above both).
    const latched = chasm || fall ? false : latchRail(state, previousX, prevY);
    if (fall) {
        fallIntoChasm(state, fall);
        return null;
    }
    const landing =
        latched || chasm
            ? null
            : landingRoute(course(state), state.x, prevY, state.y, state.vy, lower - 0.45, {
                  previousX,
                  previousGroundHeight: terrainHeight(state, previousX),
                  skipSkywayRamp: state.skipSkywayRamp,
              });
    if (landing) return touchdown(state, landing, lower, frame);
    if (!latched && !chasm) leaveDeck(state);
    return null;
}

function trackGapMargin(state: SimState, previousX: number) {
    if (state.gapOver && previousX < state.gapOver.x1 && state.x >= state.gapOver.x1) {
        state.gapMargin = state.y - RIDER_FOOT - state.gapOver.lipY1;
    }
}

// Flying off the deck's end with no deck under the rider: back to the ground route.
function leaveDeck(state: SimState) {
    if (state.route === 'skyway' && skywayHeight(course(state), state.x, terrainHeight(state, state.x)) === null) {
        state.route = 'ground';
    }
}

function touchdown(state: SimState, landing: TrackRoute, lower: number, frame: StepFrame): string | null {
    const ground = landing === 'skyway' ? (skywayHeight(course(state), state.x, lower - 0.45) ?? 0) + 0.45 : lower;
    const enteredSkyway = landing === 'skyway' && state.route !== 'skyway';
    const fallVy = state.vy;
    state.y = ground;
    state.vy = 0;
    state.grounded = true;
    state.route = landing;
    state.lastLandingRoute = landing;
    const turns = Math.floor((state.airRotation + 0.5) / TAU);
    const alignment = alignmentOf(state.rotation);
    const grabs = state.grabs,
        grabLeft = state.grabPose;
    // Any landing with the wing open is a soft, ordinary landing.
    const glide = state.wing ? closeWing(state) : null;
    const kind = glide ? 'ordinary' : classifyLanding(turns, alignment, grabs, grabLeft);
    emit(state, 'landing', {
        kind,
        route: landing,
        turns,
        tricks: kind === 'clean' ? (turns > 0 ? 1 : 0) + grabs : 0,
        airTime: state.airTime,
        enteredSkyway,
    });
    settleTouchdown(state, kind, { ground, landing, enteredSkyway, turns, grabs, grabLeft }, frame);
    applyLandingBoost(state, kind, fallVy, frame);
    // Flow V3: touching down past a chasm flown over clears it.
    if (state.gapOver && state.x >= state.gapOver.x1 && kind !== 'wipeout') state.gapCleared = state.gapOver;
    state.gapOver = null;
    if (glide) emit(state, 'glide:end', glide);
    state.rotation = 0;
    state.airRotation = 0;
    state.charge = 0;
    state.rollOff = false;
    clearAirTricks(state);
    // Keep the lower-line decision until past the ramp entrance; an
    // early short jump can land while the entrance is still underfoot.
    if (pastForkEntrance(state)) state.skipSkywayRamp = false;
    return enteredSkyway ? 'landing' : null;
}

function settleTouchdown(state: SimState, kind: string, touch: Touchdown, frame: StepFrame) {
    if (kind === 'clean') cleanTouchdown(state, touch, frame);
    else if (kind === 'wipeout') startWipeout(state, touch.ground);
    else if (kind === 'difficult') difficultTouchdown(state, touch, frame);
    else ordinaryTouchdown(state, touch);
}

function cleanTouchdown(state: SimState, touch: Touchdown, frame: StepFrame) {
    const { ground, landing, enteredSkyway, turns, grabs } = touch;
    landingFeedback(state, 'clean', ground);
    state.achievement.flips += turns;
    // Flips and grabs join the live chain (or start one); a clean
    // landing onto the skyway carries its uncapped skyway link.
    const summary = scoreAirTricks(state, turns, grabs, enteredSkyway);
    // Flow V3: any clean landing feeds the gauge and nudges the storm back.
    if (state.flow) flowGain(state.flow, FLOW_GAIN.clean);
    if (state.storm) pushStorm(state.storm, stormPush(state).clean, state.x, state.runSeconds);
    state.speed = Math.max(state.speed, Math.min(speedCap(frame.profile, frame.capBonus), state.speed + 2));
    let masteryBonus = 0;
    if (turns > 0) masteryBonus += completeMastery(state, 1, 250);
    if (landing === 'skyway') masteryBonus += completeMastery(state, 2, 400);
    const challenge = !masteryBonus ? '' : quietNumbers(state.mode) ? ' · DÉFI' : ` · DÉFI +${masteryBonus}`;
    announce(
        state,
        frame.zen
            ? summary.label
            : `${summary.label}${noticePoints(state.mode, summary.points, summary.multiplier)}${challenge}`,
        2
    );
    playSfx(state, 'landClean', { turns });
    if (enteredSkyway) playSfx(state, 'skyway');
}

function difficultTouchdown(state: SimState, touch: Touchdown, frame: StepFrame) {
    const { ground, grabLeft } = touch;
    landingFeedback(state, 'difficult', ground);
    const late = grabLeft > LATE_GRAB_TOLERANCE;
    const lost = frame.zen ? null : loseCombo(state.combo);
    if (!frame.zen) state.speed = Math.max(frame.profile.floor, state.speed - 3);
    const label = late ? 'SAISIE TROP TARD' : 'RÉCEPTION DIFFICILE';
    announce(state, lost?.links ? `${label} · COMBO PERDU` : label, 2);
    // Flow V3: a hard landing drains the gauge (or Flow time) and lets the storm surge.
    if (state.flow) flowBreak(state.flow, 'difficult');
    if (state.storm) surgeStorm(state.storm, stormSurge(state).difficult, state.x);
    playSfx(state, 'landDifficult');
    if (lost?.links) announceComboLost(state, lost, late ? 'lateGrab' : 'difficult');
}

function ordinaryTouchdown(state: SimState, touch: Touchdown) {
    landingFeedback(state, 'ordinary', touch.ground);
    // Support only: extends a live chain, never opens one.
    if (touch.enteredSkyway) supportCombo(state.combo, SKYWAY_LINKS);
    playSfx(state, 'landOrdinary');
    if (touch.enteredSkyway) playSfx(state, 'skyway');
}

// Flow V1: a clean or ordinary touchdown converts the fall along the slope
// under the board (down-face = speed, up-face = loss; Zen never loses).
function applyLandingBoost(state: SimState, kind: string, fallVy: number, frame: StepFrame) {
    state.lastLandingBoost = 0;
    if (kind !== 'clean' && kind !== 'ordinary') return;
    const before = state.speed;
    state.speed = landingSpeed(before, fallVy, pathSlope(state, state.x), frame.profile, frame.capBonus);
    state.lastLandingBoost = state.speed - before;
    // Flow V3: riding the landing down the face is a style link.
    if (state.lastLandingBoost >= BOOST_STYLE) creditStyle(state, 'boost');
    if (state.lastLandingBoost >= BOOST_STYLE) playSfx(state, 'boost', { amount: state.lastLandingBoost }); // Flow V4 audio
}
