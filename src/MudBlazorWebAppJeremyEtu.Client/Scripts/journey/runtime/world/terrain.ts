// Terrain tiles and skyway decks of a chunk: the imported GLB geometry bent to the
// deterministic level height (terrainAsset) and the upper path decks (addSkyways).
import * as THREE from 'three/webgpu';
import type { BufferGeometry, Group, Material, Mesh } from 'three/webgpu';
import type { JourneyLevel, JourneyState } from '../State.ts';
import { course, levelAt, terrainHeight } from '../Track.ts';
import { ACT_LENGTH, actLayout, skywayProfileHeight } from '../../WorldSequence.ts';
import { isMesh, required } from './helpers.ts';

export function terrainAsset(state: JourneyState, name: string, start: number, material: Material) {
    const template = required(
        required(state.assets, 'assets').landscape.getObjectByName(name),
        `terrain asset ${name}`
    );
    if (!isMesh(template)) throw new TypeError(`Journey terrain asset ${name} is not a mesh`);
    // The sculpted GLB tile is bent to the deterministic level height at runtime.
    // Geometry is copied per chunk; UVs, normals and material maps come from the asset.
    const geometry = template.geometry.clone();
    geometry.userData.sharedJourneyAsset = false;
    const positions = geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
        const x = start + positions.getX(i);
        positions.setY(i, positions.getY(i) + terrainHeight(state, x));
    }
    positions.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.x = start;
    mesh.receiveShadow = name !== 'Cliff_fill';
    return mesh;
}

function buildSkywayGeometry(state: JourneyState, template: BufferGeometry, from: number, to: number) {
    const geometry = template.clone();
    geometry.userData.sharedJourneyAsset = false;
    const position = geometry.getAttribute('position');
    const uvAttribute = geometry.getAttribute('uv');
    const rows = 6;
    const columns = position.count / rows;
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
    // Environment-owned visual thickness (ruins 0.55, other biomes 0.3).
    const fascia = state.sequence
        ? sequenceFascia(state, required(levelAt(state, from), 'level'))
        : (state.environment?.skywayFascia ?? 0);
    for (let i = 0; i < position.count; i++) {
        const localX = position.getX(i) / 48;
        const x = from + localX * (to - from);
        const lip = i % rows;
        const deck = skywayProfileHeight(course(state), x, terrainHeight(state, x)) ?? terrainHeight(state, x);
        // The back row drops into a front face, tapered into the ramps.
        const face =
            fascia && lip === 2 ? fascia * THREE.MathUtils.clamp((deck - terrainHeight(state, x)) / 1.5, 0, 1) : 0;
        position.setXYZ(i, x - from, deck - lip * 0.085 - face, -2.57 - lip * 0.23);
        uvAttribute.setX(i, uvAttribute.getX(i) + from / 5);
    }
    position.needsUpdate = true;
    uvAttribute.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    return geometry;
}

// Voyage: the deck thickness of the act's own biome, from the environment
// (`skywayFasciaFor(level)`: ruins 0.55, other biomes 0.3, never 0 for a level).
function sequenceFascia(state: JourneyState, level: JourneyLevel) {
    const environment = state.environment;
    if (!environment) return 0;
    if (environment.skywayFasciaFor) return environment.skywayFasciaFor(level) ?? 0;
    return environment.skywayFascia ?? 0;
}

export function addSkyways(state: JourneyState, group: Group, start: number, end: number) {
    const template = required(required(state.assets, 'assets').landscape.getObjectByName('Track'), 'skyway template');
    if (!isMesh(template)) throw new TypeError('Journey skyway template is not a mesh');
    const source = course(state);
    for (let act = Math.max(0, Math.floor(start / ACT_LENGTH) - 1); act * ACT_LENGTH < end; act++) {
        const fork = actLayout(source, act)?.fork;
        if (!fork) continue;
        // Flow V2: one deck piece per span between deck gaps.
        let from = fork.start;
        for (let g = 0; g <= fork.gaps.length; g++) {
            const to = g < fork.gaps.length ? fork.gaps[g].x0 : fork.end;
            addSkywayPiece(state, group, template, Math.max(start, from), Math.min(end, to));
            if (g < fork.gaps.length) from = fork.gaps[g].x1;
        }
    }
}

function addSkywayPiece(state: JourneyState, group: Group, template: Mesh, from: number, to: number) {
    if (to - from < 0.1) return;
    // The imported asset supplies the profile and UVs; each chunk only
    // bends its own copy along the chosen upper path.
    const geometry = buildSkywayGeometry(state, template.geometry, from, to);
    const bridge = new THREE.Mesh(geometry, required(state.environment, 'environment').skywayMaterial);
    bridge.position.x = from;
    bridge.receiveShadow = true;
    group.add(bridge);
}
