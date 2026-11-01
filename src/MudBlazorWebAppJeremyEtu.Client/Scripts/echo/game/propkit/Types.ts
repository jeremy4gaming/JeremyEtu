import type * as THREE from 'three';
import type { Level, Pickup, Portal, Spring } from '../Simulation.ts';

export type PropPickup = Pickup;
export type PropSpring = Spring;
export type PropPortal = Portal;
export type PropLevel = Level;
export interface PropActor {
    root: THREE.Object3D;
    actions: Map<string, THREE.AnimationAction>;
    play: (clipName: string, options?: { once?: boolean; restart?: boolean; fade?: number }) => void;
    update: (dt: number) => void;
    dispose: () => void;
}
export interface Disposable {
    dispose?: () => void;
}
export interface Gltf {
    scene: THREE.Object3D;
    animations: THREE.AnimationClip[];
}
export interface MemoryEntry {
    item: PropPickup;
    actor: PropActor;
}
export interface SpringEntry {
    spring: PropSpring;
    actor: PropActor;
    lastAt: number | undefined;
}
export interface CheckpointEntry {
    checkpoint: PropLevel['checkpoints'][number];
    actor: PropActor;
    lit: boolean;
}
export interface PortalFrame {
    portal: PropPortal;
    holder: THREE.Group;
}
