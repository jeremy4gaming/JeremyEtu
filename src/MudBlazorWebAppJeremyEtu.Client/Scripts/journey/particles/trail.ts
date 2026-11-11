import type { BufferGeometry, Material, Object3D } from 'three/webgpu';
import type { ThreeLib } from './types.ts';
import { required } from '../../shared/required.ts';

// Rider trail flecks (GAME-025). Same numbers as the original per-mesh trail in Journey.razor.js step().
export const TRAIL = Object.freeze({
    capacity: 55,
    interval: 0.055,
    life: 0.5,
    rise: 0.8,
    minScale: 0.12,
    scalePerLife: 1.2,
    backX: 0.8,
    liftY: 0.18,
    z: -0.5,
});

/**
 * Pooled rider trail rendered as one InstancedMesh (one draw call, zero per-frame allocations, no scene add/remove).
 * The pool owns the spawn timer. Geometry and material stay owned by the caller (not disposed here).
 * update(delta, x, ground, active = true):
 *   x      – rider x (the fleck spawns at x - 0.8, like the original);
 *   ground – ground height number, or a function (x) => height evaluated only on a spawn step (pass pathHeight);
 *   active – false skips timer/spawn but keeps ageing existing flecks.
 */
export function createTrailPool(
    three: ThreeLib,
    scene: Object3D | null | undefined,
    geometry: BufferGeometry,
    material: Material,
    capacity: number = TRAIL.capacity
) {
    const { interval, life, rise, minScale, scalePerLife, backX, liftY, z } = TRAIL;
    const mesh = new three.InstancedMesh(geometry, material, capacity);
    mesh.name = 'JourneyTrail';
    mesh.count = 0;
    mesh.visible = false;
    // Instance bounds change every step; the cached InstancedMesh bounding sphere would cull wrongly.
    mesh.frustumCulled = false;
    if (three.DynamicDrawUsage !== undefined) mesh.instanceMatrix.setUsage?.(three.DynamicDrawUsage);
    const matrices = mesh.instanceMatrix.array;
    for (let index = 0; index < capacity; index++) {
        const offset = index * 16;
        matrices.fill(0, offset, offset + 16);
        matrices[offset + 15] = 1;
    }
    // Ring buffer (oldest first). All flecks age by the same delta, so they always expire in FIFO order.
    const fleckX = new Float64Array(capacity);
    const fleckY = new Float64Array(capacity);
    const fleckLife = new Float64Array(capacity);
    // Spawn timer lives in a typed array: a mutable closure double would box a HeapNumber on every step.
    const clock = new Float64Array(1);
    let head = 0,
        live = 0,
        disposed = false;
    scene?.add(mesh);

    function write() {
        if (live === 0) {
            if (mesh.count !== 0) mesh.instanceMatrix.needsUpdate = true;
            mesh.count = 0;
            mesh.visible = false;
            return;
        }
        // Anchor the object at the newest fleck: keeps transparent depth-sorting next to the rider (as the
        // individual meshes were) and keeps instance offsets small for float32 precision far down the track.
        const newest = (head + live - 1) % capacity;
        const anchorX = required(fleckX[newest], 'fleckX[newest]'),
            anchorY = required(fleckY[newest], 'fleckY[newest]');
        mesh.position.set(anchorX, anchorY, z);
        for (let index = 0; index < live; index++) {
            const slot = (head + index) % capacity;
            const scale = Math.max(minScale, required(fleckLife[slot], 'fleckLife[slot]') * scalePerLife);
            const offset = index * 16;
            matrices[offset] = scale;
            matrices[offset + 5] = scale;
            matrices[offset + 10] = scale;
            matrices[offset + 12] = required(fleckX[slot], 'fleckX[slot]') - anchorX;
            matrices[offset + 13] = required(fleckY[slot], 'fleckY[slot]') - anchorY;
            matrices[offset + 14] = 0;
        }
        mesh.count = live;
        mesh.visible = true;
        mesh.instanceMatrix.needsUpdate = true;
    }

    function update(delta: number, x: number, ground: number | ((x: number) => number), active = true) {
        if (disposed) return;
        if (active) {
            clock[0] = required(clock[0], 'clock[0]') + delta;
            if (required(clock[0], 'clock[0]') >= interval && live < capacity) {
                clock[0] = 0;
                const slot = (head + live) % capacity;
                fleckX[slot] = x - backX;
                fleckY[slot] = (typeof ground === 'function' ? ground(x) : ground) + liftY;
                fleckLife[slot] = life;
                live++;
            }
        }
        if (live === 0 && mesh.count === 0) return;
        for (let index = 0; index < live; index++) {
            const slot = (head + index) % capacity;
            fleckLife[slot] = required(fleckLife[slot], 'fleckLife[slot]') - delta;
            fleckY[slot] = required(fleckY[slot], 'fleckY[slot]') + delta * rise;
        }
        while (live > 0 && required(fleckLife[head], 'fleckLife[head]') <= 0) {
            head = (head + 1) % capacity;
            live--;
        }
        write();
    }

    function clear(resetTimer = true) {
        head = 0;
        live = 0;
        if (resetTimer) clock[0] = 0;
        if (!disposed) write();
    }

    function dispose() {
        if (disposed) return;
        clear();
        disposed = true;
        mesh.removeFromParent?.();
        mesh.dispose?.(); // frees the instanceMatrix GPU buffer; shared geometry/material are left to the caller
    }

    return {
        mesh,
        update,
        clear,
        dispose,
        get count() {
            return live;
        },
        get timer() {
            return required(clock[0], 'clock[0]');
        },
        // Test/diagnostic helper: world-space fleck i (0 = oldest), written into out.
        fleckAt(index: number, out: { x: number; y: number; z: number; life: number; scale: number }) {
            const slot = (head + index) % capacity;
            const remaining = required(fleckLife[slot], 'fleckLife[slot]');
            out.x = required(fleckX[slot], 'fleckX[slot]');
            out.y = required(fleckY[slot], 'fleckY[slot]');
            out.z = z;
            out.life = remaining;
            out.scale = Math.max(minScale, remaining * scalePerLife);
            return out;
        },
    };
}
