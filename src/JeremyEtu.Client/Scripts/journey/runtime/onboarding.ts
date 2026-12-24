// Run onboarding: the first-run hints that name each mechanic.
// Split out of simulation.ts; Simulation re-exports the public names and calls the scan/teach hooks.
import type { TrickKind } from '../meta/catalog.ts';
import type { Save } from '../meta/save.ts';
import type { RunMode, TrackRoute } from '../run-mode.ts';
import { ACT_LENGTH, forkAt } from '../world-sequence.ts';
import { actFeatures, cadenceWindow, thermalTelegraph } from '../features.ts';
import { course } from './track.ts';
import { announce, noticeFree } from './feedback.ts';
import type { JourneyState } from './state.ts';

// Onboarding thresholds (act 0 only; see teachPump).
const PUMP_HINT_SLOPE = -0.12,
    CREST_HINT_SLOPE = 0.1;

// --- Onboarding ---
// The first time a mechanic shows up in a run, one short hint names the gesture:
// rails and thermals are telegraphed ahead of the feature (route-aware), the grab
// on a take-off from act ONBOARD_GRAB_ACT, the cadence and the wing hold follow
// the first latch / wing. Priority 1 (above pickups, under landing results) and
// only when the notice line is free, so a result, a milestone or a memory is
// never cut or displaced (the hint simply waits). At most one new verb per act;
// each hint at most once per run, never when the save already knows the trick
// (stats.trickKinds), in Zen only on the very first run, and none after
// ONBOARD_RUN_LIMIT finished runs. Words only (Zen/Voyage rule).
// Act 0 (verb-free until now) teaches the pump on its first descent,
// then the crest release on the next climb held (it follows, like the cadence).
export const ONBOARD = Object.freeze({ rail: 1, cadence: 2, grab: 4, thermal: 8, wing: 16, pump: 32, crest: 64 });
export const ONBOARD_ALL = 127;
export const ONBOARD_TEXT = Object.freeze({
    rail: 'RAIL · SAUTE, POSE-TOI DESSUS',
    cadence: 'SAUTE SUR LA DERNIÈRE NOTE · CADENCE',
    grab: 'TAPOTE EN L\u2019AIR · SAISIE',
    thermal: 'SOUFFLE · SAUTE, PUIS APPUIE DEDANS',
    wing: 'GARDE L\u2019APPUI · L\u2019AILE PLANE',
    pump: 'DESCENTE · MAINTIENS POUR PLONGER', // UI: same verbs as the touch button
    crest: 'RELÂCHE AU SOMMET · SAUT PARFAIT',
});
export const ONBOARD_RUN_LIMIT = 6;
export const ONBOARD_GRAB_ACT = 2;
const ONBOARD_INTRO = ONBOARD.rail | ONBOARD.grab | ONBOARD.thermal | ONBOARD.pump; // one new verb per act
const ONBOARD_TRICKS: readonly (readonly [TrickKind, number])[] = Object.freeze([
    ['grind', ONBOARD.rail],
    ['cadence', ONBOARD.cadence],
    ['grab', ONBOARD.grab],
]);
const ONBOARD_HOLD = 1300,
    ONBOARD_SHOW = 2600; // ms (a pickup cannot wipe it before it is read)
const RAIL_TELEGRAPH_TIME = 2,
    RAIL_TELEGRAPH_MIN = 20; // s / u ahead of a rail start
export const GRAB_HINT_VY = 9; // a real jump (≥ 0.9 s of air), not a drop
const CADENCE_HINT_LEAD = 0.8; // s left before the window to read it

// UI: first-run hints for the arcade verbs, in their own mask
// (state.onboardFlow) so ONBOARD_ALL and every caller of state.onboard stay as
// they were. Back flip: on a real take-off once a flip has been landed; Flow:
// when the gauge is half full; storm (Libre): just before the chase starts.
// Same rules as above: priority 1, only on a free notice line, once per run,
// silenced after ONBOARD_RUN_LIMIT runs (and in Zen after the first).
export const ONBOARD_FLOW = Object.freeze({ back: 1, flow: 2, storm: 4 });
export const ONBOARD_FLOW_ALL = 7;
export const ONBOARD_FLOW_TEXT = Object.freeze({
    back: 'APPUI APRÈS LE SOMMET · SALTO ARRIÈRE',
    flow: 'ENCHAÎNE LES FIGURES · JAUGE FLOW',
    storm: 'FIGURES ET VITESSE REPOUSSENT LA TEMPÊTE',
});
const FLOW_HINT_GAUGE = 0.45,
    STORM_HINT_LEAD = 6; // gauge share / s before the chase

