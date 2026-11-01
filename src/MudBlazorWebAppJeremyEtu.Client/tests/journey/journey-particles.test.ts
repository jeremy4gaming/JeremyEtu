import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import type { BufferGeometry, Material, Object3D as ThreeObject3D } from 'three/webgpu';
import type { ThreeLib, WeatherFrame, WeatherFx } from '../../Scripts/journey/Particles.ts';
import type { JourneyLevel, JourneyState } from '../../Scripts/journey/runtime/State.ts';

// Particles.js imports three from the browser import map; stub those specifiers for Node.
// TSL nodes are chainable proxies; `uniform(v).value` is the real v (the CPU writes into it).
const node = (): object =>
    new Proxy(function () {}, { get: (target, key) => (key === 'then' ? undefined : node()), apply: () => node() });
const bag = globalThis as unknown as {
    __particleNode?: unknown;
    __particleUniform?: unknown;
    __v4Made?: { objects: number };
};
bag.__particleNode = node;
bag.__particleUniform = (value: unknown) => {
    const target = Object.assign(function () {}, { value });
    return new Proxy(target, {
        get: (t, key) => (key === 'value' ? t.value : key === 'then' ? undefined : node()),
        set: (t, key, v) => {
            (t as unknown as Record<PropertyKey, unknown>)[key] = v;
            return true;
        },
        apply: () => node(),
    });
};
// V4: the runtime smoke test (Feedback + StormFx) needs a small three stub; the
// pool tests above/below inject their own mocks and never touch it.
const runtimeThree = `
const made = globalThis.__v4Made = { objects: 0 };
class V3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } setScalar(s) { return this.set(s, s, s); } copy(v) { return this.set(v.x, v.y, v.z); } }
class Q { constructor() { this.x = 0; this.y = 0; this.z = 0; this.w = 1; } copy(q) { this.x = q.x; this.y = q.y; this.z = q.z; this.w = q.w; return this; } }
export class Matrix4 { constructor() { this.elements = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; }
    copy(m) { this.elements = m.elements.slice(); return this; } invert() { return this; } multiply() { return this; } }
export class Color { constructor(r = 1, g, b) { made.objects++; if (g === undefined) this.set(r); else { this.r = r; this.g = g; this.b = b; } }
    set(v) { if (typeof v === 'number') { this.r = (v >> 16 & 255) / 255; this.g = (v >> 8 & 255) / 255; this.b = (v & 255) / 255; }
        else if (v && typeof v === 'object') { this.r = v.r; this.g = v.g; this.b = v.b; } else { this.r = this.g = this.b = 0.8; } return this; }
    setHex(v) { return this.set(v); } clone() { return new Color(this.r, this.g, this.b); }
    copy(c) { this.r = c.r; this.g = c.g; this.b = c.b; return this; }
    lerp(c, t) { this.r += (c.r - this.r) * t; this.g += (c.g - this.g) * t; this.b += (c.b - this.b) * t; return this; }
    multiplyScalar(s) { this.r *= s; this.g *= s; this.b *= s; return this; } }
class Attr { constructor(array, size) { made.objects++; this.array = array; this.itemSize = size; this.count = array.length / size; this.version = 0; }
    set needsUpdate(v) { if (v) this.version++; } setUsage() { return this; } }
export class BufferAttribute extends Attr {}
export class BufferGeometry { constructor() { made.objects++; this.attributes = {}; this.index = null; this.drawRange = { start: 0, count: Infinity }; }
    setAttribute(n, a) { this.attributes[n] = a; } setIndex(i) { this.index = i; }
    setDrawRange(s, c) { this.drawRange.start = s; this.drawRange.count = c; } dispose() { this.disposed = true; } }
export class PlaneGeometry extends BufferGeometry {}
export class RingGeometry extends BufferGeometry {}
class Material { constructor(p = {}) { made.objects++; Object.assign(this, p); this.color = new Color(p.color ?? 0xffffff); this.opacity = p.opacity ?? 1; }
    dispose() { this.disposed = true; } }
export class MeshBasicMaterial extends Material {}
export class MeshBasicNodeMaterial extends Material {}
export class Object3D { constructor() { made.objects++; this.position = new V3(); this.scale = new V3(1, 1, 1); this.quaternion = new Q();
        this.rotation = new V3(); this.visible = true; this.parent = null; this.children = []; this.name = ''; this.renderOrder = 0;
        this.matrixWorld = new Matrix4(); this.userData = {}; }
    traverse(fn) { fn(this); for (const c of this.children) c.traverse(fn); } updateMatrixWorld() {} dispatchEvent() {} }
export class Mesh extends Object3D { constructor(geometry, material) { super(); this.isMesh = true; this.geometry = geometry; this.material = material; } }
export class InstancedMesh extends Mesh { constructor(geometry, material, count) { super(geometry, material); this.isInstancedMesh = true;
    this.count = count; this.instanceMatrix = new Attr(new Float32Array(count * 16), 16); } }
export const Vector3 = V3, DoubleSide = 2, AdditiveBlending = 2, DynamicDrawUsage = 35048;
`;
const stubs: Record<string, string> = {
    'three/webgpu': runtimeThree,
    'three/tsl':
        'const f = globalThis.__particleNode; export const uniform = globalThis.__particleUniform, uv = f, length = f, ' +
        'vec2 = f, vec3 = f, smoothstep = f, attribute = f, fract = f, mix = f, step = f, abs = f, float = f, clamp = f, ' +
        'positionLocal = f(), sin = f, max = f, mx_noise_float = f;',
};
registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier in stubs)
            return { url: `data:text/javascript,${encodeURIComponent(stubs[specifier])}`, shortCircuit: true };
        return nextResolve(specifier, context);
    },
});
const { createTrailPool, createParticles, TRAIL } = await import('../../Scripts/journey/Particles.ts');

interface Disposable {
    disposed?: boolean;
}
function fakeResource<T>() {
    const resource: Disposable & { dispose(): void } = {
        dispose() {
            this.disposed = true;
        },
    };
    return resource as unknown as T & Disposable;
}
interface Fleck {
    x: number;
    y: number;
    z: number;
    life: number;
    scale: number;
}
const blankFleck = (): Fleck => ({ x: 0, y: 0, z: 0, life: 0, scale: 0 });

