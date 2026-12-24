import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    FLOW,
    ZEN_FLOW,
    travelProfile,
    speedCap,
    landingSpeed,
    airGravity,
    isCrestRelease,
    GRAVITY,
    SPEED_CAP,
    launchVelocity,
    launchSpeed,
    nextTravelSpeed,
} from '../../../Scripts/journey/world-sequence.ts';
import { lowerLineRun } from './helpers.ts';
import { levelIds, readLevel } from '../level-files.ts';
import {
    VOYAGE_FLOW,
    FLOAT_SPEED,
    FLOAT_GRAVITY,
    SPEED_FLOOR as FLOW_FLOOR,
} from '../../../Scripts/journey/world-sequence/travel.ts';
import {
    LAUNCH_VY_MAX,
    PERFECT_LIFT,
    LAUNCH_CARRY,
    JUMP_MIN_LIFT,
} from '../../../Scripts/journey/world-sequence/launch.ts';

// ---------------------------------------------------------------------------
// Pump / momentum / launch (pure rules; the runtime
// replays are in the features folder).
void test('flow: gravity keeps momentum, holding pumps descents, costs a little on climbs and never brakes', () => {
    const dt = 1 / 120;
    const downhill = nextTravelSpeed(12, -0.6, true, 1);
    const uphill = nextTravelSpeed(12, 0.6, true, 1);
    assert.ok(downhill > 12 && uphill < 12);
    // Pump: strong extra acceleration pressing into a descent.
    const pumped = nextTravelSpeed(12, -0.6, true, 1, true);
    assert.ok(Math.abs(pumped - downhill - 0.6 * FLOW.pumpDown) < 1e-9, `pump gain ${pumped - downhill}`);
    assert.ok(FLOW.pumpDown >= 0.75 * FLOW.slopeGravity, 'pumping at least ~doubles the downhill pull');
    // Climb: holding costs a little, far less than the dive gives.
    const heldUp = nextTravelSpeed(12, 0.3, true, 1, true),
        passiveUp = nextTravelSpeed(12, 0.3, true, 1);
    assert.ok(heldUp < passiveUp && passiveUp - heldUp <= 0.3 * FLOW.pumpUp + 1e-9);
    assert.ok(FLOW.pumpUp < FLOW.pumpDown);
    // No brake: holding on flat ground is exactly the passive ride (the old 0.6 brake is gone).
    let held = 8,
        passive = 8;
    for (let step = 0; step < 120; step++) {
        held = nextTravelSpeed(held, 0, true, dt, true);
        passive = nextTravelSpeed(passive, 0, true, dt, false);
    }
    assert.equal(held, passive);
    assert.ok(8 - held <= FLOW.friction + 1e-9, 'a passive rider only slowly bleeds speed on the flat');
    // Air: drag only, no slope pull.
    assert.ok(nextTravelSpeed(12, -0.6, false, 1) < downhill);
    assert.ok(Math.abs(nextTravelSpeed(12, -0.6, false, 1) - (12 - FLOW.airDrag)) < 1e-12);
});

