import assert from 'node:assert/strict';
import { test } from 'node:test';
import type * as ThreeModule from 'three/webgpu';
import type { JourneyAssets } from '../../Scripts/journey/assets.ts';
import type { JourneyLevel } from '../../Scripts/journey/runtime/state.ts';
import { required } from '../../Scripts/shared/required.ts';
import { stubModules } from './support/stub-modules.ts';
import { readLevel } from './support/level-files.ts';
import { pierMatrices } from '../../Scripts/journey/scenery/ground.ts';

// Per-level pebble/pier InstancedMesh pools (scenery.ts). scenery.ts imports
// three from the browser import map; stub it with a minimal THREE whose Object3D
// composes matrices the way three r186 does (Euler XYZ -> quaternion -> TRS).
const threeStub = `
let counts = globalThis.__threeCounts = { InstancedMesh: 0, Object3D: 0 };
class Vector3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    setScalar(s) { return this.set(s, s, s); }
}
class Quaternion { constructor() { this.x = 0; this.y = 0; this.z = 0; this.w = 1; } }
class Euler {
    constructor(owner) { this.owner = owner; this.x = 0; this.y = 0; this.z = 0; }
    set(x, y, z) {
        this.x = x; this.y = y; this.z = z;
        const c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2);
        const s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
        const q = this.owner.quaternion;
        q.x = s1 * c2 * c3 + c1 * s2 * s3; q.y = c1 * s2 * c3 - s1 * c2 * s3;
        q.z = c1 * c2 * s3 + s1 * s2 * c3; q.w = c1 * c2 * c3 - s1 * s2 * s3;
        return this;
    }
}
class Matrix4 {
    constructor() { this.elements = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }
    compose(p, q, s) {
        const te = this.elements, x = q.x, y = q.y, z = q.z, w = q.w;
        const x2 = x + x, y2 = y + y, z2 = z + z, xx = x * x2, xy = x * y2, xz = x * z2;
        const yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
        te[0] = (1 - (yy + zz)) * s.x; te[1] = (xy + wz) * s.x; te[2] = (xz - wy) * s.x; te[3] = 0;
        te[4] = (xy - wz) * s.y; te[5] = (1 - (xx + zz)) * s.y; te[6] = (yz + wx) * s.y; te[7] = 0;
        te[8] = (xz + wy) * s.z; te[9] = (yz - wx) * s.z; te[10] = (1 - (xx + yy)) * s.z; te[11] = 0;
        te[12] = p.x; te[13] = p.y; te[14] = p.z; te[15] = 1;
        return this;
    }
    toArray(array = [], offset = 0) { for (let i = 0; i < 16; i++) array[offset + i] = this.elements[i]; return array; }
}
export class Object3D {
    constructor() {
        counts.Object3D++;
        this.position = new Vector3(); this.scale = new Vector3(1, 1, 1);
        this.quaternion = new Quaternion(); this.rotation = new Euler(this);
        this.matrix = new Matrix4(); this.children = []; this.parent = null;
        this.userData = {}; this.visible = true; this.frustumCulled = true; this.name = '';
    }
    updateMatrix() { this.matrix.compose(this.position, this.quaternion, this.scale); }
    add(...objects) { for (const o of objects) { o.parent = this; this.children.push(o); } return this; }
    remove(o) { const i = this.children.indexOf(o); if (i >= 0) this.children.splice(i, 1); o.parent = null; return this; }
    clone() { const c = new this.constructor(); c.name = this.name; c.geometry = this.geometry; c.material = this.material; return c; }
    traverse(fn) { fn(this); for (const c of this.children) c.traverse(fn); }
}
export class Group extends Object3D { constructor() { super(); this.isGroup = true; } }
export class Mesh extends Object3D {
    constructor(geometry, material) { super(); this.isMesh = true; this.geometry = geometry; this.material = material; }
}
export class InstancedMesh extends Mesh {
    constructor(geometry, material, count) {
        super(geometry, material);
        counts.InstancedMesh++;
        this.isInstancedMesh = true; this.count = count;
        const attribute = { array: new Float32Array(count * 16), version: 0 };
        Object.defineProperty(attribute, 'needsUpdate', { set(v) { if (v) this.version++; } });
        this.instanceMatrix = attribute;
    }
    setMatrixAt(index, matrix) { matrix.toArray(this.instanceMatrix.array, index * 16); }
    computeBoundingSphere() {}
}
`;
stubModules({ 'three/webgpu': threeStub });
const THREE: typeof ThreeModule = await import('three/webgpu');
const {
    pebbleMatrices,

    PEBBLES_PER_CHUNK,
    createChunkInstancePool,
    fillChunkInstancePool,
    createSceneryChunk,
} = await import('../../Scripts/journey/scenery.ts');
const { ACT_LENGTH, skywayHeight, forkOfAct, actLayout } = await import('../../Scripts/journey/world-sequence.ts');
const { terrainHeight, seededLevel } = await import('../../Scripts/journey/terrain.ts');
const { liveChunkRange } = await import('../../Scripts/journey/runtime/world/live-chunks.ts');

