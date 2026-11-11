// Horizons 3.0 Flow V6 — ISS-040: the ghost rider and the record flag are one
// mesh / one material each (≤ 3 draw calls with the flag, was ~32). The rider GLB
// is baked in its rest pose into one geometry (runtime/Ghost.js bakeGhostRider);
// this suite checks the bake against the shipped rider.glb, the draw budget, the
// material setup (translucent, single pass, no depth write, no shadows), the pose
// from the trace, the warm-up copy (same pipeline setup) and disposal.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { test, describe } from 'node:test';
import type * as Three from 'three/webgpu';
import type { JourneyState } from '../../Scripts/journey/runtime/State.ts';
import type { GhostView } from '../../Scripts/journey/runtime/Ghost.ts';
import { required } from '../../Scripts/shared/required.ts';

const threeStub = `
const counts = globalThis.__ghostCounts = { geometryDispose: 0, materialDispose: 0, meshDispose: 0 };
export const FrontSide = 0, BackSide = 1, DoubleSide = 2;
export class Color {
    constructor(value = '#ffffff') {
        const hex = typeof value === 'number' ? value : parseInt(String(value).slice(1), 16);
        const lin = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
        this.r = lin(((hex >> 16) & 255) / 255); this.g = lin(((hex >> 8) & 255) / 255); this.b = lin((hex & 255) / 255);
    }
}
class Vector3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
    setScalar(s) { return this.set(s, s, s); }
}
export class Object3D {
    constructor() {
        this.position = new Vector3(); this.scale = new Vector3(1, 1, 1); this.rotation = new Vector3();
        this.children = []; this.parent = null; this.userData = {}; this.visible = true; this.frustumCulled = true;
        this.name = ''; this.castShadow = false; this.receiveShadow = false; this.renderOrder = 0;
        this.matrixWorld = { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] };
    }
    add(...objects) { for (const o of objects) { o.parent?.remove(o); o.parent = this; this.children.push(o); } return this; }
    remove(o) { const i = this.children.indexOf(o); if (i >= 0) this.children.splice(i, 1); o.parent = null; return this; }
    traverse(fn) { fn(this); for (const c of this.children) c.traverse(fn); }
    dispatchEvent(event) { if (event.type === 'dispose') counts.meshDispose++; }
    // T · Rz · S (the rider rig only translates / scales; rotation z for the test tree).
    updateMatrixWorld() {
        const c = Math.cos(this.rotation.z), s = Math.sin(this.rotation.z), k = this.scale, p = this.position;
        const local = [c * k.x, s * k.x, 0, 0, -s * k.y, c * k.y, 0, 0, 0, 0, k.z, 0, p.x, p.y, p.z, 1];
        const a = this.parent ? this.parent.matrixWorld.elements : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
        const out = new Array(16);
        for (let col = 0; col < 4; col++) for (let r = 0; r < 4; r++)
            out[col * 4 + r] = a[r] * local[col * 4] + a[4 + r] * local[col * 4 + 1] + a[8 + r] * local[col * 4 + 2] + a[12 + r] * local[col * 4 + 3];
        this.matrixWorld.elements = out;
        for (const child of this.children) child.updateMatrixWorld(true);
    }
}
export class Group extends Object3D { constructor() { super(); this.isGroup = true; } }
export class Mesh extends Object3D {
    constructor(geometry, material) { super(); this.isMesh = true; this.geometry = geometry; this.material = material; }
}
export class BufferAttribute {
    constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.count = array.length / itemSize; }
    getX(i) { return this.array[i * this.itemSize]; }
    getY(i) { return this.array[i * this.itemSize + 1]; }
    getZ(i) { return this.array[i * this.itemSize + 2]; }
}
export class BufferGeometry {
    constructor() { this.attributes = {}; this.index = null; this.userData = {}; this.disposed = false; }
    setAttribute(name, attribute) { this.attributes[name] = attribute; return this; }
    getAttribute(name) { return this.attributes[name]; }
    setIndex(index) { this.index = index; return this; }
    computeBoundingSphere() {}
    dispose() { this.disposed = true; counts.geometryDispose++; }
}
export class MeshBasicMaterial {
    constructor(params = {}) {
        this.color = new Color(params.color ?? '#ffffff'); this.transparent = false; this.opacity = 1; this.depthWrite = true;
        this.side = FrontSide; this.vertexColors = false; this.forceSinglePass = false; this.userData = {}; this.disposed = false;
        for (const [key, value] of Object.entries(params)) if (key !== 'color') this[key] = value;
    }
    dispose() { this.disposed = true; counts.materialDispose++; }
}
`;
const stubs: Record<string, string> = {
    'three/webgpu': threeStub,
    './Track.ts': 'export function terrainHeight() { return 2; }',
    './Feedback.ts': 'export function announce(state, message) { (state.notices ??= []).push(message); }',
};
registerHooks({
    resolve(specifier, context, nextResolve) {
        const stub = Object.entries(stubs).find(([key]) => specifier === key || specifier.startsWith(`${key}?`));
        if (stub && (stub[0] === 'three/webgpu' || context.parentURL?.includes('/runtime/Ghost.ts'))) {
            return { url: `data:text/javascript,${encodeURIComponent(stub[1])}`, shortCircuit: true };
        }
        return nextResolve(specifier, context);
    },
});