void test('flow: floor and cap per mode, the Flow cap bonus hook and a gentle ease back under the cap', () => {
    assert.equal(FLOW_FLOOR, 5);
    assert.equal(SPEED_CAP, 40);
    assert.equal(travelProfile('libre'), FLOW);
    assert.equal(travelProfile('voyage'), VOYAGE_FLOW);
    assert.equal(travelProfile('zen'), ZEN_FLOW);
    assert.equal(nextTravelSpeed(38, -2, true, 1, true), 40);
    assert.equal(nextTravelSpeed(5.1, 1, true, 1), 5, 'Libre floor');
    assert.equal(nextTravelSpeed(7.3, 1, true, 1, false, VOYAGE_FLOW), 7.2, 'Voyage keeps the 7.2 floor');
    // A later Flow mode raises the cap through state.speedCapBonus.
    assert.equal(speedCap(FLOW, 6), 46);
    assert.equal(speedCap(FLOW, -3), 40, 'a negative bonus never lowers the cap');
    assert.equal(nextTravelSpeed(44, -2, true, 1, true, FLOW, 6), 46);
    // When the bonus ends the extra speed eases away (no snap), then the cap holds.
    const eased = nextTravelSpeed(46, -1, true, 1 / 120, true);
    assert.ok(eased < 46 && eased > 45.9, `eases (${eased})`);
    let v = 46;
    for (let i = 0; i < 240; i++) v = nextTravelSpeed(v, -1, true, 1 / 120, true);
    assert.equal(v, 40);
    // Zen: never harsher than before Flow (0.22 friction, 7.2 floor, no climb cost) and a lower cap.
    assert.ok(ZEN_FLOW.friction <= 0.22 && ZEN_FLOW.floor >= 7.2 && ZEN_FLOW.pumpUp === 0 && ZEN_FLOW.cap <= SPEED_CAP);
    for (const slope of [-0.6, -0.2, 0, 0.2, 0.6]) {
        const legacy = Math.max(7.2, Math.min(28, 12 + (-slope * 11 - 0.22 - 0.6))); // old held (braking) ride
        assert.ok(nextTravelSpeed(12, slope, true, 1, true, ZEN_FLOW) >= legacy, `zen hold on ${slope}`);
        assert.ok(
            nextTravelSpeed(12, slope, true, 1, false, ZEN_FLOW) >= Math.max(7.2, 12 + (-slope * 11 - 0.22)) - 1e-12
        );
    }
});

void test('flow: touchdown converts the fall along the slope — down-face gains, flat keeps, up-face loses (never in Zen)', () => {
    assert.equal(landingSpeed(20, -12, 0), 20, 'flat landing changes nothing');
    const downFace = landingSpeed(20, -12, -0.4);
    assert.ok(Math.abs(downFace - (20 + 12 * 0.4 * FLOW.landGain)) < 1e-12 && downFace > 20);
    assert.equal(landingSpeed(20, -40, -1.2), 20 + FLOW.landGainMax, 'gain bounded');
    const upFace = landingSpeed(20, -12, 0.4);
    assert.ok(upFace < 20 && Math.abs(upFace - (20 - 12 * 0.4 * FLOW.landLoss)) < 1e-12);
    assert.equal(landingSpeed(20, -40, 1.2), 20 - FLOW.landLossMax, 'loss bounded');
    assert.equal(landingSpeed(5.5, -20, 1), 5, 'never under the floor');
    assert.equal(landingSpeed(39, -20, -1), 40, 'never over the cap');
    assert.equal(landingSpeed(42, -20, -1), 42, 'a speed above the cap (bonus ending) is not raised');
    assert.equal(landingSpeed(20, -20, 0.8, ZEN_FLOW), 20, 'Zen never loses speed on landing');
    assert.ok(landingSpeed(20, -12, -0.4, ZEN_FLOW) > 20);
    // A rising contact (vy > 0) onto a climb is not a gain.
    assert.ok(landingSpeed(20, 4, 0.5) <= 20);
});

void test('flow: airborne gravity is historical up to 20 m/s and floats faster riders toward the cap', () => {
    for (const speed of [0, 5, 7.2, 12, 20]) assert.equal(airGravity(speed), GRAVITY);
    assert.equal(GRAVITY, 20);
    assert.equal(airGravity(SPEED_CAP), FLOAT_GRAVITY);
    assert.equal(airGravity(60), FLOAT_GRAVITY, 'clamped beyond the cap');
    let previous = GRAVITY;
    for (let speed = FLOAT_SPEED; speed <= SPEED_CAP; speed += 0.5) {
        const gravity = airGravity(speed);
        assert.ok(gravity <= previous + 1e-12);
        previous = gravity;
    }
    assert.ok(airGravity(NaN) === GRAVITY);
});

