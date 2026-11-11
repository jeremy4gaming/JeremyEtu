// Pipeline keepers for Render.js's warm-up: one zero-area 3-vertex mesh per
// distinct (material, vertex layout, receiveShadow, castShadow) that chunks can
// contain, i.e. the live chunks, every GLB scenery/landmark prop and the
// environment's terrain, skyway and ridge materials. While a keeper's
// RenderObject lives, three keeps the pipeline, programs and node state that
// every chunk mesh with that key reuses (chunk disposal would release them).
import * as THREE from 'three/webgpu';
import type { BufferGeometry, Group, Material, Mesh, Object3D } from 'three/webgpu';
import type { TypedArrayConstructor } from 'three';
import type { JourneyState } from '../State.ts';
import { required, weatherParticlesOf } from './helpers.ts';
import type { KeeperSource, MeshLike, PipelineWarmup } from './types.ts';

interface KeeperSet {
    group: Group;
    seen: Set<string>;
}

function addKeeper(set: KeeperSet, mesh: KeeperSource, receiveShadow = mesh.receiveShadow ?? false) {
    if (!mesh?.isMesh || mesh.isInstancedMesh || !mesh.material || Array.isArray(mesh.material)) return;
    const geometry = mesh.geometry;
    const layout = keeperLayout(geometry);
    if (layout === null || !geometry) return;
    const key = `${(mesh.material as Material & { id: number }).id}|${layout}|${receiveShadow}|${mesh.castShadow}`;
    if (set.seen.has(key)) return;
    set.seen.add(key);
    const keeper = new THREE.Mesh(keeperGeometry(geometry), mesh.material);
    keeper.receiveShadow = receiveShadow;
    keeper.castShadow = mesh.castShadow;
    keeper.frustumCulled = false;
    keeper.userData['pipelineKeeper'] = true;
    set.group.add(keeper);
}

function addFakeKeeper(
    set: KeeperSet,
    template: MeshLike | undefined,
    material: Material | null | undefined,
    receiveShadow: boolean
) {
    if (template?.geometry && material)
        addKeeper(set, { isMesh: true, geometry: template.geometry, material, castShadow: false }, receiveShadow);
}

// Terrain tiles and skyway decks use the sand / skyway materials, ridges (only
// without the parallax layers, which are always in the scene) their own.
function addTerrainKeepers(set: KeeperSet, state: JourneyState, landscape: Object3D) {
    const environment = state.environment;
    const terrain = (name: string) => landscape.getObjectByName(name) as MeshLike | undefined;
    addFakeKeeper(set, terrain('Track'), environment?.sandMaterial, true);
    addFakeKeeper(set, terrain('Foreground'), environment?.sandMaterial, true);
    addFakeKeeper(set, terrain('Cliff_fill'), environment?.sandWallMaterial, false);
    addFakeKeeper(set, terrain('Track'), environment?.skywayMaterial, true);
    if (!environment?.parallaxMeshes) {
        environment?.ridgeMaterials?.forEach((material: Material, layer: number) =>
            addFakeKeeper(set, terrain(`Distant_ridge_${layer}`), material, false)
        );
    }
}

export function createPipelineKeepers(state: JourneyState) {
    const group = new THREE.Group();
    group.name = 'Journey_pipeline_keepers';
    const set: KeeperSet = { group, seen: new Set<string>() };
    for (const chunk of state.chunks.values()) chunk.traverse((object) => addKeeper(set, object));
    const assets = required(state.assets, 'assets');
    assets.scenery.traverse((object) => addKeeper(set, object));
    // Landmarks.js sets receiveShadow on its sandstone clones.
    assets.sandstone.traverse((object) => addKeeper(set, object, true));
    addTerrainKeepers(set, state, assets.landscape);
    // Weather streaks / banks are plain meshes hidden until a storm: keep their pipelines.
    for (const mesh of weatherParticlesOf(state)?.meshes ?? []) addKeeper(set, mesh, false);
    // V4 VFX plain meshes (burst pool, Flow ribbon, storm body and overlay) idle
    // with an empty draw range or off screen: keep their pipelines too.
    for (const mesh of (state.vfx as { keeperMeshes?: Mesh[] } | null)?.keeperMeshes ?? []) addKeeper(set, mesh, false);
    return group;
}

// Attribute layout as three's RenderObject cache key sees it (names, item size,
// normalization, index) plus the array types (vertex/index format). null: not proxied.
function keeperLayout(geometry: BufferGeometry | undefined): string | null {
    if (!geometry?.attributes || Object.keys(geometry.morphAttributes ?? {}).length) return null;
    let layout = '';
    for (const name of Object.keys(geometry.attributes).sort()) {
        const attribute = required(geometry.attributes[name], `geometry attribute ${name}`);
        layout += `${name}:${attribute.itemSize}:${attribute.normalized ? 1 : 0}:${attribute.array.constructor.name},`;
    }
    // The pipeline key also records whether the geometry is indexed.
    return layout + (geometry.index ? `index:${geometry.index.array.constructor.name}` : '');
}

function keeperGeometry(source: BufferGeometry) {
    const geometry = new THREE.BufferGeometry();
    for (const name of Object.keys(source.attributes)) {
        const attribute = required(source.attributes[name], `geometry attribute ${name}`);
        geometry.setAttribute(
            name,
            new THREE.BufferAttribute(
                new (attribute.array.constructor as TypedArrayConstructor)(attribute.itemSize * 3),
                attribute.itemSize,
                attribute.normalized
            )
        );
    }
    if (source.index)
        geometry.setIndex(
            new THREE.BufferAttribute(new (source.index.array.constructor as TypedArrayConstructor)([0, 1, 2]), 1)
        );
    geometry.userData['pipelineKeeper'] = true;
    return geometry;
}

export function disposePipelineKeepers(warmup: PipelineWarmup | null | undefined) {
    if (!warmup) return;
    warmup.keepers?.parent?.remove(warmup.keepers);
    for (const keeper of warmup.keeperMeshes ?? []) {
        keeper.parent?.remove(keeper);
        keeper.dispatchEvent({ type: 'dispose' });
        keeper.geometry.dispose();
    }
    warmup.keepers = null;
    warmup.keeperMeshes = [];
}
