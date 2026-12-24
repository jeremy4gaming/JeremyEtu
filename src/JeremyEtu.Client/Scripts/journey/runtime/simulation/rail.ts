import { ACT_LENGTH } from '../../world-sequence.ts';
import {
    actFeatures,
    inCadenceWindow,
    jointIndex,
    jointNote,
    railExitVelocity,
    railHopVelocity,
    railLatch,
    railY,
    RIDER_FOOT,
} from '../../features.ts';
import type { Rail } from '../../features.ts';
import {
    classifyLanding,
    comboActive,
    comboMultiplier,
    comboTrick,
    loseCombo,
    pauseGrace,
    railAccrue,
    resumeGrace,
    supportCombo,
    trickName,
    type LandingKind,
} from '../../combo.ts';
import { announce, cadenceFeedback, grindFeedback } from '../feedback.ts';
import { musicAccent, playSfx } from '../audio.ts';
import { ONBOARD, teachCadence } from '../onboarding.ts';
import { course } from '../track.ts';
import type { JourneyState } from '../state.ts';
import { TAU } from './constants.ts';
import { alignmentOf, clearAirTricks, isZen, liveCap, noticePoints } from './common.ts';
import { emit } from './events.ts';
import { completeMastery } from './mastery.ts';
import { carriedDive } from './press.ts';
import { closeWing } from './wing.ts';
import { announceComboLost, creditTrick, flowScale, scoreAirTricks, setCallout } from './scoring.ts';

// --- Rails ---
export function latchRail(state: JourneyState, previousX: number, previousY: number) {
    const act = Math.floor(state.x / ACT_LENGTH);
    const rails = actFeatures(course(state), act).rails;
    if (!rails.length) return false;
    const alignment = alignmentOf(state.rotation);
    for (const rail of rails) {
        if (railLatch(rail, previousX, previousY, state.x, state.y, state.vy, alignment)) {
            enterRail(state, rail, alignment);
            return true;
        }
    }
    return false;
}

function enterRail(state: JourneyState, rail: Rail, alignment: number) {
    const zen = isZen(state);
    const turns = Math.floor((state.airRotation + 0.5) / TAU);
    const grabs = state.grabs,
        grabLeft = state.grabPose;
    const winged = state.wing;
    const kind = winged ? 'ordinary' : classifyLanding(turns, alignment, grabs, grabLeft);
    // Rolled off a rail (or deck) end onto this one with no trick in the air:
    // support only, like landing again on a known rail (passive riding never pays).
    const passive = state.rollOff && kind !== 'clean';
    state.rollOff = false;
    const glide = winged ? closeWing(state) : null;
    attachRail(state, rail, passive);
    // A late grab loses the old chain first; the grind then opens a fresh one.
    const lost = kind === 'difficult' && !zen ? loseCombo(state.combo) : null;
    const summary = kind === 'clean' ? cleanRailArrival(state, turns, grabs) : null;
    let grind = null;
    if (passive) supportPassiveRail(state, zen);
    else grind = grindTrick(state, rail, zen, summary !== null);
    announceRailEntry(state, kind, summary, grind, lost);
    grindFeedback(state, 'start');
    playSfx(state, 'grindStart', { railId: rail.id });
    if (lost?.links) announceComboLost(state, lost, 'lateGrab');
    state.rotation = 0;
    state.airRotation = 0;
    clearAirTricks(state);
    if (glide) emit(state, { type: 'glide:end', ...glide });
    state.onboard |= ONBOARD.rail;
    if (!(state.onboard & ONBOARD.cadence)) teachCadence(state);
}

function attachRail(state: JourneyState, rail: Rail, passive: boolean) {
    state.y = railY(rail, state.x) + RIDER_FOOT;
    state.vy = 0;
    state.grounded = true;
    state.rail = rail;
    state.railJoint = jointIndex(rail, state.x);
    state.railStartX = state.x;
    state.route = rail.route;
    state.lastLandingRoute = state.route;
    if (rail.route === 'skyway') state.actStats.skyway = true;
    state.charge = 0;
    emit(state, { type: 'grind:start', railId: rail.id, fromAir: !passive });
}