const THREE = await import('three/webgpu');
const Ghost = await import('../../Scripts/journey/runtime/Ghost.ts');
const G = await import('../../Scripts/journey/meta/GhostTrace.ts');

interface GltfNode {
    name: string;
    mesh?: number;
    translation?: [number, number, number];
    scale?: [number, number, number];
    rotation?: number[];
    children?: number[];
}
interface Gltf {
    accessors: { bufferView: number; componentType: number; type: string; count: number; byteOffset?: number }[];
    bufferViews: { byteOffset?: number }[];
    materials: { pbrMetallicRoughness?: { baseColorFactor?: number[] } }[];
    nodes: GltfNode[];
    meshes: { primitives: { attributes: Record<string, number>; indices: number; material: number }[] }[];
    scenes: { nodes: number[] }[];
}
type TypedArrayCtor = Float32ArrayConstructor | Uint16ArrayConstructor | Uint32ArrayConstructor;

type GhostMesh = Three.Mesh<Three.BufferGeometry & { disposed: boolean }, Three.Material & { disposed: boolean }>;
type GhostCounts = { geometryDispose: number; materialDispose: number; meshDispose: number };
const isMesh = (object: Three.Object3D): object is GhostMesh => (object as Three.Mesh).isMesh === true;
const fakeMaterial = (params: object) => params as unknown as Three.Material;
const counts = () => (globalThis as unknown as { __ghostCounts: GhostCounts }).__ghostCounts;
const at = <T>(list: ArrayLike<T>, index: number, label: string) => required(list[index], `${label}[${index}]`);
function warmup(state: JourneyState) {
    const warm = Ghost.prepareGhostWarmup(state);
    assert.ok(warm);
    return warm;
}
function setup(state: JourneyState, plan: Parameters<typeof Ghost.setupGhost>[1]): GhostView {
    const view = Ghost.setupGhost(state, plan);
    assert.ok(view);
    return view;
}

