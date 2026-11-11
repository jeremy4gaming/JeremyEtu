// Disposal of world objects: one chunk (disposeObject) and the whole level scene
// (clearScene). Shared assets and environment materials are never disposed here.
import type { Material, Object3D, Scene } from 'three/webgpu';
import type { JourneyState } from '../State.ts';
import { disposeChunkInstances } from './chunkInstances.ts';
import { disposePipelineKeepers } from './keepers.ts';
import { weatherParticlesOf } from './helpers.ts';
import type { MeshLike } from './types.ts';

// Environment materials are shared by every chunk: a chunk leaving never disposes them.
function isEnvironmentMaterial(state: JourneyState, material: Material): boolean {
    const environment = state.environment;
    return (
        material === environment?.sandMaterial ||
        material === environment?.sandWallMaterial ||
        material === environment?.skywayMaterial ||
        material === environment?.rockMaterial
    );
}

// three r186 frees a mesh's per-object renderer data (uniform buffers, bindings,
// material listeners) only on the object's own 'dispose' event, not on remove().
export function disposeObject(state: JourneyState, object: Object3D) {
    object.traverse((node) => {
        const child = node as MeshLike;
        child.dispatchEvent({ type: 'dispose' });
        if (!child.geometry?.userData['sharedJourneyAsset']) child.geometry?.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        for (const entry of materials)
            if (entry && !entry.userData['sharedJourneyAsset'] && !isEnvironmentMaterial(state, entry)) entry.dispose();
    });
    object.parent?.remove(object);
}

function sceneKeep(state: JourneyState) {
    return {
        sand: state.environment?.sandMaterial,
        wall: state.environment?.sandWallMaterial,
        skyway: state.environment?.skywayMaterial,
        rock: state.environment?.rockMaterial,
        particleMaterial: state.particles?.points.material,
        particleGeometry: state.particles?.points.geometry,
        trailGeometry: state.trailGeometry,
        trailMaterial: state.trailMaterial,
    };
}
type SceneKeep = ReturnType<typeof sceneKeep>;

function isKeptMaterial(item: Material, keep: SceneKeep): boolean {
    return (
        item === keep.sand ||
        item === keep.wall ||
        item === keep.skyway ||
        item === keep.rock ||
        item === keep.particleMaterial ||
        item === keep.trailMaterial
    );
}

function disposeSceneNode(node: MeshLike, keep: SceneKeep) {
    node.dispatchEvent({ type: 'dispose' });
    if (
        node.geometry !== keep.particleGeometry &&
        node.geometry !== keep.trailGeometry &&
        !node.geometry?.userData['sharedJourneyAsset']
    )
        node.geometry?.dispose();
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const item of materials)
        if (item && !item.userData['sharedJourneyAsset'] && !isKeptMaterial(item, keep)) item.dispose();
}

function disposeSceneChildren(scene: Scene, keep: SceneKeep) {
    for (const child of [...scene.children]) {
        child.traverse((node) => disposeSceneNode(node as MeshLike, keep));
        scene.remove(child);
    }
}

export function clearScene(state: JourneyState) {
    if (!state.scene) return;
    state.trailPool?.dispose();
    state.trailPool = null;
    weatherParticlesOf(state)?.dispose();
    state.weatherParticles = null;
    disposeChunkInstances(state);
    // Feature meshes are scene children: the traversal below disposes them
    // (the rock material is shared and kept).
    state.featureMeshes = null;
    state.sparkPool = null;
    state.stormWall = null; // storm wall + streaks (scene children, disposed below)
    // V4 VFX (scene children, disposed below): unsubscribe from the bus first.
    state.vfxOff?.();
    state.vfxOff = null;
    state.vfx = null;
    state.stormHold = 0;
    disposePipelineKeepers(state.pipelineWarmup);
    const skyMesh = state.environment?.skyMesh;
    if (skyMesh) state.camera?.remove(skyMesh);
    disposeSceneChildren(state.scene, sceneKeep(state));
    for (const rider of (state.remote as Map<string, { group: Object3D | null }>).values()) rider.group = null;
    state.terrain = null;
    state.collectibles = [];
    state.chunks.clear();
    state.collected.clear();
    state.lastMilestone = 0;
    state.dust = null;
    state.rider = null;
    state.shadow = null;
    state.particles?.dispose();
    state.particles = null;
    state.trailGeometry?.dispose();
    state.trailMaterial?.dispose();
    state.trailGeometry = null;
    state.trailMaterial = null;
    state.landingPulse = null;
    state.pickupConfirmation = null;
    state.pickupTime = 0;
    state.speedStreaks = [];
    state.environment?.dispose();
    state.environment = null;
}
