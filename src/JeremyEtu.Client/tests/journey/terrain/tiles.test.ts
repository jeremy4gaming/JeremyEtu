import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three/webgpu';
import { required } from '../../../Scripts/shared/required.ts';
import { createState } from '../../../Scripts/journey/runtime/state.ts';
import type { JourneyState } from '../../../Scripts/journey/runtime/state.ts';
import { terrainHeight } from '../../../Scripts/journey/runtime/track.ts';
import { addSkyways, terrainTiles } from '../../../Scripts/journey/runtime/world/terrain.ts';
import { readLevel } from '../support/level-files.ts';

interface Model {
    accessors: { bufferView: number; byteOffset?: number; count: number }[];
    bufferViews: { byteOffset?: number; byteStride?: number }[];
    meshes: { primitives: { attributes: Record<string, number>; indices: number }[] }[];
    nodes: { name: string; mesh?: number }[];
}

/** The landscape that the game downloads, without its pictures: all its numbers take four bytes. */
function readLandscape() {
    const file = readFileSync(new URL('../../../Scripts/journey/models/landscape.glb', import.meta.url));
    const header = 20 + file.readUInt32LE(12);
    const model = JSON.parse(file.toString('utf8', 20, header)) as Model;
    const numbers = (index: number, size: number, read: (offset: number) => number) => {
        const { bufferView, byteOffset = 0, count } = required(model.accessors[index], 'accessor');
        const { byteOffset: view = 0, byteStride = size * 4 } = required(model.bufferViews[bufferView], 'view');
        const first = header + 8 + view + byteOffset;
        return Array.from({ length: count * size }, (_, i) =>
            read(first + Math.floor(i / size) * byteStride + (i % size) * 4)
        );
    };
    const landscape = new THREE.Group();
    for (const { name, mesh } of model.nodes) {
        if (mesh === undefined) continue;
        const { attributes, indices } = required(model.meshes[mesh]?.primitives[0], 'primitive');
        const read = (attribute: string, size: number) =>
            new THREE.Float32BufferAttribute(
                numbers(required(attributes[attribute], attribute), size, (offset) => file.readFloatLE(offset)),
                size
            );
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', read('POSITION', 3));
        geometry.setAttribute('normal', read('NORMAL', 3));
        geometry.setAttribute('uv', read('TEXCOORD_0', 2));
        geometry.setIndex(numbers(indices, 1, (offset) => file.readUInt32LE(offset)));
        const object = new THREE.Mesh(geometry);
        object.name = name.replaceAll(' ', '_');
        landscape.add(object);
    }
    return landscape;
}

const landscape = readLandscape();
const level = await readLevel('aube-des-dunes');

function world(): JourneyState {
    const materials = Object.fromEntries(
        ['sandMaterial', 'sandWallMaterial', 'skywayMaterial'].map((name) => [name, new THREE.MeshBasicMaterial()])
    );
    return Object.assign(createState(), {
        level,
        assets: { landscape },
        environment: { ...materials, skywayFascia: 0.3 },
    } as unknown as Partial<JourneyState>);
}

const COLUMNS = 481;

const pointOf = (geometry: THREE.BufferGeometry, name: string, index: number) =>
    new THREE.Vector3().fromBufferAttribute(geometry.getAttribute(name), index);

const CENTIMETRE = 0.01;
const DEGREE = Math.PI / 180;

void test('a bent tile has the height of the level and the light of its triangles', () => {
    const state = world();
    for (const start of [0, 48, 480]) {
        const tiles = terrainTiles(state, start);
        for (const [index, name] of ['Track', 'Cliff_fill', 'Foreground'].entries()) {
            const { geometry } = required(tiles[index], name);
            const imported = (required(landscape.getObjectByName(name), name) as THREE.Mesh).geometry;
            const triangles = geometry.clone();
            triangles.computeVertexNormals();
            const { count } = geometry.getAttribute('position');
            const worst = { height: 0, light: 0 };
            // The triangles know nothing of the next chunk: both ends are left to the next test.
            for (let i = count / COLUMNS; i < count - count / COLUMNS; i++) {
                const flat = pointOf(imported, 'position', i);
                const height = pointOf(geometry, 'position', i).y - flat.y - terrainHeight(state, start + flat.x);
                worst.height = Math.max(worst.height, Math.abs(height));
                const light = pointOf(geometry, 'normal', i).angleTo(pointOf(triangles, 'normal', i));
                worst.light = Math.max(worst.light, light);
            }
            assert.ok(worst.height < 4 * CENTIMETRE, `${name} at ${start}: ${worst.height}`);
            assert.ok(worst.light < 0.5 * DEGREE, `${name} at ${start}: ${worst.light}`);
        }
    }
});

void test('two chunks meet without a step nor a change of light', () => {
    const state = world();
    for (const start of [48, 480]) {
        const [left, right] = [terrainTiles(state, start), terrainTiles(state, start + 48)];
        for (const [index, { geometry }] of left.entries()) {
            const next = required(right[index], 'tile').geometry;
            const { count } = geometry.getAttribute('position');
            const rows = count / COLUMNS;
            for (let row = 0; row < rows; row++) {
                const [end, first] = [
                    pointOf(geometry, 'position', count - rows + row),
                    pointOf(next, 'position', row),
                ];
                assert.ok(Math.abs(end.y - first.y) < 1e-3, `step of ${end.y - first.y}`);
                const light = pointOf(geometry, 'normal', count - rows + row).angleTo(pointOf(next, 'normal', row));
                assert.ok(light < 0.1 * DEGREE, `light turned by ${light}`);
            }
        }
    }
});

void test('the imported tiles stay flat, and stay when a chunk goes', () => {
    const track = required(landscape.getObjectByName('Track'), 'Track') as THREE.Mesh;
    track.geometry.userData['sharedJourneyAsset'] = true;
    const before = track.geometry.getAttribute('position').array.slice();
    const [tile] = terrainTiles(world(), 48);
    assert.deepEqual(track.geometry.getAttribute('position').array, before);
    assert.equal(track.geometry.userData['sharedJourneyAsset'], true);
    assert.equal(tile?.geometry.userData['sharedJourneyAsset'], undefined);
});

void test('the upper path is a deck above the ground, whose ramps touch it', () => {
    const state = world();
    const group = new THREE.Group();
    for (let start = 0; start < 240; start += 48) addSkyways(state, group, start, start + 48);
    assert.ok(group.children.length > 0);
    const gaps = group.children.flatMap((piece) => {
        const { geometry, position } = piece as THREE.Mesh;
        const { count } = geometry.getAttribute('position');
        return Array.from({ length: count / 6 }, (_, column) => {
            const point = pointOf(geometry, 'position', column * 6);
            return point.y - terrainHeight(state, position.x + point.x);
        });
    });
    assert.ok(Math.min(...gaps) > -0.01 && Math.min(...gaps) < 0.1, `lowest ${Math.min(...gaps)}`);
    assert.ok(Math.max(...gaps) > 2, `highest ${Math.max(...gaps)}`);
});