// ---------------------------------------------------------------- the shipped rider.glb as a stub scene
async function riderTemplate() {
    const bytes = await readFile(new URL('../../wwwroot/models/journey/rider.glb', import.meta.url));
    const jsonLength = bytes.readUInt32LE(12);
    const gltf: Gltf = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8'));
    const bin = bytes.subarray(20 + jsonLength + 8);
    const types: Record<number, TypedArrayCtor> = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array };
    const sizes: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3 };
    const accessor = (index: number) => {
        const a = at(gltf.accessors, index, 'accessors'),
            view = at(gltf.bufferViews, a.bufferView, 'bufferViews');
        const T = required(types[a.componentType], 'componentType'),
            size = required(sizes[a.type], 'accessor type'),
            length = size * a.count;
        const offset = bin.byteOffset + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
        return new THREE.BufferAttribute(new T(bin.buffer.slice(offset, offset + length * T.BYTES_PER_ELEMENT)), size);
    };
    const colors = gltf.materials.map((m) => {
        const [r, g, b] = m.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1];
        return fakeMaterial({ color: { r, g, b } });
    });
    const node = (index: number): Three.Object3D => {
        const n = at(gltf.nodes, index, 'nodes');
        const object: Three.Object3D =
            n.mesh === undefined
                ? new THREE.Group()
                : (() => {
                      const primitive = at(at(gltf.meshes, n.mesh, 'meshes').primitives, 0, 'primitives');
                      const geometry = new THREE.BufferGeometry();
                      geometry.setAttribute(
                          'position',
                          accessor(required(primitive.attributes['POSITION'], 'POSITION'))
                      );
                      geometry.setAttribute('normal', accessor(required(primitive.attributes['NORMAL'], 'NORMAL')));
                      geometry.setIndex(accessor(primitive.indices));
                      return new THREE.Mesh(geometry, at(colors, primitive.material, 'materials'));
                  })();
        object.name = n.name.replace(/\s/g, '_');
        object.userData['name'] = n.name;
        if (n.translation) object.position.set(...n.translation);
        if (n.scale) object.scale.set(...n.scale);
        assert.equal(n.rotation, undefined, 'the stub scene only composes T · S');
        for (const child of n.children ?? []) object.add(node(child));
        return object;
    };
    const root = new THREE.Group();
    for (const index of at(gltf.scenes, 0, 'scenes').nodes) root.add(node(index));
    let vertices = 0,
        triangles = 0,
        wingVertices = 0,
        wingTriangles = 0,
        meshes = 0;
    root.traverse((object) => {
        if (isMesh(object)) meshes++;
    });
    root.traverse((object) => {
        if (!isMesh(object)) return;
        let wing = false;
        for (let p: Three.Object3D | null = object; p; p = p.parent) if (p.name === 'HandWing') wing = true;
        const v = object.geometry.getAttribute('position').count,
            t = (object.geometry.index as Three.BufferAttribute).count / 3;
        vertices += v;
        triangles += t;
        if (wing) {
            wingVertices += v;
            wingTriangles += t;
        }
    });
    return { root, meshes, vertices, triangles, wingVertices, wingTriangles };
}

// Draw calls a WebGPU/WebGL renderer issues for the visible meshes under `root`:
// a transparent DoubleSide material without forceSinglePass draws twice.
function drawCalls(root: Three.Object3D | null) {
    assert.ok(root);
    let draws = 0;
    const walk = (object: Three.Object3D) => {
        if (!object.visible) return;
        if (isMesh(object)) {
            const m = object.material;
            draws += m.transparent && m.side === THREE.DoubleSide && !m.forceSinglePass ? 2 : 1;
            if (object.castShadow) draws++;
        }
        for (const child of object.children) walk(child);
    };
    walk(root);
    return draws;
}

const meshesOf = (root: Three.Object3D | null) => {
    assert.ok(root);
    const out: GhostMesh[] = [];
    root.traverse((o) => {
        if (isMesh(o)) out.push(o);
    });
    return out;
};
const materialKey = (m: Three.Material) =>
    JSON.stringify([m.transparent, m.opacity, m.depthWrite, m.side, m.vertexColors, m.forceSinglePass]);

function trace(seconds = 20) {
    const recorder = G.createGhostRecorder();
    for (let t = 0; t <= seconds; t += 1 / 60) G.recordGhost(recorder, t, 2 + 12 * t, Math.sin(t), t * 0.5);
    const ghost = G.decodeGhost(
        G.encodeGhost(recorder, { seed: 7, levelId: 'aube-des-dunes', score: 1000, distance: 240, seconds })
    );
    assert.ok(ghost);
    return ghost;
}

