import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Rail } from '../../../Scripts/journey/features.ts';
import type { JourneyLevel } from '../../../Scripts/journey/runtime/state.ts';
import {
    ACT_LENGTH,
    DT,
    F,
    IDS,
    SKYWAY_END,
    SKYWAY_START,
    launchSpeed,
    launchVelocity,
    levels,
    skywayHeight,
    terrainHeight,
    terrainSlope,
} from './helpers.ts';
import { required } from '../../../Scripts/shared/required.ts';
import {
    RAIL_ENTRY_HEIGHT,
    RAIL_FRICTION,
    RAIL_PLINTH_LEAD,
    THERMAL_HEIGHT,
    WING_RISE_MAX,
    WING_SINK_MAX,
} from '../../../Scripts/journey/features/tuning.ts';

function surfaceAt(level: JourneyLevel, rail: Rail, x: number) {
    const groundY = terrainHeight(level, x);
    return rail.route === 'skyway' ? skywayHeight(level, x, groundY)! : groundY;
}

type ActFeatures = ReturnType<typeof F.actFeatures>;

// Rail rules for one act: act seams, fork clearance, reachable entry, clearance above the surface.
function assertRailPlacement(level: JourneyLevel, id: string, act: number, rail: Rail) {
    const base = act * ACT_LENGTH;
    const x0 = rail.x0 - base,
        x1 = rail.x1 - base;
    assert.ok(x0 >= 8 && x1 <= 232, `${id} act ${act}: rail inside the act seams`);
    assert.ok(x1 <= 56 || x0 >= 90, `${id} act ${act}: rail clear of the fork`);
    assert.ok(rail.length >= 12 && rail.length <= 44 && rail.joints >= 1);
    assert.equal(rail.plinth, rail.x0 - RAIL_PLINTH_LEAD);
    if (rail.route === 'skyway') assert.ok(x0 >= 100 && x1 <= 146 && rail.surface === 'parapet');
    for (let x = rail.x0; x <= rail.x1; x += 0.5) assertRailClearance(level, id, act, rail, x);
}

function assertRailClearance(level: JourneyLevel, id: string, act: number, rail: Rail, x: number) {
    const clearance = F.railY(rail, x) - surfaceAt(level, rail, x);
    assert.ok(clearance >= 0.7 && clearance <= 3.3, `${id} act ${act} rail ${rail.id}: clearance ${clearance}`);
    if (x <= rail.x0 + 6) assert.ok(clearance <= RAIL_ENTRY_HEIGHT + 0.1, `${id}: reachable entry`);
}

function assertThermalPlacement(
    level: JourneyLevel,
    id: string,
    act: number,
    thermal: ActFeatures['thermals'][number]
) {
    const base = act * ACT_LENGTH;
    const x0 = thermal.x0 - base,
        x1 = thermal.x1 - base;
    assert.ok(x0 >= 8 && x1 <= 232 && (x1 < SKYWAY_START || x0 > SKYWAY_END), `${id}: no deck above a thermal`);
    assert.ok(thermal.width >= 8 && thermal.width <= 12);
    assert.ok(Math.abs(thermal.top - terrainHeight(level, thermal.center) - THERMAL_HEIGHT) < 1e-9);
}

// Every rail and thermal of an act has a unique id; the entries (demands) stay 40 u apart.
function assertActPlacement(level: JourneyLevel, id: string, act: number, features: ActFeatures, ids: Set<number>) {
    const entries: number[] = [];
    for (const rail of features.rails) {
        assert.ok(!ids.has(rail.id), 'unique id');
        ids.add(rail.id);
        assertRailPlacement(level, id, act, rail);
        if (rail.route === 'ground' && rail.id % 8 !== 1) entries.push(rail.x0);
    }
    for (const thermal of features.thermals) {
        assert.ok(!ids.has(thermal.id), 'unique id');
        ids.add(thermal.id);
        assertThermalPlacement(level, id, act, thermal);
        entries.push(thermal.x0);
    }
    entries.sort((a, b) => a - b);
    for (let i = 1; i < entries.length; i++) {
        const gap = required(entries[i], `entries[${i}]`) - required(entries[i - 1], `entries[${i - 1}]`);
        assert.ok(gap >= 40, `${id} act ${act}: demands 40 u apart`);
    }
}