const CHUNK_SIZE = 48;
const threeCounts = () =>
    (globalThis as unknown as { __threeCounts: { InstancedMesh: number; Object3D: number } }).__threeCounts;
type HeightAt = (x: number) => number;
type Chunk = ThreeModule.Object3D;
const arches = await readLevel('arches-de-lune');
const dunes = await readLevel('aube-des-dunes');

const bits = (array: { buffer: ArrayBufferLike; byteOffset: number; length: number }) =>
    Array.from(new Uint32Array(array.buffer, array.byteOffset, array.length));
const chunkOf = (level: JourneyLevel, index: number) => {
    const start = index * CHUNK_SIZE,
        heightAt = (x: number) => terrainHeight(level, x);
    return {
        userData: {
            pebbleMatrices: pebbleMatrices(start, CHUNK_SIZE, heightAt),
            pierMatrices: pierMatrices(level, start, start + CHUNK_SIZE, heightAt),
        },
    } as unknown as Chunk;
};
const template = () =>
    ({ geometry: { userData: {} }, material: { userData: {} } }) as unknown as ThreeModule.Mesh<
        ThreeModule.BufferGeometry,
        ThreeModule.Material
    >;

// Where an instance stands, and how tall it is, in the matrices of a chunk.
const instancesOf = (matrices: Float32Array) =>
    Array.from({ length: matrices.length / 16 }, (_, index) => {
        const at = (cell: number) => required(matrices[index * 16 + cell], 'matrix cell');
        return { x: at(12), y: at(13), tall: Math.hypot(at(4), at(5), at(6)) };
    });

void test('the pebbles of a chunk lie on the sand, at the same places each time', () => {
    for (const level of [dunes, arches]) {
        const heightAt: HeightAt = (x) => terrainHeight(level, x);
        for (const index of [0, 1, 7, 250, 4000]) {
            const start = index * CHUNK_SIZE;
            const matrices = pebbleMatrices(start, CHUNK_SIZE, heightAt);
            assert.deepEqual(matrices, pebbleMatrices(start, CHUNK_SIZE, heightAt));
            const pebbles = instancesOf(matrices);
            assert.equal(pebbles.length, PEBBLES_PER_CHUNK);
            for (const { x, y } of pebbles) {
                assert.ok(x >= start && x < start + CHUNK_SIZE);
                assert.ok(Math.abs(y - heightAt(x)) < 0.3, `${level.id}, chunk ${index}: ${y} over ${heightAt(x)}`);
            }
        }
    }
});