function cleanRailArrival(state: JourneyState, turns: number, grabs: number) {
    const summary = scoreAirTricks(state, turns, grabs, false);
    state.achievement.flips += turns;
    state.speed = Math.max(state.speed, Math.min(liveCap(state), state.speed + 2));
    if (turns > 0) completeMastery(state, 1);
    return summary;
}

function supportPassiveRail(state: JourneyState, zen: boolean) {
    if (!zen && comboActive(state.combo)) {
        supportCombo(state.combo, 1);
        pauseGrace(state.combo);
    }
}

function grindTrick(state: JourneyState, rail: Rail, zen: boolean, hasSummary: boolean) {
    const grind = zen ? null : comboTrick(state.combo, 'grind', { railId: rail.id, scale: flowScale(state) });
    if (zen || grind?.trick) {
        creditTrick(state, 'grind', 0, trickName('grind'), grind);
        if (!hasSummary) setCallout(state, 'CHANT DE PIERRE', grind?.points ?? 0);
    }
    return grind;
}

function announceRailEntry(
    state: JourneyState,
    kind: LandingKind,
    summary: ReturnType<typeof scoreAirTricks> | null,
    grind: ReturnType<typeof comboTrick>,
    lost: ReturnType<typeof loseCombo> | null
) {
    if (summary) {
        const zen = isZen(state);
        const points = summary.points + (grind?.trick ? grind.points : 0);
        announce(
            state,
            `${summary.label} · CHANT DE PIERRE${zen ? '' : noticePoints(state.mode, points, comboMultiplier(state.combo))}`,
            2
        );
    } else if (kind === 'difficult') {
        announce(state, lost?.links ? 'SAISIE TROP TARD · COMBO PERDU' : 'SAISIE TROP TARD', 2);
    }
}

export function rideRail(state: JourneyState, delta: number) {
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
        emit(state, { type: 'grind:joint', railId: rail.id, index: state.railJoint });
        playSfx(state, 'grindJoint', { index: state.railJoint, noteIndex: jointNote(rail, state.railJoint) });
        grindFeedback(state, 'joint');
    }
    if (!isZen(state)) railAccrue(state.combo, delta);
    if (!(state.onboard & ONBOARD.cadence)) teachCadence(state);
}

// Late hop past the end: just the automatic exit (no coyote hop from a rail).
function leaveRailAtEnd(state: JourneyState) {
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
    const length = Math.max(0, rail.x1 - state.railStartX);
    emit(state, { type: 'grind:end', railId: rail.id, length, cadence: false, exit: 'end' });
}

export function hopOffRail(state: JourneyState) {
    const rail = state.rail,
        charge = state.charge,
        zen = isZen(state);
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
    if (cadence) scoreCadence(state, rail, zen);
    else if (!zen) resumeGrace(state.combo);
    const length = Math.max(0, state.x - state.railStartX);
    emit(state, { type: 'grind:end', railId: rail.id, length, cadence, exit: 'hop' });
    musicAccent(state);
    playSfx(state, 'jump', { charge });
}

function scoreCadence(state: JourneyState, rail: Rail, zen: boolean) {
    state.onboard |= ONBOARD.cadence;
    const result = zen ? null : comboTrick(state.combo, 'cadence', { railId: rail.id, scale: flowScale(state) });
    if (zen || result?.trick) announceCadence(state, zen, result);
    cadenceFeedback(state);
    playSfx(state, 'cadence', { railId: rail.id });
}

function announceCadence(state: JourneyState, zen: boolean, result: ReturnType<typeof comboTrick>) {
    creditTrick(state, 'cadence', 0, trickName('cadence'), result);
    setCallout(state, 'CADENCE', result?.points ?? 0);
    announce(
        state,
        zen ? 'CADENCE' : `CADENCE${noticePoints(state.mode, result?.points ?? 0, result?.multiplier ?? 0)}`,
        2
    );
}
