import test from 'node:test';
import assert from 'node:assert/strict';
import type { BufferGeometry } from 'three';
import * as Props from '../../Scripts/echo/game/Props3D.ts';

const { GEOMETRY, ARCH, thornLayout, springSquash, pickupPop, hashSeed, createRandom, loft } = Props;

test('the module exports the whole prop API as functions', () => {
    for (const name of ['createPickups', 'createSpring', 'createCheckpoint', 'createArch', 'createThorns', 'createUpdraft', 'createAlertBadge', 'createPortalFrame', 'disposePropsCache']) assert.equal(typeof Props[name as keyof typeof Props], 'function', name);
    assert.ok(Object.isFrozen(Props.PROP_Z));
});

test('hashSeed and createRandom are deterministic and stay in [0, 1)', () => {
    assert.equal(hashSeed('thorns0'), hashSeed('thorns0'));
    assert.notEqual(hashSeed('thorns0'), hashSeed('thorns1'));
    const a = createRandom(hashSeed('x')); const b = createRandom(hashSeed('x'));
    for (let index = 0; index < 50; index++) { const value = a(); assert.equal(value, b()); assert.ok(value >= 0 && value < 1); }
});

test('spring squash: quick dip, overshoot, settle; reduced motion only dips', () => {
    assert.deepEqual(springSquash(-1), { y: 1, xz: 1 });
    assert.deepEqual(springSquash(0.5), { y: 1, xz: 1 });
    assert.deepEqual(springSquash(undefined as unknown as number), { y: 1, xz: 1 });
    const dip = springSquash(0.07); const overshoot = springSquash(0.19); const end = springSquash(0.339);
    assert.ok(dip.y < 0.55 && dip.xz > 1.15, 'squashed wide');
    assert.ok(overshoot.y > 1.2 && overshoot.xz < 1, 'stretched narrow');
    assert.ok(Math.abs(end.y - 1) < 0.02, 'settled');
    for (let age = 0; age < 0.34; age += 0.01) { const calm = springSquash(age, true); assert.ok(calm.y <= 1 && calm.y >= 0.69, `reduced ${age}`); }
});

test('collected pickups swell briefly then vanish', () => {
    assert.equal(pickupPop(-0.01), 1);
    assert.equal(pickupPop(-Infinity), 0);
    assert.ok(pickupPop(0.07) > 1.3);
    assert.ok(pickupPop(0.15) < pickupPop(0.08));
    assert.equal(pickupPop(0.22), 0);
    assert.equal(pickupPop(5), 0);
});

test('thorn layout is deterministic, spans the hazard and peaks at height + 0.2', () => {
    const hazard = { id: 'thorns0', x: 65, y: 0.7, w: 1.3, h: 0.55 };
    const one = thornLayout(hazard); const two = thornLayout({ ...hazard });
    assert.deepEqual(one, two);
    assert.notDeepEqual(one.crystals.map(item => item.lean), thornLayout({ ...hazard, id: 'thorns1' }).crystals.map(item => item.lean));
    assert.ok(one.crystals.length >= 5 && one.crystals.length <= 15);
    assert.ok(Math.abs(Math.max(...one.crystals.map(item => item.height)) - 0.75) < 1e-9);
    for (const item of one.crystals) assert.ok(item.x > -0.1 && item.x < hazard.w + 0.1 && item.height > 0.1 && item.radius > 0);
    const wide = thornLayout({ id: 'wide', x: 0, y: 0, w: 4, h: 1 });
    assert.ok(wide.crystals.length > one.crystals.length);
});

const budgets: Record<string, number> = { shard: 80, orb: 1600, lantern: 400, springStem: 900, springCap: 2200, checkpointPost: 1600, archRing: 6000, badge: 1300 };
const bounds = (geometry: BufferGeometry) => { geometry.computeBoundingBox(); return geometry.boundingBox!; };

