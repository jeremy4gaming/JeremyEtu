import type * as THREE from 'three';

export interface SceneryProfile {
    kind: string;
    accent: string;
    secondary: string;
    horizon: string;
}
export interface PresenceData {
    x?: number | string | null;
    y?: number | string | null;
    rotation?: number | string | null;
    connectionId?: string;
    playerName?: string;
    color?: string;
    isAlive?: boolean;
    mode?: string;
    progress?: number;
}
export interface RemotePlayer {
    group: THREE.Group;
    body: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
    label: THREE.Sprite;
    labelText: string;
    presence: PresenceData;
    target: THREE.Vector3;
    rotation: number;
}
export type DisposableMaterial = THREE.Material & { map?: THREE.Texture | null };
export type DisposableMesh = THREE.Object3D & {
    geometry?: THREE.BufferGeometry;
    material?: DisposableMaterial | DisposableMaterial[];
};
export interface MeshObjectData {
    id?: string;
    type: string;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation?: number;
    color?: string;
    payload?: string | null;
}
