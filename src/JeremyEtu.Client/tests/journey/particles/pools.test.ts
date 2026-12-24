import assert from 'node:assert/strict';
import { test } from 'node:test';
import './stubs.ts';
import { v4Three } from './mocks.ts';
import { floatAt, type Disposable } from './helpers.ts';
import { required } from '../../../Scripts/shared/required.ts';
import { DUST_COUNT } from '../../../Scripts/journey/particles/dust.ts';
import { RIBBON } from '../../../Scripts/journey/particles/ribbon.ts';

void test('Burst pool: one mesh, compacted live quads, 0 draws when idle, no allocation per frame', async () => {
    const { createBurstPool, BURST } = await import('../../../Scripts/journey/particles.ts');
    const { hasDrawRange } = await import('../../../Scripts/journey/draw-range.ts');
    const { THREE: three, created } = v4Three();
    const pool = createBurstPool(three, 64);
    assert.equal(created.meshes, 1);
    assert.equal(pool.mesh.visible, false);
    assert.equal(hasDrawRange(pool.mesh), false, 'idle pool issues no zero-index draw and is hidden');
    const before = { ...created };
    const colors = required(pool.mesh.geometry.attributes['fxColor'], 'fxColor attribute').array;
    for (const preset of Object.values(BURST)) {
        for (const key of ['life', 'size0', 'size1', 'alpha', 'r', 'g', 'b'] as const)
            assert.ok(Number.isFinite(preset[key]), key);
        assert.ok(preset.life > 0 && preset.life <= 1.5, 'short-lived (no lingering clutter)');
    }
    pool.spawn(BURST.dust, 100, 5, 0.3, -2, 0.5);
    pool.spawn(BURST.spark, 100, 5, 0.5, 3, 4);
    pool.spawn(BURST.chip, 100, 5, 0.6, 1, 3);
    assert.equal(pool.update(1 / 60, 100, 5), 3);
    assert.equal(pool.mesh.geometry.drawRange.count, 18, 'draw range = live quads × 6');
    assert.equal(pool.mesh.visible, true);
    assert.equal(pool.mesh.position.x, 100, 'anchored (small float32 offsets)');
    // Positions near the anchor; alpha rises (fade-in) then reaches 0 at end of life.
    const positions = required(pool.mesh.geometry.attributes['position'], 'position attribute').array;
    for (let i = 0; i < 12 * 3; i++) assert.ok(Math.abs(floatAt(positions, i)) < 3);
    assert.ok(floatAt(colors, 3) > 0 && floatAt(colors, 3) <= BURST.dust.alpha);
    const shapes = required(pool.mesh.geometry.attributes['fxShape'], 'fxShape attribute').array;
    assert.deepEqual([shapes[0], shapes[4], shapes[8]], [0, 0, 2], 'soft dust, soft spark, hard chip');
    for (let i = 0; i < 120; i++) pool.update(1 / 60, 100, 5);
    assert.equal(pool.live, 0);
    assert.equal(pool.mesh.visible, false);
    assert.equal(pool.mesh.geometry.drawRange.count, 0);
    // One minute of heavy use: nothing constructed.
    for (let f = 0; f < 3600; f++) {
        if (f % 3 === 0) pool.spawn(BURST.grain, f * 0.1, 0, -1, 0.3, -0.2);
        if (f % 90 === 0) for (let k = 0; k < 8; k++) pool.spawn(BURST.chip, f * 0.1, 0, 0.6, k - 4, 3);
        pool.update(1 / 60, Math.round(f * 0.1), 0);
        assert.ok(pool.live <= 64);
    }
    assert.deepEqual(created, before, 'no THREE objects constructed while spawning / updating');
});

void test('Burst pool: the tier limit bounds live quads; physics and alignment; clear and dispose', async () => {
    const { createBurstPool, BURST } = await import('../../../Scripts/journey/particles.ts');
    const { VFX_TIERS } = await import('../../../Scripts/journey/vfx-rules.ts');
    const { THREE: three } = v4Three();
    const pool = createBurstPool(three, 64);
    pool.setLimit(VFX_TIERS.reduced.burst);
    for (let i = 0; i < 200; i++) pool.spawn(BURST.lift, i, 0, 0, 1, 1);
    assert.equal(pool.update(1 / 60, 0, 0), VFX_TIERS.reduced.burst, 'reduced tier: at most 32 live');
    pool.setLimit(VFX_TIERS.full.burst);
    for (let i = 0; i < 200; i++) pool.spawn(BURST.lift, i, 0, 0, 1, 1);
    assert.equal(pool.update(1 / 60, 0, 0), 64);
    pool.clear();
    assert.equal(pool.live, 0);
    assert.equal(pool.mesh.visible, false);
    // Gravity pulls a chip down; a rising preset (negative gravity) goes up; a speed line lies along its velocity.
    pool.spawn(BURST.chip, 0, 0, 0, 0, 0);
    pool.spawn(BURST.speedLine, 0, 10, 0, -6, 0);
    for (let i = 0; i < 20; i++) pool.update(1 / 60, 0, 0);
    const p = required(pool.mesh.geometry.attributes['position'], 'position attribute').array;
    const chipY = (floatAt(p, 1) + floatAt(p, 4) + floatAt(p, 7) + floatAt(p, 10)) / 4;
    assert.ok(chipY < -0.5, `chip fell (${chipY})`);
    const lineDx = Math.abs(floatAt(p, 12 + 3) - floatAt(p, 12)),
        lineDy = Math.abs(floatAt(p, 12 + 4) - floatAt(p, 12 + 1));
    assert.ok(lineDx > 5 * lineDy, 'speed line long axis follows its (horizontal) velocity');
    pool.dispose();
    assert.equal((pool.mesh.geometry as unknown as Disposable).disposed, true);
    assert.equal((pool.mesh.material as unknown as Disposable).disposed, true);
    assert.equal(pool.spawn(BURST.dust, 0, 0, 0), -1, 'spawn after dispose is a no-op');
    pool.dispose();
});

