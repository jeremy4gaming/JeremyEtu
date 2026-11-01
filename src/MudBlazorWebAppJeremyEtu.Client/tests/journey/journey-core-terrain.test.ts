import assert from 'node:assert/strict';
import { test } from 'node:test';
import { terrainHeight, terrainSlope } from '../../Scripts/journey/Terrain.ts';
import {
    createRenderQuality,
    maximumPixelRatio,
    measureRenderQuality,
    resetRefreshEstimate,
} from '../../Scripts/journey/RenderQuality.ts';
import { ACT_LENGTH, hash, worldAct } from '../../Scripts/journey/WorldSequence.ts';
import { levelFiles, readLevel } from './journey-core-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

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
            level.pickups.every(
                (pickup, index) => index === 0 || pickup.x > required(level.pickups[index - 1], 'pickups[index - 1]').x
            ),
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
        const at = (index: number) => required(order[index], `order[${index}]`);
        for (let position = 4; position > 0; position--) {
            const swap = Math.floor(hash(phrase * 5 + position, salt) * (position + 1));
            [order[position], order[swap]] = [at(swap), at(position)];
        }
        if (phrase > 0) {
            const previous = referenceOrder(phrase - 1, salt);
            if (at(0) === previous[4]) [order[0], order[1]] = [at(1), at(0)];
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
