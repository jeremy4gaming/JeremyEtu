import * as THREE from 'three/webgpu';
import { required } from '../../shared/required.ts';
import type { ChunkInstancePool } from './types.ts';

// One InstancedMesh for all the chunks of a level: one shader and one pipeline, however many chunks come and go. Its
// geometry and its material are those of the shared model. A chunk keeps its own matrices (chunk.userData[key]), and
// fillChunkInstancePool copies those of the chunks in view, so the frustum test of three.js is off.
export function createChunkInstancePool(
    template: THREE.Mesh,
    capacity: number,
    name: string,
    key: string
): ChunkInstancePool {
    template.geometry.userData['sharedJourneyAsset'] = true;
    for (const material of Array.isArray(template.material) ? template.material : [template.material])
        material.userData['sharedJourneyAsset'] = true;
    const mesh = new THREE.InstancedMesh(template.geometry, template.material, capacity);
    mesh.name = name;
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    return { mesh, key, capacity, order: [] };
}

const ascending = (a: number, b: number) => a - b;

// Writes the live chunks whose index is in [first, last], those that the camera can see. Called when the chunks or this
// range change, not on every frame. Allocates nothing once the lists have grown to five chunks.
export function fillChunkInstancePool(
    pool: ChunkInstancePool,
    chunks: Map<number, THREE.Object3D>,
    first = -Infinity,
    last = Infinity
) {
    const { mesh, key, capacity, order } = pool;
    order.length = 0;
    for (const [index, chunk] of chunks) if (index >= first && index <= last && chunk.userData[key]) order.push(index);
    order.sort(ascending);
    const target = mesh.instanceMatrix.array;
    let total = 0;
    for (const index of order) {
        const matrices = required(chunks.get(index), `chunk ${index}`).userData[key];
        const count = Math.min(matrices.length / 16, capacity - total);
        if (count <= 0) continue;
        target.set(count * 16 === matrices.length ? matrices : matrices.subarray(0, count * 16), total * 16);
        total += count;
    }
    mesh.count = total;
    mesh.visible = total > 0;
    mesh.instanceMatrix.needsUpdate = true;
    return total;
}
