import test from 'node:test';
import assert from 'node:assert/strict';
import type { BufferGeometry } from 'three';
import { buildPlatformGeometries } from '../../Scripts/echo/game/scenery/PlatformBody.ts';
import {
    clamp,
    hashString,
    makeRandom,
    noise2,
    periodicNoise,
    smooth,
} from '../../Scripts/echo/game/scenery/MathUtil.ts';

const THEMES = ['jardins', 'marees', 'orage', 'galerie'];
const PLATFORMS = [
    { id: 'g0', x: -8, y: -8, w: 30, h: 8, kind: 'ground' },
    { id: 'wall', x: 58, y: -2.8, w: 19, h: 8, kind: 'ground', runnable: true },
    { id: 'ledge', x: 12, y: 1.42, w: 5, h: 0.38, kind: 'ledge', oneWay: true },
    { id: 'tiny', x: 3, y: 1, w: 2.4, h: 0.38, kind: 'ledge', oneWay: true },
    { id: 'plank', x: 68.4, y: 0.4, w: 2.2, h: 0.6, kind: 'plank' },
];

function bounds(geometries: BufferGeometry[]) {
    const box = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, tris: 0, verts: 0 };
    for (const geometry of geometries) {
        const p = geometry.attributes.position.array;
        for (let i = 0; i < p.length; i += 3) {
            box.minX = Math.min(box.minX, p[i]);
            box.maxX = Math.max(box.maxX, p[i]);
            box.minY = Math.min(box.minY, p[i + 1]);
            box.maxY = Math.max(box.maxY, p[i + 1]);
        }
        box.tris += geometry.index!.count / 3;
        box.verts += geometry.attributes.position.count;
    }
    return box;
}

void test('seeded helpers are deterministic and bounded', () => {
    assert.equal(hashString('g0|30.00|ground'), hashString('g0|30.00|ground'));
    assert.notEqual(hashString('a'), hashString('b'));
    const a = makeRandom(7);
    const b = makeRandom(7);
    for (let i = 0; i < 20; i++) {
        const v = a();
        assert.equal(v, b());
        assert.ok(v >= 0 && v < 1);
    }
    for (let i = 0; i < 200; i++) {
        const n = noise2(i * 0.37, i * 0.11, 3);
        assert.ok(n >= 0 && n <= 1);
    }
    assert.equal(clamp(5, 0, 1), 1);
    assert.equal(smooth(0, 1, 0.5), 0.5);
    // periodic noise lets backdrop layers repeat seamlessly
    for (const x of [0, 3.3, 41.2])
        assert.ok(Math.abs(periodicNoise(x, 96, 4, 1.7) - periodicNoise(x + 96, 96, 4, 1.7)) < 1e-9);
});

void test('platform meshes keep the exact collision width, a flat top and stay inside their budget', () => {
    for (const theme of THEMES)
        for (const platform of PLATFORMS) {
            const geometries = buildPlatformGeometries(platform, theme);
            const box = bounds(geometries);
            assert.ok(
                box.minX >= -platform.w / 2 - 0.11 && box.maxX <= platform.w / 2 + 0.11,
                `${theme}/${platform.id}: overhang ${box.minX} ${box.maxX}`
            );
            assert.ok(
                box.maxX >= platform.w / 2 - 1e-6 && box.minX <= -platform.w / 2 + 1e-6,
                'the body reaches both ends exactly'
            );
            assert.ok(
                box.maxY <= 0.5,
                `${theme}/${platform.id}: decoration may rise a few centimetres above the top only (${box.maxY})`
            );
            const body = geometries.flatMap((geometry) =>
                [...geometry.attributes.position.array].filter((_, i) => i % 3 === 1)
            );
            assert.ok(
                body.filter((y) => Math.abs(y) < 1e-6).length > platform.w,
                'the top surface sits exactly on y = 0'
            );
            const limit = platform.kind === 'ground' ? 8.6 : platform.kind === 'ledge' ? 3.2 : 1.8;
            assert.ok(-box.minY <= limit, `${theme}/${platform.id}: depth ${-box.minY}`);
            for (const geometry of geometries) {
                for (const name of ['position', 'normal', 'color', 'uv', 'aFx'])
                    assert.ok(
                        geometry.attributes[name].array.every(Number.isFinite),
                        `${theme}/${platform.id}: finite ${name}`
                    );
                assert.ok(geometry.boundingSphere && Number.isFinite(geometry.boundingSphere.radius));
                assert.equal(geometry.attributes.aFx.count, geometry.attributes.position.count);
                assert.ok(Math.max(...geometry.index!.array) < geometry.attributes.position.count);
            }
            assert.ok(
                box.tris < (platform.kind === 'ground' ? 14000 : platform.kind === 'ledge' ? 3200 : 1200),
                `${theme}/${platform.id}: ${box.tris} triangles`
            );
        }
});

void test('terrain is deterministic from the platform and different between platforms', () => {
    const a = buildPlatformGeometries(PLATFORMS[0], 'jardins')[0].attributes.position.array;
    const b = buildPlatformGeometries({ ...PLATFORMS[0], x: 500 }, 'jardins')[0].attributes.position.array;
    assert.deepEqual([...a], [...b], 'the world position does not change the shape');
    const c = buildPlatformGeometries({ ...PLATFORMS[0], id: 'g1' }, 'jardins')[0].attributes.position.array;
    assert.notDeepEqual([...a.slice(0, 600)], [...c.slice(0, 600)], 'another platform gets its own relief');
    assert.notEqual(
        buildPlatformGeometries(PLATFORMS[0], 'jardins')[0].attributes.color.array[300],
        buildPlatformGeometries(PLATFORMS[0], 'orage')[0].attributes.color.array[300],
        'themes recolour the same platform'
    );
});

void test('very wide floors are split into chunks that can be culled', () => {
    const hub = { id: 'gallery-floor', x: -12, y: -8, w: 140, h: 8, kind: 'ground' };
    const geometries = buildPlatformGeometries(hub, 'galerie');
    assert.ok(geometries.length >= 5 && geometries.length <= 8);
    const box = bounds(geometries);
    assert.ok(Math.abs(box.minX + 70) < 0.12 && Math.abs(box.maxX - 70) < 0.12);
    for (const geometry of geometries)
        assert.ok(geometry.boundingSphere!.radius < 20, 'each chunk has a tight bounding sphere');
});
