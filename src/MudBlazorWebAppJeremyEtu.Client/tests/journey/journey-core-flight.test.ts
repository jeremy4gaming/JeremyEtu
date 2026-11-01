import assert from 'node:assert/strict';
import { test } from 'node:test';
import { terrainHeight, terrainSlope } from '../../Scripts/journey/Terrain.ts';
import type { JourneyLevel } from '../../Scripts/journey/runtime/State.ts';
import {
    ACT_LENGTH,
    SKYWAY_START,
    SKYWAY_END,
    SPEED_CAP,
    airGravity,
    nextTravelSpeed,
    skywayHeight,
} from '../../Scripts/journey/WorldSequence.ts';
import { assertHonestLanding, FLIGHT_DT, flight, levelFiles, readLevel } from './journey-core-helpers.ts';

void test('ISS-022 repro: a tap at the foot of the arches 108→122 terrace lands on the rising step without sinking', async () => {
    const level = await readLevel('arches-de-lune.json');
    let legacyWorst = 0,
        risingContacts = 0;
    for (const speed of [7.2, 9, 11, 13, 16]) {
        for (let launchX = 339; launchX <= 343; launchX += 0.25) {
            // A 60 ms tap charges to ≈ .11.
            const result = flight(level, { x: launchX, speed, charge: 0.11 });
            assertHonestLanding(result, `x=${launchX} at ${speed} u/s`);
            assert.equal(result.landing, 'ground', 'the lower route stays on the terraces under the aqueduct');
            assert.ok(
                result.airTime >= 0.25,
                `x=${launchX} at ${speed} u/s: the tap still reads as a hop (${result.airTime.toFixed(2)} s)`
            );
            if (result.vy > 0) risingContacts++;
            legacyWorst = Math.max(
                legacyWorst,
                flight(level, { x: launchX, speed, charge: 0.11, legacy: true }).maxPenetration
            );
        }
    }
    assert.ok(risingContacts > 0, 'the repro must exercise contact while still rising');
    assert.ok(legacyWorst > 0.5, `pre-fix rules sank ${legacyWorst.toFixed(2)} u into the step (QA measured 0.6–1.1)`);
});
interface SweepStats {
    flights: number;
    risingContacts: number;
    shortFlights: number;
    skywayLandings: number;
    worstSnap: number;
    legacyWorst: number;
}

function sweepGroundLaunch(
    level: JourneyLevel,
    stats: SweepStats,
    { launchX, speed, charge }: { launchX: number; speed: number; charge: number }
) {
    const result = flight(level, { x: launchX, speed, charge });
    const label = `${level.id} ground x=${launchX} v=${speed} c=${charge}`;
    assertHonestLanding(result, label);
    // A press always produces a readable hop: never swallowed by a slope.
    assert.ok(result.airTime >= 0.1, `${label}: jump eaten after ${result.airTime.toFixed(3)} s`);
    stats.flights++;
    if (result.airTime < 0.25) stats.shortFlights++;
    if (result.vy > 0) stats.risingContacts++;
    if (result.landing === 'skyway') stats.skywayLandings++;
    if (speed <= 28) stats.worstSnap = Math.max(stats.worstSnap, result.correction);
    if (charge === 0 && speed === 13)
        stats.legacyWorst = Math.max(
            stats.legacyWorst,
            flight(level, { x: launchX, speed, legacy: true }).maxPenetration
        );
}

function sweepDeckLaunch(
    level: JourneyLevel,
    stats: SweepStats,
    { act, local, speed, charge }: { act: number; local: number; speed: number; charge: number }
) {
    const result = flight(level, { x: act * ACT_LENGTH + local, speed, charge, route: 'skyway' });
    assertHonestLanding(result, `${level.id} deck act ${act} local ${local} v=${speed} c=${charge}`);
    assert.ok(result.airTime >= 0.2);
    if (speed <= 28) stats.worstSnap = Math.max(stats.worstSnap, result.correction);
}

void test('airborne sweep: no rider sinks into rising ground or a deck and no landing snaps, in every biome', async () => {
    for (const fileName of levelFiles) {
        const level = await readLevel(fileName);
        const stats: SweepStats = {
            flights: 0,
            risingContacts: 0,
            shortFlights: 0,
            skywayLandings: 0,
            worstSnap: 0,
            legacyWorst: 0,
        };
        // Ground launches over four acts (acts and laps drift apart, so every
        // terrace meets every part of the fork, ramp and deck).
        for (let launchX = 0.5; launchX < ACT_LENGTH * 4; launchX += 2.7) {
            for (const speed of [7.2, 13, 20, 28, 40]) {
                for (const charge of [0, 0.5, 1]) sweepGroundLaunch(level, stats, { launchX, speed, charge });
            }
        }
        // Launches from the upper deck (route 'skyway'), including its undulation and exit ramp.
        for (let act = 0; act < 3; act++) {
            for (let local = SKYWAY_START + 2; local < SKYWAY_END - 1; local += 4.5) {
                for (const speed of [7.2, 12, 18, 24, 40]) {
                    for (const charge of [0, 0.5, 1]) sweepDeckLaunch(level, stats, { act, local, speed, charge });
                }
            }
        }
        const { flights, risingContacts, shortFlights, skywayLandings, worstSnap, legacyWorst } = stats;
        assert.ok(risingContacts > 50, `${level.id}: the sweep must exercise rising contacts (${risingContacts})`);
        assert.ok(skywayLandings > 0, `${level.id}: airborne crossings still land on the upper platform`);
        assert.ok(shortFlights / flights < 0.005, `${level.id}: ${shortFlights}/${flights} flights under 0.25 s`);
        assert.ok(worstSnap <= 0.4, `${level.id}: worst landing snap ${worstSnap.toFixed(3)}`);
        assert.ok(
            legacyWorst > 0.5,
            `${level.id}: pre-fix rules must fail this sweep (sank ${legacyWorst.toFixed(2)} u)`
        );
    }
});

