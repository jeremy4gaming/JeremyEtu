import * as THREE from 'three/webgpu';
import { required } from '../../shared/required.ts';
import type { ChunkInstancePool } from './types.ts';

// One level-lifetime InstancedMesh reused by every streamed chunk: one shader
// and pipeline per level instead of one per chunk. Geometry/material stay the
// shared GLB asset's. Chunks keep their own Float32Array of matrices
// (chunk.userData[key]); fillChunkInstancePool copies the live ones in chunk
// order and sets `count`. Culled per chunk by the caller (see
// fillChunkInstancePool), so three's frustum test is off.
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
    // Flat [chunkIndex, instances, ...] of the current fill (diagnostics/tests).
    mesh.userData['layout'] = [];
    return { mesh, key, capacity, order: [], overflow: 0 };
}

const ascending = (a: number, b: number) => a - b;

// Writes the live chunks whose index is in [first, last] (world.ts passes the
// chunks the camera can see, which keeps the old per-chunk frustum culling).
// Called when the chunk set or the visible chunk range changes, never every
// frame. Allocation-free once the scratch arrays have grown to 5 chunks.
export function fillChunkInstancePool(
    pool: ChunkInstancePool,
    chunks: Map<number, THREE.Object3D>,
    first = -Infinity,
    last = Infinity
) {
    const { mesh, key, capacity, order } = pool;
    const layout = mesh.userData['layout'];
    order.length = 0;
    layout.length = 0;
    for (const [index, chunk] of chunks) if (index >= first && index <= last && chunk.userData[key]) order.push(index);
    order.sort(ascending);
    const target = mesh.instanceMatrix.array;
    let total = 0;
    pool.overflow = 0;
    for (const index of order) {
        const matrices = required(chunks.get(index), `chunk ${index}`).userData[key];
        const count = Math.min(matrices.length / 16, capacity - total);
        pool.overflow += matrices.length / 16 - count;
        if (count <= 0) continue;
        target.set(count * 16 === matrices.length ? matrices : matrices.subarray(0, count * 16), total * 16);
        layout.push(index, count);
        total += count;
    }
    mesh.count = total;
    mesh.visible = total > 0;
    mesh.instanceMatrix.needsUpdate = true;
    return total;
}
