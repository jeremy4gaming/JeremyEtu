import assert from 'node:assert/strict';
import type { BufferGeometry, Material, Object3D as ThreeObject3D } from 'three/webgpu';
import { required } from '../../../Scripts/shared/required.ts';
import './stubs.ts';
import type { ThreeLib } from '../../../Scripts/journey/particles/types.ts';
export { TRAIL } from '../../../Scripts/journey/particles/trail.ts';

export const { createTrailPool, createParticles } = await import('../../../Scripts/journey/particles.ts');

export interface Disposable {
    disposed?: boolean;
}
export function fakeResource<T>() {
    const resource: Disposable & { dispose(): void } = {
        dispose() {
            this.disposed = true;
        },
    };
    return resource as unknown as T & Disposable;
}
export interface Fleck {
    x: number;
    y: number;
    z: number;
    life: number;
    scale: number;
}
export const blankFleck = (): Fleck => ({ x: 0, y: 0, z: 0, life: 0, scale: 0 });
export const floatAt = (values: ArrayLike<number>, index: number) => required(values[index], `values[${index}]`);

// Minimal THREE mock with constructor counters.
export const constructed = { Vector3: 0, Object3D: 0, Mesh: 0, InstancedMesh: 0, Attribute: 0 };
export class Vector3 {
    x: number;
    y: number;
    z: number;
    constructor(x = 0, y = 0, z = 0) {
        constructed.Vector3++;
        this.x = x;
        this.y = y;
        this.z = z;
    }
    set(x: number, y: number, z: number) {
        this.x = x;
        this.y = y;
        this.z = z;
        return this;
    }
    setScalar(s: number) {
        return this.set(s, s, s);
    }
}
export class Object3D {
    position: Vector3;
    scale: Vector3;
    parent: Scene | null;
    visible: boolean;
    constructor() {
        constructed.Object3D++;
        this.position = new Vector3();
        this.scale = new Vector3(1, 1, 1);
        this.parent = null;
        this.visible = true;
    }
    removeFromParent() {
        this.parent?.remove(this);
        return this;
    }
}
class Mesh extends Object3D {
    geometry: unknown;
    material: unknown;
    constructor(geometry: unknown, material: unknown) {
        super();
        constructed.Mesh++;
        this.geometry = geometry;
        this.material = material;
    }
}
export class InstancedAttribute {
    array: Float32Array;
    version: number;
    usage: number | null;
    constructor(array: Float32Array) {
        constructed.Attribute++;
        this.array = array;
        this.version = 0;
        this.usage = null;
    }
    set needsUpdate(value: boolean) {
        if (value) this.version++;
    }
    setUsage(usage: number) {
        this.usage = usage;
        return this;
    }
}
export class InstancedMesh extends Mesh {
    isInstancedMesh: boolean;
    count: number;
    instanceMatrix: InstancedAttribute;
    disposeCalls: number;
    constructor(geometry: unknown, material: unknown, count: number) {
        super(geometry, material);
        constructed.InstancedMesh++;
        this.isInstancedMesh = true;
        this.count = count;
        this.instanceMatrix = new InstancedAttribute(new Float32Array(count * 16));
        this.disposeCalls = 0;
    }
    dispose() {
        this.disposeCalls++;
    }
}
export class Scene {
    children: Object3D[];
    adds: number;
    removes: number;
    constructor() {
        this.children = [];
        this.adds = 0;
        this.removes = 0;
    }
    add(object: Object3D) {
        this.adds++;
        object.parent = this;
        this.children.push(object);
    }
    remove(object: Object3D) {
        this.removes++;
        const index = this.children.indexOf(object);
        if (index >= 0) this.children.splice(index, 1);
        object.parent = null;
    }
}
export const THREE = { Mesh, InstancedMesh, Object3D, Vector3, DynamicDrawUsage: 35048 };
export const geometry = fakeResource<BufferGeometry>();
export const material = fakeResource<Material>();
export const trailPool = (scene: Scene, trailGeometry: BufferGeometry, trailMaterial: Material, capacity?: number) =>
    createTrailPool(
        THREE as unknown as ThreeLib,
        scene as unknown as ThreeObject3D,
        trailGeometry,
        trailMaterial,
        capacity
    );
