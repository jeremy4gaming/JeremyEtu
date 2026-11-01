import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { terrainHeight, terrainSlope } from '../../Scripts/journey/Terrain.ts';
import type { Level } from '../../Scripts/journey/Terrain.ts';
import type { JourneyLevel } from '../../Scripts/journey/runtime/State.ts';
import type { TravelProfile } from '../../Scripts/journey/WorldSequence.ts';
import {
    createRenderQuality,
    maximumPixelRatio,
    measureRenderQuality,
    resetRefreshEstimate,
} from '../../Scripts/journey/RenderQuality.ts';
import {
    ACT_LENGTH,
    SKYWAY_START,
    SKYWAY_END,
    SKYWAY_RAMP,
    hash,
    worldAct,
    skywayHeight,
    landingRoute,
    nextTravelSpeed,
    skywayEntrance,
    routeDecision,
    rewardOffset,
    biomeKind,
    journeyRelief,
    launchVelocity,
    launchSpeed,
    JUMP_LOOKAHEAD,
    JUMP_MIN_LIFT,
    FLOW,
    VOYAGE_FLOW,
    ZEN_FLOW,
    travelProfile,
    speedCap,
    landingSpeed,
    airGravity,
    isCrestRelease,
    GRAVITY,
    FLOAT_SPEED,
    FLOAT_GRAVITY,
    SPEED_CAP,
    SPEED_FLOOR as FLOW_FLOOR,
    LAUNCH_VY_MAX,
    PERFECT_LIFT,
    LAUNCH_CARRY,
    launchAheadSlope,
} from '../../Scripts/journey/WorldSequence.ts';
import {
    createCombo,
    comboActive,
    comboMultiplier,
    comboValue,
    extendCombo,
    bankCombo,
    loseCombo,
    tickCombo,
    classifyLanding,
    wipeoutSpeed,
    tumbleSpan,
    COMBO_GRACE,
    COMBO_MAX_MULTIPLIER,
    FLIP_LINKS,
    FLIP_POINTS,
    PICKUP_LINKS,
    SKYWAY_LINKS,
    SPEED_FLOOR,
} from '../../Scripts/journey/Combo.ts';

const levelDirectory = new URL('../../../MudBlazorWebAppJeremyEtu/App_Data/journey-levels/', import.meta.url);
const levelFiles = [
    'aube-des-dunes.json',
    'les-falaises-roses.json',
    'jardins-du-ciel.json',
    'arches-de-lune.json',
    'aube-retrouvee.json',
];
const readLevel = async (fileName: string): Promise<JourneyLevel> =>
    JSON.parse(await readFile(new URL(fileName, levelDirectory), 'utf8'));

for (const fileName of levelFiles) {
    void test(`${fileName}: continuous terrain over many laps and chunk boundaries`, async () => {
        const level = await readLevel(fileName);
        assert.ok(level.terrain.length > 2 && level.length > 0);
        for (const lap of [1, 2, 100]) {
            const seam = lap * level.length;
            assert.ok(Math.abs(terrainHeight(level, seam - 0.001) - terrainHeight(level, seam + 0.001)) < 0.01);
            assert.ok(Math.abs(terrainSlope(level, seam - 0.01) - terrainSlope(level, seam + 0.01)) < 0.04);
        }
        for (let x = 1; x < level.length * 3; x += 0.4) {
            assert.ok(
                Math.abs(terrainHeight(level, x + 0.001) - terrainHeight(level, x - 0.001)) < 0.04,
                `Terrain discontinu at ${x}`
            );
        }
    });
}

