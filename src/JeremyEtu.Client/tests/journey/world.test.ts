// The scenery of the chunks: pebbles, piers, markers and cairns, and the pools that draw the first two.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, type Mesh, type Object3D } from 'three/webgpu';
import type { JourneyAssets } from '../../Scripts/journey/assets.ts';
import type { JourneyLevel } from '../../Scripts/journey/runtime/state.ts';
import { liveChunkRange } from '../../Scripts/journey/runtime/world/live-chunks.ts';
import {
    createChunkInstancePool,
    createSceneryChunk,
    fillChunkInstancePool,
    pebbleMatrices,
    PEBBLES_PER_CHUNK,
} from '../../Scripts/journey/scenery.ts';
import { pierMatrices } from '../../Scripts/journey/scenery/ground.ts';
import { seededLevel, terrainHeight } from '../../Scripts/journey/terrain.ts';
import { ACT_LENGTH, actLayout, forkOfAct, skywayHeight } from '../../Scripts/journey/world-sequence.ts';
import { required } from '../../Scripts/shared/required.ts';
import { instancesIn } from './support/instances.ts';
import { readLevel } from './support/level-files.ts';
import { readModel } from './support/models.ts';

const CHUNK_SIZE = 48;
const arches = await readLevel('arches-de-lune');
const dunes = await readLevel('aube-des-dunes');
const scenery = await readModel('scenery');
const assets = { scenery } as JourneyAssets;
const pebble = scenery.getObjectByName('Pebble')?.children[0] as Mesh;
const pier = scenery.getObjectByName('RuinsPier')?.children[0] as Mesh;

const chunkOf = (level: JourneyLevel, index: number) => {
    const start = index * CHUNK_SIZE,
        heightAt = (x: number) => terrainHeight(level, x);
    return Object.assign(new Group(), {
        userData: {
            pebbleMatrices: pebbleMatrices(start, CHUNK_SIZE, heightAt),
            pierMatrices: pierMatrices(level, start, start + CHUNK_SIZE, heightAt),
        },
    });
};
const pebblePool = () => createChunkInstancePool(pebble, 5 * PEBBLES_PER_CHUNK, 'Journey_pebbles', 'pebbleMatrices');
/** What the pool draws. */
const drawn = ({ mesh }: ReturnType<typeof pebblePool>) => mesh.instanceMatrix.array.slice(0, mesh.count * 16);
/** What these chunks bring, one after the other. */
const brought = (chunks: readonly Object3D[], key: string) =>
    Float32Array.from(chunks.flatMap(({ userData }) => Array.from<number>(userData[key] ?? [])));

/** Where the instances are, and how tall. */
const standing = (matrices: Float32Array) =>
    instancesIn(matrices).map(({ position: { x, y }, scale }) => ({ x, y, tall: scale.y }));

void test('the pebbles of a chunk lie on the sand, at the same places each time', () => {
    for (const level of [dunes, arches]) {
        const heightAt = (x: number) => terrainHeight(level, x);
        for (const index of [0, 1, 7, 250, 4000]) {
            const start = index * CHUNK_SIZE;
            const matrices = pebbleMatrices(start, CHUNK_SIZE, heightAt);
            assert.deepEqual(matrices, pebbleMatrices(start, CHUNK_SIZE, heightAt));
            const pebbles = standing(matrices);
            assert.equal(pebbles.length, PEBBLES_PER_CHUNK);
            for (const { x, y } of pebbles) {
                assert.ok(x >= start && x < start + CHUNK_SIZE);
                assert.ok(Math.abs(y - heightAt(x)) < 0.3, `${level.id}, chunk ${index}: ${y} over ${heightAt(x)}`);
            }
        }
    }
});

void test('the piers of the ruins go from under the sand to the deck, four per chunk at most', () => {
    const heightAt = (x: number) => terrainHeight(arches, x);
    let piers = 0;
    for (let index = 0; index < 400; index++) {
        const start = index * CHUNK_SIZE;
        const matrices = pierMatrices(arches, start, start + CHUNK_SIZE, heightAt);
        if (!matrices) continue;
        const found = standing(matrices);
        // The pool has 30 places for the five chunks that live at once.
        assert.ok(found.length > 0 && found.length <= 4, `chunk ${index}: ${found.length}`);
        for (const { x, y, tall } of found) {
            const deck = required(skywayHeight(arches, x, heightAt(x)), 'deck');
            assert.ok(y < heightAt(x) && Math.abs(y + tall - deck) < 0.1, `pier at ${x}`);
        }
        piers += found.length;
    }
    assert.ok(piers > 400);
    assert.equal(pierMatrices(arches, 0, CHUNK_SIZE, heightAt), null, 'no deck, no pier');
});

void test('the ground continues left of the start, at the height of the first dune, in every biome', () => {
    assert.deepEqual(liveChunkRange(0), { first: -1, last: 2 });
    assert.deepEqual(liveChunkRange(1), { first: -1, last: 3 });
    assert.deepEqual(liveChunkRange(5), { first: 3, last: 7 });
    for (const level of [dunes, arches]) {
        for (const source of [level, seededLevel(level, 7, 'libre')]) {
            const start = terrainHeight(source, 0);
            assert.ok(Math.abs(terrainHeight(source, -0.01) - start) < 1e-6);
            assert.equal(terrainHeight(source, -CHUNK_SIZE), terrainHeight(source, -1));
        }
    }
});

