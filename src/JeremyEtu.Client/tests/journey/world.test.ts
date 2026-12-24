import assert from 'node:assert/strict';
import { test } from 'node:test';
import type * as ThreeModule from 'three/webgpu';
import type { JourneyAssets } from '../../Scripts/journey/assets.ts';
import type { JourneyLevel } from '../../Scripts/journey/runtime/state.ts';
import { required } from '../../Scripts/shared/required.ts';
import { stubModules } from './stub-modules.ts';
import { readLevel } from './level-files.ts';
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
const { ACT_LENGTH, SKYWAY_END, skywayHeight, forkOfAct, actLayout } =
    await import('../../Scripts/journey/world-sequence.ts');
const { terrainHeight, seededLevel } = await import('../../Scripts/journey/terrain.ts');
const { liveChunkRange } = await import('../../Scripts/journey/runtime/world/live-chunks.ts');

const CHUNK_SIZE = 48;
const threeCounts = () =>
    (globalThis as unknown as { __threeCounts: { InstancedMesh: number; Object3D: number } }).__threeCounts;
const NO_GEOMETRY = {} as unknown as ThreeModule.BufferGeometry;
const NO_MATERIAL = {} as unknown as ThreeModule.Material;
type HeightAt = (x: number) => number;
type Chunk = ThreeModule.Object3D;
const arches = await readLevel('arches-de-lune');
const dunes = await readLevel('aube-des-dunes');

// The first version of the per-chunk pebble block, kept as the reference (runtime/world.ts buildChunk).
function legacyPebbles(level: JourneyLevel, start: number) {
    const dummy = new THREE.Object3D();
    const pebbles = new THREE.InstancedMesh(NO_GEOMETRY, NO_MATERIAL, 36);
    for (let number = 0; number < 36; number++) {
        const x = start + (number * CHUNK_SIZE) / 36;
        dummy.position.set(x, terrainHeight(level, x) - 0.23, -2.9 - ((number * 7) % 10) * 0.4);
        dummy.scale.setScalar(0.45 + ((number * 11) % 9) * 0.08);
        dummy.rotation.set(number, number * 0.4, number * 0.9);
        dummy.updateMatrix();
        pebbles.setMatrixAt(number, dummy.matrix);
    }
    return pebbles.instanceMatrix.array;
}

// The first version of addAqueductPiers (scenery.ts), kept as the reference (matrices only).
const PIER_OFFSETS = [86, 98, 110, 122, 134, 146];
const FIRST_PIER_OFFSET = required(PIER_OFFSETS[0], 'PIER_OFFSETS[0]');
function legacyPiers(level: JourneyLevel, start: number, end: number, heightAt: HeightAt) {
    const scratch = new THREE.Object3D();
    let count = 0;
    const first = Math.max(0, Math.floor((start - SKYWAY_END) / ACT_LENGTH));
    for (let act = first; act * ACT_LENGTH + FIRST_PIER_OFFSET < end; act++) {
        for (const offset of PIER_OFFSETS) {
            const x = act * ACT_LENGTH + offset;
            if (x >= start && x < end) count++;
        }
    }
    if (count === 0) return null;
    const piers = new THREE.InstancedMesh(NO_GEOMETRY, NO_MATERIAL, count);
    let index = 0;
    for (let act = first; act * ACT_LENGTH + FIRST_PIER_OFFSET < end; act++) {
        for (const offset of PIER_OFFSETS) {
            const x = act * ACT_LENGTH + offset;
            if (x < start || x >= end) continue;
            const ground = heightAt(x);
            const deck = skywayHeight(level, x, ground) ?? ground + 2.8;
            scratch.position.set(x, ground - 0.65, -3.1);
            scratch.scale.set(1.12, deck - ground + 0.6, 1.12);
            scratch.updateMatrix();
            piers.setMatrixAt(index++, scratch.matrix);
        }
    }
    return piers.instanceMatrix.array;
}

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

void test('pebble matrices are bit-identical to the legacy per-chunk InstancedMesh', () => {
    for (const level of [dunes, arches]) {
        for (const index of [0, 1, 2, 7, 31, 250, 4000]) {
            const start = index * CHUNK_SIZE;
            const matrices = pebbleMatrices(start, CHUNK_SIZE, (x) => terrainHeight(level, x));
            assert.equal(matrices.length, PEBBLES_PER_CHUNK * 16);
            assert.deepEqual(bits(matrices), bits(legacyPebbles(level, start)), `${level.id} chunk ${index}`);
        }
    }
});