void test('level pickups offer grounded early rewards and optional elevated rewards in every biome', async () => {
    const riderHeight = 0.45;
    const collectionHeight = 1.25;
    for (const fileName of levelFiles) {
        const level = await readLevel(fileName);
        assert.equal(
            level.pickups.length,
            level.id === 'arches-de-lune' ? 9 : 11,
            `${level.id}: route rewards + elevated secrets`
        );
        assert.ok(
            level.pickups.every(({ x, y }) => x > 0 && x < level.length && y >= 0),
            `${level.id}: authored pickups must remain inside a lap`
        );
        assert.ok(
            level.pickups.every((pickup, index) => index === 0 || pickup.x > level.pickups[index - 1].x),
            `${level.id}: pickups should appear in travel order`
        );

        // Journey.buildChunk places each authored relic relative to terrainHeight(world x);
        // the collection check compares its y against the grounded rider's terrain + .45.
        const groundGap = (pickup: { x: number; y: number }, cycle: number) => {
            const x = cycle * level.length + pickup.x;
            const ground = terrainHeight(level, x);
            const placedY = ground + Math.min(pickup.y * 0.43, 2.2) + 0.35;
            return Math.abs(placedY - (ground + riderHeight));
        };
        for (const cycle of [0, 1, 12]) {
            for (const pickup of level.pickups.slice(0, 2)) {
                assert.ok(pickup.x < 62, `${level.id}: first two rewards precede the upper-route fork`);
                assert.ok(
                    groundGap(pickup, cycle) <= collectionHeight,
                    `${level.id}: early pickup at x=${pickup.x} should be collectable without jumping on lap ${cycle}`
                );
            }
            const later = level.pickups.slice(2).map((pickup) => groundGap(pickup, cycle));
            assert.ok(
                later.filter((gap) => gap <= collectionHeight).length >= 2,
                `${level.id}: keep later grounded rewards on lap ${cycle}`
            );
            assert.ok(
                later.filter((gap) => gap > collectionHeight).length >= 2,
                `${level.id}: keep later jump/upper-route challenges on lap ${cycle}`
            );
        }
    }
});

void test('quality scales relative to observed refresh rate, not a fixed 60 FPS', () => {
    const quality = createRenderQuality();
    quality.pixelRatio = 1.5;
    for (let frame = 1; frame <= 320; frame++) {
        measureRenderQuality(quality, 1 / 120, (frame * 1000) / 120, 2);
    }
    assert.equal(quality.refreshRate, 120);
    assert.equal(quality.fps, 120);
    quality.frameIntervals = Array(90).fill(1 / 120);
    quality.samples = 0;
    quality.elapsed = 0;
    let target = null as number | null;
    for (let frame = 1; frame <= 180; frame++) {
        target = measureRenderQuality(quality, 1 / 60, 8000 + (frame * 1000) / 60, 2) ?? target;
    }
    assert.ok(target! < 1.5, '60 FPS on a 120 Hz screen should lower internal resolution');
    resetRefreshEstimate(quality);
    for (let frame = 1; frame <= 360; frame++) {
        measureRenderQuality(quality, 1 / 60, 15000 + (frame * 1000) / 60, 2);
    }
    assert.equal(quality.refreshRate, 60, 'the estimate must follow a monitor refresh change');
});

void test('native 4K resolution does not allocate an 8K framebuffer on HiDPI displays', () => {
    assert.equal(maximumPixelRatio(1920, 1080, 2), 2);
    assert.equal(maximumPixelRatio(3840, 2160, 2), 1);
    assert.equal(maximumPixelRatio(1280, 720, 3, true), 1.5);
    assert.equal(maximumPixelRatio(2560, 1440, 2), 1.5);
});

void test('visual acts vary over long runs without breaking terrain at act boundaries', async () => {
    for (const fileName of levelFiles) {
        const level = await readLevel(fileName);
        const acts = new Set<string>();
        for (let index = 0; index < 100; index++) {
            const x = index * ACT_LENGTH;
            acts.add(worldAct(level.id, x).name);
            assert.ok(
                Math.abs(terrainHeight(level, x - 0.001) - terrainHeight(level, x + 0.001)) < 0.01,
                `${level.id}: seam at ${x}`
            );
            assert.ok(
                Math.abs(terrainSlope(level, x - 0.01) - terrainSlope(level, x + 0.01)) < 0.04,
                `${level.id}: slope at ${x}`
            );
        }
        assert.ok(acts.size >= 4, `${level.id}: visual acts must vary`);
        for (let start = 0; start < 100; start += 5) {
            const phrase = Array.from(
                { length: 5 },
                (_, offset) => worldAct(level.id, (start + offset) * ACT_LENGTH).name
            );
            assert.equal(new Set(phrase).size, 5, `${level.id}: each phrase should feature all five moods`);
            if (start > 0)
                assert.notEqual(
                    phrase[0],
                    worldAct(level.id, (start - 1) * ACT_LENGTH).name,
                    `${level.id}: neighboring phrases should not repeat a mood`
                );
            assert.deepEqual(
                phrase,
                Array.from({ length: 5 }, (_, offset) => worldAct(level.id, (start + offset) * ACT_LENGTH).name),
                'acts are independent of evaluation order'
            );
        }
    }
});

