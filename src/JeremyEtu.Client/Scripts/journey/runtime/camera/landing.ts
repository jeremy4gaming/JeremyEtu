import { GRAB_TAP } from '../../features.ts';
import {
    airGravity,
    gapAt,
    landingRoute,
    nextTravelSpeed,
    skywayHeight,
    skywayProfileHeight,
    travelProfile,
    RIDER_FOOT,
    STEP,
} from '../../world-sequence.ts';
import { course, terrainHeight } from '../track.ts';
import { GROUND_SAMPLES, LAND_NEAR, LAND_PROBE, LAND_STEPS } from './tuning.ts';
import type { AirSim, CourseSource, Landing } from './types.ts';
import type { JourneyState } from '../state.ts';
import { DIVE_GRAVITY } from '../simulation/constants.ts';

type Flight = { profile: ReturnType<typeof travelProfile>; capBonus: number; flowEnd: number; diving: boolean };

// Ground surface under x for a rider at height `riderY` (the deck when the
// rider is above it on a fork, else the dunes). Pure over the track queries.
function groundUnder(state: JourneyState, source: CourseSource, x: number, riderY: number) {
    const ground = terrainHeight(state, x);
    const deck = skywayHeight(source, x, ground);
    return deck !== null && riderY >= deck + RIDER_FOOT - 0.1 ? deck : ground;
}

const sim: AirSim = { x: 0, y: 0, vy: 0, speed: 0, hold: 0, t: 0, g: 0, prevX: 0, prevY: 0 };
const probe: AirSim = { x: 0, y: 0, vy: 0, speed: 0, hold: 0, t: 0, g: 0, prevX: 0, prevY: 0 };

function copySim(to: AirSim, from: AirSim) {
    to.x = from.x;
    to.y = from.y;
    to.vy = from.vy;
    to.speed = from.speed;
    to.hold = from.hold;
    to.t = from.t;
    to.g = from.g;
    to.prevX = from.prevX;
    to.prevY = from.prevY;
}

function resetSim(state: JourneyState) {
    sim.x = state.x;
    sim.y = state.y;
    sim.vy = state.vy;
    sim.speed = state.speed;
    sim.hold = state.holdTime;
    sim.t = 0;
    sim.g = 0;
    sim.prevX = state.x;
    sim.prevY = state.y;
}

// capBonus lasts flowEnd s (Flow's timeLeft: it ends on schedule in the air).
function airStep(s: AirSim, flight: Flight) {
    s.t += STEP;
    s.speed = nextTravelSpeed(
        s.speed,
        0,
        false,
        STEP,
        false,
        flight.profile,
        s.t <= flight.flowEnd ? flight.capBonus : 0
    );
    s.prevX = s.x;
    s.x += s.speed * STEP;
    s.hold += STEP;
    s.g = airGravity(s.speed) * (flight.diving && s.hold > GRAB_TAP ? DIVE_GRAVITY : 1);
    s.vy -= s.g * STEP;
    s.y += s.vy * STEP;
    // The runtime's own previous-y expression (simulation.ts airborne branch).
    s.prevY = s.y - (s.vy + s.g * STEP) * STEP;
}

// Exact runtime contact for the step just taken: null or the surface y.
function contactOf(state: JourneyState, source: CourseSource, s: AirSim): number | null {
    const ground = terrainHeight(state, s.x);
    if (gapAt(source, s.x)) return s.y <= ground + RIDER_FOOT ? ground : null;
    const route = landingRoute(source, s.x, s.prevY, s.y, s.vy, ground, {
        previousX: s.prevX,
        previousGroundHeight: terrainHeight(state, s.prevX),
        skipSkywayRamp: !!state.skipSkywayRamp,
    });
    if (route === 'skyway') return skywayHeight(source, s.x, ground);
    return route === 'ground' ? ground : null;
}

function flowEndOf(state: JourneyState, capBonus: number) {
    return state.flow.active && capBonus > 0 ? Math.max(0, state.flow.timeLeft) : Infinity;
}

function glidingLanding(state: JourneyState, source: NonNullable<CourseSource>, out: Landing) {
    out.x = state.x + Math.max(0, state.speed);
    out.ground = groundUnder(state, source, out.x, state.y);
    out.y = out.ground + RIDER_FOOT;
    out.t = Infinity;
    out.valid = true;
    return out;
}

