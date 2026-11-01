import assert from 'node:assert/strict';
import { test } from 'node:test';
import { terrainHeight, terrainSlope } from '../../Scripts/journey/Terrain.ts';
import {
    ACT_LENGTH,
    JUMP_LOOKAHEAD,
    biomeKind,
    journeyRelief,
    landingRoute,
    launchSpeed,
    launchVelocity,
    nextTravelSpeed,
    rewardOffset,
    skywayHeight,
    worldAct,
} from '../../Scripts/journey/WorldSequence.ts';
import { lowerLineRun, readLevel } from './journey-core-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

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
            assert.ok(
                Math.abs(journeyRelief(id, x) - required(relief[index], 'relief[index]')) < 1e-9,
                `${id} relief ${x}`
            )
        );
        [70, 112, 2530].forEach((x, index) =>
            assert.ok(
                Math.abs(skywayHeight({ id }, x, 0.5)! - required(skyway[index], 'skyway[index]')) < 1e-9,
                `${id} skyway ${x}`
            )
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
