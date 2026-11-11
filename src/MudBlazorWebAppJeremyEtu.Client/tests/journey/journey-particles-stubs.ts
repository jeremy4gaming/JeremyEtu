import { registerHooks } from 'node:module';
import { required } from '../../Scripts/shared/required.ts';

// Particles.js imports three from the browser import map; stub those specifiers for Node.
// TSL nodes are chainable proxies; `uniform(v).value` is the real v (the CPU writes into it).
const node = (): object =>
    new Proxy(function () {}, { get: (_target, key) => (key === 'then' ? undefined : node()), apply: () => node() });
export const bag = globalThis as unknown as {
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
            return {
                url: `data:text/javascript,${encodeURIComponent(required(stubs[specifier], `stub ${specifier}`))}`,
                shortCircuit: true,
            };
        return nextResolve(specifier, context);
    },
});
