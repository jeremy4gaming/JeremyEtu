// A landscape from its first object to its last: built with the real models, ridden, then left.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene, type BufferGeometry, type Material, type Object3D } from 'three/webgpu';
import type { JourneyAssets } from '../../Scripts/journey/assets.ts';
import { createCamera } from '../../Scripts/journey/runtime/camera.ts';
import { buildScene, leaveScene } from '../../Scripts/journey/runtime/scene.ts';
import { createState, type JourneyLevel } from '../../Scripts/journey/runtime/state.ts';
import { updateChunks } from '../../Scripts/journey/runtime/world.ts';
import { isMesh } from '../../Scripts/shared/meshes.ts';
import { levelIds, readLevel } from './support/level-files.ts';
import { readModel } from './support/models.ts';

const [rider, sandstone, landscape, scenery, sky] = await Promise.all(
    ['rider', 'sandstone', 'landscape', 'scenery', 'sky'].map(readModel)
);
const assets = { rider, sandstone, landscape, scenery, sky } as JourneyAssets;

type Resource = BufferGeometry | Material;

/** The geometries and the materials under these objects. */
function resourcesOf(...roots: Object3D[]) {
    const resources = new Set<Resource>();
    for (const root of roots)
        root.traverse((object) => {
            if (isMesh(object)) for (const worn of [object.geometry, object.material].flat()) resources.add(worn);
        });
    return resources;
}

/** Builds the landscape, goes through it and leaves it: what it frees of what it wore. */
async function visit(level: JourneyLevel) {
    const state = Object.assign(createState(), {
        scene: new Scene(),
        camera: createCamera(),
        renderer: { initTexture() {}, compileAsync: async () => {} } as never,
        size: { width: 1280, height: 720 },
        level,
        assets,
    });
    await buildScene(state, level, () => true);
    for (state.x = 0; state.x < 1000; state.x += 40) updateChunks(state);

    const worn = resourcesOf(state.scene);
    const freed: Resource[] = [];
    for (const resource of worn) resource.addEventListener('dispose', () => freed.push(resource));
    leaveScene(state);
    assert.deepEqual(state.scene.children, []);
    assert.deepEqual([state.rider, state.environment, state.chunks.size], [null, null, 0]);
    return { freed, kept: [...worn].filter((resource) => !freed.includes(resource)) };
}

void test('a landscape that is left frees all that it made, and keeps what the next one will wear', async () => {
    Object.assign(globalThis, {
        window: { innerWidth: 1280 },
        matchMedia: () => ({ matches: false }),
        requestAnimationFrame: (next: () => void) => setTimeout(next),
    });
    const models = resourcesOf(...Object.values(assets));
    for (const id of levelIds) {
        const level = await readLevel(id);
        const [first, second] = [await visit(level), await visit(level)];
        for (const { freed } of [first, second]) {
            assert.ok(freed.length > 30, `${id}: ${freed.length} freed`);
            assert.equal(new Set(freed).size, freed.length, 'each of them once');
            assert.ok(!freed.some((resource) => models.has(resource)));
        }
        assert.ok(first.kept.length > 0 && second.kept.every((resource) => first.kept.includes(resource)), id);
    }
});