void test('the piers of the ruins go from under the sand to the deck, four per chunk at most', () => {
    const heightAt: HeightAt = (x) => terrainHeight(arches, x);
    let piers = 0;
    for (let index = 0; index < 400; index++) {
        const start = index * CHUNK_SIZE;
        const matrices = pierMatrices(arches, start, start + CHUNK_SIZE, heightAt);
        if (!matrices) continue;
        const found = instancesOf(matrices);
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

void test('streamed chunks fill one pool in chunk order with exact matrices and count', () => {
    const pebbles = createChunkInstancePool(template(), 5 * PEBBLES_PER_CHUNK, 'Journey_pebbles', 'pebbleMatrices');
    const piers = createChunkInstancePool(template(), 30, 'Aqueduct_piers', 'pierMatrices');
    assert.equal(pebbles.mesh.frustumCulled, false);
    assert.equal(pebbles.mesh.count, 0);
    assert.equal(pebbles.mesh.visible, false);
    const chunks = new Map<number, Chunk>();
    const pebbleArray = pebbles.mesh.instanceMatrix.array,
        pierArray = piers.mesh.instanceMatrix.array;
    // Same streaming rule as world.ts updateChunks, with insertion order scrambled
    // by rebuilding like resetPlayer of simulation.ts does.
    for (let current = 0; current < 120; current++) {
        if (current === 60) chunks.clear();
        for (let index = Math.max(0, liveChunkRange(current).first); index <= liveChunkRange(current).last; index++) {
            if (!chunks.has(index)) chunks.set(index, chunkOf(arches, index));
        }
        for (const index of chunks.keys()) if (index < current - 2 || index > current + 2) chunks.delete(index);
        fillChunkInstancePool(pebbles, chunks);
        fillChunkInstancePool(piers, chunks);
        const live = [...chunks.keys()].sort((a, b) => a - b);
        const written = (key: string) => live.flatMap((index) => bits(chunkOf(arches, index).userData[key] ?? []));
        assert.equal(pebbles.mesh.count, live.length * 36);
        assert.deepEqual(
            bits(pebbleArray.subarray(0, pebbles.mesh.count * 16)),
            written('pebbleMatrices'),
            `pebbles @${current}`
        );
        const expectedPiers = written('pierMatrices');
        assert.equal(piers.mesh.count * 16, expectedPiers.length);
        assert.deepEqual(bits(pierArray.subarray(0, piers.mesh.count * 16)), expectedPiers, `piers @${current}`);
        assert.equal(piers.mesh.visible, piers.mesh.count > 0);
        assert.deepEqual(pebbles.order, live);
    }
    // The instance buffers are never reallocated.
    assert.equal(pebbles.mesh.instanceMatrix.array, pebbleArray);
    assert.equal(piers.mesh.instanceMatrix.array, pierArray);
});

void test('pool refills allocate no three objects or buffers and clamp at capacity', () => {
    const pool = createChunkInstancePool(template(), 5 * PEBBLES_PER_CHUNK, 'Journey_pebbles', 'pebbleMatrices');
    const chunks = new Map<number, Chunk>();
    for (let index = 0; index < 5; index++) chunks.set(index, chunkOf(dunes, index));
    fillChunkInstancePool(pool, chunks);
    const before = { ...threeCounts() };
    const version = pool.mesh.instanceMatrix.version;
    for (let i = 0; i < 1000; i++) fillChunkInstancePool(pool, chunks);
    assert.deepEqual(threeCounts(), before);
    assert.equal(pool.mesh.instanceMatrix.version, version + 1000);
    assert.equal(pool.mesh.count, 180);
    // A sixth chunk (never live in the game) is clamped, not written out of bounds.
    chunks.set(5, chunkOf(dunes, 5));
    fillChunkInstancePool(pool, chunks);
    assert.equal(pool.mesh.count, 180);
    chunks.clear();
    fillChunkInstancePool(pool, chunks);
    assert.equal(pool.mesh.count, 0);
    assert.equal(pool.mesh.visible, false);
});

void test('a chunk range limits the pool to the visible chunks, in order', () => {
    const pool = createChunkInstancePool(template(), 5 * PEBBLES_PER_CHUNK, 'Journey_pebbles', 'pebbleMatrices');
    const chunks = new Map<number, Chunk>();
    for (const index of [9, 7, 8, 10, 6]) chunks.set(index, chunkOf(arches, index));
    fillChunkInstancePool(pool, chunks, 7, 8);
    assert.deepEqual(pool.order, [7, 8]);
    assert.equal(pool.mesh.count, 72);
    assert.deepEqual(bits(pool.mesh.instanceMatrix.array.subarray(0, 72 * 16)), [
        ...bits(chunkOf(arches, 7).userData['pebbleMatrices']),
        ...bits(chunkOf(arches, 8).userData['pebbleMatrices']),
    ]);
    fillChunkInstancePool(pool, chunks, 11, 12);
    assert.equal(pool.mesh.count, 0);
    assert.equal(pool.mesh.visible, false);
    fillChunkInstancePool(pool, chunks);
    assert.deepEqual(pool.order, [6, 7, 8, 9, 10]);
});

void test('pool marks the GLB template as shared so chunk and scene teardown skip it', () => {
    const asset = template();
    createChunkInstancePool(asset, 30, 'Aqueduct_piers', 'pierMatrices');
    assert.equal(asset.geometry.userData['sharedJourneyAsset'], true);
    assert.equal(asset.material.userData['sharedJourneyAsset'], true);
});

void test('ruins scenery chunks carry pier matrices instead of their own InstancedMesh', () => {
    const named = new Map<string, ThreeModule.Group>();
    const node = (name: string) => {
        if (!named.has(name)) {
            const group = new THREE.Group();
            group.name = required(name.split('_')[0], 'scenery chunk name');
            const mesh = new THREE.Mesh(
                { userData: {} } as unknown as ThreeModule.BufferGeometry,
                { userData: {} } as unknown as ThreeModule.Material
            );
            group.add(mesh);
            group.clone = () => {
                const copy = new THREE.Group();
                copy.name = group.name;
                return copy;
            };
            named.set(name, group);
        }
        return named.get(name) as ThreeModule.Group;
    };
    const assets = {
        landscape: Object.assign(new THREE.Group(), { getObjectByName: node }),
        scenery: Object.assign(new THREE.Group(), { getObjectByName: node }),
    } as unknown as JourneyAssets;
    const before = threeCounts().InstancedMesh;
    let withPiers = 0;
    for (let index = 0; index < 30; index++) {
        const start = index * CHUNK_SIZE,
            end = start + CHUNK_SIZE,
            heightAt: HeightAt = (x) => terrainHeight(arches, x);
        const group = createSceneryChunk(arches, start, end, heightAt, assets);
        let instanced = 0;
        group.traverse((object) => {
            if ((object as ThreeModule.InstancedMesh).isInstancedMesh) instanced++;
        });
        assert.equal(instanced, 0);
        const expected = pierMatrices(arches, start, end, heightAt);
        if (expected) withPiers++;
        assert.deepEqual(
            group.userData['pierMatrices'] && bits(group.userData['pierMatrices']),
            expected && bits(expected)
        );
    }
    assert.ok(withPiers > 5);
    assert.equal(threeCounts().InstancedMesh, before);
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
    const named = new Map<string, ThreeModule.Group>();
    const node = (name: string) => {
        if (!named.has(name)) {
            const group = new THREE.Group();
            group.name = name;
            group.add(
                new THREE.Mesh(
                    { userData: {} } as unknown as ThreeModule.BufferGeometry,
                    { userData: {} } as unknown as ThreeModule.Material
                )
            );
            group.clone = () => {
                const copy = new THREE.Group();
                copy.name = group.name;
                return copy;
            };
            named.set(name, group);
        }
        return named.get(name) as ThreeModule.Group;
    };
    const assets = {
        landscape: Object.assign(new THREE.Group(), { getObjectByName: node }),
        scenery: Object.assign(new THREE.Group(), { getObjectByName: node }),
    } as unknown as JourneyAssets;
    const level = seededLevel(arches, 4242) as JourneyLevel;
    let piers = 0,
        cairns = 0,
        markers = 0,
        steps = 0,
        noFork = 0;
    for (let index = 0; index < 150; index++) {
        const start = index * CHUNK_SIZE,
            end = start + CHUNK_SIZE,
            heightAt: HeightAt = (x) => terrainHeight(level, x);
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
