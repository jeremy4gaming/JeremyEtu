import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { terrainHeight, terrainSlope } from '../../Scripts/journey/Terrain.ts';
import type { Level } from '../../Scripts/journey/Terrain.ts';
import type { JourneyLevel } from '../../Scripts/journey/runtime/State.ts';
import type { TravelProfile } from '../../Scripts/journey/WorldSequence.ts';
import {
    ACT_LENGTH,
    SKYWAY_START,
    skywayHeight,
    landingRoute,
    nextTravelSpeed,
    launchVelocity,
    launchSpeed,
    airGravity,
    launchAheadSlope,
    ZEN_FLOW,
} from '../../Scripts/journey/WorldSequence.ts';

// Fichiers des cinq niveaux livrés, partagés par les tests journey-core-*.
export const levelDirectory = new URL('../../../MudBlazorWebAppJeremyEtu/App_Data/journey-levels/', import.meta.url);
export const levelFiles = [
    'aube-des-dunes.json',
    'les-falaises-roses.json',
    'jardins-du-ciel.json',
    'arches-de-lune.json',
    'aube-retrouvee.json',
];
export const readLevel = async (fileName: string): Promise<JourneyLevel> =>
    JSON.parse(await readFile(new URL(fileName, levelDirectory), 'utf8'));

// Grounded run with no input, following the runtime step() rules for the lower
// line (a rider who chose the terraces instead of the aqueduct).
// Default: the historical passive ride (ZEN_FLOW is the pre-Flow physics: 7.2
// floor, 0.22 friction), a terrain-design budget. `pumping` holds all the way
// (Flow V1's no-jump gesture) under `profile`.
export function lowerLineRun(
    level: Level,
    laps: number,
    onStep: ((x: number, y: number) => void) | null = null,
    { profile = ZEN_FLOW, pumping = false }: { profile?: Readonly<TravelProfile>; pumping?: boolean } = {}
) {
    const dt = 1 / 120,
        ground = (x: number) => terrainHeight(level, x);
    let x = 2,
        speed = 8;
    const floorTime = Array(laps).fill(0);
    while (x < laps * level.length) {
        const previousX = x;
        speed = nextTravelSpeed(speed, terrainSlope(level, x), true, dt, pumping, profile);
        x += speed * dt;
        if (speed <= profile.floor + 1e-9) floorTime[Math.floor(previousX / level.length)] += dt;
        onStep?.(x, ground(x) + 0.45);
    }
    return floorTime;
}

// ---------------------------------------------------------------------------
// GAME-028 / ISS-022 — rising ground resolves as a landing, never a pass-through.
// `flight` mirrors runtime/Simulation.js jump() and the airborne branch of step()
// with the same pure functions (launchVelocity, launchSpeed, nextTravelSpeed,
// landingRoute, skywayHeight); only the 3-line integrator is restated.
// `legacy` replays the pre-fix rules (no contact while rising, flat impulse) to
// prove the sweep is not vacuous.
export const FLIGHT_DT = 1 / 120;
const PENETRATION_EPSILON = 1e-9;

export interface FlightOptions {
    x: number;
    y?: number;
    speed: number;
    charge?: number;
    route?: string;
    vy?: number;
    legacy?: boolean;
}
export interface Landed {
    landing: 'skyway' | 'ground';
    airTime: number;
    correction: number;
    stepTravel: number;
    maxPenetration: number;
    vy: number;
    x: number;
    speed: number;
}
export interface Missed {
    landing: null;
    airTime: number;
    maxPenetration: number;
}

interface FlightEnv {
    level: JourneyLevel;
    route: string;
    legacy: boolean;
    ground: (x: number) => number;
    deck: (x: number) => number | null;
    surface: (x: number) => number;
    slopeAt: (x: number) => number;
}

interface StepSample {
    previousX: number;
    previousY: number;
    x: number;
    y: number;
    vy: number;
    skipSkywayRamp: boolean;
}

function flightEnv(level: JourneyLevel, route: string, legacy: boolean): FlightEnv {
    const ground = (x: number) => terrainHeight(level, x);
    const deck = (x: number) => skywayHeight(level, x, ground(x));
    const surface = (x: number) => (route === 'skyway' ? (deck(x) ?? ground(x)) : ground(x));
    const slopeAt = (x: number) => (surface(x + 0.25) - surface(x - 0.25)) * 2;
    return { level, route, legacy, ground, deck, surface, slopeAt };
}

// Impulse of a ground or deck jump (jump() in Simulation.js), with its entrance flag.
function jumpLaunch(env: FlightEnv, launchX: number, speed: number, charge: number) {
    const forkDistance = SKYWAY_START - (launchX % ACT_LENGTH);
    const skipSkywayRamp = env.route === 'ground' && forkDistance >= -4 && forkDistance <= 32;
    const slope = env.slopeAt(launchX);
    const vy = env.legacy
        ? 9 + charge * 5.8 + Math.max(0, -slope) * 1.4 + Math.min(2, speed * 0.07)
        : launchVelocity(speed, slope, charge, launchAheadSlope(env.slopeAt, launchX, launchSpeed(speed, charge)));
    return { vy, speed: launchSpeed(speed, charge), skipSkywayRamp };
}