void test('features: deterministic, cached, placed outside forbidden zones, rails ride above their surface', () => {
    for (const id of IDS) {
        const level = levels[id];
        const fresh = structuredClone(level);
        const order = Array.from({ length: 60 }, (_, i) => 60 - i);
        const reversed = new Map(order.map((act) => [act, JSON.stringify(F.actFeatures(fresh, act))]));
        assert.deepEqual(F.actFeatures(level, 0), { rails: [], thermals: [] }, `${id}: act 0 is verb-free`);
        let rails = 0,
            thermals = 0;
        const ids = new Set<number>();
        for (let act = 1; act <= 60; act++) {
            const features = F.actFeatures(level, act);
            assert.equal(F.actFeatures(level, act), features, 'cached object');
            assert.equal(JSON.stringify(features), reversed.get(act), `${id} act ${act}: order-independent`);
            assert.ok(Object.isFrozen(features.rails) && features.rails.every(Object.isFrozen));
            assertActPlacement(level, id, act, features, ids);
            rails += features.rails.length;
            thermals += features.thermals.length;
        }
        // Sensible density in every biome: at least ~1 rail per act and a thermal every other act from act 3.
        assert.ok(rails >= 60, `${id}: ${rails} rails in 60 acts`);
        assert.ok(thermals >= 25, `${id}: ${thermals} thermals in 60 acts`);
    }
});

void test('features: range queries reuse the output array and match the act lists', () => {
    const level = levels['arches-de-lune'];
    const out: Rail[] = [];
    const all: Rail[] = [];
    for (let act = 0; act <= 6; act++) all.push(...F.actFeatures(level, act).rails);
    assert.equal(F.railsInRange(level, 0, 7 * ACT_LENGTH, out), out);
    assert.deepEqual(
        out.map((rail) => rail.id),
        all.map((rail) => rail.id)
    );
    const rail = all.find((r) => r.act === 3)!;
    F.railsInRange(level, rail.plinth - 0.5, rail.plinth - 0.4, out);
    assert.ok(out.includes(rail), 'the plinth lead-in makes the rail visible early');
    const thermal = required(F.actFeatures(level, 4).thermals[0], 'thermals[0]');
    assert.deepEqual(F.thermalsInRange(level, thermal.x0 + 1, thermal.x0 + 2, []), [thermal]);
    assert.deepEqual(F.thermalsInRange(level, thermal.x1 + 1, thermal.x1 + 2, []).includes(thermal), false);
});

