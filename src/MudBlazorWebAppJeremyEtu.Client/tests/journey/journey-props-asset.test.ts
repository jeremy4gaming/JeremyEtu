import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Structural checks of the Blender-built level props v2
// (tools/blender/props_try.py -> models/echo/props.glb + props.json):
// textured like Sile (2 atlases at 2048^2: baseColor+alpha, normal, ORM-half, emissive-half),
// glTF PBR with WebP, extras.noOutline on glow/shell materials (Look.js skips their outline).
const DIR = new URL('../../wwwroot/models/echo/', import.meta.url);
const buffer = readFileSync(new URL('props.glb', DIR));
type Vec = number[];
interface ManifestEntry {
    clips?: string[];
    bones: string[];
    nodes: string[];
    width: number;
    height: number;
    bounds: { min: Vec; max: Vec };
    opening: { width: number; height: number };
}
interface GltfAccessor {
    bufferView: number;
    byteOffset?: number;
    componentType: keyof typeof COMPONENT;
    type: keyof typeof WIDTH;
    count: number;
}
interface GltfPrimitive {
    attributes: Record<string, number>;
    indices: number;
}
interface GltfNode {
    name: string;
    children?: number[];
    mesh?: number;
}
interface GltfSampler {
    input: number;
    output: number;
}
interface GltfChannel {
    sampler: number;
    target: { node: number; path: string };
}
interface GltfAnimation {
    name: string;
    samplers: GltfSampler[];
    channels: GltfChannel[];
}
interface GltfMaterial {
    name: string;
    extras?: { noOutline?: boolean };
}
interface Gltf {
    accessors: GltfAccessor[];
    bufferViews: { byteOffset?: number }[];
    nodes: GltfNode[];
    meshes: { name: string; primitives: GltfPrimitive[] }[];
    materials: GltfMaterial[];
    images?: { mimeType: string }[];
    animations: GltfAnimation[];
    skins: { joints: number[] }[];
    scene?: number;
    scenes: { nodes: number[] }[];
}
const manifest: Record<string, ManifestEntry> = JSON.parse(readFileSync(new URL('props.json', DIR), 'utf8'));
const jsonLength = buffer.readUInt32LE(12);
const gltf: Gltf = JSON.parse(buffer.subarray(20, 20 + jsonLength).toString('utf8'));
const binOffset = 20 + jsonLength + 8;
const NAMES = [
    'Shard',
    'MemoryOrb',
    'Spring',
    'Checkpoint',
    'Arch',
    'ThornsA',
    'ThornsB',
    'ThornsC',
    'Lantern',
    'PortalFrame',
    'PortalPlane',
    'Pedestal',
    'PlankWood',
];
const COMPONENT = {
    5120: [1, Int8Array],
    5121: [1, Uint8Array],
    5122: [2, Int16Array],
    5123: [2, Uint16Array],
    5125: [4, Uint32Array],
    5126: [4, Float32Array],
} as const;
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 } as const;

function read(accessorIndex: number) {
    const accessor = gltf.accessors[accessorIndex];
    const view = gltf.bufferViews[accessor.bufferView];
    const [size, Type] = COMPONENT[accessor.componentType] as readonly [
        number,
        new (buffer: ArrayBuffer) => ArrayLike<number>,
    ];
    const count = accessor.count * WIDTH[accessor.type];
    const start = binOffset + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    const copy = buffer.buffer.slice(buffer.byteOffset + start, buffer.byteOffset + start + count * size);
    return new Type(copy);
}
const byName = (name: string) => gltf.nodes.findIndex((node) => node.name === name);
function subtree(index: number, out: number[] = []) {
    out.push(index);
    for (const child of gltf.nodes[index].children ?? []) subtree(child, out);
    return out;
}
const triangles = (node: GltfNode): number =>
    node.mesh === undefined
        ? 0
        : gltf.meshes[node.mesh].primitives.reduce(
              (sum, primitive) => sum + gltf.accessors[primitive.indices].count / 3,
              0
          );

void test('props.glb exposes the thirteen props as top-level nodes with unique node names', () => {
    const roots = gltf.scenes[gltf.scene ?? 0].nodes.map((index) => gltf.nodes[index].name);
    assert.deepEqual(roots.slice().sort(), NAMES.slice().sort());
    const names = gltf.nodes.map((node) => node.name);
    assert.equal(
        new Set(names).size,
        names.length,
        'node names (meshes, bones, empties) must not collide: animation tracks resolve by name'
    );
    assert.deepEqual(
        Object.keys(manifest)
            .filter((key) => !key.startsWith('_'))
            .sort(),
        NAMES.slice().sort()
    );
});