// The legacy rules never land while still rising.
function stepLanding(env: FlightEnv, sample: StepSample) {
    if (env.legacy && sample.vy >= 0) return null;
    return landingRoute(env.level, sample.x, sample.previousY, sample.y, sample.vy, env.ground(sample.x), {
        previousX: sample.previousX,
        previousGroundHeight: env.ground(sample.previousX),
        skipSkywayRamp: sample.skipSkywayRamp,
    });
}

// The deck is one-way: once above it, a rider may not end a step below it.
function deckSinkage(env: FlightEnv, sample: StepSample): number {
    const upper = env.deck(sample.x),
        previousUpper = env.deck(sample.previousX);
    const sunk =
        env.route === 'skyway' &&
        upper !== null &&
        previousUpper !== null &&
        sample.previousY >= previousUpper + 0.45 &&
        sample.y < upper + 0.45;
    return sunk ? upper! + 0.45 - sample.y : 0;
}

function contactOf(env: FlightEnv, landing: string, x: number) {
    return (landing === 'skyway' ? env.deck(x)! : env.ground(x)) + 0.45;
}

export function flight(
    level: JourneyLevel,
    {
        x: launchX,
        y: launchY,
        speed: startSpeed,
        charge = 0,
        route = 'ground',
        vy: rollOffVy,
        legacy = false,
    }: FlightOptions
): Landed | Missed {
    const env = flightEnv(level, route, legacy);
    const launch =
        rollOffVy === undefined
            ? jumpLaunch(env, launchX, startSpeed, charge)
            : { vy: rollOffVy, speed: startSpeed, skipSkywayRamp: false };
    let x = launchX,
        y = launchY ?? env.surface(launchX) + 0.45,
        speed = launch.speed,
        vy = launch.vy;
    // A roll-off keeps the y of the last deck step (as step() does), so it may
    // start a few mm under the ground at the new x; the first contact absorbs it.
    const startOverlap = Math.max(0, env.ground(launchX) + 0.45 - y);
    let airTime = 0,
        maxPenetration = 0;
    for (let step = 0; step < 1200; step++) {
        const previousX = x;
        speed = nextTravelSpeed(speed, 0, false, FLIGHT_DT);
        x += speed * FLIGHT_DT;
        // Flow V1: the runtime's airborne gravity (20 u/s² up to 20 m/s; legacy = 20).
        const gravity = legacy ? 20 : airGravity(speed);
        vy -= gravity * FLIGHT_DT;
        y += vy * FLIGHT_DT;
        airTime += FLIGHT_DT;
        const sample: StepSample = {
            previousX,
            previousY: y - (vy + gravity * FLIGHT_DT) * FLIGHT_DT,
            x,
            y,
            vy,
            skipSkywayRamp: launch.skipSkywayRamp,
        };
        const landing = stepLanding(env, sample);
        if (landing) {
            const contact = contactOf(env, landing, x);
            const previousContact = contactOf(env, landing, previousX);
            // One step of relative travel: the most a swept contact can overlap.
            const stepTravel =
                Math.abs(vy) * FLIGHT_DT + Math.abs(contact - previousContact) + (step === 0 ? startOverlap : 0);
            return { landing, airTime, correction: contact - y, stepTravel, maxPenetration, vy, x, speed };
        }
        maxPenetration = Math.max(maxPenetration, env.ground(x) + 0.45 - y, deckSinkage(env, sample));
    }
    return { landing: null, airTime, maxPenetration };
}

// A visible snap is at most 0.4 u up to the old 28 u/s cap; above it (Flow V1)
// one step of relative travel grows with speed (0.33 u of travel per step at
// 40 u/s): 0.6 u, still under a sixth of the rider's height and one frame.
const visibleSnap = (speed: number | undefined) => ((speed ?? 0) > 28 ? 0.6 : 0.4);

export function assertHonestLanding(result: Landed | Missed, label: string): asserts result is Landed {
    assert.ok(result.landing, `${label}: must land`);
    assert.ok(
        result.maxPenetration <= PENETRATION_EPSILON,
        `${label}: airborne ${result.maxPenetration.toFixed(3)} u inside the surface`
    );
    assert.ok(
        result.correction >= -PENETRATION_EPSILON && result.correction <= result.stepTravel + 1e-9,
        `${label}: landing correction ${result.correction.toFixed(3)} exceeds one step (${result.stepTravel.toFixed(3)})`
    );
    assert.ok(
        result.correction <= visibleSnap(result.speed),
        `${label}: visible landing snap ${result.correction.toFixed(3)}`
    );
}
