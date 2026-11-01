// Instance pools: one InstancedMesh per kind, filled each frame with matrices and
// colours written into its typed arrays (no allocation per frame).
import * as THREE from 'three/webgpu';
import type { BufferGeometry, Material } from 'three/webgpu';
import type { Ink, WildlifePool } from './types.ts';

export function createPool(geometry: BufferGeometry, material: Material, capacity: number, name: string): WildlifePool {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.name = name;
    // Instances move every frame across the whole view; cached bounds would cull wrongly.
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage?.(THREE.DynamicDrawUsage);
    const matrices = mesh.instanceMatrix.array;
    matrices.fill(0);
    for (let index = 0; index < capacity; index++) matrices[index * 16 + 15] = 1;
    const colors = new Float32Array(capacity * 3).fill(1);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(colors, 3);
    mesh.instanceColor.setUsage?.(THREE.DynamicDrawUsage);
    // Idle: one zero-scale instance, hidden (0 draws; the warm-up can force it visible).
    mesh.count = 1;
    mesh.visible = false;
    return { mesh, matrices, colors, capacity, cursor: 0, anchor: 0, active: false };
}

export function beginPool(pool: WildlifePool, anchor: number) {
    pool.cursor = 0;
    pool.anchor = anchor;
    pool.mesh.position.x = anchor;
}

// Instance = T(x, y, z) · Rz(angle) · S(sx, sy, sz), colour (r, g, b).
export function put(
    pool: WildlifePool,
    x: number,
    y: number,
    z: number,
    angle: number,
    sx: number,
    sy: number,
    sz: number,
    r: number,
    g: number,
    b: number
) {
    const index = pool.cursor;
    if (index >= pool.capacity) return;
    pool.cursor = index + 1;
    const m = pool.matrices,
        o = index * 16;
    const c = angle === 0 ? 1 : Math.cos(angle),
        s = angle === 0 ? 0 : Math.sin(angle);
    m[o] = c * sx;
    m[o + 1] = s * sx;
    m[o + 2] = 0;
    m[o + 3] = 0;
    m[o + 4] = -s * sy;
    m[o + 5] = c * sy;
    m[o + 6] = 0;
    m[o + 7] = 0;
    m[o + 8] = 0;
    m[o + 9] = 0;
    m[o + 10] = sz;
    m[o + 11] = 0;
    m[o + 12] = x - pool.anchor;
    m[o + 13] = y;
    m[o + 14] = z;
    m[o + 15] = 1;
    const k = index * 3;
    pool.colors[k] = r;
    pool.colors[k + 1] = g;
    pool.colors[k + 2] = b;
}

// A part at local offset (ox, oy) of a body at (cx, cy) rotated by (c, s).
export function putPart(
    pool: WildlifePool,
    tint: Ink,
    cx: number,
    cy: number,
    z: number,
    c: number,
    s: number,
    angle: number,
    ox: number,
    oy: number,
    extra: number,
    sx: number,
    sy: number,
    sz: number
) {
    put(pool, cx + ox * c - oy * s, cy + ox * s + oy * c, z, angle + extra, sx, sy, sz, tint.r, tint.g, tint.b);
}

export function finishPool(pool: WildlifePool) {
    const mesh = pool.mesh;
    if (pool.cursor === 0) {
        if (!pool.active) return;
        pool.active = false;
        pool.matrices.fill(0, 0, 15);
        mesh.count = 1;
        mesh.visible = false;
        mesh.instanceMatrix.needsUpdate = true;
        return;
    }
    pool.active = true;
    mesh.count = pool.cursor;
    mesh.visible = true;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
}
