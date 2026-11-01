import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BufferGeometry, Material } from 'three/webgpu';
import {
    THREE,
    TRAIL,
    asMock,
    assertMatches,
    blankFleck,
    constructed,
    createParticles,
    createReference,
    fakeResource,
    geometry,
    ground,
    material,
    Scene,
    trailPool,
} from './journey-particles-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

void test('trail pool reproduces the original per-mesh trail exactly at the fixed 120 Hz step', () => {
    const pool = trailPool(new Scene(), geometry, material);
    const reference = createReference(new Scene());
    let x = 2,
        maxLive = 0;
    for (let stepIndex = 0; stepIndex < 6000; stepIndex++) {
        x += (8 + (stepIndex % 900) / 60) / 120;
        pool.update(1 / 120, x, ground);
        reference.step(1 / 120, x, ground);
        assertMatches(pool, reference, `step ${stepIndex}`);
        maxLive = Math.max(maxLive, pool.count);
    }
    assert.equal(maxLive, 9, 'at 120 Hz: spawn every 7 steps, 60-step life → at most 9 live flecks');
});

void test('spawn cadence, life, rise and scale follow the original constants', () => {
    assert.deepEqual(
        { ...TRAIL },
        {
            capacity: 55,
            interval: 0.055,
            life: 0.5,
            rise: 0.8,
            minScale: 0.12,
            scalePerLife: 1.2,
            backX: 0.8,
            liftY: 0.18,
            z: -0.5,
        }
    );
    const pool = trailPool(new Scene(), geometry, material);
    const spawnSteps: number[] = [];
    for (let stepIndex = 1; stepIndex <= 120; stepIndex++) {
        pool.update(1 / 120, 10, 3);
        if (pool.timer === 0) spawnSteps.push(stepIndex); // the timer resets only on a spawn
    }
    assert.deepEqual(
        spawnSteps,
        [7, 14, 21, 28, 35, 42, 49, 56, 63, 70, 77, 84, 91, 98, 105, 112, 119],
        'first spawn after 0.055 s, then every 7 fixed steps (≈17.1 spawns/s)'
    );
    const fleck = pool.fleckAt(pool.count - 1, blankFleck());
    assert.equal(fleck.x, 10 - 0.8);
    assert.equal(fleck.z, -0.5);
    const fresh = trailPool(new Scene(), geometry, material);
    for (let i = 0; i < 7; i++) fresh.update(1 / 120, 10, 3);
    const first = fresh.fleckAt(0, blankFleck());
    assert.ok(Math.abs(first.y - (3 + 0.18 + 0.8 / 120)) < 1e-12, 'rises 0.8 u/s from ground + 0.18');
    assert.ok(Math.abs(first.scale - (0.5 - 1 / 120) * 1.2) < 1e-12, 'scale = life × 1.2');
    for (let i = 0; i < 52; i++) fresh.update(1 / 120, 10, 3);
    assert.equal(fresh.fleckAt(0, blankFleck()).scale, 0.12, 'scale floors at 0.12');
});

void test('ground callback runs only on spawn steps', () => {
    const pool = trailPool(new Scene(), geometry, material);
    let calls = 0;
    const counted = (x: number) => {
        calls++;
        return ground(x);
    };
    for (let i = 0; i < 700; i++) pool.update(1 / 120, i * 0.1, counted);
    assert.equal(calls, 100);
});

void test('variable deltas, inactive spans and resets match the original', () => {
    const pool = trailPool(new Scene(), geometry, material);
    const reference = createReference(new Scene());
    let x = 0;
    const deltas = [1 / 60, 1 / 144, 0.033, 0.004, 0.05, 1 / 120, 0.07];
    for (let stepIndex = 0; stepIndex < 3000; stepIndex++) {
        const delta = required(deltas[stepIndex % deltas.length], 'deltas[stepIndex]');
        x += delta * 12;
        if (stepIndex % 500 > 450) continue; // step() early-returns when paused/finished: trail freezes in both
        pool.update(delta, x, ground);
        reference.step(delta, x, ground);
        assertMatches(pool, reference, `variable ${stepIndex}`);
        if (stepIndex === 1234) {
            // resetPlayer(): removes flecks but keeps trailTimer.
            pool.clear(false);
            for (const fleck of reference.state.trail) fleck.mesh.removeFromParent();
            reference.state.trail = [];
            assert.equal(pool.mesh.count, 0);
            assert.equal(pool.mesh.visible, false);
        }
    }
});