void test('triangle budget, size and shared materials stay within the brief', () => {
    const total = gltf.nodes.reduce((sum, node) => sum + triangles(node), 0);
    assert.ok(total <= 120000, `${total} triangles`);
    assert.ok(buffer.length < 6 * 1024 * 1024, `${buffer.length} bytes`);
    assert.ok(gltf.materials.length <= 20, `${gltf.materials.length} materials`);
    assert.ok(
        (gltf.images ?? []).length > 0 && (gltf.images ?? []).length <= 8,
        'two 2048^2 atlases x (baseColor, normal, ORM, emissive)'
    );
    for (const image of gltf.images ?? []) assert.equal(image.mimeType, 'image/webp');
    for (const mesh of gltf.meshes)
        for (const primitive of mesh.primitives) {
            assert.ok('TEXCOORD_0' in primitive.attributes, `${mesh.name} needs atlas UVs`);
        }
});

void test('clips: exact names, 0-based times, loop durations and manifest agreement', () => {
    const clips: Record<string, number> = Object.fromEntries(
        gltf.animations.map((animation) => [
            animation.name,
            Math.max(
                ...animation.samplers.map((sampler) => {
                    const t = read(sampler.input);
                    return t[t.length - 1];
                })
            ),
        ])
    );
    const starts = gltf.animations.map((animation) =>
        Math.min(...animation.samplers.map((sampler) => read(sampler.input)[0]))
    );
    assert.deepEqual(Object.keys(clips).sort(), ['Dim', 'Idle', 'Lit', 'Orbit', 'Spin', 'Squash']);
    for (const start of starts) assert.equal(start, 0);
    assert.ok(
        Math.abs(clips.Spin - 2) < 1e-4 &&
            Math.abs(clips.Orbit - 3) < 1e-4 &&
            Math.abs(clips.Idle - 2) < 1e-4 &&
            Math.abs(clips.Lit - 2) < 1e-4 &&
            Math.abs(clips.Dim - 3) < 1e-4
    );
    assert.ok(Math.abs(clips.Squash - 10 / 30) < 1e-4, 'Squash is 10 frames at 30 fps');
    const declared = new Set(
        Object.values(manifest)
            .filter((entry) => entry.clips)
            .flatMap((entry) => entry.clips)
    );
    assert.deepEqual(
        [...declared].sort((a, b) => (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0)),
        Object.keys(clips).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    );
    // every animation channel targets a node inside the prop that declares the clip
    for (const animation of gltf.animations) {
        const owners = Object.entries(manifest)
            .filter(([, entry]) => entry.clips?.includes(animation.name))
            .map(([name]) => name);
        assert.equal(owners.length, 1, `${animation.name} belongs to exactly one prop`);
        const allowed = new Set(subtree(byName(owners[0])));
        for (const channel of animation.channels)
            assert.ok(allowed.has(channel.target.node), `${animation.name} animates a node outside ${owners[0]}`);
    }
});

void test('seamless loops: first and last samples match for every looping clip', () => {
    for (const name of ['Spin', 'Orbit', 'Idle', 'Lit', 'Dim']) {
        const animation = gltf.animations.find((item) => item.name === name) as GltfAnimation;
        for (const channel of animation.channels) {
            const sampler = animation.samplers[channel.sampler];
            const values = read(sampler.output);
            const width = values.length / gltf.accessors[sampler.input].count;
            for (let k = 0; k < width; k++) {
                const a = values[k],
                    b = values[values.length - width + k];
                // rotation channels of a full turn end on the equivalent quaternion (-q)
                const sign =
                    channel.target.path === 'rotation' ? Math.min(Math.abs(a - b), Math.abs(a + b)) : Math.abs(a - b);
                assert.ok(
                    sign < 1e-3,
                    `${name} ${gltf.nodes[channel.target.node].name}.${channel.target.path}[${k}] ${a} vs ${b}`
                );
            }
        }
    }
});

void test('Checkpoint holds both states on one armature with the documented bones', () => {
    assert.equal(gltf.skins.length, 1);
    const joints = gltf.skins[0].joints.map((index) => gltf.nodes[index].name);
    for (const state of ['Dim', 'Lit'])
        for (let i = 1; i <= 5; i++) assert.ok(joints.includes(`Checkpoint_${state}Banner${i}`));
    for (const bone of ['Checkpoint_Root', 'Checkpoint_Lantern', 'Checkpoint_Flame', 'Checkpoint_Gem'])
        assert.ok(joints.includes(bone), bone);
    assert.deepEqual(manifest.Checkpoint.bones.slice().sort(), joints.slice().sort());
});