export const asMock = (mesh: unknown) => mesh as InstancedMesh;

// Verbatim port of the original page script step() trail block.
export function createReference(scene: Scene, capacity = 55) {
    const state = { trail: [] as { mesh: Mesh & { position: Vector3 }; life: number }[], trailTimer: 0 };
    return {
        state,
        step(delta: number, x: number, pathHeight: (x: number) => number) {
            state.trailTimer += delta;
            if (state.trailTimer >= 0.055 && state.trail.length < capacity) {
                state.trailTimer = 0;
                const fleck = new THREE.Mesh(geometry, material);
                fleck.position.set(x - 0.8, pathHeight(x) + 0.18, -0.5);
                scene.add(fleck);
                state.trail.push({ mesh: fleck, life: 0.5 });
            }
            for (let index = state.trail.length - 1; index >= 0; index--) {
                const fleck = required(state.trail[index], 'trail[index]');
                fleck.life -= delta;
                fleck.mesh.position.y += delta * 0.8;
                fleck.mesh.scale.setScalar(Math.max(0.12, fleck.life * 1.2));
                if (fleck.life <= 0) {
                    scene.remove(fleck.mesh);
                    state.trail.splice(index, 1);
                }
            }
        },
    };
}

export const ground = (x: number) => Math.sin(x * 0.37) * 2 + x * 0.05;

export function assertMatches(
    pool: ReturnType<typeof trailPool>,
    reference: ReturnType<typeof createReference>,
    label: string
) {
    const trail = reference.state.trail;
    assert.equal(pool.count, trail.length, `${label}: live count`);
    assert.equal(pool.mesh.count, trail.length, `${label}: instance count`);
    assert.equal(pool.mesh.visible, trail.length > 0, `${label}: visibility`);
    const m = pool.mesh.instanceMatrix.array;
    const gpu = (index: number) => required(m[index], `instance matrix[${index}]`);
    const fleck = blankFleck();
    for (let index = 0; index < trail.length; index++) {
        const live = required(trail[index], 'trail[index]');
        const expected = live.mesh;
        pool.fleckAt(index, fleck);
        assert.equal(fleck.x, expected.position.x, `${label}: x[${index}]`);
        assert.equal(fleck.y, expected.position.y, `${label}: y[${index}]`);
        assert.equal(fleck.z, expected.position.z, `${label}: z[${index}]`);
        assert.equal(fleck.life, live.life, `${label}: life[${index}]`);
        assert.equal(fleck.scale, expected.scale.x, `${label}: scale[${index}]`);
        // What the GPU sees: object position + float32 instance translation/scale.
        const o = index * 16;
        assert.ok(
            Math.abs(pool.mesh.position.x + gpu(o + 12) - expected.position.x) < 1e-5,
            `${label}: gpu x[${index}]`
        );
        assert.ok(
            Math.abs(pool.mesh.position.y + gpu(o + 13) - expected.position.y) < 1e-5,
            `${label}: gpu y[${index}]`
        );
        assert.ok(
            Math.abs(pool.mesh.position.z + gpu(o + 14) - expected.position.z) < 1e-6,
            `${label}: gpu z[${index}]`
        );
        assert.ok(
            Math.abs(gpu(o) - expected.scale.x) < 1e-6 && m[o] === m[o + 5] && m[o] === m[o + 10],
            `${label}: gpu scale[${index}]`
        );
        assert.ok(
            m[o + 1] === 0 &&
                m[o + 2] === 0 &&
                m[o + 4] === 0 &&
                m[o + 6] === 0 &&
                m[o + 8] === 0 &&
                m[o + 9] === 0 &&
                m[o + 15] === 1,
            `${label}: no rotation`
        );
    }
}
