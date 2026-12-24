import type * as THREE from 'three/webgpu';

/** The meshes of the rider all have a standard material. */
export type OwnedMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

export const isMesh = (object: THREE.Object3D): object is OwnedMesh => 'isMesh' in object;

export const clamp01 = (value: number) => (value > 0 ? (value < 1 ? value : 1) : 0);
export const smooth = (value: number) => value * value * (3 - 2 * value);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
