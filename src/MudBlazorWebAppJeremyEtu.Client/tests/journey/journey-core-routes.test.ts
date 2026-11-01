import assert from 'node:assert/strict';
import { test } from 'node:test';
import { terrainHeight } from '../../Scripts/journey/Terrain.ts';
import type { JourneyLevel } from '../../Scripts/journey/runtime/State.ts';
import {
    ACT_LENGTH,
    SKYWAY_START,
    SKYWAY_END,
    SKYWAY_RAMP,
    skywayHeight,
    landingRoute,
    skywayEntrance,
    routeDecision,
    rewardOffset,
} from '../../Scripts/journey/WorldSequence.ts';
import { levelFiles, readLevel } from './journey-core-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

void test('upper route connects across chunks and offers a genuine choice of landing', async () => {
    for (const fileName of levelFiles) {
        const level = await readLevel(fileName);
        for (const act of [0, 1, 12]) {
            const start = act * ACT_LENGTH;
            for (const boundary of [start + SKYWAY_START, start + 96, start + 144, start + SKYWAY_END]) {
                const before = skywayHeight(level, boundary - 0.001, terrainHeight(level, boundary - 0.001));
                const after = skywayHeight(level, boundary + 0.001, terrainHeight(level, boundary + 0.001));
                if (before !== null && after !== null) assert.ok(Math.abs(before - after) < 0.04);
            }
            const x = start + 112;
            const ground = terrainHeight(level, x);
            const upper = skywayHeight(level, x, ground)!;
            assert.ok(upper > ground + 3);
            assert.equal(landingRoute(level, x, upper + 1, upper + 0.3, -6, ground), 'skyway');
            assert.equal(landingRoute(level, x, ground + 1, ground + 0.3, -6, ground), 'ground');
            // ISS-022: contact is positional. Ground rising past a still-rising
            // rider is a landing; a rider rising clear of it stays airborne.
            assert.equal(landingRoute(level, x, ground + 1, ground + 0.3, 6, ground), 'ground');
            assert.equal(landingRoute(level, x, ground + 0.45, ground + 0.6, 6, ground), null);
            const exitX = start + SKYWAY_END - 6;
            const exitGround = terrainHeight(level, exitX);
            const exitUpper = skywayHeight(level, exitX, exitGround)!;
            assert.equal(
                landingRoute(level, exitX, exitUpper + 1, exitUpper + 0.3, -6, exitGround),
                'skyway',
                `${level.id}: the visible platform must catch riders near its exit`
            );
            assert.equal(
                skywayEntrance(
                    level,
                    start + SKYWAY_START + 0.2,
                    terrainHeight(level, start + SKYWAY_START + 0.2) + 0.45,
                    terrainHeight(level, start + SKYWAY_START + 0.2),
                    false
                ),
                true
            );
            assert.equal(
                routeDecision(
                    level,
                    start + SKYWAY_START + 0.2,
                    terrainHeight(level, start + SKYWAY_START + 0.2),
                    terrainHeight(level, start + SKYWAY_START + 0.2) + 0.45,
                    true
                ),
                'ground'
            );
            assert.equal(
                routeDecision(
                    level,
                    start + SKYWAY_START + 0.2,
                    terrainHeight(level, start + SKYWAY_START + 0.2),
                    terrainHeight(level, start + SKYWAY_START + 0.2) + 0.45,
                    false
                ),
                'skyway'
            );
        }
    }
});

