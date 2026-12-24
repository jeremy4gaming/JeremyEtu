import type * as THREE from 'three/webgpu';
import type { PlayerPresence } from '../../shared/presence-hub.ts';
import type { CharacterBody } from './character.ts';

export interface RemotePlayer {
    group: THREE.Group;
    /** Turns with the jumps; the label above it does not. */
    character: THREE.Group;
    body: CharacterBody;
    label: THREE.Sprite;
    presence: PlayerPresence;
}
type DisposableMaterial = THREE.Material & { map?: THREE.Texture | null };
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