void test('cached acts match the uncached phrase shuffle across biomes and out-of-order cache evictions', () => {
    const referenceOrder = (phrase: number, salt: number): number[] => {
        const order = [0, 1, 2, 3, 4];
        for (let position = 4; position > 0; position--) {
            const swap = Math.floor(hash(phrase * 5 + position, salt) * (position + 1));
            [order[position], order[swap]] = [order[swap], order[position]];
        }
        if (phrase > 0) {
            const previous = referenceOrder(phrase - 1, salt);
            if (order[0] === previous[4]) [order[0], order[1]] = [order[1], order[0]];
        }
        return order;
    };
    const biomes: [string, number][] = [
        ['aube-des-dunes', 43],
        ['les-falaises-roses', 71],
        ['jardins-du-ciel', 109],
        ['arches-de-lune', 157],
    ];
    for (const [levelId, salt] of biomes) {
        for (const phrase of [0, 33, 1, 65, 33, 2, 128, 32, 0, 512, 64, 512]) {
            const expected = referenceOrder(phrase, salt);
            for (const slot of [4, 0, 2, 1, 3]) {
                const act = worldAct(levelId, (phrase * 5 + slot) * ACT_LENGTH + 0.5);
                assert.equal(act.variant, expected[slot], `${levelId} phrase ${phrase} slot ${slot}`);
            }
        }
        for (let phrase = 0; phrase < 100; phrase++) {
            const order = Array.from(
                { length: 5 },
                (_, slot) => worldAct(levelId, (phrase * 5 + slot) * ACT_LENGTH).variant
            );
            assert.equal(new Set(order).size, 5);
            if (phrase) assert.notEqual(order[0], worldAct(levelId, (phrase * 5 - 1) * ACT_LENGTH).variant);
        }
    }
    assert.equal(worldAct('aube-des-dunes', -ACT_LENGTH).variant, worldAct('aube-des-dunes', 0).variant);
});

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

