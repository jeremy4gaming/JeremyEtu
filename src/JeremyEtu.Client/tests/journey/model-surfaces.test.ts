import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DataTexture, MeshStandardMaterial, Object3D } from 'three/webgpu';
import { dressModels } from '../../Scripts/journey/model-surfaces.ts';
import { isMesh } from '../../Scripts/shared/meshes.ts';
import { readModel } from './support/models.ts';

globalThis.requestAnimationFrame ??= (callback) => Number(setTimeout(() => callback(0)));

function materialsOf(model: Object3D) {
    const materials = new Map<string, MeshStandardMaterial>();
    model.traverse((node) => {
        if (isMesh(node))
            for (const worn of [node.material].flat()) materials.set(worn.name, worn as MeshStandardMaterial);
    });
    return materials;
}

/** The average of a channel, from 0 to 255. */
function average(texture: MeshStandardMaterial['map'], channel: number) {
    const { data } = (texture as DataTexture).image;
    let sum = 0;
    for (let at = channel; at < data!.length; at += 4) sum += data![at]!;
    return (sum * 4) / data!.length;
}

void test('each material of the models wears the surface that it names', async () => {
    const [rider, sandstone, scenery] = await Promise.all(['rider', 'sandstone', 'scenery'].map(readModel));
    await dressModels([rider!, sandstone!, scenery!]);
    const [clothes, rocks, props] = [materialsOf(rider!), materialsOf(sandstone!), materialsOf(scenery!)];
    const [coat, strata, stone] = [
        clothes.get('woven coat')!,
        rocks.get('layered sandstone')!,
        props.get('Sculpted stone')!,
    ];

    assert.equal(clothes.get('face')!.map, null, 'the skin is plain');
    assert.equal(coat.map, clothes.get('weathered leather')!.map, 'computed once');
    assert.equal(strata.normalMap, stone.normalMap, 'even for two models');
    assert.notEqual(strata.map, stone.map);
    assert.deepEqual(stone.normalScale.toArray().map(Math.abs), [0.45, 0.45]);
    for (const [{ map, normalMap, roughnessMap }, brightness] of [
        [coat, 192],
        [strata, 175],
        [stone, 195],
    ] as const) {
        assert.ok(Math.abs(average(map, 0) - brightness) < 1);
        assert.ok(average(map, 2) < average(map, 0), 'warm');
        assert.ok(average(normalMap, 2) > 245, 'the relief stays shallow');
        assert.ok(Math.abs(average(roughnessMap, 1) - 215) < 1);
        assert.equal(average(map, 3), 255);
    }
});
