// Terrain tiles and skyway decks of a chunk: the imported GLB geometry bent to the
// deterministic level height (terrainTiles) and the upper path decks (addSkyways).
import * as THREE from 'three/webgpu';
import type { BufferGeometry, Group, Object3D } from 'three/webgpu';
import { required } from '../../../shared/required.ts';
import { CHUNK_SIZE } from '../state.ts';
import type { JourneyState } from '../state.ts';
import { course, levelAt, terrainHeight } from '../track.ts';
import { ACT_LENGTH, actLayout, skywayProfileHeight } from '../../world-sequence.ts';
import { isMesh } from '../../../shared/meshes.ts';
import { skywayFasciaFor } from '../../environment/look.ts';

type Points = ReturnType<BufferGeometry['getAttribute']>;

/** Height and slope of the level at each column of a tile. */
interface Bend {
    heights: Float64Array;
    slopes: Float64Array;
}

function copyOf(template: BufferGeometry) {
    const geometry = template.clone();
    // three shares it between a geometry and its copies, and only the copies are disposed with their chunk.
    geometry.userData = {};
    return geometry;
}

/** An imported tile is a grid: columns every ten centimetres along the course, whose points follow one another. */
function rowsOf(position: Points) {
    let rows = 1;
    while (rows < position.count && position.getX(rows) === position.getX(0)) rows++;
    return rows;
}

// The imported tiles before they are bent: prepared once, not for every chunk.
const flatTiles = new WeakMap<BufferGeometry, BufferGeometry>();

/** The two ends of a tile do not have the same height: closed on itself, it follows its copy without a step nor a change of light. */
function flatTile(template: BufferGeometry) {
    const known = flatTiles.get(template);
    if (known) return known;
    const tile = copyOf(template);
    const position = tile.getAttribute('position'),
        normal = tile.getAttribute('normal');
    const rows = rowsOf(position),
        last = position.count - rows;
    for (let row = 0; row < rows; row++) {
        const step = position.getY(last + row) - position.getY(row);
        for (let first = 0; first <= last; first += rows)
            position.setY(first + row, position.getY(first + row) - step * (first / last - 0.5));
    }
    tile.computeVertexNormals();
    // Each end only knows the triangles of its own side.
    const light = new THREE.Vector3(),
        other = new THREE.Vector3();
    for (let row = 0; row < rows; row++) {
        light.fromBufferAttribute(normal, row).add(other.fromBufferAttribute(normal, last + row));
        light.normalize();
        for (const i of [row, last + row]) normal.setXYZ(i, light.x, light.y, light.z);
    }
    flatTiles.set(template, tile);
    return tile;
}

/** The slope looks one column further on each side: the light has no seam between two chunks. */
function bendOf(state: JourneyState, position: Points, start: number): Bend {
    const rows = rowsOf(position),
        columns = position.count / rows,
        step = position.getX(rows) - position.getX(0);
    const heights = Float64Array.from({ length: columns }, (_, column) =>
        terrainHeight(state, start + position.getX(column * rows))
    );
    const before = terrainHeight(state, start + position.getX(0) - step),
        after = terrainHeight(state, start + position.getX(position.count - 1) + step);
    const slopes = heights.map(
        (_, column) => ((heights[column + 1] ?? after) - (heights[column - 1] ?? before)) / (2 * step)
    );
    return { heights, slopes };
}

function bendTile(template: BufferGeometry, { heights, slopes }: Bend) {
    const geometry = copyOf(flatTile(template));
    const position = geometry.getAttribute('position'),
        normal = geometry.getAttribute('normal');
    const rows = position.count / heights.length;
    for (let i = 0; i < position.count; i++) {
        const column = Math.floor(i / rows);
        position.setY(i, position.getY(i) + (heights[column] ?? 0));
        // Raising the points along the course only tilts their normals along it.
        const y = normal.getY(i),
            x = normal.getX(i) - (slopes[column] ?? 0) * y,
            z = normal.getZ(i);
        const length = Math.sqrt(x * x + y * y + z * z) || 1;
        normal.setXYZ(i, x / length, y / length, z / length);
    }
    geometry.computeBoundingSphere();
    return geometry;
}