void test('Flow ribbon: spaced points, age-out, aura quad, tier limit, hidden when off', async () => {
    const { createFlowRibbon } = await import('../../../Scripts/journey/particles.ts');
    const { hasDrawRange } = await import('../../../Scripts/journey/draw-range.ts');
    const { THREE: three, created } = v4Three();
    const ribbon = createFlowRibbon(three, 40);
    assert.equal(hasDrawRange(ribbon.mesh), false);
    const before = { ...created };
    let x = 0;
    for (let f = 0; f < 60; f++) {
        x += 30 / 60;
        ribbon.update(1 / 60, x, 2, 0.5, 0.3, 0.2);
    }
    // 0.5 u per frame ≥ spacing 0.28: one point per frame, aged out after 0.5 s (30 frames).
    assert.ok(ribbon.points >= 29 && ribbon.points <= 31, `points ${ribbon.points}`);
    assert.equal(ribbon.mesh.visible, true);
    assert.equal(ribbon.mesh.geometry.drawRange.start, 0, 'aura quad drawn first');
    assert.equal(ribbon.mesh.geometry.drawRange.count, 6 + (ribbon.points - 1) * 6);
    assert.equal(ribbon.mesh.position.z, RIBBON.z);
    assert.ok(RIBBON.z < 1 && RIBBON.auraZ < 1, 'ribbon and aura sit behind the rider (z 1)');
    const rib = required(ribbon.mesh.geometry.attributes['rib'], 'rib attribute').array;
    assert.ok(floatAt(rib, 4 * 4) > floatAt(rib, (4 + 20) * 4), 'fades toward the tail');
    // Slow rider: points only every 0.28 u.
    const slow = createFlowRibbon(three, 40);
    for (let f = 0; f < 30; f++) slow.update(1 / 60, f * 0.05, 0, 0.5, 0.3, 0);
    assert.ok(slow.points <= Math.ceil((30 * 0.05) / RIBBON.spacing) + 1);
    // Reduced tier limit.
    ribbon.setLimit(24);
    for (let f = 0; f < 60; f++) {
        x += 1;
        ribbon.update(1 / 120, x, 2, 0.5, 0.3, 0.2);
    }
    assert.ok(ribbon.points <= 24);
    // Off: no new points; ages out and hides (0 draws).
    for (let f = 0; f < 60; f++) ribbon.update(1 / 60, x, 2, 0, 0.3, 0);
    assert.equal(ribbon.points, 0);
    assert.equal(ribbon.mesh.visible, false);
    assert.equal(created.meshes - before.meshes, 1, 'only the second ribbon was constructed');
    ribbon.dispose();
    slow.dispose();
});

void test('Rider dust writes the same matrices as the legacy Object3D path, anchored at the rider', async () => {
    const { createParticles: createDust } = await import('../../../Scripts/journey/particles.ts');
    const { THREE: three } = v4Three();
    const dust = createDust({ accentColor: '#ffe1a0' }, three);
    assert.equal(dust.points.count, DUST_COUNT);
    let origin = 0;
    const steps: [number, number, boolean][] = [
        [1 / 60, 12, false],
        [1 / 30, 30, false],
        [1 / 60, 20, true],
        [0.02, 8, false],
    ];
    for (const [dt, speed, air] of steps) {
        dust.update(5000.25, 42.5, dt, speed, air, 0.3);
        origin += dt * (air ? 0.4 : 1);
        const m = dust.points.instanceMatrix.array;
        for (let index = 0; index < DUST_COUNT; index++) {
            const age = (origin + index / DUST_COUNT) % 1;
            const x = 5000.25 - age * (air ? 2 : 1 + speed * 0.45) - 0.6;
            const y = 42.5 - 0.35 + age * (0.25 + (index % 4) * 0.06) + Math.sin(index * 12.1) * age * 0.18;
            const o = index * 16;
            assert.ok(Math.abs(dust.points.position.x + floatAt(m, o + 12) - x) < 1e-4);
            assert.ok(Math.abs(dust.points.position.y + floatAt(m, o + 13) - y) < 1e-4);
            assert.ok(Math.abs(floatAt(m, o + 14) - (-0.4 + (index % 7) * 0.03)) < 1e-6);
            assert.ok(
                Math.abs(floatAt(m, o) - (0.045 + age * 0.035)) < 1e-6 &&
                    m[o] === m[o + 5] &&
                    m[o] === m[o + 10] &&
                    m[o + 15] === 1
            );
        }
    }
});
