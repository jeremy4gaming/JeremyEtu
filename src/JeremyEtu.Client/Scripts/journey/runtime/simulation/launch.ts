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
} from '../../world-sequence.ts';
import { course, pathHeight, terrainSlope } from '../track.ts';
import { musicAccent, playSfx } from '../audio.ts';
import {
    GRAB_HINT_VY,
    ONBOARD,
    ONBOARD_FLOW,
    ONBOARD_FLOW_TEXT,
    ONBOARD_GRAB_ACT,
    ONBOARD_TEXT,
    teach,
    teachFlow,
} from '../onboarding.ts';
import type { TrackRoute } from '../../run-mode.ts';
import type { JourneyState } from '../state.ts';
import { clearAirTricks, liveCap } from './common.ts';
import { creditStyle } from './scoring.ts';
import { hopOffRail } from './rail.ts';

function launchSlope(state: JourneyState, x: number, route: TrackRoute) {
    if (route === 'skyway') return (pathHeight(state, x + 0.25, route) - pathHeight(state, x - 0.25, route)) * 2;
    // A chasm's void is no ground to climb (its far wall would read as
    // a cliff ahead and launch a rocket); the look-ahead sees it as level.
    return gapAt(course(state), x) ? 0 : terrainSlope(state, x);
}

// --- Launch helpers (pure reads of the route profile) ---
// Steepest climb over the last FACE_LOOKBACK s: the up-face carried by a release.
function faceSlope(
    state: JourneyState,
    x: number,
    speed: number,
    route: TrackRoute,
    slope = launchSlope(state, x, route)
) {
    const back = speed * FACE_LOOKBACK;
    return Math.max(0, slope, launchSlope(state, x - back * 0.5, route), launchSlope(state, x - back, route));
}

// True while a release now would be « parfait »: a crest within CREST_EARLY s
// ahead or CREST_LATE s behind on the rider's route. Exported for bots, tests
// and later feedback (a « now » cue); allocation-free.
export function crestWindow(state: JourneyState, x = state.x, speed = state.speed, route = state.route) {
    return isCrestRelease(
        launchSlope(state, x - speed * CREST_LATE, route),
        launchSlope(state, x + speed * CREST_EARLY, route)
    );
}

// A jump deliberately made before the fork selects the lower line; a
// later airborne crossing still lands on the visible upper platform.
// The act's own fork (forks move per act).
function setSkywayRamp(state: JourneyState, launchRoute: TrackRoute) {
    const fork = forkAt(course(state), state.x);
    const forkDistance = fork ? fork.start - state.x : Infinity;
    state.skipSkywayRamp = launchRoute === 'ground' && forkDistance >= -4 && forkDistance <= 32;
}

function recordLaunch(state: JourneyState, face: number, charge: number, perfect: boolean, route: TrackRoute) {
    const { x, speed, vy, runSeconds: t } = state;
    Object.assign(state.lastLaunch, { t, x, speed, vy, face, charge, perfect, route });
}

// Grab / back-flip hints once the take-off is real (the grab hint needs its act).
function launchHints(state: JourneyState) {
    if (
        !(state.onboard & ONBOARD.grab) &&
        state.vy >= GRAB_HINT_VY &&
        Math.floor(state.x / ACT_LENGTH) >= ONBOARD_GRAB_ACT
    )
        teach(state, ONBOARD.grab, ONBOARD_TEXT.grab);
    // UI: once a flip has been landed, a real take-off names the back flip.
    if (state.vy >= GRAB_HINT_VY && state.achievement.flips > 0)
        teachFlow(state, ONBOARD_FLOW.back, ONBOARD_FLOW_TEXT.back);
}

export function jump(state: JourneyState) {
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
    // Carry the up-face just ridden; a release in the crest window is perfect.
    const face = faceSlope(state, x, speed, launchRoute, slope);
    const perfect = crestWindow(state, x, speed, launchRoute);
    state.vy = launchVelocity(speed, slope, charge, aheadSlope, face, perfect);
    state.speed = launchSpeed(speed, charge, cap);
    if (perfect) state.speed = Math.max(state.speed, Math.min(cap, state.speed + PERFECT_SPEED));
    recordLaunch(state, face, charge, perfect, launchRoute);
    // The pump rhythm feeds the chain, the gauge and the storm.
    if (perfect) {
        state.runStats.perfects++;
        creditStyle(state, 'perfect');
    }
    state.charge = 0;
    state.airRotation = 0;
    state.rotation = 0;
    state.rollOff = false;
    clearAirTricks(state);
    musicAccent(state);
    playSfx(state, 'jump', { charge, perfect }); // Audio: perfect adds the crest chime
    launchHints(state);
}