export const onboardingFlowMask = (save: Save | null, mode: RunMode) =>
    onboardingMask(save, mode) === ONBOARD_ALL ? ONBOARD_FLOW_ALL : 0;

export function teachFlow(state: JourneyState, bit: number, text: string) {
    if (state.onboardFlow & bit || !noticeFree(state, 1)) return false;
    state.onboardFlow |= bit;
    announce(state, text, 1, false, ONBOARD_HOLD, ONBOARD_SHOW);
    return true;
}

export function onboardFlowScan(state: JourneyState) {
    if (state.onboardFlow === ONBOARD_FLOW_ALL || state.wipeout > 0) return;
    if (state.spinDir > 0) state.onboardFlow |= ONBOARD_FLOW.back; // found it alone: no hint
    if (scanFlowGauge(state)) return;
    const storm = state.storm;
    if (!storm.enabled) return;
    if (storm.warn > 0) state.onboardFlow |= ONBOARD_FLOW.storm;
    else if (state.runSeconds >= storm.params.grace - STORM_HINT_LEAD) {
        teachFlow(state, ONBOARD_FLOW.storm, ONBOARD_FLOW_TEXT.storm);
    }
}

// True only when the gauge hint was shown (the storm scan then waits for the next step).
function scanFlowGauge(state: JourneyState): boolean {
    const flow = state.flow;
    if (flow.active) {
        state.onboardFlow |= ONBOARD_FLOW.flow;
        return false;
    }
    if (!flow.enabled || !state.grounded) return false;
    return flow.gauge >= FLOW_HINT_GAUGE && teachFlow(state, ONBOARD_FLOW.flow, ONBOARD_FLOW_TEXT.flow);
}

/** What the player knows already, and is not told again. */
export function onboardingMask(save: Save | null, mode: RunMode) {
    if (!save) return 0;
    const { runs, trickKinds } = save.stats;
    if (runs >= ONBOARD_RUN_LIMIT || (mode === 'zen' && runs > 0)) return ONBOARD_ALL;
    let mask = 0;
    for (const [kind, bit] of ONBOARD_TRICKS) if (trickKinds.includes(kind)) mask |= bit;
    return mask;
}

export function teach(state: JourneyState, bit: number, text: string) {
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
export function onboardScan(state: JourneyState) {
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
        if (pending & ONBOARD.rail && telegraphRails(state, features.rails, a === act, fork, route, railReach)) return;
        if (pending & ONBOARD.thermal && telegraphThermals(state, features.thermals, thermalReach)) return;
    }
}

// True when a rail telegraph was shown. A lower rail under the deck waits until
// the fork is behind (the rider may still climb).
function telegraphRails(
    state: JourneyState,
    rails: ReturnType<typeof actFeatures>['rails'],
    currentAct: boolean,
    fork: ReturnType<typeof forkAt>,
    route: TrackRoute,
    railReach: number
): boolean {
    for (const rail of rails) {
        const ahead = rail.x0 - state.x;
        if (ahead <= 0 || ahead > railReach || rail.route !== route) continue;
        if (rail.route === 'ground' && currentAct && fork && state.x < fork.start + 4 && rail.x0 >= fork.start)
            continue;
        if (teach(state, ONBOARD.rail, ONBOARD_TEXT.rail)) return true;
    }
    return false;
}

function telegraphThermals(
    state: JourneyState,
    thermals: ReturnType<typeof actFeatures>['thermals'],
    thermalReach: number
): boolean {
    for (const thermal of thermals) {
        const ahead = thermal.x0 - state.x;
        if (ahead > 0 && ahead <= thermalReach && teach(state, ONBOARD.thermal, ONBOARD_TEXT.thermal)) return true;
    }
    return false;
}

// Act 0 only (grounded on sand): the first real descent names the dive,
// then the first climb taken while diving names the crest release.
export function teachPump(state: JourneyState, slope: number) {
    if (state.x >= ACT_LENGTH) {
        state.onboard |= ONBOARD.pump | ONBOARD.crest; // past act 0: never shown mid-run
        return;
    }
    if (!(state.onboard & ONBOARD.pump)) {
        if (slope < PUMP_HINT_SLOPE && !state.pressed) teach(state, ONBOARD.pump, ONBOARD_TEXT.pump);
    } else if (state.pumping && slope > CREST_HINT_SLOPE) {
        teach(state, ONBOARD.crest, ONBOARD_TEXT.crest);
    }
}

// On the first rail: while there is time left to read it before the window.
export function teachCadence(state: JourneyState) {
    const rail = state.rail;
    if (!rail) return;
    if (rail.x1 - state.x - cadenceWindow(state.speed) < CADENCE_HINT_LEAD * state.speed) return;
    teach(state, ONBOARD.cadence, ONBOARD_TEXT.cadence);
}