function ghostState(template: unknown): JourneyState {
    const scene = new THREE.Group();
    const rider = new THREE.Group();
    rider.scale.setScalar(1.35);
    return {
        scene,
        rider,
        assets: { rider: template },
        mode: 'libre',
        playing: true,
        paused: false,
        finished: false,
        runSeconds: 0,
        x: 0,
        ghostView: null,
        ghostRecorder: null,
        ghostWarm: null,
    } as unknown as JourneyState;
}

void describe('Ghost rider: one baked mesh (ISS-040)', async () => {
    const glb = await riderTemplate();

    void test('the bake of rider.glb keeps every visible part except the hand wing, in one indexed geometry', () => {
        const bake = Ghost.bakeGhostRider(glb.root);
        assert.equal(bake.parts, glb.meshes - 3, 'all meshes but HandWingFrame / Canopy / Grip');
        assert.equal(bake.position.length / 3, glb.vertices - glb.wingVertices);
        assert.equal(bake.index.length / 3, glb.triangles - glb.wingTriangles);
        assert.ok(bake.index instanceof Uint16Array);
        const vertices = bake.position.length / 3;
        for (const i of bake.index) assert.ok(i < vertices);
        for (const c of bake.color) assert.ok(c > 0.2 && c <= 1, `colour ${c}`);
        // The arms are offset to the shoulders (LeftArm / RightArm translation): the
        // baked silhouette spans the arm offsets, and the board sits lowest.
        let minX = Infinity,
            maxX = -Infinity,
            minY = Infinity,
            maxY = -Infinity;
        for (let i = 0; i < vertices; i++) {
            minX = Math.min(minX, at(bake.position, i * 3, 'position'));
            maxX = Math.max(maxX, at(bake.position, i * 3, 'position'));
            minY = Math.min(minY, at(bake.position, i * 3 + 1, 'position'));
            maxY = Math.max(maxY, at(bake.position, i * 3 + 1, 'position'));
        }
        assert.ok(maxY - minY > 1.2 && maxX - minX > 1, `extent ${maxX - minX} × ${maxY - minY}`);
    });

    void test('parts bake with their node transform, back to front, lit faces brighter', () => {
        const root = new THREE.Group();
        const quad = (z: number, nz: number) => {
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute(
                'position',
                new THREE.BufferAttribute(new Float32Array([0, 0, z, 1, 0, z, 0, 1, z]), 3)
            );
            geometry.setAttribute(
                'normal',
                new THREE.BufferAttribute(new Float32Array([0, 0, nz, 0, 0, nz, 0, 0, nz]), 3)
            );
            return geometry;
        };
        const front = new THREE.Mesh(quad(0.5, 1), fakeMaterial({ color: { r: 0.2, g: 0.2, b: 0.2 } }));
        const arm = new THREE.Group();
        arm.position.set(0.35, 0.76, 0);
        const back = new THREE.Mesh(quad(-0.5, -1), fakeMaterial({ color: { r: 0.2, g: 0.2, b: 0.2 } }));
        arm.add(back);
        const hidden = new THREE.Mesh(quad(0, 1), fakeMaterial({}));
        hidden.visible = false;
        const wing = new THREE.Group();
        wing.name = 'HandWing';
        wing.add(new THREE.Mesh(quad(0, 1), fakeMaterial({})));
        root.add(front, arm, hidden, wing);
        root.position.set(5, 5, 5); // relative to the template root
        const bake = Ghost.bakeGhostRider(root);
        assert.equal(bake.parts, 2);
        assert.deepEqual(
            [...bake.position.slice(0, 3)].map((v) => +v.toFixed(5)),
            [0.35, 0.76, -0.5],
            'back part first, shoulder offset applied'
        );
        assert.deepEqual(
            [...bake.position.slice(9, 12)].map((v) => +v.toFixed(5)),
            [0, 0, 0.5]
        );
        assert.deepEqual([...bake.index], [0, 1, 2, 3, 4, 5]);
        assert.ok(
            at(bake.color, 9, 'color') > at(bake.color, 0, 'color'),
            'the camera-facing part is lit, the back-facing one gets the ambient floor'
        );
    });

    void test('a record-seed ghost + flag cost 2 draw calls (≤ 3), translucent, single pass, no depth write, no shadows', () => {
        const state = ghostState(glb.root);
        const view = setup(state, { ghost: trace(), flagX: 240, flag: 'record' });
        assert.ok(view.rider && view.flag);
        Ghost.updateGhost(state, 1 / 60);
        assert.equal(view.rider.visible, true);
        assert.equal(meshesOf(view.rider).length, 1);
        assert.equal(meshesOf(view.flag).length, 1, 'pole + pennant merged');
        assert.equal(drawCalls(view.rider), 1);
        assert.equal(drawCalls(view.flag), 1);
        assert.ok(drawCalls(state.scene) <= 3);
        for (const mesh of [...meshesOf(view.rider), ...meshesOf(view.flag)]) {
            const m = mesh.material;
            assert.equal(Array.isArray(m), false);
            assert.equal(m.transparent, true);
            assert.equal(m.depthWrite, false);
            assert.equal(m.side, THREE.FrontSide);
            assert.equal(m.forceSinglePass, true);
            assert.equal(mesh.castShadow, false);
            assert.equal(mesh.receiveShadow, false);
        }
        const riderMesh = at(meshesOf(view.rider), 0, 'rider meshes');
        assert.equal(riderMesh.material.opacity, Ghost.GHOST_OPACITY);
        assert.equal(riderMesh.material.vertexColors, true);
        assert.ok(riderMesh.geometry.getAttribute('color'));
        assert.equal(view.rider.scale.x, 1.35, 'rider scale');
        // The old clone: 15 visible meshes with double-sided transparent materials.
        assert.ok(glb.meshes - 3 >= 15);
    });

    void test('the flag geometry: pole + camera-facing pennant, one index buffer', () => {
        const state = ghostState(glb.root);
        const view = setup(state, { ghost: null, flagX: 300, flag: 'best' });
        assert.equal(view.rider, null);
        const mesh = at(meshesOf(view.flag), 0, 'flag meshes');
        const position = mesh.geometry.getAttribute('position'),
            index = (mesh.geometry.index as Three.BufferAttribute).array;
        assert.equal(index.length / 3, 13);
        const last = index.length - 3;
        const a = at(index, last, 'index'),
            b = at(index, last + 1, 'index'),
            c = at(index, last + 2, 'index');
        const cross =
            (position.getX(b) - position.getX(a)) * (position.getY(c) - position.getY(a)) -
            (position.getY(b) - position.getY(a)) * (position.getX(c) - position.getX(a));
        assert.ok(cross > 0, 'pennant front face towards +z (camera)');
        let top = 0;
        for (let i = 0; i < position.count; i++) top = Math.max(top, position.getY(i));
        assert.equal(+top.toFixed(4), 3.2);
        assert.ok(view.flag);
        assert.deepEqual([view.flag.position.x, view.flag.position.y], [300, 1.95]);
        state.x = 301;
        Ghost.updateGhost(state, 1 / 60);
        assert.deepEqual((state as unknown as { notices?: string[] }).notices, ['MEILLEURE DISTANCE DÉPASSÉE']);
    });

    void test('the ghost follows x, y and angle of the trace and hides at its end', () => {
        const state = ghostState(glb.root);
        const ghost = trace(10);
        const view = setup(state, { ghost, flagX: null, flag: null });
        const rider = view.rider;
        assert.ok(rider);
        state.runSeconds = 4.25;
        Ghost.updateGhost(state, 1 / 60);
        const pose = G.ghostPoseAt(ghost, 4.25, { x: 0, y: 0, angle: 0, done: false });
        assert.deepEqual([rider.position.x, rider.position.y, rider.rotation.z], [pose.x, pose.y, pose.angle]);
        assert.ok(rider.position.z < 1, 'behind the rider');
        state.runSeconds = 60;
        Ghost.updateGhost(state, 1 / 60);
        assert.equal(rider.visible, false);
        state.runSeconds = 1;
        state.playing = false;
        Ghost.updateGhost(state, 1 / 60);
        assert.equal(rider.visible, false);
    });

    void test('warm-up copies share the pipeline setup, stay un-culled and parked; the bake is shared, geometry is not', () => {
        const state = ghostState(glb.root);
        const warm = warmup(state);
        assert.equal(warm.length, 2);
        assert.equal(state.ghostWarm, warm);
        for (const root of warm) {
            assert.equal(root.visible, false);
            assert.ok(root.position.x < -1000);
            root.traverse((o) => assert.equal(o.frustumCulled, false));
            assert.equal(root.parent, state.scene);
        }
        const view = setup(state, { ghost: trace(), flagX: 240, flag: 'record' });
        const warmMeshes = warm.map((root) => at(meshesOf(root), 0, 'warm meshes'));
        const warmRider = at(warmMeshes, 0, 'warmMeshes'),
            warmFlag = at(warmMeshes, 1, 'warmMeshes');
        const rider = at(meshesOf(view.rider), 0, 'rider meshes'),
            flag = at(meshesOf(view.flag), 0, 'flag meshes');
        assert.equal(materialKey(warmRider.material), materialKey(rider.material));
        assert.equal(materialKey(warmFlag.material), materialKey(flag.material));
        assert.deepEqual(Object.keys(warmRider.geometry.attributes), Object.keys(rider.geometry.attributes));
        assert.notEqual(warmRider.geometry, rider.geometry, 'each mesh owns its geometry (per-mesh disposal)');
        assert.equal(
            warmRider.geometry.getAttribute('position').array,
            rider.geometry.getAttribute('position').array,
            'baked once per template'
        );
        assert.notEqual(warmRider.material, rider.material);
        for (const mesh of [warmRider, warmFlag, rider, flag]) {
            assert.equal(mesh.geometry.userData['sharedJourneyAsset'], false, 'World.clearScene disposes it');
            assert.equal(mesh.material.userData['sharedJourneyAsset'], false);
        }
    });

    void test('disposeGhost removes and frees the ghost + flag, leaves the warm-up copies to clearScene', () => {
        const state = ghostState(glb.root);
        const warm = warmup(state);
        const view = setup(state, { ghost: trace(), flagX: 240, flag: 'record' });
        const meshes = [...meshesOf(view.rider), ...meshesOf(view.flag)];
        const before = { ...counts() };
        Ghost.disposeGhost(state);
        assert.equal(state.ghostView, null);
        assert.equal(view.rider?.parent, null);
        assert.equal(view.flag?.parent, null);
        for (const mesh of meshes) {
            assert.equal(mesh.geometry.disposed, true);
            assert.equal(mesh.material.disposed, true);
        }
        assert.equal(counts().meshDispose - before.meshDispose, 2);
        for (const root of warm) {
            assert.equal(root.parent, state.scene);
            const mesh = at(meshesOf(root), 0, 'meshes');
            assert.equal(mesh.geometry.disposed, false);
            assert.equal(mesh.material.disposed, false);
        }
        Ghost.disposeGhost(state); // idempotent
        // The shared bake survives a disposal: the next ghost is built from it.
        const next = setup(state, { ghost: trace(), flagX: null, flag: null });
        assert.equal(
            at(meshesOf(next.rider), 0, 'rider meshes').geometry.getAttribute('position').array,
            at(meshesOf(at(warm, 0, 'warm')), 0, 'warm meshes').geometry.getAttribute('position').array
        );
    });

    void test('no template (assets not loaded) → no ghost mesh, flag still works; Voyage / Zen get nothing', () => {
        const state = ghostState(null);
        state.assets = {} as unknown as JourneyState['assets'];
        const view = setup(state, { ghost: trace(), flagX: 240, flag: 'record' });
        assert.equal(view.rider, null);
        assert.ok(view.flag);
        assert.equal(Ghost.prepareGhostWarmup(state)?.length, 1);
        state.mode = 'zen';
        assert.equal(Ghost.setupGhost(state, { ghost: trace(), flagX: 240 }), null);
        assert.equal(state.ghostRecorder, null);
    });
});
