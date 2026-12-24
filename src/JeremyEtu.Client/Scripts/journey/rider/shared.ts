import type * as THREE from 'three/webgpu';

/** The meshes of the rider all have a standard material. */
export type OwnedMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

export const isMesh = (object: THREE.Object3D): object is OwnedMesh => 'isMesh' in object;

export const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
