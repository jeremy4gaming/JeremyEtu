import * as THREE from 'three/webgpu';
import { required } from '../../shared/required.ts';

/** The flecks that the board leaves behind it, in units and seconds. */
export const TRAIL = Object.freeze({
    interval: 0.055,
    life: 0.5,
    rise: 0.8,
    minScale: 0.12,
    scalePerLife: 1.2,
    backX: 0.8,
    liftY: 0.18,
    z: -0.5,
});

/** One fleck per interval at most, and each lives half a second: there are never more of them. */
const CAPACITY = Math.ceil(TRAIL.life / TRAIL.interval);

/** The trail of the rider, in one InstancedMesh: one draw call, and nothing allocated per frame. */
export function createTrailPool(scene: THREE.Object3D, color: THREE.ColorRepresentation) {
    const { interval, life, rise, minScale, scalePerLife, backX, liftY, z } = TRAIL;
    const mesh = new THREE.InstancedMesh(
        new THREE.TetrahedronGeometry(0.12, 0),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.42 }),
        CAPACITY
    );
    mesh.name = 'JourneyTrail';
    mesh.count = 0;
    mesh.visible = false;
    // Instance bounds change every step; the cached InstancedMesh bounding sphere would cull wrongly.
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const matrices = mesh.instanceMatrix.array;
    for (let index = 0; index < CAPACITY; index++) {
        const offset = index * 16;
        matrices.fill(0, offset, offset + 16);
        matrices[offset + 15] = 1;
    }
    // Ring buffer (oldest first). All flecks age by the same delta, so they always expire in FIFO order.
    const fleckX = new Float64Array(CAPACITY);
    const fleckY = new Float64Array(CAPACITY);
    const fleckLife = new Float64Array(CAPACITY);
    // Spawn timer lives in a typed array: a mutable closure double would box a HeapNumber on every step.
    const clock = new Float64Array(1);
    let head = 0,
        live = 0;
    scene.add(mesh);

    function write() {
        mesh.count = live;
        mesh.visible = live > 0;
        if (live === 0) return;
        // Anchor the object at the newest fleck: it is sorted next to the rider, and the offsets
        // stay small for float32 precision far down the track.
        const newest = (head + live - 1) % CAPACITY;
        const anchorX = required(fleckX[newest], 'fleckX[newest]'),
            anchorY = required(fleckY[newest], 'fleckY[newest]');
        mesh.position.set(anchorX, anchorY, z);
        for (let index = 0; index < live; index++) {
            const slot = (head + index) % CAPACITY;
            const scale = Math.max(minScale, required(fleckLife[slot], 'fleckLife[slot]') * scalePerLife);
            const offset = index * 16;
            matrices[offset] = scale;
            matrices[offset + 5] = scale;
            matrices[offset + 10] = scale;
            matrices[offset + 12] = required(fleckX[slot], 'fleckX[slot]') - anchorX;
            matrices[offset + 13] = required(fleckY[slot], 'fleckY[slot]') - anchorY;
            matrices[offset + 14] = 0;
        }
        mesh.instanceMatrix.needsUpdate = true;
    }

    /** @param ground Its height, or a function that is asked for it only when a fleck is born. */
    function update(delta: number, x: number, ground: number | ((x: number) => number)) {
        clock[0] = required(clock[0], 'clock[0]') + delta;
        if (required(clock[0], 'clock[0]') >= interval) {
            clock[0] = 0;
            const slot = (head + live) % CAPACITY;
            fleckX[slot] = x - backX;
            fleckY[slot] = (typeof ground === 'function' ? ground(x) : ground) + liftY;
            fleckLife[slot] = life;
            live++;
        }
        for (let index = 0; index < live; index++) {
            const slot = (head + index) % CAPACITY;
            fleckLife[slot] = required(fleckLife[slot], 'fleckLife[slot]') - delta;
            fleckY[slot] = required(fleckY[slot], 'fleckY[slot]') + delta * rise;
        }
        while (live > 0 && required(fleckLife[head], 'fleckLife[head]') <= 0) {
            head = (head + 1) % CAPACITY;
            live--;
        }
        write();
    }

    /** The timer goes on: a new run does not start with a fleck. */
    function clear() {
        head = 0;
        live = 0;
        write();
    }

    return { mesh, update, clear };
}