test('every prop geometry has matching finite attributes within its triangle budget', () => {
    const geometries = { shard: GEOMETRY.shard(), orb: GEOMETRY.orb(), lantern: GEOMETRY.lantern(), springStem: GEOMETRY.springStem(), springCap: GEOMETRY.springCap(), checkpointPost: GEOMETRY.checkpointPost(), archRing: GEOMETRY.archRing(), badge: GEOMETRY.badge(),
        thorn: GEOMETRY.thorn(thornLayout({ id: 't', x: 0, y: 0, w: 1.5, h: 0.55 })), frame: GEOMETRY.frame(4.5, 4.65, -3.425, -0.58) };
    for (const [name, geometry] of Object.entries(geometries)) {
        const count = geometry.attributes.position.count;
        assert.equal(count % 3, 0, `${name}: non-indexed triangles`);
        for (const attribute of ['position', 'normal', 'color', 'glow']) {
            assert.equal(geometry.attributes[attribute]?.count, count, `${name}.${attribute}`);
            assert.ok(geometry.attributes[attribute].array.every(Number.isFinite), `${name}.${attribute} finite`);
        }
        assert.equal(geometry.attributes.uv, undefined, `${name}: no uv`);
        assert.ok(count / 3 <= (budgets[name] ?? 6500), `${name}: ${count / 3} triangles`);
        geometry.dispose();
    }
});

test('the shard is a 0.4 m gem with faces pointing outward; the seed orb is about 0.6 m', () => {
    const shard = GEOMETRY.shard(); const box = bounds(shard);
    assert.ok(box.max.y - box.min.y > 0.37 && box.max.y - box.min.y < 0.43);
    const position = shard.attributes.position; const normal = shard.attributes.normal;
    for (let index = 0; index < position.count; index += 3) {
        const cx = (position.getX(index) + position.getX(index + 1) + position.getX(index + 2)) / 3; const cy = (position.getY(index) + position.getY(index + 1) + position.getY(index + 2)) / 3; const cz = (position.getZ(index) + position.getZ(index + 1) + position.getZ(index + 2)) / 3;
        assert.ok(normal.getX(index) * cx + normal.getY(index) * cy + normal.getZ(index) * cz > 0, `facet ${index / 3} faces outward`);
    }
    const orb = bounds(GEOMETRY.orb());
    assert.ok(orb.max.y - orb.min.y > 0.55 && orb.max.y - orb.min.y < 0.75);
});

test('loft drops degenerate triangles and winds outward for an octahedron', () => {
    const geometry = loft([{ y: -1, r: 0 }, { y: 0, r: 1 }, { y: 1, r: 0 }], 4);
    assert.equal(geometry.attributes.position.count / 3, 8);
    geometry.computeVertexNormals();
    const position = geometry.attributes.position; const normal = geometry.attributes.normal;
    for (let index = 0; index < position.count; index++) assert.ok(normal.getX(index) * position.getX(index) + normal.getY(index) * position.getY(index) + normal.getZ(index) * position.getZ(index) > 0);
});

test('the arch ring leaves a 3 m x 3.6 m opening clear', () => {
    assert.equal(ARCH.half * 2, 3);
    assert.equal(ARCH.spring + ARCH.half, 3.6);
    const geometry = GEOMETRY.archRing(); const position = geometry.attributes.position;
    for (let index = 0; index < position.count; index++) {
        const x = position.getX(index); const y = position.getY(index); const inside = y < ARCH.spring ? Math.abs(x) < ARCH.half - 0.01 && y > -0.5 : Math.hypot(x, y - ARCH.spring) < ARCH.half - 0.01;
        assert.ok(!inside, `vertex ${index} (${x.toFixed(2)}, ${y.toFixed(2)}) intrudes into the opening`);
    }
    const box = bounds(geometry);
    assert.ok(box.min.y < 0 && box.max.y > 4.4, 'pillars sink below y = 0, crest above the ring');
});

test('the painting frame leaves the picture opening clear and is symmetric', () => {
    const w = 4.5; const h = 4.65; const geometry = GEOMETRY.frame(w, h, -3.425, -0.58); const position = geometry.attributes.position;
    for (let index = 0; index < position.count; index++) {
        const x = position.getX(index); const y = position.getY(index);
        assert.ok(!(Math.abs(x) < w / 2 - 0.04 && Math.abs(y) < h / 2 - 0.04 && y > -h / 2), `vertex ${index} covers the picture`);
    }
    const box = bounds(geometry);
    assert.ok(Math.abs(box.min.x + box.max.x) < 0.05, 'symmetric');
});
