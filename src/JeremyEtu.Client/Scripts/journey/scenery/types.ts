import type * as THREE from 'three/webgpu';
import type { JourneyLevel, JourneySequence } from '../runtime/state.ts';
import type { JourneyAssets } from '../assets.ts';
import type { HeightFn } from '../terrain.ts';

export interface SceneryEnvironment {
    parallaxMeshes?: unknown;
    ridgeMaterials?: ArrayLike<THREE.Material>;
}
export interface ChunkInstancePool {
    mesh: THREE.InstancedMesh;
    key: string;
    capacity: number;
    order: number[];
    overflow: number;
}
export type BrassMaterial = THREE.MeshStandardMaterial;
export type DecorNode = THREE.Object3D & { isMesh?: boolean; material?: BrassMaterial | BrassMaterial[] };

export interface SceneryBuild {
    group: THREE.Group;
    animated: THREE.Object3D[];
    level: JourneyLevel;
    sequence: JourneySequence | null;
    start: number;
    end: number;
    heightAt: HeightFn;
    assets: JourneyAssets;
}