// Minimal THREE mock with constructor counters.
const constructed = { Vector3: 0, Object3D: 0, Mesh: 0, InstancedMesh: 0, Attribute: 0 };
class Vector3 {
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
class Object3D {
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
class InstancedAttribute {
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
class InstancedMesh extends Mesh {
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
class Scene {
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
const THREE = { Mesh, InstancedMesh, Object3D, Vector3, DynamicDrawUsage: 35048 };
const geometry = fakeResource<BufferGeometry>();
const material = fakeResource<Material>();
const trailPool = (scene: Scene, trailGeometry: BufferGeometry, trailMaterial: Material, capacity?: number) =>
    createTrailPool(
        THREE as unknown as ThreeLib,
        scene as unknown as ThreeObject3D,
        trailGeometry,
        trailMaterial,
        capacity
    );
const asMock = (mesh: unknown) => mesh as InstancedMesh;

// Verbatim port of the original Journey.razor.js step() trail block.
function createReference(scene: Scene, capacity = 55) {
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
                const fleck = state.trail[index];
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

const ground = (x: number) => Math.sin(x * 0.37) * 2 + x * 0.05;

function assertMatches(
    pool: ReturnType<typeof trailPool>,
    reference: ReturnType<typeof createReference>,
    label: string
) {
    const trail = reference.state.trail;
    assert.equal(pool.count, trail.length, `${label}: live count`);
    assert.equal(pool.mesh.count, trail.length, `${label}: instance count`);
    assert.equal(pool.mesh.visible, trail.length > 0, `${label}: visibility`);
    const m = pool.mesh.instanceMatrix.array;
    const fleck = blankFleck();
    for (let index = 0; index < trail.length; index++) {
        const expected = trail[index].mesh;
        pool.fleckAt(index, fleck);
        assert.equal(fleck.x, expected.position.x, `${label}: x[${index}]`);
        assert.equal(fleck.y, expected.position.y, `${label}: y[${index}]`);
        assert.equal(fleck.z, expected.position.z, `${label}: z[${index}]`);
        assert.equal(fleck.life, trail[index].life, `${label}: life[${index}]`);
        assert.equal(fleck.scale, expected.scale.x, `${label}: scale[${index}]`);
        // What the GPU sees: object position + float32 instance translation/scale.
        const o = index * 16;
        assert.ok(Math.abs(pool.mesh.position.x + m[o + 12] - expected.position.x) < 1e-5, `${label}: gpu x[${index}]`);
        assert.ok(Math.abs(pool.mesh.position.y + m[o + 13] - expected.position.y) < 1e-5, `${label}: gpu y[${index}]`);
        assert.ok(Math.abs(pool.mesh.position.z + m[o + 14] - expected.position.z) < 1e-6, `${label}: gpu z[${index}]`);
        assert.ok(
            Math.abs(m[o] - expected.scale.x) < 1e-6 && m[o] === m[o + 5] && m[o] === m[o + 10],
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

void test('trail pool reproduces the original per-mesh trail exactly at the fixed 120 Hz step', () => {
    const pool = trailPool(new Scene(), geometry, material);
    const reference = createReference(new Scene());
    let x = 2,
        maxLive = 0;
    for (let stepIndex = 0; stepIndex < 6000; stepIndex++) {
        x += (8 + (stepIndex % 900) / 60) / 120;
        pool.update(1 / 120, x, ground);
        reference.step(1 / 120, x, ground);
        assertMatches(pool, reference, `step ${stepIndex}`);
        maxLive = Math.max(maxLive, pool.count);
    }
    assert.equal(maxLive, 9, 'at 120 Hz: spawn every 7 steps, 60-step life → at most 9 live flecks');
});

void test('spawn cadence, life, rise and scale follow the original constants', () => {
    assert.deepEqual(
        { ...TRAIL },
        {
            capacity: 55,
            interval: 0.055,
            life: 0.5,
            rise: 0.8,
            minScale: 0.12,
            scalePerLife: 1.2,
            backX: 0.8,
            liftY: 0.18,
            z: -0.5,
        }
    );
    const pool = trailPool(new Scene(), geometry, material);
    const spawnSteps: number[] = [];
    for (let stepIndex = 1; stepIndex <= 120; stepIndex++) {
        pool.update(1 / 120, 10, 3);
        if (pool.timer === 0) spawnSteps.push(stepIndex); // the timer resets only on a spawn
    }
    assert.deepEqual(
        spawnSteps,
        [7, 14, 21, 28, 35, 42, 49, 56, 63, 70, 77, 84, 91, 98, 105, 112, 119],
        'first spawn after 0.055 s, then every 7 fixed steps (≈17.1 spawns/s)'
    );
    const fleck = pool.fleckAt(pool.count - 1, blankFleck());
    assert.equal(fleck.x, 10 - 0.8);
    assert.equal(fleck.z, -0.5);
    const fresh = trailPool(new Scene(), geometry, material);
    for (let i = 0; i < 7; i++) fresh.update(1 / 120, 10, 3);
    const first = fresh.fleckAt(0, blankFleck());
    assert.ok(Math.abs(first.y - (3 + 0.18 + 0.8 / 120)) < 1e-12, 'rises 0.8 u/s from ground + 0.18');
    assert.ok(Math.abs(first.scale - (0.5 - 1 / 120) * 1.2) < 1e-12, 'scale = life × 1.2');
    for (let i = 0; i < 52; i++) fresh.update(1 / 120, 10, 3);
    assert.equal(fresh.fleckAt(0, blankFleck()).scale, 0.12, 'scale floors at 0.12');
});

void test('ground callback runs only on spawn steps', () => {
    const pool = trailPool(new Scene(), geometry, material);
    let calls = 0;
    const counted = (x: number) => {
        calls++;
        return ground(x);
    };
    for (let i = 0; i < 700; i++) pool.update(1 / 120, i * 0.1, counted);
    assert.equal(calls, 100);
});

void test('variable deltas, inactive spans and resets match the original', () => {
    const pool = trailPool(new Scene(), geometry, material);
    const reference = createReference(new Scene());
    let x = 0;
    const deltas = [1 / 60, 1 / 144, 0.033, 0.004, 0.05, 1 / 120, 0.07];
    for (let stepIndex = 0; stepIndex < 3000; stepIndex++) {
        const delta = deltas[stepIndex % deltas.length];
        x += delta * 12;
        if (stepIndex % 500 > 450) continue; // step() early-returns when paused/finished: trail freezes in both
        pool.update(delta, x, ground);
        reference.step(delta, x, ground);
        assertMatches(pool, reference, `variable ${stepIndex}`);
        if (stepIndex === 1234) {
            // resetPlayer(): removes flecks but keeps trailTimer.
            pool.clear(false);
            for (const fleck of reference.state.trail) fleck.mesh.removeFromParent();
            reference.state.trail = [];
            assert.equal(pool.mesh.count, 0);
            assert.equal(pool.mesh.visible, false);
        }
    }
});

void test('capacity is respected and the full-pool timer behaves like the original', () => {
    const capacity = 4;
    const pool = trailPool(new Scene(), geometry, material, capacity);
    const reference = createReference(new Scene(), capacity);
    assert.equal(pool.mesh.instanceMatrix.array.length, capacity * 16);
    // Large deltas (> interval) spawn every call and would exceed a small cap without the limit.
    const delta = 0.06;
    for (let stepIndex = 0; stepIndex < 400; stepIndex++) {
        pool.update(stepIndex % 50 < 25 ? 0.001 + delta : 0.004, stepIndex, ground);
        reference.step(stepIndex % 50 < 25 ? 0.001 + delta : 0.004, stepIndex, ground);
        assert.ok(pool.count <= capacity);
        assertMatches(pool, reference, `cap ${stepIndex}`);
    }
    const tiny = trailPool(new Scene(), geometry, material, capacity);
    let peak = 0;
    for (let i = 0; i < 20; i++) {
        // lives: 0.5 / 0.056 ≈ 9 spawns > capacity
        tiny.update(0.056, 0, 0);
        assert.ok(tiny.count <= capacity && tiny.mesh.count === tiny.count);
        peak = Math.max(peak, tiny.count);
    }
    assert.equal(peak, capacity);
});

void test('one pre-added InstancedMesh, zero allocations and no scene churn after warm-up', () => {
    const scene = new Scene();
    const before = { ...constructed };
    const pool = trailPool(scene, geometry, material);
    assert.equal(constructed.InstancedMesh - before.InstancedMesh, 1);
    assert.equal(scene.adds, 1);
    assert.equal(scene.children.length, 1);
    assert.equal(pool.mesh.geometry, geometry, 'reuses caller geometry');
    assert.equal(pool.mesh.material, material, 'reuses caller material');
    assert.equal(pool.mesh.frustumCulled, false);
    assert.equal(pool.mesh.instanceMatrix.usage, THREE.DynamicDrawUsage);
    const matrices = pool.mesh.instanceMatrix.array;
    for (let i = 0; i < 120; i++) pool.update(1 / 120, i / 10, ground); // warm-up
    const warm = { ...constructed };
    for (let i = 0; i < 120 * 60; i++) pool.update(1 / 120, i / 10, ground); // one minute of play
    assert.deepEqual(constructed, warm, 'no THREE objects constructed during update');
    assert.equal(scene.adds, 1);
    assert.equal(scene.removes, 0);
    assert.equal(pool.mesh.instanceMatrix.array, matrices, 'instance buffer is never reallocated');

    const reference = createReference(new Scene());
    const referenceBefore = constructed.Mesh;
    for (let i = 0; i < 120 * 60; i++) reference.step(1 / 120, i / 10, ground);
    // Documents the baseline: ~17 Mesh (+position/scale/wrapper objects) per second.
    assert.ok(constructed.Mesh - referenceBefore >= 1000);
});

void test('clear and dispose', () => {
    const scene = new Scene();
    const localGeometry = fakeResource<BufferGeometry>();
    const localMaterial = fakeResource<Material>();
    const pool = trailPool(scene, localGeometry, localMaterial);
    for (let i = 0; i < 30; i++) pool.update(1 / 120, i, 0);
    assert.ok(pool.count > 0 && pool.timer > 0);
    const version = pool.mesh.instanceMatrix.version;
    pool.clear();
    assert.equal(pool.count, 0);
    assert.equal(pool.timer, 0);
    assert.equal(pool.mesh.count, 0);
    assert.equal(pool.mesh.visible, false);
    assert.ok(pool.mesh.instanceMatrix.version > version);
    for (let i = 0; i < 3; i++) pool.update(1 / 120, i, 0);
    pool.clear(false);
    assert.ok(pool.timer > 0, 'clear(false) keeps the spawn timer like resetPlayer()');
    for (let i = 0; i < 30; i++) pool.update(1 / 120, i, 0);
    pool.dispose();
    assert.equal(scene.children.length, 0);
    assert.equal(pool.mesh.parent, null);
    assert.equal(asMock(pool.mesh).disposeCalls, 1);
    assert.equal(pool.count, 0);
    assert.ok(!localGeometry.disposed && !localMaterial.disposed, 'caller keeps ownership of geometry/material');
    pool.dispose();
    pool.update(1 / 120, 0, 0);
    assert.equal(asMock(pool.mesh).disposeCalls, 1, 'dispose is idempotent');
    assert.equal(pool.count, 0, 'update after dispose is a no-op');
    // Already removed by clearScene's children loop: dispose still safe.
    const other = trailPool(scene, localGeometry, localMaterial);
    scene.remove(asMock(other.mesh));
    other.dispose();
    assert.equal(asMock(other.mesh).disposeCalls, 1);
});

void test('existing createParticles export still loads', () => {
    assert.equal(typeof createParticles, 'function');
});

void test('weather particles: wrapped scroll phases and live counts', async () => {
    const { scrollPhase, weatherCount } = await import('../../Scripts/journey/Particles.ts');
    for (const [v, t, cam, f, box] of [
        [-13, 1e5, 123456.7, 1.3, 38],
        [4, 0, -50, 0.75, 22],
        [-15, 12.5, 9e5, 1, 66],
    ]) {
        const phase = scrollPhase(v, t, cam, f, box);
        assert.ok(phase >= 0 && phase < 1);
        const exact = ((v * t - cam) * f) / box;
        assert.ok(Math.abs(phase - (exact - Math.floor(exact))) < 1e-9);
    }
    // World-anchored: moving the camera by one box width at factor 1 returns to the same phase.
    assert.ok(Math.abs(scrollPhase(-13, 3, 100, 1, 40) - scrollPhase(-13, 3, 140, 1, 40)) < 1e-9);
    assert.equal(weatherCount(220, 0), 0);
    assert.equal(weatherCount(220, NaN), 0);
    assert.equal(weatherCount(220, 0.5), 110);
    assert.equal(weatherCount(220, 3), 220);
});

void test('weather particles: the effects tier limits live counts without rebuilding; idle meshes are never drawable', async () => {
    const { createWeatherParticles } = await import('../../Scripts/journey/Particles.ts');
    const { hasDrawRange, EFFECT_TIERS } = await import('../../Scripts/journey/RenderQuality.ts');
    const created = { geometries: 0, meshes: 0 };
    class Vec {
        x: number;
        y: number;
        z: number;
        constructor(x = 0, y = 0, z = 0) {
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
    }
    class Color {
        r: number;
        g: number;
        b: number;
        constructor() {
            this.r = this.g = this.b = 1;
        }
        copy(c: Color) {
            this.r = c.r;
            this.g = c.g;
            this.b = c.b;
            return this;
        }
        lerp(c: Color, t: number) {
            this.r += (c.r - this.r) * t;
            this.g += (c.g - this.g) * t;
            this.b += (c.b - this.b) * t;
            return this;
        }
    }
    class BufferAttribute {
        array: Float32Array;
        itemSize: number;
        count: number;
        constructor(array: Float32Array, size: number) {
            this.array = array;
            this.itemSize = size;
            this.count = array.length / size;
        }
    }
    class BufferGeometry {
        attributes: Record<string, BufferAttribute>;
        index: BufferAttribute | null;
        drawRange: { start: number; count: number };
        disposed?: boolean;
        constructor() {
            created.geometries++;
            this.attributes = {};
            this.index = null;
            this.drawRange = { start: 0, count: Infinity };
        }
        setAttribute(name: string, attribute: BufferAttribute) {
            this.attributes[name] = attribute;
        }
        setIndex(index: BufferAttribute) {
            this.index = index;
        }
        setDrawRange(start: number, count: number) {
            this.drawRange.start = start;
            this.drawRange.count = count;
        }
        dispose() {
            this.disposed = true;
        }
    }
    class MeshBasicNodeMaterial {
        constructor(p: object) {
            Object.assign(this, p);
        }
        dispose() {}
    }
    class WeatherMesh {
        geometry: BufferGeometry;
        material: MeshBasicNodeMaterial;
        position: Vec;
        visible: boolean;
        parent: unknown;
        constructor(weatherGeometry: BufferGeometry, weatherMaterial: MeshBasicNodeMaterial) {
            created.meshes++;
            this.geometry = weatherGeometry;
            this.material = weatherMaterial;
            this.position = new Vec();
            this.visible = true;
            this.parent = null;
        }
        dispatchEvent() {}
    }
    const threeMock = {
        BufferGeometry,
        BufferAttribute,
        MeshBasicNodeMaterial,
        Mesh: WeatherMesh,
        Vector2: Vec,
        Vector3: Vec,
        Color,
        DoubleSide: 2,
    } as unknown as ThreeLib;
    const { full, reduced } = EFFECT_TIERS;
    const particles = createWeatherParticles(threeMock, { streaks: full.streaks, banks: full.banks });
    const before = { ...created };
    const fx: WeatherFx = { thin: 1, drizzle: 0, sandstorm: 1, breeze: 0, dusty: 1, mist: 0 };
    const frame: WeatherFrame = {
        camX: 1e5,
        camY: 4,
        viewW: 32,
        viewH: 18,
        delta: 1 / 60,
        ground: 0,
        weather: { gust: 0.5, headwind: 0.2 },
        fx,
        colors: { rain: new Color(), dust: new Color(), haze: new Color() } as unknown as WeatherFrame['colors'],
    };
    const check = () => {
        for (const mesh of particles.meshes)
            assert.ok(mesh.visible === false || hasDrawRange(mesh), `${mesh.name} visible with an empty range`);
    };
    particles.update(frame);
    check();
    assert.equal(particles.streaks.geometry.drawRange.count, full.streaks * 6);
    assert.equal(particles.banks.geometry.drawRange.count, full.banks * 6);
    particles.setLimits(reduced.streaks, reduced.banks);
    particles.update(frame);
    check();
    assert.equal(particles.streaks.geometry.drawRange.count, reduced.streaks * 6);
    assert.equal(particles.banks.geometry.drawRange.count, reduced.banks * 6);
    assert.deepEqual(particles.limits, { streaks: reduced.streaks, banks: reduced.banks });
    fx.sandstorm = 0.5;
    particles.update(frame);
    assert.equal(particles.streaks.geometry.drawRange.count, Math.round(reduced.streaks * 0.5) * 6);
    // Above capacity or unset: back to the capacity.
    particles.setLimits(1e6, NaN);
    particles.update(frame);
    assert.equal(particles.banks.geometry.drawRange.count, full.banks * 6);
    // Clear weather / no fx: hidden, empty range, not drawable.
    frame.fx = null;
    particles.update(frame);
    check();
    for (const mesh of particles.meshes) {
        assert.equal(mesh.visible, false);
        assert.equal(hasDrawRange(mesh), false);
    }
    assert.deepEqual(created, before, 'limits never rebuild geometry or meshes');
    particles.dispose();
});

// ---------------------------------------------------------------------------
// Horizons 3.0 V4 (VfxAgent): burst pool, Flow ribbon, direct-write rider dust
// and the pure VFX rules (tier budgets, storm depth ordering, engulf, poses).
function v4Three() {
    const created = { geometries: 0, meshes: 0, attributes: 0, materials: 0, instanced: 0 };
    class Vec {
        x: number;
        y: number;
        z: number;
        constructor(x = 0, y = 0, z = 0) {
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
    class Color {
        r: number;
        g: number;
        b: number;
        constructor(r = 1, g = 1, b = 1) {
            this.r = r;
            this.g = g;
            this.b = b;
        }
    }
    class BufferAttribute {
        array: Float32Array;
        itemSize: number;
        count: number;
        version: number;
        usage: number | null;
        constructor(array: Float32Array, size: number) {
            created.attributes++;
            this.array = array;
            this.itemSize = size;
            this.count = array.length / size;
            this.version = 0;
            this.usage = null;
        }
        set needsUpdate(v: boolean) {
            if (v) this.version++;
        }
        setUsage(u: number) {
            this.usage = u;
            return this;
        }
    }
    class BufferGeometry {
        attributes: Record<string, BufferAttribute>;
        index: BufferAttribute | null;
        drawRange: { start: number; count: number };
        disposed?: boolean;
        constructor() {
            created.geometries++;
            this.attributes = {};
            this.index = null;
            this.drawRange = { start: 0, count: Infinity };
        }
        setAttribute(name: string, attribute: BufferAttribute) {
            this.attributes[name] = attribute;
        }
        setIndex(index: BufferAttribute) {
            this.index = index;
        }
        setDrawRange(start: number, count: number) {
            this.drawRange.start = start;
            this.drawRange.count = count;
        }
        dispose() {
            this.disposed = true;
        }
    }
    class PlaneGeometry extends BufferGeometry {}
    class MeshBasicNodeMaterial {
        disposed?: boolean;
        constructor(p: object) {
            created.materials++;
            Object.assign(this, p);
        }
        dispose() {
            this.disposed = true;
        }
    }
    class V4Mesh {
        geometry: BufferGeometry;
        material: MeshBasicNodeMaterial;
        position: Vec;
        visible: boolean;
        parent: unknown;
        events: number;
        constructor(meshGeometry: BufferGeometry, meshMaterial: MeshBasicNodeMaterial) {
            created.meshes++;
            this.geometry = meshGeometry;
            this.material = meshMaterial;
            this.position = new Vec();
            this.visible = true;
            this.parent = null;
            this.events = 0;
        }
        dispatchEvent() {
            this.events++;
        }
    }
    class V4Instanced extends V4Mesh {
        count: number;
        instanceMatrix: BufferAttribute;
        constructor(meshGeometry: BufferGeometry, meshMaterial: MeshBasicNodeMaterial, count: number) {
            super(meshGeometry, meshMaterial);
            created.instanced++;
            this.count = count;
            this.instanceMatrix = new BufferAttribute(new Float32Array(count * 16), 16);
        }
    }
    return {
        created,
        THREE: {
            BufferGeometry,
            BufferAttribute,
            PlaneGeometry,
            MeshBasicNodeMaterial,
            Mesh: V4Mesh,
            InstancedMesh: V4Instanced,
            Color,
            Vector3: Vec,
            DoubleSide: 2,
            AdditiveBlending: 2,
            DynamicDrawUsage: 35048,
        } as unknown as ThreeLib,
    };
}

void test('V4 burst pool: one mesh, compacted live quads, 0 draws when idle, no allocation per frame', async () => {
    const { createBurstPool, BURST } = await import('../../Scripts/journey/Particles.ts');
    const { hasDrawRange } = await import('../../Scripts/journey/RenderQuality.ts');
    const { THREE: three, created } = v4Three();
    const pool = createBurstPool(three, 64);
    assert.equal(created.meshes, 1);
    assert.equal(pool.mesh.visible, false);
    assert.equal(hasDrawRange(pool.mesh), false, 'idle pool issues no zero-index draw (ISS-032) and is hidden');
    const before = { ...created };
    const colors = pool.mesh.geometry.attributes.fxColor.array;
    for (const preset of Object.values(BURST)) {
        for (const key of ['life', 'size0', 'size1', 'alpha', 'r', 'g', 'b'] as const)
            assert.ok(Number.isFinite(preset[key]), key);
        assert.ok(preset.life > 0 && preset.life <= 1.5, 'short-lived (no lingering clutter)');
    }
    pool.spawn(BURST.dust, 100, 5, 0.3, -2, 0.5);
    pool.spawn(BURST.spark, 100, 5, 0.5, 3, 4);
    pool.spawn(BURST.chip, 100, 5, 0.6, 1, 3);
    assert.equal(pool.update(1 / 60, 100, 5), 3);
    assert.equal(pool.mesh.geometry.drawRange.count, 18, 'draw range = live quads × 6');
    assert.equal(pool.mesh.visible, true);
    assert.equal(pool.mesh.position.x, 100, 'anchored (small float32 offsets)');
    // Positions near the anchor; alpha rises (fade-in) then reaches 0 at end of life.
    const positions = pool.mesh.geometry.attributes.position.array;
    for (let i = 0; i < 12 * 3; i++) assert.ok(Math.abs(positions[i]) < 3);
    assert.ok(colors[3] > 0 && colors[3] <= BURST.dust.alpha);
    const shapes = pool.mesh.geometry.attributes.fxShape.array;
    assert.deepEqual([shapes[0], shapes[4], shapes[8]], [0, 0, 2], 'soft dust, soft spark, hard chip');
    for (let i = 0; i < 120; i++) pool.update(1 / 60, 100, 5);
    assert.equal(pool.live, 0);
    assert.equal(pool.mesh.visible, false);
    assert.equal(pool.mesh.geometry.drawRange.count, 0);
    // One minute of heavy use: nothing constructed.
    for (let f = 0; f < 3600; f++) {
        if (f % 3 === 0) pool.spawn(BURST.grain, f * 0.1, 0, -1, 0.3, -0.2);
        if (f % 90 === 0) for (let k = 0; k < 8; k++) pool.spawn(BURST.chip, f * 0.1, 0, 0.6, k - 4, 3);
        pool.update(1 / 60, Math.round(f * 0.1), 0);
        assert.ok(pool.live <= 64);
    }
    assert.deepEqual(created, before, 'no THREE objects constructed while spawning / updating');
});

void test('V4 burst pool: the tier limit bounds live quads; physics and alignment; clear and dispose', async () => {
    const { createBurstPool, BURST } = await import('../../Scripts/journey/Particles.ts');
    const { VFX_TIERS } = await import('../../Scripts/journey/VfxRules.ts');
    const { THREE: three } = v4Three();
    const pool = createBurstPool(three, 64);
    pool.setLimit(VFX_TIERS.reduced.burst);
    for (let i = 0; i < 200; i++) pool.spawn(BURST.lift, i, 0, 0, 1, 1);
    assert.equal(pool.update(1 / 60, 0, 0), VFX_TIERS.reduced.burst, 'reduced tier: at most 32 live');
    pool.setLimit(VFX_TIERS.full.burst);
    for (let i = 0; i < 200; i++) pool.spawn(BURST.lift, i, 0, 0, 1, 1);
    assert.equal(pool.update(1 / 60, 0, 0), 64);
    pool.clear();
    assert.equal(pool.live, 0);
    assert.equal(pool.mesh.visible, false);
    // Gravity pulls a chip down; a rising preset (negative gravity) goes up; a speed line lies along its velocity.
    pool.spawn(BURST.chip, 0, 0, 0, 0, 0);
    pool.spawn(BURST.speedLine, 0, 10, 0, -6, 0);
    for (let i = 0; i < 20; i++) pool.update(1 / 60, 0, 0);
    const p = pool.mesh.geometry.attributes.position.array;
    const chipY = (p[1] + p[4] + p[7] + p[10]) / 4;
    assert.ok(chipY < -0.5, `chip fell (${chipY})`);
    const lineDx = Math.abs(p[12 + 3] - p[12]),
        lineDy = Math.abs(p[12 + 4] - p[12 + 1]);
    assert.ok(lineDx > 5 * lineDy, 'speed line long axis follows its (horizontal) velocity');
    pool.dispose();
    assert.equal((pool.mesh.geometry as unknown as Disposable).disposed, true);
    assert.equal((pool.mesh.material as unknown as Disposable).disposed, true);
    assert.equal(pool.spawn(BURST.dust, 0, 0, 0), -1, 'spawn after dispose is a no-op');
    pool.dispose();
});

void test('V4 Flow ribbon: spaced points, age-out, aura quad, tier limit, hidden when off', async () => {
    const { createFlowRibbon, RIBBON } = await import('../../Scripts/journey/Particles.ts');
    const { hasDrawRange } = await import('../../Scripts/journey/RenderQuality.ts');
    const { THREE: three, created } = v4Three();
    const ribbon = createFlowRibbon(three, 40);
    assert.equal(hasDrawRange(ribbon.mesh), false);
    const before = { ...created };
    let x = 0;
    for (let f = 0; f < 60; f++) {
        x += 30 / 60;
        ribbon.update(1 / 60, x, 2, 0.5, 0.3, 0.2);
    }
    // 0.5 u per frame ≥ spacing 0.28: one point per frame, aged out after 0.5 s (30 frames).
    assert.ok(ribbon.points >= 29 && ribbon.points <= 31, `points ${ribbon.points}`);
    assert.equal(ribbon.mesh.visible, true);
    assert.equal(ribbon.mesh.geometry.drawRange.start, 0, 'aura quad drawn first');
    assert.equal(ribbon.mesh.geometry.drawRange.count, 6 + (ribbon.points - 1) * 6);
    assert.equal(ribbon.mesh.position.z, RIBBON.z);
    assert.ok(RIBBON.z < 1 && RIBBON.auraZ < 1, 'ribbon and aura sit behind the rider (z 1)');
    const rib = ribbon.mesh.geometry.attributes.rib.array;
    assert.ok(rib[4 * 4] > rib[(4 + 20) * 4], 'fades toward the tail');
    // Slow rider: points only every 0.28 u.
    const slow = createFlowRibbon(three, 40);
    for (let f = 0; f < 30; f++) slow.update(1 / 60, f * 0.05, 0, 0.5, 0.3, 0);
    assert.ok(slow.points <= Math.ceil((30 * 0.05) / RIBBON.spacing) + 1);
    // Reduced tier limit.
    ribbon.setLimit(24);
    for (let f = 0; f < 60; f++) {
        x += 1;
        ribbon.update(1 / 120, x, 2, 0.5, 0.3, 0.2);
    }
    assert.ok(ribbon.points <= 24);
    // Off: no new points; ages out and hides (0 draws).
    for (let f = 0; f < 60; f++) ribbon.update(1 / 60, x, 2, 0, 0.3, 0);
    assert.equal(ribbon.points, 0);
    assert.equal(ribbon.mesh.visible, false);
    assert.equal(created.meshes - before.meshes, 1, 'only the second ribbon was constructed');
    ribbon.dispose();
    slow.dispose();
});

void test('V4 rider dust writes the same matrices as the legacy Object3D path, anchored at the rider', async () => {
    const { createParticles: createDust, DUST_COUNT } = await import('../../Scripts/journey/Particles.ts');
    const { THREE: three } = v4Three();
    const dust = createDust({ accentColor: '#ffe1a0' }, three);
    assert.equal(dust.points.count, DUST_COUNT);
    let origin = 0;
    const steps: [number, number, boolean][] = [
        [1 / 60, 12, false],
        [1 / 30, 30, false],
        [1 / 60, 20, true],
        [0.02, 8, false],
    ];
    for (const [dt, speed, air] of steps) {
        dust.update(5000.25, 42.5, dt, speed, air, 0.3);
        origin += dt * (air ? 0.4 : 1);
        const m = dust.points.instanceMatrix.array;
        for (let index = 0; index < DUST_COUNT; index++) {
            const age = (origin + index / DUST_COUNT) % 1;
            const x = 5000.25 - age * (air ? 2 : 1 + speed * 0.45) - 0.6;
            const y = 42.5 - 0.35 + age * (0.25 + (index % 4) * 0.06) + Math.sin(index * 12.1) * age * 0.18;
            const o = index * 16;
            assert.ok(Math.abs(dust.points.position.x + m[o + 12] - x) < 1e-4);
            assert.ok(Math.abs(dust.points.position.y + m[o + 13] - y) < 1e-4);
            assert.ok(Math.abs(m[o + 14] - (-0.4 + (index % 7) * 0.03)) < 1e-6);
            assert.ok(
                Math.abs(m[o] - (0.045 + age * 0.035)) < 1e-6 &&
                    m[o] === m[o + 5] &&
                    m[o] === m[o + 10] &&
                    m[o + 15] === 1
            );
        }
    }
});

void test('V4 rules: tiers only degrade, the storm never covers the rider, engulf and pulse timing', async () => {
    const rules = await import('../../Scripts/journey/VfxRules.ts');
    const { EFFECT_TIERS } = await import('../../Scripts/journey/RenderQuality.ts');
    const { full, reduced } = rules.VFX_TIERS;
    assert.equal(rules.vfxTier(EFFECT_TIERS.full), full);
    assert.equal(rules.vfxTier(EFFECT_TIERS.reduced), reduced);
    assert.equal(rules.vfxTier(undefined), full);
    for (const key of [
        'burst',
        'ribbon',
        'speedStreaks',
        'flowStreaks',
        'stormStreaks',
        'stormDetail',
        'chasmRate',
        'stormLiftRate',
    ] as const) {
        assert.ok(reduced[key] <= full[key], `reduced ${key} ≤ full`);
    }
    assert.ok(reduced.stormLayerStart >= full.stormLayerStart, 'reduced drops storm layers');
    assert.equal(reduced.chromatic, false);
    for (const key of ['burst', 'ribbon', 'stormStreaks'] as const)
        assert.ok(full[key] <= rules.VFX_CAPACITY[key], `capacity ≥ ${key}`);
    assert.ok(full.flowStreaks <= rules.VFX_CAPACITY.speedStreaks);
    // Depth ordering: front layers end behind the front; the layers are sorted back to front.
    assert.deepEqual(rules.stormLayerViolations(), []);
    assert.ok(
        rules.STORM_LAYERS.some((layer) => layer.z > rules.RIDER_Z),
        'a veil passes in front of the dunes'
    );
    assert.ok(
        rules.STORM_LAYERS.some((layer) => layer.z < rules.RIDER_Z && rules.stormLayerExtent(layer) > 0),
        'layers behind the rider may lean past the front (depth test keeps the rider)'
    );
    const bad = [{ ...rules.STORM_LAYERS[3], name: 'bad', front: 0 }];
    assert.deepEqual(rules.stormLayerViolations(bad), ['bad'], 'a front layer reaching the front is flagged');
    assert.ok(rules.STORM_STREAK_Z.max < rules.RIDER_Z, 'storm streaks stay behind the rider');
    // Vignette: nothing before the first warning, monotonic, capped.
    assert.equal(rules.stormVignette(0.3), 0);
    let last = 0;
    for (let d = 0.45; d <= 1; d += 0.05) {
        const v = rules.stormVignette(d);
        assert.ok(v >= last);
        last = v;
    }
    assert.ok(rules.stormVignette(1, true) > rules.stormVignette(1, false) && rules.stormVignette(1, true) <= 0.72);
    // Pulse ≤ 3 Hz, steady under reduced motion, none outside last chance.
    assert.ok(rules.STORM_PULSE_HZ < 3);
    assert.equal(rules.stormPulse(1.3, false), 0);
    assert.equal(rules.stormPulse(1.3, true, true), 0.5);
    // Engulf: 0 → 1 over ENGULF_TIME, eased, and the rest veil is partial.
    assert.equal(rules.engulfAmount(0), 0);
    assert.equal(rules.engulfAmount(rules.ENGULF_TIME), 1);
    assert.ok(rules.engulfAmount(rules.ENGULF_TIME / 2) === 0.5);
    assert.ok(rules.ENGULF_TIME <= 0.8 && rules.ENGULF_REST > 0 && rules.ENGULF_REST < 1);
    // Streak counts follow danger and the tier capacity.
    assert.equal(rules.stormStreakCount(24, 0.3), 0);
    assert.equal(rules.stormStreakCount(24, 1), 24);
    assert.equal(rules.stormStreakCount(reduced.stormStreaks, 1), 12);
});

void test('V4 rules: speed streaks (legacy numbers, Flow boost, reduced motion), Flow levels, trick poses', async () => {
    const rules = await import('../../Scripts/journey/VfxRules.ts');
    // Without boost / reduced motion: the pre-V4 formula over 12 clones.
    for (const speed of [8, 10, 11, 14, 19, 23, 28, 40]) {
        const rush = Math.max(0, (speed - 10) / 18);
        let legacy = 0;
        for (let i = 0; i < 12; i++) if (rush > 0.05 && i < Math.ceil(rush * 12)) legacy++;
        assert.equal(rules.speedStreakCount(speed, 12), Math.min(12, legacy), `speed ${speed}`);
    }
    assert.ok(rules.speedStreakCount(14, 18, 0.4) > rules.speedStreakCount(14, 12), 'Flow: denser');
    assert.ok(rules.speedStreakCount(30, 12, 0, true) <= 6, 'reduced motion halves the streaks');
    const v1 = rules.flowVisual(1, 1),
        v3 = rules.flowVisual(3, 1),
        off = rules.flowVisual(2, 0);
    for (const key of ['ribbon', 'width', 'aura', 'streakBoost'] as const)
        assert.ok(v3[key] > v1[key], `level III > I: ${key}`);
    assert.equal(off.ribbon, 0);
    assert.equal(off.aura, 0);
    assert.equal(rules.flowVisual(9, 1).ribbon, v3.ribbon, 'level clamps to III');
    const air = {
        grounded: false,
        wing: false,
        pressed: true,
        spinDir: -1,
        wipeout: 0,
        grab: 0,
        grabTotal: 0.4,
        grabBase: 0.4,
    };
    assert.deepEqual(rules.trickPoseTargets(air), { tuck: 1, layout: 0, stretch: 0 }, 'Salto: tuck');
    assert.deepEqual(
        rules.trickPoseTargets({ ...air, spinDir: 1 }),
        { tuck: 0, layout: 1, stretch: 0 },
        'Salto arrière: layout'
    );
    assert.deepEqual(
        rules.trickPoseTargets({ ...air, pressed: false, spinDir: 0, grab: 1, grabTotal: 0.55 }),
        { tuck: 0, layout: 0, stretch: 1 },
        'Saisie tendue: stretch'
    );
    assert.deepEqual(
        rules.trickPoseTargets({ ...air, pressed: false, spinDir: 1, grab: 1 }),
        { tuck: 0.65, layout: 0, stretch: 0 },
        'flip then grab: tucked grab'
    );
    assert.deepEqual(rules.trickPoseTargets({ ...air, grounded: true }), { tuck: 0, layout: 0, stretch: 0 });
    assert.deepEqual(rules.trickPoseTargets({ ...air, wing: true }), { tuck: 0, layout: 0, stretch: 0 });
    assert.deepEqual(rules.trickPoseTargets({ ...air, wipeout: 0.3 }), { tuck: 0, layout: 0, stretch: 0 });
    let value = 0;
    for (let i = 0; i < 30; i++) value = rules.easeToward(value, 1, 1 / 120);
    assert.ok(value > 0.95, 'eases in within ~0.25 s');
});

void test('V6 rules (ISS-036): grace reads as danger 0, the plume reaches in with danger and never covers the rider', async () => {
    const rules = await import('../../Scripts/journey/VfxRules.ts');
    assert.equal(rules.stormDanger(null), 0);
    assert.equal(rules.stormDanger({ enabled: false, danger: 0.9 }), 0, 'Voyage / Zen');
    assert.equal(rules.stormDanger({ enabled: true, active: false, danger: 0.9 }), 0, 'grace period');
    assert.equal(rules.stormDanger({ enabled: true, active: true, danger: 0.7 }), 0.7);
    assert.equal(rules.stormDanger({ enabled: true, danger: 0.7 }), 0.7, 'no `active` field: legacy shape');
    assert.equal(rules.stormDanger({ enabled: true, active: false, caught: true, danger: 0 }), 1);
    const P = rules.STORM_PLUME;
    // Nothing at or below the run-start danger; monotonic in danger; layout-scaled.
    assert.equal(rules.stormPlume(0.5, 'portrait', 11, 4).strength, 0);
    let last = -Infinity;
    for (let d = 0.5; d <= 1.0001; d += 0.02) {
        const plume = rules.stormPlume(d, 'portrait', 11, 20);
        assert.ok(plume.edge >= last - 1e-9, `monotonic at ${d}`);
        last = plume.edge;
    }
    assert.ok(rules.stormPlume(0.6, 'portrait', 11, 20).strength > 0.9, 'danger 0.6 already shows at full strength');
    assert.ok(rules.stormPlume(0.9, 'desktop', 46, 30).edge / 46 < rules.stormPlume(0.9, 'portrait', 46, 30).edge / 46);
    // Depth contract: the front quad (z > rider) always ends ≥ frontClear left of
    // the rider; the back quad (z < rider) is depth-safe and keeps its 0.5 contour
    // ≥ backClear left of it. Over every width / rider offset / danger.
    assert.ok(P.backZ < rules.RIDER_Z && P.frontZ > rules.RIDER_Z);
    for (const width of [6, 11, 12, 24, 46, 60])
        for (let offset = 0.5; offset < width; offset += 0.5)
            for (let d = 0.5; d <= 1; d += 0.05) {
                const plume = rules.stormPlume(d, 'portrait', width, offset);
                if (plume.front.strength > 0)
                    assert.ok(
                        plume.front.extent <= offset - P.frontClear + 1e-9,
                        `front at w ${width} o ${offset} d ${d}`
                    );
                if (plume.strength > 0)
                    assert.ok(plume.edge <= offset - P.backClear + 1e-9, `back at w ${width} o ${offset} d ${d}`);
            }
    // Vignette reach stops short of the rider; overtaking dust from danger 0.6, none under reduced motion.
    for (const [fx, w] of [
        [0.2, 11],
        [0.38, 12],
        [0.44, 46],
    ]) {
        assert.ok(
            rules.stormVignetteReach(fx, w) + 0.055 <= fx - 1.2 / w + 1e-9 || rules.stormVignetteReach(fx, w) === 0.1
        );
    }
    assert.equal(rules.stormOvertakeCount(24, 0.59), 0);
    assert.ok(rules.stormOvertakeCount(24, 0.9) >= 8);
    assert.equal(rules.stormOvertakeCount(24, 0.95, true), 0);
});

// Runtime smoke test (stubbed three): Feedback + StormFx wiring over the real
// event bus, Storm / Flow shapes and a seeded Libre level.
interface StubMesh {
    isMesh: boolean;
    children: StubMesh[];
}
interface StubInstanced {
    visible: boolean;
    count: number;
    isInstancedMesh: boolean;
    instanceMatrix: { array: Float32Array };
}
type LiveState = { -readonly [K in keyof JourneyState]-?: NonNullable<JourneyState[K]> } & {
    t?: number;
    stormWall: { wall: unknown };
};
const ACCENT_LEVEL = { accentColor: 0xffe1a0 } as unknown as JourneyLevel;
interface FakeChild {
    parent: unknown;
}

void test('V4 runtime: storm depth and draws, catch engulf holds the results 0.8 s, Flow ribbon, event bursts, tiers, reset', async () => {
    const { readFile } = await import('node:fs/promises');
    const { createFeedback, updateFeedback } = await import('../../Scripts/journey/runtime/Feedback.ts');
    const { createEventBus } = await import('../../Scripts/journey/meta/Events.ts');
    const { createStorm } = await import('../../Scripts/journey/Storm.ts');
    const { createFlow } = await import('../../Scripts/journey/FlowMode.ts');
    const { seededLevel } = await import('../../Scripts/journey/Terrain.ts');
    const { actLayout } = await import('../../Scripts/journey/WorldSequence.ts');
    const { EFFECT_TIERS } = await import('../../Scripts/journey/RenderQuality.ts');
    const { STORM_STREAK_Z, RIDER_Z, ENGULF_TIME } = await import('../../Scripts/journey/VfxRules.ts');
    const { Mesh: WebGpuMesh, Color } = (await import('three/webgpu')) as unknown as {
        Mesh: new (geometry: unknown, material: unknown) => StubMesh;
        Color: new (r: number, g: number, b: number) => { b: number };
    };
    const base = JSON.parse(
        await readFile(
            new URL('../../../MudBlazorWebAppJeremyEtu/App_Data/journey-levels/aube-des-dunes.json', import.meta.url),
            'utf8'
        )
    );
    const level = seededLevel(base, 2026, 'libre');
    assert.ok(level);
    const scene = {
        children: [] as FakeChild[],
        add(...objects: FakeChild[]) {
            for (const o of objects) {
                o.parent = this;
                this.children.push(o);
            }
        },
        remove(o: FakeChild) {
            this.children.splice(this.children.indexOf(o), 1);
            o.parent = null;
        },
    };
    const streakSource = new WebGpuMesh({}, {});
    const streakAsset = new WebGpuMesh(null, null);
    streakAsset.isMesh = false;
    streakAsset.children.push(streakSource);
    // A rock of a generated act (for the « AU RAS ! » flash) and a chasm on screen.
    let rock = null,
        gap = null;
    for (let act = 1; act < 40 && (!rock || !gap); act++) {
        const layout = actLayout(level, act);
        rock ??= layout?.rocks?.[0] ?? null;
        gap ??= layout?.gaps?.[0] ?? null;
    }
    assert.ok(rock && gap, 'seeded Libre level has rocks and chasms');
    const state = {
        scene,
        level,
        sequence: null,
        mode: 'libre',
        x: 500,
        y: 3,
        speed: 22,
        playing: true,
        paused: false,
        finished: false,
        grounded: true,
        route: 'ground',
        wipeout: 0,
        events: createEventBus(),
        settings: { reducedMotion: 'off' },
        performance: { tier: EFFECT_TIERS.full },
        environment: { shared: { nightFactor: { value: 0 } } },
        trailMaterial: { color: new Color(0.9, 0.8, 0.5) },
        lastLaunch: { t: -1, x: 0, perfect: false, speed: 0, route: 'ground' },
        assets: { scenery: { getObjectByName: (name: string) => (name === 'WindStreak' ? streakAsset : null) } },
        camera: {
            position: { x: 506, y: 6, z: 32 },
            left: -16,
            right: 16,
            top: 9,
            bottom: -9,
            zoom: 1,
            quaternion: { x: 0, y: 0, z: 0, w: 1 },
            updateMatrixWorld() {},
            matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
        },
    } as unknown as LiveState;
    state.storm = createStorm(true, state.x);
    state.flow = createFlow(true);
    createFeedback(state, ACCENT_LEVEL);
    const vfx = state.vfx,
        storm = vfx.storm;
    const streak = () => state.speedStreaks[0] as unknown as StubInstanced;
    assert.equal(state.speedStreaks.length, 1, 'speed streaks: one InstancedMesh');
    assert.ok(streak().isInstancedMesh);
    assert.equal(state.stormWall.wall, storm.body);
    assert.equal(vfx.keeperMeshes.length, 4);
    const made = bag.__v4Made?.objects;
    const frame = (n = 1, dt = 1 / 60) => {
        for (let i = 0; i < n; i++) {
            state.t = (state.t ?? 0) + dt * 1000;
            updateFeedback(state, dt, state.t);
        }
    };
    const draws = () =>
        [vfx.pool.mesh, vfx.ribbon.mesh, storm.body, storm.streaks, storm.overlay, streak()].filter(
            (mesh) => mesh.visible
        ).length;

    // Run start (gap 60, danger 0.5): nothing of the storm is drawn.
    state.speed = 8;
    frame(3);
    assert.equal(storm.body.visible || storm.streaks.visible || storm.overlay.visible, false, 'storm far: 0 draws');
    // Grace period (V6, Storm.js active false): a close front still reads as danger 0.
    state.storm.active = false;
    state.storm.x = state.x - 30;
    state.storm.gap = 30;
    state.storm.danger = 0.75;
    frame(2);
    assert.equal(storm.body.visible || storm.streaks.visible || storm.overlay.visible, false, 'grace: 0 draws');
    // Closing in (gap 30, off screen): the left-edge plume (body mesh, wall quads off
    // screen), forward streaks and the edge vignette, all clear of the rider.
    state.storm.active = true;
    frame(2);
    assert.equal(storm.body.visible, true, 'V6: the plume shows through the body mesh');
    assert.ok(state.storm.x + 7 < state.camera.position.x + state.camera.left, 'the wall itself is off screen');
    assert.ok(storm.plume.strength > 0.9 && storm.plume.edge > 1, `plume ${JSON.stringify(storm.plume)}`);
    assert.equal(storm.overlay.visible, true);
    assert.ok(storm.streaks.visible && storm.streaks.count > 0);
    const clearOf = () => {
        // Front plume quad (z > rider): its right end stays ≥ frontClear left of the rider.
        const pos = storm.body.geometry.attributes.position.array;
        for (let i = 0; i < pos.length / 12; i++) {
            if (pos[i * 12 + 2] < RIDER_Z) continue; // behind the rider: the depth test keeps it
            for (let v = 0; v < 4; v++) {
                const x = storm.body.position.x + pos[i * 12 + v * 3];
                assert.ok(x <= state.x - 0.5 + 1e-6, `quad ${i} vertex at ${x - state.x} u from the rider`);
            }
        }
        const riderFx =
            (state.x - state.camera.position.x - state.camera.left) / (state.camera.right - state.camera.left);
        assert.ok(storm.uniforms.clear.value <= riderFx - 0.05, 'the vignette stops short of the rider');
    };
    clearOf();
    // Front on screen (gap 5, last chance).
    state.storm.x = state.x - 5;
    state.storm.gap = 5;
    state.storm.danger = 0.96;
    state.storm.lastChance = true;
    frame(2);
    assert.equal(storm.body.visible, true);
    assert.ok(Math.abs(storm.body.position.x - state.storm.x) <= 0.3);
    const m = storm.streaks.instanceMatrix.array;
    let overtaking = 0;
    for (let i = 0; i < storm.streaks.count; i++) {
        const z = m[i * 16 + 14],
            x = storm.streaks.position.x + m[i * 16 + 12];
        assert.ok(z >= STORM_STREAK_Z.min - 1e-6 && z < RIDER_Z, 'streak behind the rider');
        if (x > state.x - 1.5 + 1e-6) overtaking++;
    }
    // V6: from danger 0.6 a share of the dust overtakes the rider (behind it in depth).
    assert.ok(
        overtaking > 0 && overtaking <= Math.round(storm.streaks.count * 0.4) + 1,
        `${overtaking} overtaking streaks`
    );
    clearOf();
    state.settings.reducedMotion = 'on';
    frame(2);
    for (let i = 0; i < storm.streaks.count; i++) {
        assert.ok(
            storm.streaks.position.x + m[i * 16 + 12] <= state.x - 1.5 + 1e-6,
            'reduced motion: no overtaking streaks'
        );
    }
    state.settings.reducedMotion = 'off';
    frame(2);
    assert.ok(draws() <= 4, `storm on screen: body + streaks + overlay (+ speed streaks): ${draws()}`);
    // Catch: the bus event sets the hold; the results wait ENGULF_TIME.
    state.storm.caught = true;
    state.storm.gap = 0;
    state.storm.x = state.x;
    state.events.emit('storm:caught', { t: 0, x: state.x, seconds: 90, distance: 500 });
    assert.equal(state.stormHold, ENGULF_TIME);
    const ended = () => state.storm.caught && state.playing && !(state.stormHold > 0); // Render.js condition
    let frames = 0;
    while (!ended() && frames < 200) {
        frame();
        frames++;
    }
    assert.ok(frames >= 47 && frames <= 50, `results after ~0.8 s (${frames} frames)`);
    assert.equal(storm.overlay.visible, true);
    assert.equal(storm.overlay.scale.x, 32 * 1.002, 'engulf covers the full view width');
    state.playing = false;
    state.finished = true;
    frame(200);
    assert.equal(storm.body.visible, true, 'the storm stays behind the results card (CameraAgent hold)');
    assert.ok(storm.body.position.x > state.storm.x + 3, 'the front keeps rolling over the caught rider');
    assert.equal(storm.overlay.visible, true);
    // Replay: run:start clears everything.
    state.playing = true;
    state.finished = false;
    state.storm = createStorm(true, state.x);
    state.events.emit('run:start', { t: 0, x: state.x, mode: 'libre', levelId: level.id, chapterId: null });
    frame();
    assert.equal(state.stormHold, 0);
    assert.equal(storm.overlay.visible, false);

    // Flow: ribbon + aura while active, a burst ring on flow:start, eased out after.
    state.speed = 30;
    state.flow.active = true;
    state.flow.level = 2;
    state.events.emit('flow:start', { t: 0, x: state.x, level: 1, trigger: 'gauge', count: 1, multiplier: 1 });
    for (let i = 0; i < 40; i++) {
        state.x += 0.5;
        frame();
    }
    assert.equal(vfx.ribbon.mesh.visible, true);
    assert.ok(vfx.ribbon.points > 10);
    assert.ok(state.trailMaterial.color.b < 0.5, 'trail flecks warm up in Flow');
    assert.ok(streak().count > 12, `Flow: denser speed streaks (${streak().count} > 12)`);
    const spreadOf = () => {
        const a = streak().instanceMatrix.array;
        let lo = Infinity,
            hi = -Infinity;
        for (let i = 0; i < streak().count; i++) {
            lo = Math.min(lo, a[i * 16 + 13]);
            hi = Math.max(hi, a[i * 16 + 13]);
        }
        return hi - lo;
    };
    const atRest = spreadOf();
    state.camera.zoom = 0.6;
    frame();
    const zoomed = spreadOf();
    state.camera.zoom = 1;
    assert.ok(Math.abs(zoomed - atRest / 0.6) < 1e-3, 'speed streaks spread with 1 / zoom (CameraAgent V4 zoom)');
    state.flow.active = false;
    for (let i = 0; i < 240; i++) {
        state.x += 0.5;
        frame();
    }
    assert.equal(vfx.ribbon.mesh.visible, false, 'Flow fades out');
    assert.ok(Math.abs(state.trailMaterial.color.b - 0.5) < 0.01, 'trail colour restored');

    // Event bursts: wipeout debris, close call, perfect launch, boost lines, chasm dust.
    const live = () => {
        frame();
        return vfx.pool.live;
    };
    frame(120);
    assert.equal(vfx.pool.live, 0);
    state.events.emit('wipeout', { t: 0, x: state.x, lost: {}, cause: 'rock' });
    assert.ok(live() >= 8, 'rock wipeout: chips + dust');
    frame(120);
    state.x = rock.x1 + 0.2;
    state.obstacleCursor = rock.id;
    state.camera.position.x = state.x + 6;
    frame(); // a backward teleport reads as a restart (resetVfx): settle first
    state.events.emit('obstacle:clear', {
        t: 0,
        x: state.x,
        kind: rock.kind,
        method: 'jump',
        close: true,
        margin: 0.2,
    });
    assert.equal(live(), 3, 'full tier: white core + 2 chromatic fringes');
    frame(60);
    state.settings.reducedMotion = 'on';
    frame();
    state.events.emit('obstacle:clear', {
        t: 0,
        x: state.x,
        kind: rock.kind,
        method: 'jump',
        close: true,
        margin: 0.2,
    });
    assert.equal(live(), 1, 'reduced motion: no chromatic fringes');
    state.settings.reducedMotion = 'off';
    frame(60);
    state.lastLaunch.t = 12;
    state.lastLaunch.x = state.x;
    state.lastLaunch.perfect = true;
    state.lastLaunch.speed = 24;
    assert.equal(live(), 8, 'perfect launch: ring + 3 sparks + 4 dust');
    frame(60);
    state.lastLandingBoost = 2.4;
    state.events.emit('landing', {
        t: 0,
        x: state.x,
        kind: 'clean',
        route: 'ground',
        turns: 1,
        tricks: 1,
        airTime: 1,
        enteredSkyway: false,
    });
    assert.equal(live(), 6, 'down-face boost: 5 speed lines + a puff');
    frame(60);
    state.x = gap.x0 - 4;
    state.camera.position.x = gap.x0 + 2;
    frame(60);
    assert.ok(vfx.pool.live > 0, 'chasm on screen: dust trickles off the lips');

    // Tier: reduced lowers live counts and drops the far storm layer.
    state.performance.tier = EFFECT_TIERS.reduced;
    frame(120); // the new limit applies from the next frame; live bursts just expire
    for (let i = 0; i < 200; i++)
        vfx.pool.spawn(
            {
                life: 1,
                size0: 0.1,
                size1: 0.1,
                stretch: 1,
                gravity: 0,
                drag: 0,
                alpha: 1,
                shape: 0,
                align: 0,
                r: 1,
                g: 1,
                b: 1,
            },
            state.x,
            0,
            0
        );
    assert.ok(live() <= 32);
    state.storm.x = state.x - 5;
    state.storm.gap = 5;
    state.storm.danger = 0.96;
    state.storm.active = true;
    frame();
    assert.equal(storm.body.geometry.drawRange.start, 6);
    assert.ok(storm.streaks.count <= 12);

    // Steady state allocates no three objects; the bus listeners are replaced, not stacked.
    assert.equal(bag.__v4Made?.objects, made, 'no three objects constructed per frame');
    state.storm.enabled = false;
    state.x = gap.x1 + 300;
    state.camera.position.x = state.x + 6; // nothing ambient on screen
    createFeedback(state, ACCENT_LEVEL);
    frame(120);
    assert.equal(state.vfx.pool.live, 0);
    state.events.emit('wipeout', { t: 0, x: state.x, lost: {}, cause: 'rock' });
    frame();
    assert.equal(state.vfx.pool.live, 9, 'one listener set per scene (6 chips + 3 dust, not doubled)');
    state.vfxOff();
    frame(240);
    const idle = state.vfx.pool.live;
    state.events.emit('wipeout', { t: 0, x: state.x, lost: {}, cause: 'rock' });
    frame();
    assert.ok(state.vfx.pool.live <= idle, 'unsubscribed (World.clearScene calls vfxOff)');
});