void test('capacity is respected and the full-pool timer behaves like the original', () => {
    const capacity = 4;
    const pool = trailPool(new Scene(), geometry, material, capacity);
    const reference = createReference(new Scene(), capacity);
    assert.equal(pool.mesh.instanceMatrix.array.length, capacity * 16);
    // Large deltas (> interval) spawn every call and would exceed a small cap without the limit.
    const delta = 0.06;
    for (let stepIndex = 0; stepIndex < 400; stepIndex++) {
        pool.update(stepIndex % 50 < 25 ? 0.001 + delta : 0.004, stepIndex, ground);
        reference.step(stepIndex % 50 < 25 ? 0.001 + delta : 0.004, stepIndex, ground);
        assert.ok(pool.count <= capacity);
        assertMatches(pool, reference, `cap ${stepIndex}`);
    }
    const tiny = trailPool(new Scene(), geometry, material, capacity);
    let peak = 0;
    for (let i = 0; i < 20; i++) {
        // lives: 0.5 / 0.056 ≈ 9 spawns > capacity
        tiny.update(0.056, 0, 0);
        assert.ok(tiny.count <= capacity && tiny.mesh.count === tiny.count);
        peak = Math.max(peak, tiny.count);
    }
    assert.equal(peak, capacity);
});

void test('one pre-added InstancedMesh, zero allocations and no scene churn after warm-up', () => {
    const scene = new Scene();
    const before = { ...constructed };
    const pool = trailPool(scene, geometry, material);
    assert.equal(constructed.InstancedMesh - before.InstancedMesh, 1);
    assert.equal(scene.adds, 1);
    assert.equal(scene.children.length, 1);
    assert.equal(pool.mesh.geometry, geometry, 'reuses caller geometry');
    assert.equal(pool.mesh.material, material, 'reuses caller material');
    assert.equal(pool.mesh.frustumCulled, false);
    assert.equal(pool.mesh.instanceMatrix.usage, THREE.DynamicDrawUsage);
    const matrices = pool.mesh.instanceMatrix.array;
    for (let i = 0; i < 120; i++) pool.update(1 / 120, i / 10, ground); // warm-up
    const warm = { ...constructed };
    for (let i = 0; i < 120 * 60; i++) pool.update(1 / 120, i / 10, ground); // one minute of play
    assert.deepEqual(constructed, warm, 'no THREE objects constructed during update');
    assert.equal(scene.adds, 1);
    assert.equal(scene.removes, 0);
    assert.equal(pool.mesh.instanceMatrix.array, matrices, 'instance buffer is never reallocated');

    const reference = createReference(new Scene());
    const referenceBefore = constructed.Mesh;
    for (let i = 0; i < 120 * 60; i++) reference.step(1 / 120, i / 10, ground);
    // Documents the baseline: ~17 Mesh (+position/scale/wrapper objects) per second.
    assert.ok(constructed.Mesh - referenceBefore >= 1000);
});

void test('clear and dispose', () => {
    const scene = new Scene();
    const localGeometry = fakeResource<BufferGeometry>();
    const localMaterial = fakeResource<Material>();
    const pool = trailPool(scene, localGeometry, localMaterial);
    for (let i = 0; i < 30; i++) pool.update(1 / 120, i, 0);
    assert.ok(pool.count > 0 && pool.timer > 0);
    const version = pool.mesh.instanceMatrix.version;
    pool.clear();
    assert.equal(pool.count, 0);
    assert.equal(pool.timer, 0);
    assert.equal(pool.mesh.count, 0);
    assert.equal(pool.mesh.visible, false);
    assert.ok(pool.mesh.instanceMatrix.version > version);
    for (let i = 0; i < 3; i++) pool.update(1 / 120, i, 0);
    pool.clear(false);
    assert.ok(pool.timer > 0, 'clear(false) keeps the spawn timer like resetPlayer()');
    for (let i = 0; i < 30; i++) pool.update(1 / 120, i, 0);
    pool.dispose();
    assert.equal(scene.children.length, 0);
    assert.equal(pool.mesh.parent, null);
    assert.equal(asMock(pool.mesh).disposeCalls, 1);
    assert.equal(pool.count, 0);
    assert.ok(!localGeometry.disposed && !localMaterial.disposed, 'caller keeps ownership of geometry/material');
    pool.dispose();
    pool.update(1 / 120, 0, 0);
    assert.equal(asMock(pool.mesh).disposeCalls, 1, 'dispose is idempotent');
    assert.equal(pool.count, 0, 'update after dispose is a no-op');
    // Already removed by clearScene's children loop: dispose still safe.
    const other = trailPool(scene, localGeometry, localMaterial);
    scene.remove(asMock(other.mesh));
    other.dispose();
    assert.equal(asMock(other.mesh).disposeCalls, 1);
});

void test('existing createParticles export still loads', () => {
    assert.equal(typeof createParticles, 'function');
});