void test('pier matrices are bit-identical to the legacy per-chunk piers, and null without piers', () => {
    let pierChunks = 0,
        maxPerChunk = 0;
    for (let index = 0; index < 400; index++) {
        const start = index * CHUNK_SIZE,
            end = start + CHUNK_SIZE,
            heightAt: HeightAt = (x) => terrainHeight(arches, x);
        const legacy = legacyPiers(arches, start, end, heightAt);
        const matrices = pierMatrices(arches, start, end, heightAt);
        if (legacy === null) {
            assert.equal(matrices, null, `chunk ${index}`);
            continue;
        }
        assert.ok(matrices);
        pierChunks++;
        maxPerChunk = Math.max(maxPerChunk, matrices.length / 16);
        assert.deepEqual(bits(matrices), bits(legacy), `chunk ${index}`);
    }
    assert.ok(pierChunks > 100);
    // 5 live chunks x 4 piers stays inside the 30-instance pool.
    assert.ok(maxPerChunk <= 4 && maxPerChunk * 5 <= 30, `max ${maxPerChunk}`);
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
        const expectedPebbles = live.flatMap((index) => bits(legacyPebbles(arches, index * CHUNK_SIZE)));
        assert.equal(pebbles.mesh.count, live.length * 36);
        assert.deepEqual(
            bits(pebbleArray.subarray(0, pebbles.mesh.count * 16)),
            expectedPebbles,
            `pebbles @${current}`
        );
        const expectedPiers = live.flatMap((index) => {
            const legacy = legacyPiers(arches, index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE, (x) =>
                terrainHeight(arches, x)
            );
            return legacy ? bits(legacy) : [];
        });
        assert.equal(piers.mesh.count * 16, expectedPiers.length);
        assert.deepEqual(bits(pierArray.subarray(0, piers.mesh.count * 16)), expectedPiers, `piers @${current}`);
        assert.equal(piers.mesh.visible, piers.mesh.count > 0);
        assert.equal(pebbles.overflow + piers.overflow, 0);
        // Layout pairs describe exactly what was written.
        const layout: number[] = pebbles.mesh.userData['layout'];
        assert.deepEqual(
            layout.filter((_, i) => i % 2 === 0),
            live
        );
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
    assert.equal(pool.overflow, 36);
    assert.deepEqual(pool.mesh.userData['layout'], [0, 36, 1, 36, 2, 36, 3, 36, 4, 36]);
    chunks.clear();
    fillChunkInstancePool(pool, chunks);
    assert.equal(pool.mesh.count, 0);
    assert.equal(pool.mesh.visible, false);
    assert.equal(pool.overflow, 0);
});

void test('a chunk range limits the pool to the visible chunks, in order', () => {
    const pool = createChunkInstancePool(template(), 5 * PEBBLES_PER_CHUNK, 'Journey_pebbles', 'pebbleMatrices');
    const chunks = new Map<number, Chunk>();
    for (const index of [9, 7, 8, 10, 6]) chunks.set(index, chunkOf(arches, index));
    fillChunkInstancePool(pool, chunks, 7, 8);
    assert.deepEqual(pool.mesh.userData['layout'], [7, 36, 8, 36]);
    assert.equal(pool.mesh.count, 72);
    assert.deepEqual(bits(pool.mesh.instanceMatrix.array.subarray(0, 72 * 16)), [
        ...bits(legacyPebbles(arches, 7 * CHUNK_SIZE)),
        ...bits(legacyPebbles(arches, 8 * CHUNK_SIZE)),
    ]);
    fillChunkInstancePool(pool, chunks, 11, 12);
    assert.equal(pool.mesh.count, 0);
    assert.equal(pool.mesh.visible, false);
    fillChunkInstancePool(pool, chunks);
    assert.deepEqual(pool.mesh.userData['layout'], [6, 36, 7, 36, 8, 36, 9, 36, 10, 36]);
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
        const group = createSceneryChunk(arches, start, end, heightAt, assets, null);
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
    const desert = createSceneryChunk(dunes, 96, 144, (x) => terrainHeight(dunes, x), assets, null);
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
        const group = createSceneryChunk(level, start, end, heightAt, assets, null);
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