void test('descending landings follow the rendered entry and exit ramps in every biome', async () => {
    for (const fileName of levelFiles) {
        const level = await readLevel(fileName);
        for (const act of [0, 1, 12]) {
            const start = act * ACT_LENGTH;
            const surface = (x: number) => skywayHeight(level, x, terrainHeight(level, x))!;
            // At x=74 the entry surface is rendered but was previously ignored
            // by landingRoute. Each end of this step is compared at its own x.
            const previousX = start + 73.77,
                x = start + 74;
            const previousY = surface(previousX) + 0.45 + 0.015;
            const currentY = surface(x) + 0.45 - 0.015;
            assert.ok(previousY >= surface(previousX) + 0.45 && currentY < surface(x) + 0.45);
            if (act === 0 && fileName === levelFiles[0])
                assert.ok(previousY < surface(x) + 0.36, 'the introductory ramp defeats the old current-x clearance');
            assert.equal(
                landingRoute(level, x, previousY, currentY, -5, terrainHeight(level, x), {
                    previousX,
                    previousGroundHeight: terrainHeight(level, previousX),
                }),
                'skyway',
                `${level.id}: descending through the rendered entry ramp must land`
            );

            const exitPreviousX = start + SKYWAY_END - 6.3;
            const exitX = start + SKYWAY_END - 6;
            assert.equal(
                landingRoute(
                    level,
                    exitX,
                    surface(exitPreviousX) + 0.47,
                    surface(exitX) + 0.43,
                    -5,
                    terrainHeight(level, exitX),
                    { previousX: exitPreviousX, previousGroundHeight: terrainHeight(level, exitPreviousX) }
                ),
                'skyway',
                `${level.id}: descending through the exit ramp must land`
            );
            assert.equal(
                landingRoute(
                    level,
                    start + SKYWAY_END,
                    surface(exitX) + 0.47,
                    terrainHeight(level, start + SKYWAY_END) + 0.43,
                    -5,
                    terrainHeight(level, start + SKYWAY_END),
                    { previousX: exitX, previousGroundHeight: terrainHeight(level, exitX) }
                ),
                'ground',
                `${level.id}: after the ramp ends only ground remains`
            );
        }
    }
});

void test('a deliberately jumped-over fork keeps the lower path without suppressing later upper landings', async () => {
    for (const fileName of levelFiles) {
        const level = await readLevel(fileName);
        for (const act of [0, 1, 12]) {
            const start = act * ACT_LENGTH;
            const beforeFork = start + SKYWAY_START - 0.1;
            const afterFork = start + SKYWAY_START + 0.2;
            const ground = terrainHeight(level, afterFork);
            assert.equal(
                routeDecision(level, afterFork, ground, ground + 0.45, true),
                'ground',
                `${level.id}: a held charge on the ground must not take the upper entrance`
            );
            assert.equal(
                landingRoute(level, afterFork, ground + 1, ground + 0.6, -5, ground, {
                    previousX: beforeFork,
                    previousGroundHeight: terrainHeight(level, beforeFork),
                }),
                null,
                `${level.id}: crossing x=62 without an earlier upper surface must not snap to the ramp`
            );
            const previousX = start + 73.7,
                x = start + 74;
            const previousGroundHeight = terrainHeight(level, previousX);
            const currentGroundHeight = terrainHeight(level, x);
            const previousY = skywayHeight(level, previousX, previousGroundHeight)! + 0.47;
            const currentY = skywayHeight(level, x, currentGroundHeight)! + 0.43;
            assert.equal(
                landingRoute(level, x, previousY, currentY, -5, currentGroundHeight, {
                    previousX,
                    previousGroundHeight,
                    skipSkywayRamp: true,
                }),
                null,
                `${level.id}: a committed lower-route jump must clear the entry ramp`
            );
            const flatX = start + SKYWAY_START + SKYWAY_RAMP + 1;
            assert.equal(
                landingRoute(
                    level,
                    flatX,
                    skywayHeight(level, flatX, terrainHeight(level, flatX))! + 1,
                    skywayHeight(level, flatX, terrainHeight(level, flatX))! + 0.4,
                    -5,
                    terrainHeight(level, flatX),
                    { skipSkywayRamp: true }
                ),
                'skyway',
                `${level.id}: later intentional upper landings are still available`
            );
        }
    }
});