void test('flow: launch carries the up-face, a crest release is perfect, four-argument launches are historical', () => {
    for (const speed of [7.2, 12, 20, 28, 40]) {
        for (const slope of [-0.4, 0, 0.2]) {
            const base = launchVelocity(speed, slope, 1, slope);
            assert.equal(launchVelocity(speed, slope, 1, slope, 0, false), base);
            const carried = launchVelocity(speed, slope, 1, slope, 0.35, false);
            const perfect = launchVelocity(speed, slope, 1, slope, 0.35, true);
            assert.ok(carried >= base && perfect >= carried);
            assert.ok(perfect <= Math.max(base, LAUNCH_VY_MAX) + 1e-12, 'the flow bonus is bounded');
        }
    }
    // Mid speed: the carry and the perfect bonus both show (under the lift cap).
    const mid = launchVelocity(14, 0, 0.5, 0);
    assert.ok(
        Math.abs(launchVelocity(14, 0, 0.5, 0, 0.2, false) - (mid + LAUNCH_CARRY * 0.2 * launchSpeed(14, 0.5))) < 1e-12
    );
    assert.ok(Math.abs(launchVelocity(14, 0, 0.5, 0, 0, true) - (mid + PERFECT_LIFT)) < 1e-12);
    // Crest window: climbing just behind, turning down just ahead.
    assert.equal(isCrestRelease(0.2, -0.1), true);
    assert.equal(isCrestRelease(0.2, 0.1), false, 'still climbing: too early');
    assert.equal(isCrestRelease(-0.1, -0.3), false, 'already descending: too late');
    assert.equal(isCrestRelease(0.01, -0.3), false, 'no real climb led to it');
});

void test('floor-speed time on the lower line stays at or under 4.5 s per lap in every biome', async () => {
    for (const id of levelIds) {
        const level = await readLevel(id);
        const laps = lowerLineRun(level, 40);
        const worst = Math.max(...laps);
        assert.ok(
            worst <= 4.5,
            `${level.id}: ${worst.toFixed(2)} s at the 7.2 u/s floor on lap ${laps.indexOf(worst)}`
        );
        // A rider who simply keeps diving (no jump) never sits at the Libre floor for long either.
        const pumped = Math.max(...lowerLineRun(level, 40, null, { profile: FLOW, pumping: true }));
        assert.ok(pumped <= 4.5, `${level.id}: pumping rider ${pumped.toFixed(2)} s per lap at the Flow floor`);
    }
    // Guard against a vacuous measure: the untuned draft profile (long flat
    // crests, 24-unit climb 108→132) spends over 5 s per lap at the floor.
    const draft: [number, number][] = [
        [0, 0],
        [14, 0.2],
        [19, -2],
        [34, -2.3],
        [46, 0.8],
        [68, 0.5],
        [73, -1.7],
        [88, -2],
        [94, -3.9],
        [108, -4.1],
        [120, -0.4],
        [132, 1.6],
        [152, 1.3],
        [157, -0.8],
        [174, -1.1],
        [179, -3],
        [196, -3.3],
        [208, -0.2],
        [222, 0.4],
        [238, 0],
    ];
    const draftLaps = lowerLineRun(
        { id: 'arches-de-lune', length: 232, terrain: draft.map(([x, y]) => ({ x, y })) },
        3
    );
    assert.ok(draftLaps[0] > 5, `draft profile should fail the floor budget (got ${draftLaps[0].toFixed(2)} s)`);
});

void test('launch lift: unchanged on gentle ground, never less than the climb plus the minimum lift', () => {
    const legacy = (speed: number, slope: number, charge: number) =>
        9 + charge * 5.8 + Math.max(0, -slope) * 1.4 + Math.min(2, speed * 0.07);
    for (const speed of [7.2, 12, 20, 28]) {
        for (const charge of [0, 0.5, 1]) {
            for (const slope of [-0.8, -0.3, 0, 0.1]) {
                assert.equal(
                    launchVelocity(speed, slope, charge),
                    legacy(speed, slope, charge),
                    'flat, downhill and gentle uphill jumps keep their historical impulse'
                );
            }
            for (const slope of [0, 0.3, 0.6, 0.9]) {
                for (const aheadSlope of [0, 0.5, 1]) {
                    const vy = launchVelocity(speed, slope, charge, aheadSlope);
                    assert.ok(vy >= legacy(speed, slope, charge));
                    assert.ok(vy + 1e-12 >= Math.max(slope, aheadSlope) * launchSpeed(speed, charge) + JUMP_MIN_LIFT);
                }
            }
        }
    }
    assert.equal(launchSpeed(39.5, 1), 40);
    assert.equal(launchSpeed(45, 1), 45, 'a speed above the cap (Flow bonus) is kept');
    assert.equal(launchSpeed(44, 1, 46), 45.1);
});