void test('Shard stays one mesh with one material (the game instances it)', () => {
    const node = gltf.nodes[byName('Shard')];
    const kids = (node.children ?? []).map((index) => gltf.nodes[index]);
    assert.equal(kids.length, 1);
    assert.equal(kids[0].name, 'Shard_Gem');
    const primitives = gltf.meshes[kids[0].mesh as number].primitives;
    assert.equal(primitives.length, 1, 'one material for the InstancedMesh');
    assert.deepEqual(manifest.Shard.nodes, ['Shard_Gem']);
});

void test('Spring keeps its animated node names and glow/shell materials skip the outline', () => {
    const kids = (gltf.nodes[byName('Spring')].children ?? []).map((index) => gltf.nodes[index].name);
    for (const name of ['Spring_Base', 'Spring_Stem', 'Spring_Cap']) assert.ok(kids.includes(name), name);
    const flagged = gltf.materials.filter((material) => material.extras?.noOutline).map((material) => material.name);
    assert.ok(flagged.length > 0, 'glow/shell materials carry extras.noOutline');
    for (const name of flagged) assert.ok(/glow|shell/i.test(name), `${name} unexpectedly skips the outline`);
});

void test('PortalPlane is a 4.5 x 4.65 quad with PlaneGeometry-style UVs facing +Z', () => {
    const node = gltf.nodes[byName('PortalPlane')];
    const primitive = gltf.meshes[node.mesh as number].primitives[0];
    const position = read(primitive.attributes.POSITION),
        uv = read(primitive.attributes.TEXCOORD_0),
        normal = read(primitive.attributes.NORMAL);
    assert.equal(position.length, 12);
    for (let v = 0; v < 4; v++) {
        const u = position[v * 3] > 0 ? 1 : 0,
            w = position[v * 3 + 1] > 0 ? 1 : 0;
        assert.equal(uv[v * 2], u);
        assert.equal(uv[v * 2 + 1], w);
        assert.ok(normal[v * 3 + 2] > 0.99, 'faces the camera (+Z)');
    }
    assert.ok(Math.abs(manifest.PortalPlane.width - 4.5) < 1e-3 && Math.abs(manifest.PortalPlane.height - 4.65) < 1e-3);
});

void test('documented sizes and pivots hold (manifest vs the brief)', () => {
    const near = (value: number, target: number, tol: number) => Math.abs(value - target) <= tol;
    assert.ok(near(manifest.Shard.height, 0.49, 0.04), 'shard ~0.5 m; the game still scales x1.45');
    assert.ok(near(manifest.MemoryOrb.height, 0.66, 0.08));
    assert.ok(near(manifest.Spring.width, 1.64, 0.06) && near(manifest.Spring.bounds.max[1], 0.87, 0.03));
    assert.ok(near(manifest.Checkpoint.height, 2.8, 0.03) && near(manifest.Checkpoint.bounds.min[1], 0, 0.01));
    assert.ok(
        near(manifest.Arch.height, 4.4, 0.02) &&
            manifest.Arch.opening.width === 3 &&
            manifest.Arch.opening.height === 3.6
    );
    assert.ok(
        near(manifest.ThornsA.width, 1.3, 0.01) &&
            near(manifest.ThornsB.width, 1.5, 0.01) &&
            near(manifest.ThornsC.width, 1.6, 0.01)
    );
    for (const name of ['ThornsA', 'ThornsB', 'ThornsC'])
        assert.ok(manifest[name].height >= 0.6 && manifest[name].height <= 0.82, name);
    assert.ok(
        near(manifest.Lantern.height, 0.53, 0.05) && near(manifest.Lantern.bounds.max[1], 0.0, 0.03),
        'origin at the top of the cord'
    );
    assert.deepEqual(manifest.PortalFrame.opening, { width: 4.5, height: 4.65 });
    assert.ok(
        manifest.PlankWood.bounds.max[1] < 0.02 &&
            near(manifest.PlankWood.bounds.min[0], -0.5, 1e-3) &&
            near(manifest.PlankWood.bounds.max[0], 0.5, 1e-3),
        'flat tileable ends at x = +-0.5, top at y = 0 (nail heads +0.016)'
    );
    assert.ok(near(manifest.Pedestal.bounds.min[1], 0, 0.01));
});
