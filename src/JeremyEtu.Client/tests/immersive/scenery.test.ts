import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Mesh, Object3D } from 'three/webgpu';
import { createBackdrop, scrollBackdrop } from '../../Scripts/immersive/backdrop.ts';
import { buildMeshForObject } from '../../Scripts/immersive/meshes/object.ts';
import { improveRecord, parseRecords } from '../../Scripts/immersive/records.ts';
import { themeKeyFor, visualProfileFor } from '../../Scripts/immersive/themes.ts';
import { isMesh } from '../../Scripts/shared/meshes.ts';

const KINDS = [
    'neon',
    'coast',
    'garden',
    'circuit',
    'crystal',
    'sunrise',
    'forest',
    'frost',
    'metro',
    'orbit',
    'storm',
    'volcanic',
];

function meshesOf(root: Object3D) {
    const meshes: Mesh[] = [];
    root.traverse((node) => {
        if (isMesh(node)) meshes.push(node);
    });
    return meshes;
}

function assertDrawable(mesh: Mesh, name: string) {
    const position = mesh.geometry.getAttribute('position');
    const color = mesh.geometry.getAttribute('color');
    assert.equal(color.count, position.count, name);
    for (const attribute of [position, color]) {
        assert.ok(Array.from(attribute.array).every(Number.isFinite), `${name}: invalid vertex`);
    }
}

void test('theme names map to a fixed palette key, with neon as the fallback', () => {
    assert.equal(themeKeyFor('Volcanic Finale'), 'volcanic');
    assert.equal(themeKeyFor('Sunrise'), 'sunrise');
    assert.equal(themeKeyFor(undefined), 'neon');
    assert.equal(themeKeyFor('Unknown'), 'neon');
});

void test('each theme has a landscape that always covers the widest screen', () => {
    for (const kind of KINDS) {
        const backdrop = createBackdrop(visualProfileFor(kind), 42);
        const meshes = meshesOf(backdrop.group);
        assert.equal(meshes.length, 5, kind);
        let triangles = 0;
        for (const mesh of meshes) {
            assertDrawable(mesh, kind);
            triangles += mesh.geometry.getAttribute('position').count / 3;
        }
        assert.ok(triangles < 40_000, `${kind}: ${triangles} triangles`);
        for (const x of [-20, 0, 137, 510]) {
            scrollBackdrop(backdrop, x, -3);
            for (const layer of backdrop.layers) {
                const { geometry } = layer as Mesh;
                geometry.computeBoundingBox();
                const box = geometry.boundingBox;
                assert.ok(box && box.min.x + layer.position.x <= -22 && box.max.x + layer.position.x >= 22, kind);
            }
        }
    }
});

void test('objects are drawn where they collide, with few draw calls', () => {
    const profile = { accent: '#22d3ee', horizon: '#0f766e', kind: 'neon' };
    for (const type of ['Block', 'Spike', 'Saw', 'Pad', 'Ring', 'Portal', 'Coin', 'Decoration']) {
        const object = { type, x: 4, y: 2, width: 1.5, height: 1.5, payload: null };
        const built = buildMeshForObject(object, profile);
        assert.ok(built, type);
        assert.equal(built.position.x, 4.75, type);
        assert.equal(built.position.y, 2.75, type);
        const meshes = meshesOf(built);
        assert.ok(meshes.length <= 3, type);
        for (const mesh of meshes) assertDrawable(mesh, type);
    }
    assert.equal(buildMeshForObject({ type: 'Inconnu', x: 0, y: 0, width: 1, height: 1 }, profile), null);
});

void test('a record only goes up, and stored values are checked', () => {
    const records = parseRecords('{"a":40,"b":"60","c":140,"d":-3,"e":12.5}');
    assert.deepEqual(records, { a: 40 });
    assert.equal(improveRecord(records, 'a', 39), false);
    assert.equal(improveRecord(records, 'a', 71), true);
    assert.equal(improveRecord(records, null, 90), false);
    assert.deepEqual(records, { a: 71 });
    assert.deepEqual(parseRecords(null), {});
    assert.throws(() => parseRecords('{'));
});