// A window of probes is close to a surface when the rider is under the ground, under the deck, or changes chasm.
function nearSurface(source: CourseSource, ground: number, deck: number | null, aboveDeck: boolean) {
    return (
        sim.y <= ground + RIDER_FOOT + LAND_NEAR ||
        (aboveDeck && deck !== null && sim.y <= deck + RIDER_FOOT + LAND_NEAR) ||
        gapAt(source, probe.x) !== gapAt(source, sim.x)
    );
}

// Plays the LAND_PROBE steps of the window that starts at step `i` with the contact test of the runtime; true when
// the rider touches a surface.
function refineLanding(
    state: JourneyState,
    source: NonNullable<CourseSource>,
    flight: Flight,
    i: number,
    out: Landing
) {
    copySim(sim, probe);
    for (let k = 0; k < LAND_PROBE; k++) {
        airStep(sim, flight);
        const surface = contactOf(state, source, sim);
        if (surface === null) continue;
        out.x = sim.x;
        out.t = (i + k + 1) * STEP;
        out.ground = surface;
        out.y = surface + RIDER_FOOT;
        out.valid = true;
        return true;
    }
    return false;
}

function fallbackLanding(state: JourneyState, out: Landing) {
    out.x = sim.x;
    out.t = LAND_STEPS * STEP;
    out.ground = terrainHeight(state, sim.x);
    out.y = out.ground + RIDER_FOOT;
    out.valid = true;
    return out;
}

// Ballistic landing of the current air: a mirror of runtime/simulation.ts's
// airborne fixed step, reusing its pure rules instead of an
// approximation. Per 1/120 s step, like the runtime: travel speed via
// nextTravelSpeed (air drag, cap ease, floor), x += speed·dt, gravity =
// airGravity(speed) × DIVE_GRAVITY while a « plongée » is held past a grab tap
// (state.diving && pressed: the hold is assumed to continue), vy −= g·dt,
// y += vy·dt, then contact exactly as the runtime resolves it: over a chasm
// only its pit floor (the runtime's fall), else landingRoute() (the one-way
// deck incl. its rising entry ramp, skipSkywayRamp, far edges of deck gaps,
// ground rising into the rider). A Flow cap bonus ends on its own timer. Rails
// are not predicted (a latch is a landing the camera does not need to frame
// early). To stay cheap the track is only queried every LAND_PROBE steps; a
// probe near or past a surface re-runs those steps with the exact per-step
// contact test. ≤ 7 s of air (LAND_STEPS).
// Writes { valid, x, y (rider y at touchdown), ground (surface y), t (s) }.
export function predictLanding(state: JourneyState, out: Landing = { valid: false, x: 0, y: 0, t: 0, ground: 0 }) {
    const source = course(state);
    out.valid = false;
    if (!source) return out;
    if (state.wing) return glidingLanding(state, source, out);
    const capBonus = state.speedCapBonus;
    const flight: Flight = {
        profile: travelProfile(state.mode),
        capBonus,
        flowEnd: flowEndOf(state, capBonus),
        diving: !!state.diving && !!state.pressed,
    };
    resetSim(state);
    // Deck (as if unbroken) under the probe start: the deck only catches a rider above it.
    let deckBefore = skywayProfileHeight(source, sim.x, terrainHeight(state, sim.x));
    for (let i = 0; i < LAND_STEPS; i += LAND_PROBE) {
        copySim(probe, sim);
        const aboveDeck = deckBefore !== null && probe.y >= deckBefore + RIDER_FOOT - LAND_NEAR;
        for (let k = 0; k < LAND_PROBE; k++) airStep(sim, flight);
        const ground = terrainHeight(state, sim.x);
        const deck = skywayProfileHeight(source, sim.x, ground);
        deckBefore = deck;
        if (nearSurface(source, ground, deck, aboveDeck) && refineLanding(state, source, flight, i, out)) return out;
    }
    return fallbackLanding(state, out);
}

// Lowest ground surface between the rider and `toX` (chasm pits skipped: the
// void is not a landing zone), sampled GROUND_SAMPLES + 1 times. Pure.
export function lowestGround(state: JourneyState, toX: number) {
    const source = course(state);
    let lowest = Infinity;
    const span = Math.max(0, toX - state.x);
    for (let i = 0; i <= GROUND_SAMPLES; i++) {
        const x = state.x + (span * i) / GROUND_SAMPLES;
        if (i > 0 && gapAt(source, x)) continue;
        const ground = groundUnder(state, source, x, state.y);
        if (ground < lowest) lowest = ground;
    }
    return lowest;
}