// Jump from just before the entrance: the first landing must be on the lower
// line, and the grounded steps that follow keep the jump intent.
function shortJumpLanding(level: JourneyLevel) {
    const dt = 1 / 120,
        speed = 7.2;
    const ground = (x: number) => terrainHeight(level, x);
    let x = SKYWAY_START - 1,
        y = ground(x) + 0.45,
        vy = 3;
    let landingX = null as number | null,
        groundedEntranceSteps = 0,
        route = 'ground',
        skipSkywayRamp = true;
    for (let step = 0; step < 150 && x < SKYWAY_START + 5; step++) {
        const previousX = x,
            previousY = y;
        x += speed * dt;
        if (landingX === null) {
            vy -= 20 * dt;
            y += vy * dt;
            const landing = landingRoute(level, x, previousY, y, vy, ground(x), {
                previousX,
                previousGroundHeight: ground(previousX),
                skipSkywayRamp,
            });
            if (landing) {
                assert.equal(landing, 'ground', `${level.id}: short jump must not land on the ramp`);
                landingX = x;
                y = ground(x) + 0.45;
                if (x % ACT_LENGTH >= SKYWAY_START + 4) skipSkywayRamp = false;
            }
        } else {
            route = routeDecision(level, x, ground(x), y, skipSkywayRamp, route);
            y = ground(x) + 0.45;
            if (x % ACT_LENGTH >= SKYWAY_START + 4) skipSkywayRamp = false;
            if (x < SKYWAY_START + 4) groundedEntranceSteps++;
            assert.equal(route, 'ground', `${level.id}: grounded entrance must retain jump intent`);
        }
    }
    return { landingX, groundedEntranceSteps, skipSkywayRamp };
}

// Rolling in without a jump: the route switches to the upper line inside the entrance.
function unjumpedEntrance(level: JourneyLevel) {
    const dt = 1 / 120,
        speed = 7.2;
    const ground = (x: number) => terrainHeight(level, x);
    let x = SKYWAY_START - 1,
        y = ground(x) + 0.45,
        route = 'ground';
    let entranceX = null as number | null;
    for (let step = 0; step < 150 && x < SKYWAY_START + 5; step++) {
        x += speed * dt;
        route = routeDecision(level, x, ground(x), y, false, route);
        if (route === 'skyway' && entranceX === null) entranceX = x;
        y = (route === 'skyway' ? skywayHeight(level, x, ground(x))! : ground(x)) + 0.45;
    }
    return { entranceX, route };
}

void test('a short jump landing in the entrance keeps the lower line; rolling in takes the skyway', async () => {
    for (const fileName of levelFiles) {
        const level = await readLevel(fileName);
        const jump = shortJumpLanding(level);
        assert.ok(
            jump.landingX! >= SKYWAY_START && jump.landingX! < SKYWAY_START + 4,
            `${level.id}: short jump must land inside the entrance (got ${jump.landingX})`
        );
        assert.ok(jump.groundedEntranceSteps >= 2, `${level.id}: exercise multiple grounded entrance steps`);
        assert.equal(jump.skipSkywayRamp, false, `${level.id}: clear intent after leaving the entrance`);

        const rolled = unjumpedEntrance(level);
        assert.ok(
            rolled.entranceX! >= SKYWAY_START && rolled.entranceX! < SKYWAY_START + 4,
            `${level.id}: unjumped route should switch inside the entrance`
        );
        assert.equal(rolled.route, 'skyway', `${level.id}: unjumped ramp must take the upper line`);
    }
});

void test('later reward lines vary deterministically without moving the introductory fork or exit', async () => {
    for (const fileName of levelFiles) {
        const level = await readLevel(fileName);
        const rhythms = new Set<string>();
        for (const act of [0, 1, 2, 5, 12, 100]) {
            const slots = [92, 108, 124, 140, 156];
            const line = slots.map((slot) => act * ACT_LENGTH + slot + rewardOffset(level.id, act, slot));
            assert.deepEqual(
                line,
                slots.map((slot) => act * ACT_LENGTH + slot + rewardOffset(level.id, act, slot)),
                'loading order must not affect reward positions'
            );
            assert.ok(line.every((x, index) => index === 0 || x > required(line[index - 1], 'line[index - 1]')));
            assert.equal(rewardOffset(level.id, act, 92), 0);
            assert.equal(rewardOffset(level.id, act, 156), 0);
            if (act === 0)
                assert.deepEqual(
                    line.map((x) => x - act * ACT_LENGTH),
                    slots
                );
            for (const x of line) {
                assert.ok(
                    skywayHeight(level, x, terrainHeight(level, x)) !== null,
                    'high reward must sit on the upper route'
                );
                if (x % ACT_LENGTH !== 156)
                    assert.ok(
                        x % ACT_LENGTH >= SKYWAY_START + SKYWAY_RAMP && x % ACT_LENGTH < SKYWAY_END - SKYWAY_RAMP
                    );
            }
            rhythms.add(line.map((x) => x - act * ACT_LENGTH).join(','));
        }
        assert.ok(rhythms.size > 1, `${level.id}: later acts should change the rhythm`);
    }
});