void test('rolling off the skyway exit and coyote jumps never sink into the ground', async () => {
    const dt = FLIGHT_DT;
    for (const fileName of levelFiles) {
        const level = await readLevel(fileName);
        const ground = (x: number) => terrainHeight(level, x);
        for (let act = 0; act < 12; act++) {
            for (const startSpeed of [7.2, 12, 18, 24, 40]) {
                // Grounded on the deck until it ends, as in step(): then airborne
                // with a small pop and the 0.13 s coyote window.
                let x = act * ACT_LENGTH + SKYWAY_END - 3,
                    speed = startSpeed;
                let y = skywayHeight(level, x, ground(x))! + 0.45;
                while (skywayHeight(level, x, ground(x)) !== null) {
                    y = skywayHeight(level, x, ground(x))! + 0.45;
                    x += speed * dt;
                }
                const vy = Math.max(1.5, speed * 0.12);
                const label = `${level.id} act ${act} exit at ${startSpeed} u/s`;
                const rollOff = flight(level, { x, y, speed, vy, route: 'ground' });
                assertHonestLanding(rollOff, `${label} roll-off`);
                assert.equal(rollOff.landing, 'ground');
                // Coyote jump from each airborne step of the window.
                let coyoteY = y,
                    coyoteVy = vy,
                    coyoteX = x,
                    coyoteSpeed = speed;
                for (let coyote = 0.13; coyote > 0; coyote -= dt) {
                    coyoteSpeed = nextTravelSpeed(coyoteSpeed, 0, false, dt);
                    coyoteX += coyoteSpeed * dt;
                    coyoteVy -= airGravity(coyoteSpeed) * dt;
                    coyoteY += coyoteVy * dt;
                    if (coyoteY <= ground(coyoteX) + 0.45) break; // landed: an ordinary grounded jump follows
                    for (const charge of [0, 1]) {
                        const result = flight(level, {
                            x: coyoteX,
                            y: coyoteY,
                            speed: coyoteSpeed,
                            charge,
                            route: 'ground',
                        });
                        assertHonestLanding(result, `${label} coyote jump c=${charge}`);
                        assert.ok(result.airTime >= 0.25, `${label}: coyote jump reads as a hop`);
                    }
                }
            }
        }
    }
});

// Flow V1: at the 40 u/s cap one 120 Hz step travels 0.33 u, under every
// contact window (pickups ±0.7, memories ±0.9, rail entry margins), and the
// positional landing rule never lets a rider through the ground, a deck or a
// seam (48 u chunks, 240 u acts, level laps).
void test('flow: no tunnelling at the speed cap across chunk, act and lap seams', async () => {
    const CHUNK = 48,
        step = SPEED_CAP * FLIGHT_DT;
    assert.ok(step < 0.34 && step < 2 * 0.7, `per-step travel ${step}`);
    for (const fileName of levelFiles) {
        const level = await readLevel(fileName);
        const seams: number[] = [];
        for (let k = 1; k <= 30; k++) seams.push(k * CHUNK);
        for (let k = 1; k <= 5; k++) seams.push(k * ACT_LENGTH, k * level.length);
        let flights = 0;
        for (const seam of seams) {
            for (let offset = -14; offset <= 2; offset += 1.5) {
                for (const charge of [0, 1]) {
                    for (const speed of [34, SPEED_CAP]) {
                        const result = flight(level, { x: seam + offset, speed, charge });
                        assertHonestLanding(result, `${level.id} seam ${seam} ${offset} v=${speed} c=${charge}`);
                        flights++;
                    }
                }
            }
            // Grounded at the cap: the ridden height stays continuous over the seam.
            for (let x = seam - 2; x < seam + 2; x += step) {
                const jump = Math.abs(terrainHeight(level, x + step) - terrainHeight(level, x));
                assert.ok(jump <= Math.abs(terrainSlope(level, x)) * step + 0.05, `${level.id} seam ${seam} at ${x}`);
            }
        }
        assert.ok(flights > 500);
    }
});