void test('a short jump landing in the entrance keeps the lower line; rolling in takes the skyway', async () => {
    const dt = 1 / 120,
        speed = 7.2;
    for (const fileName of levelFiles) {
        const level = await readLevel(fileName);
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
        assert.ok(
            landingX! >= SKYWAY_START && landingX! < SKYWAY_START + 4,
            `${level.id}: short jump must land inside the entrance (got ${landingX})`
        );
        assert.ok(groundedEntranceSteps >= 2, `${level.id}: exercise multiple grounded entrance steps`);
        assert.equal(skipSkywayRamp, false, `${level.id}: clear intent after leaving the entrance`);

        x = SKYWAY_START - 1;
        y = ground(x) + 0.45;
        route = 'ground';
        let entranceX = null as number | null;
        for (let step = 0; step < 150 && x < SKYWAY_START + 5; step++) {
            x += speed * dt;
            route = routeDecision(level, x, ground(x), y, false, route);
            if (route === 'skyway' && entranceX === null) entranceX = x;
            y = (route === 'skyway' ? skywayHeight(level, x, ground(x))! : ground(x)) + 0.45;
        }
        assert.ok(
            entranceX! >= SKYWAY_START && entranceX! < SKYWAY_START + 4,
            `${level.id}: unjumped route should switch inside the entrance`
        );
        assert.equal(route, 'skyway', `${level.id}: unjumped ramp must take the upper line`);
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
            assert.ok(line.every((x, index) => index === 0 || x > line[index - 1]));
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

// ---------------------------------------------------------------------------
// Horizons 3.0 Flow V1 — pump / momentum / launch (pure rules; the runtime
// replays are in journey-features.test.ts).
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
    assert.equal(travelProfile(undefined as unknown as string), FLOW);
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

void test('combo chain: flips and relics build a capped multiplier, grounded grace banks pending × multiplier', () => {
    const combo = createCombo();
    assert.equal(comboActive(combo), false);
    assert.equal(comboValue(combo), 0);
    // A single clean flip starts the chain at ×1.
    assert.equal(extendCombo(combo, FLIP_LINKS, FLIP_POINTS), 1);
    assert.equal(combo.grace, COMBO_GRACE);
    // A relic taken while live pushes it to ×2 (3 links).
    assert.equal(extendCombo(combo, PICKUP_LINKS, 100), 2);
    assert.equal(comboValue(combo), (FLIP_POINTS + 100) * 2);
    // Air time never consumes the window; grounded time does.
    assert.equal(tickCombo(combo, 5, false), null);
    assert.equal(combo.grace, COMBO_GRACE);
    let banked = null;
    let elapsed = 0;
    while (!banked && elapsed < 5) {
        banked = tickCombo(combo, 1 / 120, true);
        elapsed += 1 / 120;
    }
    assert.ok(Math.abs(elapsed - COMBO_GRACE) < 0.02, `banked after ${elapsed}s`);
    assert.deepEqual(banked, { points: 700, multiplier: 2, links: 3 });
    assert.equal(comboActive(combo), false);
    // Any action refreshes the window, so steady chaining never banks.
    extendCombo(combo, SKYWAY_LINKS);
    for (let index = 0; index < 20; index++) {
        assert.equal(tickCombo(combo, COMBO_GRACE * 0.9, true), null);
        extendCombo(combo, FLIP_LINKS, FLIP_POINTS);
    }
    assert.equal(comboMultiplier(combo), COMBO_MAX_MULTIPLIER);
    assert.equal(bankCombo(combo).points, 20 * FLIP_POINTS * COMBO_MAX_MULTIPLIER);
});

void test('combo loss clears pending points; landing bands keep clean, difficult and wipeout distinct', () => {
    const combo = createCombo();
    extendCombo(combo, FLIP_LINKS * 2, FLIP_POINTS * 2);
    const lost = loseCombo(combo);
    assert.equal(lost.points, FLIP_POINTS * 2 * 2);
    assert.equal(comboActive(combo), false);
    assert.equal(tickCombo(combo, 10, true), null);
    assert.equal(classifyLanding(1, 0.2), 'clean');
    assert.equal(classifyLanding(1, 1.2), 'ordinary');
    assert.equal(classifyLanding(0, 0.9), 'ordinary');
    assert.equal(classifyLanding(1, 1.6), 'difficult');
    assert.equal(classifyLanding(0, 2.1), 'difficult');
    assert.equal(classifyLanding(0, 2.4), 'wipeout');
    assert.equal(classifyLanding(2, Math.PI), 'wipeout');
    assert.equal(wipeoutSpeed(20), 11);
    assert.equal(wipeoutSpeed(9), SPEED_FLOOR);
    // The tumble always continues forward to an upright multiple of 2π.
    for (const angle of [-3.1, -2.3, 2.3, Math.PI]) {
        const end = angle - tumbleSpan(angle);
        assert.ok(tumbleSpan(angle) > 2 && tumbleSpan(angle) < 4.2);
        assert.ok(Math.abs(Math.sin(end)) < 1e-9 && Math.cos(end) > 0.999);
    }
});

// ---------------------------------------------------------------------------
// GAME-026 — « Les arches de lune » (biome kind 'ruins').

void test('biomeKind maps authored ids exactly and keeps the desert fallback', () => {
    assert.equal(biomeKind('aube-des-dunes'), 'desert');
    assert.equal(biomeKind('les-falaises-roses'), 'canyon');
    assert.equal(biomeKind('jardins-du-ciel'), 'oasis');
    assert.equal(biomeKind('arches-de-lune'), 'ruins');
    for (const unknown of ['unknown-level', '', undefined, 'toString', '__proto__', 'hasOwnProperty'])
        assert.equal(biomeKind(unknown), 'desert', `unknown id ${String(unknown)} keeps the historical fallback`);
    const names = new Set(Array.from({ length: 5 }, (_, act) => worldAct('arches-de-lune', act * ACT_LENGTH + 1).name));
    assert.deepEqual(
        [...names].sort(),
        [
            'Colonnade du silence',
            'Cour des lanternes',
            "Terrasses d'argent",
            'Veille des étoiles',
            'Aqueduc endormi',
        ].sort()
    );
    assert.ok([...Array(20).keys()].every((act) => worldAct('arches-de-lune', act * ACT_LENGTH).kind === 'ruins'));
});

void test('existing biomes keep their deterministic acts, rewards, relief and skyway after biomeKind', () => {
    // Values captured from the pre-GAME-026 WorldSequence.js (inline includes() chain).
    const snapshot: Record<string, [string, string, number[], number[]]> = {
        'aube-des-dunes': [
            '341020312421034',
            '-2,0,1 0,0,-2 1,1,0 0,1,-2 0,0,1',
            [0.6201042409, -0.1352856972, 0.0227897912],
            [1.2812803648, 7.4511159496, 6.606803014],
        ],
        'les-falaises-roses': [
            '320140312434012',
            '-2,1,-2 1,-2,0 1,-2,0 -2,1,0 0,-2,1',
            [0.7751303011, -0.1691071215, 0.028487239],
            [1.2941177338, 8.4230576148, 7.4977187552],
        ],
        'jardins-du-ciel': [
            '213042134030142',
            '-2,-2,-2 1,-2,0 1,-2,1 -2,0,0 0,1,1',
            [0.4960833927, -0.1082285578, 0.0182318329],
            [1.2812803648, 7.4511159496, 6.606803014],
        ],
    };
    for (const [id, [variants, rewards, relief, skyway]] of Object.entries(snapshot)) {
        assert.equal(
            Array.from({ length: 15 }, (_, act) => worldAct(id, act * ACT_LENGTH + 1).variant).join(''),
            variants,
            id
        );
        assert.equal(
            [1, 2, 3, 7, 40]
                .map((act) => [108, 124, 140].map((slot) => rewardOffset(id, act, slot)).join(','))
                .join(' '),
            rewards,
            id
        );
        [100, 1234.5, 5000.25].forEach((x, index) =>
            assert.ok(Math.abs(journeyRelief(id, x) - relief[index]) < 1e-9, `${id} relief ${x}`)
        );
        [70, 112, 2530].forEach((x, index) =>
            assert.ok(Math.abs(skywayHeight({ id }, x, 0.5)! - skyway[index]) < 1e-9, `${id} skyway ${x}`)
        );
    }
    // The new biome uses its own salt, so its shuffles and reward rhythm differ from every other biome.
    const ruins = Array.from({ length: 15 }, (_, act) => worldAct('arches-de-lune', act * ACT_LENGTH + 1).variant).join(
        ''
    );
    assert.ok(Object.values(snapshot).every(([variants]) => variants !== ruins));
    // Relief amplitude .7 relative to the desert's 1.0 at the same world x.
    for (const x of [100, 1234.5, 5000.25])
        assert.ok(Math.abs(journeyRelief('arches-de-lune', x) - journeyRelief('aube-des-dunes', x) * 0.7) < 1e-12);
});

// Grounded run with no input, following the runtime step() rules for the lower
// line (a rider who chose the terraces instead of the aqueduct).
// Default: the historical passive ride (ZEN_FLOW is the pre-Flow physics: 7.2
// floor, 0.22 friction), a terrain-design budget. `pumping` holds all the way
// (Flow V1's no-jump gesture) under `profile`.
function lowerLineRun(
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

const RUINS_STEP_EDGES = [14, 68, 88, 152, 174];

void test('arches-de-lune: terraces keep readable step edges and a moderate maximum slope', async () => {
    const level = await readLevel('arches-de-lune.json');
    assert.equal(biomeKind(level.id), 'ruins');
    assert.equal(level.length, 232);
    assert.equal(level.difficulty, 4);
    for (const lap of [0, 1, 12, 57]) {
        for (const edge of RUINS_STEP_EDGES) {
            const x: number = lap * level.length + edge;
            const drop = terrainHeight(level, x) - terrainHeight(level, x + 5);
            assert.ok(drop >= 1.6, `lap ${lap}: step at ${edge} should drop clearly (got ${drop.toFixed(2)})`);
            assert.ok(
                Math.abs(terrainSlope(level, x - 1)) < 0.25,
                `lap ${lap}: the edge at ${edge} is approached from a terrace`
            );
        }
    }
    let maxSlope = 0;
    for (let x = 0; x < level.length * 30; x += 0.1) maxSlope = Math.max(maxSlope, Math.abs(terrainSlope(level, x)));
    assert.ok(maxSlope < 0.8, `ruins steps stay gentler than canyon/oasis (got ${maxSlope.toFixed(3)})`);
});

void test('floor-speed time on the lower line stays at or under 4.5 s per lap in every biome', async () => {
    for (const fileName of levelFiles) {
        const level = await readLevel(fileName);
        const laps = lowerLineRun(level, 40);
        const worst = Math.max(...laps);
        assert.ok(
            worst <= 4.5,
            `${level.id}: ${worst.toFixed(2)} s at the 7.2 u/s floor on lap ${laps.indexOf(worst)}`
        );
        // Flow V1: a rider who simply keeps diving (no jump) never sits at the Libre floor for long either.
        const pumped = Math.max(...lowerLineRun(level, 40, null, { profile: FLOW, pumping: true }));
        assert.ok(pumped <= 4.5, `${level.id}: pumping rider ${pumped.toFixed(2)} s per lap at the Flow floor`);
    }
    // Guard against a vacuous measure: the untuned GAME-026 draft profile (long flat
    // crests, 24-unit climb 108→132) spends over 5 s per lap at the floor.
    const draft = [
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

void test('arches-de-lune: early and grounded rewards are collected by an unjumped lower-line ride', async () => {
    const level = await readLevel('arches-de-lune.json');
    const placed: { x: number; y: number; lap: number; number: number }[] = [];
    for (let lap = 0; lap < 14; lap++)
        level.pickups.forEach((pickup, number) => {
            const x = lap * level.length + pickup.x;
            placed.push({ x, y: terrainHeight(level, x) + Math.min(pickup.y * 0.43, 2.2) + 0.35, lap, number });
        });
    const collected = new Set<string>();
    // Same proximity rule as Journey.razor.js step(); authored relics have no route restriction.
    lowerLineRun(level, 14, (x, y) => {
        for (const pickup of placed)
            if (Math.abs(pickup.x - x) <= 0.7 && Math.abs(pickup.y - y) <= 1.25)
                collected.add(`${pickup.lap}:${pickup.number}`);
    });
    for (const lap of [0, 1, 12, 13]) {
        const numbers = level.pickups.map((_, number) => number).filter((number) => collected.has(`${lap}:${number}`));
        assert.deepEqual(numbers.slice(0, 2), [0, 1], `lap ${lap}: the first two relics need no jump`);
        assert.deepEqual(numbers, [0, 1, 4, 5, 8], `lap ${lap}: grounded relics only, elevated ones need a jump`);
    }
});

void test('arches-de-lune: every elevated relic is reachable by a lower-line jump at several charges and speeds', async () => {
    const level = await readLevel('arches-de-lune.json');
    const ground = (x: number) => terrainHeight(level, x);
    const elevated = level.pickups.filter((pickup) => pickup.y * 0.43 + 0.35 - 0.45 > 1.25);
    assert.deepEqual(
        elevated.map((pickup) => pickup.x),
        [65.5, 85.5, 149.5, 171.5]
    );
    for (const pickup of elevated) {
        const edge = RUINS_STEP_EDGES.find((x) => x > pickup.x);
        assert.equal(edge! - pickup.x, 2.5, 'elevated relics sit 2.5 units before a step edge');
    }
    const dt = 1 / 120;
    // Mirrors jump() and the airborne branch of step(): launch speed and vertical impulse from the charge.
    const collects = (targetX: number, targetY: number, launchX: number, speed: number, charge: number) => {
        const slope = terrainSlope(level, launchX);
        const aheadSlope = terrainSlope(level, launchX + launchSpeed(speed, charge) * JUMP_LOOKAHEAD);
        let x = launchX,
            y = ground(x) + 0.45,
            vy = launchVelocity(speed, slope, charge, aheadSlope);
        speed = launchSpeed(speed, charge);
        for (let step = 0; step < 600; step++) {
            const previousX = x;
            speed = nextTravelSpeed(speed, 0, false, dt);
            x += speed * dt;
            vy -= 20 * dt;
            y += vy * dt;
            if (Math.abs(targetX - x) <= 0.7 && Math.abs(targetY - y) <= 1.25) return true;
            const prevY = y - (vy + 20 * dt) * dt;
            if (landingRoute(level, x, prevY, y, vy, ground(x), { previousX, previousGroundHeight: ground(previousX) }))
                return false;
        }
        return false;
    };
    for (const lap of [0, 1, 12]) {
        for (const pickup of elevated) {
            const x = lap * level.length + pickup.x;
            const y = ground(x) + Math.min(pickup.y * 0.43, 2.2) + 0.35;
            for (const speed of [7.2, 10, 13, 16]) {
                let combinations = 0;
                for (const charge of [0, 0.25, 0.5, 0.75, 1]) {
                    let reachable = 0;
                    for (let distance = 0.25; distance <= 12; distance += 0.25)
                        if (collects(x, y, x - distance, speed, charge)) reachable++;
                    assert.ok(
                        reachable >= 6,
                        `lap ${lap} relic ${pickup.x}: charge ${charge} at ${speed} u/s needs a launch window`
                    );
                    combinations += reachable;
                }
                assert.ok(
                    combinations >= 60,
                    `lap ${lap} relic ${pickup.x} at ${speed} u/s: ${combinations} launch combinations`
                );
            }
        }
    }
});

// ---------------------------------------------------------------------------
// GAME-028 / ISS-022 — rising ground resolves as a landing, never a pass-through.
// `flight` mirrors runtime/Simulation.js jump() and the airborne branch of step()
// with the same pure functions (launchVelocity, launchSpeed, nextTravelSpeed,
// landingRoute, skywayHeight); only the 3-line integrator is restated.
// `legacy` replays the pre-fix rules (no contact while rising, flat impulse) to
// prove the sweep is not vacuous.
const FLIGHT_DT = 1 / 120;
const PENETRATION_EPSILON = 1e-9;

interface FlightOptions {
    x: number;
    y?: number;
    speed: number;
    charge?: number;
    route?: string;
    vy?: number;
    legacy?: boolean;
}
interface Landed {
    landing: 'skyway' | 'ground';
    airTime: number;
    correction: number;
    stepTravel: number;
    maxPenetration: number;
    vy: number;
    x: number;
    speed: number;
}
interface Missed {
    landing: null;
    airTime: number;
    maxPenetration: number;
}

function flight(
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
    const ground = (x: number) => terrainHeight(level, x);
    const deck = (x: number) => skywayHeight(level, x, ground(x));
    const surface = (x: number) => (route === 'skyway' ? (deck(x) ?? ground(x)) : ground(x));
    const slopeAt = (x: number) => (surface(x + 0.25) - surface(x - 0.25)) * 2;
    let x = launchX,
        y = launchY ?? surface(launchX) + 0.45,
        speed = startSpeed,
        vy = rollOffVy;
    let skipSkywayRamp = false;
    if (vy === undefined) {
        const forkDistance = SKYWAY_START - (launchX % ACT_LENGTH);
        skipSkywayRamp = route === 'ground' && forkDistance >= -4 && forkDistance <= 32;
        const slope = slopeAt(x);
        vy = legacy
            ? 9 + charge * 5.8 + Math.max(0, -slope) * 1.4 + Math.min(2, speed * 0.07)
            : launchVelocity(speed, slope, charge, launchAheadSlope(slopeAt, x, launchSpeed(speed, charge)));
        speed = launchSpeed(speed, charge);
    }
    // A roll-off keeps the y of the last deck step (as step() does), so it may
    // start a few mm under the ground at the new x; the first contact absorbs it.
    const startOverlap = Math.max(0, ground(launchX) + 0.45 - y);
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
        const lower = ground(x);
        const previousY = y - (vy + gravity * FLIGHT_DT) * FLIGHT_DT;
        const landing =
            legacy && vy >= 0
                ? null
                : landingRoute(level, x, previousY, y, vy, lower, {
                      previousX,
                      previousGroundHeight: ground(previousX),
                      skipSkywayRamp,
                  });
        if (landing) {
            const contact = (landing === 'skyway' ? deck(x)! : lower) + 0.45;
            const previousContact = (landing === 'skyway' ? deck(previousX)! : ground(previousX)) + 0.45;
            // One step of relative travel: the most a swept contact can overlap.
            const stepTravel =
                Math.abs(vy) * FLIGHT_DT + Math.abs(contact - previousContact) + (step === 0 ? startOverlap : 0);
            return { landing, airTime, correction: contact - y, stepTravel, maxPenetration, vy, x, speed };
        }
        maxPenetration = Math.max(maxPenetration, lower + 0.45 - y);
        const upper = deck(x),
            previousUpper = deck(previousX);
        // The deck is one-way: once above it, a rider may not end a step below it.
        if (
            route === 'skyway' &&
            upper !== null &&
            previousUpper !== null &&
            previousY >= previousUpper + 0.45 &&
            y < upper + 0.45
        )
            maxPenetration = Math.max(maxPenetration, upper + 0.45 - y);
    }
    return { landing: null, airTime, maxPenetration };
}

// A visible snap is at most 0.4 u up to the old 28 u/s cap; above it (Flow V1)
// one step of relative travel grows with speed (0.33 u of travel per step at
// 40 u/s): 0.6 u, still under a sixth of the rider's height and one frame.
const visibleSnap = (speed: number | undefined) => ((speed ?? 0) > 28 ? 0.6 : 0.4);

function assertHonestLanding(result: Landed | Missed, label: string): asserts result is Landed {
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

void test('airborne sweep: no rider sinks into rising ground or a deck and no landing snaps, in every biome', async () => {
    for (const fileName of levelFiles) {
        const level = await readLevel(fileName);
        let flights = 0,
            risingContacts = 0,
            shortFlights = 0,
            skywayLandings = 0,
            worstSnap = 0,
            legacyWorst = 0;
        // Ground launches over four acts (acts and laps drift apart, so every
        // terrace meets every part of the fork, ramp and deck).
        for (let launchX = 0.5; launchX < ACT_LENGTH * 4; launchX += 2.7) {
            for (const speed of [7.2, 13, 20, 28, 40]) {
                for (const charge of [0, 0.5, 1]) {
                    const result = flight(level, { x: launchX, speed, charge });
                    const label = `${level.id} ground x=${launchX} v=${speed} c=${charge}`;
                    assertHonestLanding(result, label);
                    // A press always produces a readable hop: never swallowed by a slope.
                    assert.ok(result.airTime >= 0.1, `${label}: jump eaten after ${result.airTime.toFixed(3)} s`);
                    flights++;
                    if (result.airTime < 0.25) shortFlights++;
                    if (result.vy > 0) risingContacts++;
                    if (result.landing === 'skyway') skywayLandings++;
                    if (speed <= 28) worstSnap = Math.max(worstSnap, result.correction);
                    if (charge === 0 && speed === 13)
                        legacyWorst = Math.max(
                            legacyWorst,
                            flight(level, { x: launchX, speed, legacy: true }).maxPenetration
                        );
                }
            }
        }
        // Launches from the upper deck (route 'skyway'), including its undulation and exit ramp.
        for (let act = 0; act < 3; act++) {
            for (let local = SKYWAY_START + 2; local < SKYWAY_END - 1; local += 4.5) {
                for (const speed of [7.2, 12, 18, 24, 40]) {
                    for (const charge of [0, 0.5, 1]) {
                        const result = flight(level, { x: act * ACT_LENGTH + local, speed, charge, route: 'skyway' });
                        assertHonestLanding(
                            result,
                            `${level.id} deck act ${act} local ${local} v=${speed} c=${charge}`
                        );
                        assert.ok(result.airTime >= 0.2);
                        if (speed <= 28) worstSnap = Math.max(worstSnap, result.correction);
                    }
                }
            }
        }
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