void test('features: contact rules (latch, hop, cadence, notes, grab tap, wing)', () => {
    const rail = { x0: 100, x1: 120, y0: 2, slope: 0, joints: 4, phase: 0 };
    // One-way latch with the +0.35 tolerance above the top (feet = y - 0.45).
    assert.equal(F.railLatch(rail, 104, 2.9, 104.1, 2.78, -2, 0), true, 'within tolerance above');
    assert.equal(F.railLatch(rail, 104, 2.6, 104.1, 2.3, -6, 0), true, 'crossing through the top');
    assert.equal(F.railLatch(rail, 104, 2.4, 104.1, 2.3, -2, 0), false, 'already below: pass under');
    assert.equal(F.railLatch(rail, 104, 2.6, 104.1, 2.5, 2, 0), false, 'rising never latches');
    assert.equal(F.railLatch(rail, 104, 2.6, 104.1, 2.3, -2, 1.31), false, 'misaligned passes through');
    assert.equal(F.railLatch(rail, 100.1, 2.6, 100.2, 2.4, -2, 0), false, 'before x0 + 0.3');
    assert.equal(F.railLatch(rail, 119.1, 2.6, 119.2, 2.4, -2, 0), false, 'after x1 - 1');
    assert.equal(F.railHopVelocity(0, 12), 7.8 + 0.84);
    assert.equal(F.railHopVelocity(1, 40), 7.8 + 4.2 + 2);
    assert.equal(F.cadenceWindow(10), 3);
    assert.equal(F.cadenceWindow(20), 4.4);
    assert.equal(F.inCadenceWindow(rail, 117.1, 10), true);
    assert.equal(F.inCadenceWindow(rail, 116.9, 10), false);
    assert.equal(F.railTravelSpeed(12, 0, 1), 12 - RAIL_FRICTION);
    assert.equal(F.railTravelSpeed(7.2, 0.3, 1), 7.2, 'speed floor');
    assert.equal(F.jointIndex(rail, 103.9), 0);
    assert.equal(F.jointIndex(rail, 108.1), 2);
    assert.equal(F.jointNote(rail, 4), 4, 'the last joint asks the dominant');
    const note = required(F.jointNote(rail, 1), 'jointNote(rail, 1)');
    assert.ok(Number.isInteger(note) && note <= 7);
    assert.equal(F.isGrabTap(0.3, 0.2, 0.1), true);
    assert.equal(F.isGrabTap(0.2, 0.2, 0.1), false, 'too early in the air');
    assert.equal(F.isGrabTap(0.3, 0.7, 0.1), false, 'mid-flip: nudge, not grab');
    assert.equal(F.isGrabTap(0.3, 0.2, 0.2), false, 'a hold is a spin');
    assert.equal(F.grabAmount(F.GRAB_POSE), 0);
    assert.equal(F.grabAmount(0.2), 1);
    const thermal = { x0: 10, x1: 20, base: 0, top: 12 };
    assert.equal(F.thermalLift(thermal, 5), 1);
    assert.equal(F.thermalLift(thermal, 11), 0.5);
    assert.equal(F.thermalAt(thermal, 9.7, 5, F.THERMAL_EDGE), true);
    assert.equal(F.thermalAt(thermal, 9.7, 5), false);
    let vy = 0;
    for (let i = 0; i < 240; i++) vy = F.wingVertical(vy, true, 1, DT);
    assert.equal(vy, WING_RISE_MAX, 'rise capped at 6 m/s');
    for (let i = 0; i < 480; i++) vy = F.wingVertical(vy, false, 0, DT);
    assert.ok(Math.abs(vy + WING_SINK_MAX) < 1e-9, 'sink capped at 2.4 m/s');
    assert.ok(F.wingSpeed(7.3, true, 1) === 7.2 && F.thermalTelegraph(20) === 30 && F.thermalTelegraph(8) === 18);
});

// One ballistic jump from `start`: true when it latches the rail before the rider touches the ground.
function jumpLatches(level: JourneyLevel, rail: Rail, start: number, speed: number, charge: number) {
    let x = start,
        y = terrainHeight(level, x) + 0.45;
    const slope = terrainSlope(level, x);
    let vy = launchVelocity(speed, slope, charge, terrainSlope(level, x + launchSpeed(speed, charge) * 0.1));
    const vx = launchSpeed(speed, charge);
    for (let t = 0; t < 3; t += DT) {
        const px = x,
            py = y;
        vy -= 20 * DT;
        x += vx * DT;
        y += vy * DT;
        if (F.railLatch(rail, px, py, x, y, vy, 0)) return true;
        if (y <= terrainHeight(level, x) + 0.45) break;
    }
    return false;
}

function countLatchingJumps(level: JourneyLevel, rail: Rail, speed: number, charge: number) {
    let launches = 0;
    for (let start = rail.x0 - 40; start <= rail.x0; start += 0.5) {
        if (jumpLatches(level, rail, start, speed, charge)) launches++;
    }
    return launches;
}

function assertLatchesAtEverySpeed(level: JourneyLevel, id: string, act: number, rail: Rail) {
    for (const speed of [7.2, 12, 20]) {
        for (const charge of [0, 1]) {
            const launches = countLatchingJumps(level, rail, speed, charge);
            assert.ok(
                launches >= (charge ? 1 : 3),
                `${id} act ${act} rail ${rail.id}: ${launches} launches at ${speed} m/s, charge ${charge}`
            );
        }
    }
}

void test('features: lower rails are latchable from ground jumps, charged or not, at 7.2–20 m/s', () => {
    for (const id of IDS) {
        const level = levels[id];
        for (let act = 1; act <= 12; act++) {
            for (const rail of F.actFeatures(level, act).rails.filter((r) => r.route === 'ground' && r.id % 8 === 0)) {
                assertLatchesAtEverySpeed(level, id, act, rail);
            }
        }
    }
});