void test('the chunks that live at once are drawn by one mesh, in their order', () => {
    const pebbles = pebblePool();
    const piers = createChunkInstancePool(pier, 30, 'Aqueduct_piers', 'pierMatrices');
    assert.ok(!pebbles.mesh.visible && pebbles.mesh.count === 0);
    const buffer = pebbles.mesh.instanceMatrix.array;
    const chunks = new Map<number, Object3D>();
    for (let current = 0; current < 120; current++) {
        // A new run builds them all again, in another order.
        if (current === 60) chunks.clear();
        const { first, last } = liveChunkRange(current);
        for (let index = first; index <= last; index++)
            if (!chunks.has(index)) chunks.set(index, chunkOf(arches, index));
        for (const index of chunks.keys()) if (index < first || index > last) chunks.delete(index);
        fillChunkInstancePool(pebbles, chunks);
        fillChunkInstancePool(piers, chunks);
        const live = [...chunks].sort(([a], [b]) => a - b).map(([, chunk]) => chunk);
        assert.deepEqual(drawn(pebbles), brought(live, 'pebbleMatrices'), `pebbles @${current}`);
        assert.deepEqual(drawn(piers), brought(live, 'pierMatrices'), `piers @${current}`);
        assert.equal(piers.mesh.visible, piers.mesh.count > 0);
    }
    assert.equal(pebbles.mesh.instanceMatrix.array, buffer, 'written again, never made again');
});

void test('the pool draws the chunks in view only, and never more than it has room for', () => {
    const pool = pebblePool();
    const chunks = new Map([9, 7, 8, 10, 6].map((index) => [index, chunkOf(arches, index)]));
    fillChunkInstancePool(pool, chunks, 7, 8);
    assert.deepEqual(drawn(pool), brought([chunkOf(arches, 7), chunkOf(arches, 8)], 'pebbleMatrices'));
    fillChunkInstancePool(pool, chunks, 11, 12);
    assert.ok(!pool.mesh.visible && pool.mesh.count === 0);
    // Six chunks never live at once.
    chunks.set(11, chunkOf(arches, 11));
    fillChunkInstancePool(pool, chunks);
    assert.equal(pool.mesh.count, 5 * PEBBLES_PER_CHUNK);
});

void test('the ruins only bring the places of their piers: the pool draws them', () => {
    const heightAt = (x: number) => terrainHeight(arches, x);
    let withPiers = 0;
    for (let start = 0; start < 30 * CHUNK_SIZE; start += CHUNK_SIZE) {
        const group = createSceneryChunk(arches, start, start + CHUNK_SIZE, heightAt, assets);
        const expected = pierMatrices(arches, start, start + CHUNK_SIZE, heightAt);
        assert.deepEqual(group.userData['pierMatrices'], expected);
        if (expected) withPiers++;
        group.traverse((object) => assert.ok(!('isInstancedMesh' in object)));
    }
    assert.ok(withPiers > 5);
    const desert = createSceneryChunk(dunes, 96, 144, (x) => terrainHeight(dunes, x), assets);
    assert.equal(desert.userData['pierMatrices'], undefined);
});

const MARKER_NAMES = ['DesertBanner_00', 'OasisLantern_03', 'CanyonStela_04'];
const assertPierOnFork = (level: JourneyLevel, x: number) => {
    const fork = forkOfAct(level, Math.floor(x / ACT_LENGTH));
    assert.ok(fork && x >= fork.start + fork.ramp - 1e-3 && x <= fork.end - fork.ramp - 4 + 1e-3, `pier at ${x}`);
    assert.ok(!fork.gaps.some((gap) => x > gap.x0 - 1 && x < gap.x1 + 1), `pier in a deck gap at ${x}`);
};
const assertMarkerOnFork = (level: JourneyLevel, x: number) => {
    const fork = forkOfAct(level, Math.floor((x + 9) / ACT_LENGTH));
    assert.ok(
        (fork && Math.abs(x - (fork.start - 9)) < 1e-9) ||
            forkOfAct(level, Math.floor((x - 2) / ACT_LENGTH)) ||
            forkOfAct(level, Math.floor((x - 16) / ACT_LENGTH)),
        `marker at ${x}`
    );
};

// On seeded terrain the piers follow each act's own fork
// (and skip its deck gaps), fork markers only appear where a fork exists, and
// generated ruins acts mark their 'step' phrase edges with cairns.
void test('seeded terrain: piers, fork markers and step cairns follow the generated acts', () => {
    const level = seededLevel(arches, 4242);
    let piers = 0,
        cairns = 0,
        markers = 0,
        steps = 0,
        noFork = 0;
    for (let index = 0; index < 150; index++) {
        const start = index * CHUNK_SIZE,
            end = start + CHUNK_SIZE,
            heightAt = (x: number) => terrainHeight(level, x);
        const group = createSceneryChunk(level, start, end, heightAt, assets);
        const matrices = group.userData['pierMatrices'];
        const pierCount = matrices ? matrices.length / 16 : 0;
        for (let i = 0; i < pierCount; i++) assertPierOnFork(level, matrices[i * 16 + 12]);
        piers += pierCount;
        for (const child of group.children) {
            const x = child.position.x;
            if (child.name === 'DesertCairn') cairns++;
            if (MARKER_NAMES.includes(child.name)) {
                assertMarkerOnFork(level, x);
                markers++;
            }
        }
    }
    for (let act = 1; act * ACT_LENGTH < 150 * CHUNK_SIZE; act++) {
        const layout = actLayout(level, act);
        assert.ok(layout);
        steps += layout.phrases.filter((p) => p.type === 'step').length;
        if (!forkOfAct(level, act)) noFork++;
    }
    assert.ok(piers > 40 && markers > 20, `piers ${piers}, markers ${markers}`);
    assert.ok(cairns >= steps && steps > 5, `cairns ${cairns} for ${steps} generated steps`);
    assert.ok(noFork >= 1, 'the sample includes an act without a fork');
});
