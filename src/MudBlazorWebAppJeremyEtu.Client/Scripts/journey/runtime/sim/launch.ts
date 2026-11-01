import {
    ACT_LENGTH,
    CREST_EARLY,
    CREST_LATE,
    FACE_LOOKBACK,
    PERFECT_SPEED,
    forkAt,
    gapAt,
    isCrestRelease,
    launchAheadSlope,
    launchSpeed,
    launchVelocity,
} from '../../WorldSequence.ts';
import { course, pathHeight, terrainSlope } from '../Track.ts';
import { musicAccent, playSfx } from '../Audio.ts';
import {
    GRAB_HINT_VY,
    ONBOARD,
    ONBOARD_FLOW,
    ONBOARD_FLOW_TEXT,
    ONBOARD_GRAB_ACT,
    ONBOARD_TEXT,
    teach,
    teachFlow,
} from '../Onboarding.ts';
import type { JourneyState, TrackRoute } from '../State.ts';
import { clearAirTricks, liveCap, runStatsOf } from './common.ts';
import { creditStyle } from './scoring.ts';
import { hopOffRail } from './rail.ts';
import type { SimState } from './types.ts';

function launchSlope(state: SimState, x: number, route: TrackRoute) {
    if (route === 'skyway') return (pathHeight(state, x + 0.25, route) - pathHeight(state, x - 0.25, route)) * 2;
    // Flow V2: a chasm's void is no ground to climb (its far wall would read as
    // a cliff ahead and launch a rocket); the look-ahead sees it as level.
    return gapAt(course(state), x) ? 0 : terrainSlope(state, x);
}

// --- Flow V1 launch helpers (pure reads of the route profile) ---
// Steepest climb over the last FACE_LOOKBACK s: the up-face carried by a release.
function faceSlope(state: SimState, x: number, speed: number, route: TrackRoute, slope = launchSlope(state, x, route)) {
    const back = speed * FACE_LOOKBACK;
    return Math.max(0, slope, launchSlope(state, x - back * 0.5, route), launchSlope(state, x - back, route));
}

// True while a release now would be « parfait »: a crest within CREST_EARLY s
// ahead or CREST_LATE s behind on the rider's route. Exported for bots, tests
// and later feedback (a « now » cue); allocation-free.
export function crestWindow(
    base: JourneyState,
    x: number = base.x,
    speed: number = base.speed,
    route: TrackRoute = base.route
) {
    const state = base as SimState;
    return isCrestRelease(
        launchSlope(state, x - speed * CREST_LATE, route),
        launchSlope(state, x + speed * CREST_EARLY, route)
    );
}

// A jump deliberately made before the fork selects the lower line; a
// later airborne crossing still lands on the visible upper platform.
// Flow V2: the act's own fork (forks move per act).
function setSkywayRamp(state: SimState, launchRoute: TrackRoute) {
    const fork = forkAt(course(state), state.x);
    const forkDistance = fork ? fork.start - state.x : Infinity;
    state.skipSkywayRamp = launchRoute === 'ground' && forkDistance >= -4 && forkDistance <= 32;
}

function recordLaunch(state: SimState, face: number, charge: number, perfect: boolean, route: TrackRoute) {
    const launch = state.lastLaunch;
    if (!launch) return;
    launch.t = state.runSeconds ?? 0;
    launch.x = state.x;
    launch.speed = state.speed;
    launch.vy = state.vy;
    launch.face = face;
    launch.charge = charge;
    launch.perfect = perfect;
    launch.route = route;
}

// Grab / back-flip hints once the take-off is real (the grab hint needs its act).
function launchHints(state: SimState) {
    if (
        !(state.onboard & ONBOARD.grab) &&
        state.vy >= GRAB_HINT_VY &&
        Math.floor(state.x / ACT_LENGTH) >= ONBOARD_GRAB_ACT
    )
        teach(state, ONBOARD.grab, ONBOARD_TEXT.grab);
    // Flow V4 UI: once a flip has been landed, a real take-off names the back flip.
    if (state.vy >= GRAB_HINT_VY && state.achievement?.flips > 0)
        teachFlow(state, ONBOARD_FLOW.back, ONBOARD_FLOW_TEXT.back);
}

export function jump(base: JourneyState) {
    const state = base as SimState;
    if ((!state.grounded && state.coyote <= 0) || state.wipeout > 0) return;
    if (state.rail) {
        hopOffRail(state);
        return;
    }
    state.grounded = false;
    const launchRoute = state.route;
    setSkywayRamp(state, launchRoute);
    state.coyote = 0;
    state.airTime = 0;
    state.pumping = false;
    state.diving = false;
    const charge = state.charge,
        x = state.x,
        speed = state.speed;
    const cap = liveCap(state);
    const slope = launchSlope(state, x, launchRoute);
    // Look a few steps ahead so the foot of a terrace cannot outrun the jump
    // (two samples above 20 m/s; one closure per jump, never per step).
    const aheadSlope = launchAheadSlope(
        (at) => launchSlope(state, at, launchRoute),
        x,
        launchSpeed(speed, charge, cap)
    );
    // Flow V1: carry the up-face just ridden; a release in the crest window is perfect.
    const face = faceSlope(state, x, speed, launchRoute, slope);
    const perfect = crestWindow(state, x, speed, launchRoute);
    state.vy = launchVelocity(speed, slope, charge, aheadSlope, face, perfect);
    state.speed = launchSpeed(speed, charge, cap);
    if (perfect) state.speed = Math.max(state.speed, Math.min(cap, state.speed + PERFECT_SPEED));
    recordLaunch(state, face, charge, perfect, launchRoute);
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
    launchHints(state);
}