/** The three tiles of a chunk: the imported landscape, bent to the height of the level. */
export function terrainTiles(state: JourneyState, start: number) {
    const landscape = required(state.assets, 'assets').landscape,
        { sandMaterial, sandWallMaterial } = required(state.environment, 'environment');
    const tiles = [
        { template: templateOf(landscape, 'Track'), material: sandMaterial },
        { template: templateOf(landscape, 'Cliff_fill'), material: sandWallMaterial },
        { template: templateOf(landscape, 'Foreground'), material: sandMaterial },
    ];
    const bend = bendOf(state, required(tiles[0], 'tiles').template.getAttribute('position'), start);
    return tiles.map(({ template, material }) => {
        const mesh = new THREE.Mesh(bendTile(template, bend), material);
        mesh.position.x = start;
        mesh.receiveShadow = material !== sandWallMaterial;
        return mesh;
    });
}

function templateOf(landscape: Object3D, name: string) {
    const template = required(landscape.getObjectByName(name), `terrain asset ${name}`);
    if (!isMesh(template)) throw new TypeError(`Journey terrain asset ${name} is not a mesh`);
    return template.geometry;
}

function buildSkywayGeometry(state: JourneyState, template: BufferGeometry, from: number, to: number) {
    const geometry = copyOf(template);
    const position = geometry.getAttribute('position'),
        uvAttribute = geometry.getAttribute('uv');
    const rows = rowsOf(position),
        columns = position.count / rows;
    const indices = [];
    for (let col = 0; col < columns - 1; col++) {
        const a = col * rows,
            b = a + rows;
        // Two bands make a thin, readable suspended surface above the lower lane.
        for (let row = 0; row < 2; row++) {
            indices.push(a + row, b + row, a + row + 1, b + row, b + row + 1, a + row + 1);
        }
    }
    geometry.setIndex(indices);
    const fascia = skywayFasciaFor(required(levelAt(state, from), 'level'));
    const source = course(state);
    for (let col = 0; col < columns; col++) {
        const x = from + (position.getX(col * rows) / CHUNK_SIZE) * (to - from);
        const ground = terrainHeight(state, x);
        const deck = skywayProfileHeight(source, x, ground) ?? ground;
        // The back row drops into a front face, tapered into the ramps.
        const face = fascia * THREE.MathUtils.clamp((deck - ground) / 1.5, 0, 1);
        for (let lip = 0; lip < rows; lip++) {
            const i = col * rows + lip;
            position.setXYZ(i, x - from, deck - lip * 0.085 - (lip === 2 ? face : 0), -2.57 - lip * 0.23);
            uvAttribute.setX(i, uvAttribute.getX(i) + from / 5);
        }
    }
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    return geometry;
}

export function addSkyways(state: JourneyState, group: Group, start: number, end: number) {
    const template = templateOf(required(state.assets, 'assets').landscape, 'Track');
    const source = course(state);
    for (let act = Math.max(0, Math.floor(start / ACT_LENGTH) - 1); act * ACT_LENGTH < end; act++) {
        const fork = actLayout(source, act)?.fork;
        if (!fork) continue;
        // One deck piece per span between deck gaps.
        let from = fork.start;
        for (const gap of fork.gaps) {
            addSkywayPiece(state, group, template, Math.max(start, from), Math.min(end, gap.x0));
            from = gap.x1;
        }
        addSkywayPiece(state, group, template, Math.max(start, from), Math.min(end, fork.end));
    }
}

function addSkywayPiece(state: JourneyState, group: Group, template: BufferGeometry, from: number, to: number) {
    if (to - from < 0.1) return;
    // The imported asset supplies the profile and UVs; each chunk only
    // bends its own copy along the chosen upper path.
    const geometry = buildSkywayGeometry(state, template, from, to);
    const bridge = new THREE.Mesh(geometry, required(state.environment, 'environment').skywayMaterial);
    bridge.position.x = from;
    bridge.receiveShadow = true;
    group.add(bridge);
}
