import type * as THREE from 'three/webgpu';
import type { BackdropData, createBackdrop } from '../Backdrop2D.ts';
import type { createFoeActor } from '../FoeActor.ts';
import type { createSileActor } from '../SileActor.ts';
import type { Hazard, Platform, Portal } from '../Simulation.ts';
import type { TerrainData } from '../TerrainSprites.ts';

export type HubPortal = Portal & {
    art: { theme: string; id: string; number: number | string };
    short: string;
    label: string;
    /** 1 = discovery, 2 = chaining, 3 = mastery: drives the colour of the plate and of the prompt. */
    tier: number;
    difficulty: string;
};
export interface WispView {
    group: THREE.Group;
    wings: THREE.Mesh[];
    seed: number;
}
export interface CageView {
    group: THREE.Group;
    motes: THREE.Mesh[];
    seed: number;
}
export type FoeActorView = NonNullable<ReturnType<typeof createFoeActor>>;
export type SileActorView = NonNullable<ReturnType<typeof createSileActor>>;
export type Backdrop2DView = NonNullable<ReturnType<typeof createBackdrop>>;
export interface GardienPoses {
    idle: THREE.Texture | null;
    raise: THREE.Texture;
    stun: THREE.Texture;
}
export interface FoeView {
    id: string;
    kind: string;
    object: THREE.Object3D;
    material: THREE.MeshBasicMaterial | null;
    alert: THREE.Mesh;
    poses: GardienPoses | null;
    width: number;
    height: number;
    lift: number;
    wisp?: WispView;
    cage?: CageView;
    actor?: FoeActorView | null;
}
export interface ChaseWallView {
    group: THREE.Group;
    glow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    haze: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    spikes: { spike: THREE.Object3D; base: number; row: number }[];
}
export interface JetView {
    hazard: Hazard;
    jet: NonNullable<Hazard['jet']>;
    group: THREE.Group;
    outer: THREE.Mesh;
    inner: THREE.Mesh;
}
export interface ClimbMarks {
    marks: THREE.Object3D[];
}
export interface TerrainView {
    platform: Platform;
    object: THREE.Object3D;
    edge: THREE.Object3D;
}
export type TextureSlot =
    'map' | 'normalMap' | 'emissiveMap' | 'alphaMap' | 'roughnessMap' | 'metalnessMap' | 'aoMap' | 'gradientMap';
export type TexturedMaterial = THREE.Material & Partial<Record<TextureSlot, THREE.Texture | null>>;
export interface ThemePictures {
    backdrop: BackdropData | null;
    terrain: TerrainData | null;
}
export interface WorldReuse {
    backdrop2d: Backdrop2DView | null;
    heroActor: SileActorView | null;
}
export interface BackgroundLayer {
    painting: THREE.Mesh;
    map: THREE.Texture;
    speed: number;
}
export interface ViewState {
    width: number;
    height: number;
    /** Taille de cadrage sans zoom ; viewW/viewH sont les tailles effectives (base × zoom). */
    baseW: number;
    baseH: number;
    zoom: number;
    appliedZoom: number;
    fallTime: number;
    viewW: number;
    viewH: number;
    cameraX: number;
    cameraY: number;
    /** Height of the last footing: the vertical framing follows it, not every hop. */
    footY: number;
    reduced: boolean;
    poseFrame: string;
    hitAge: number;
    waveAge: number;
    waveRadius: number;
    shake: number;
    shakePhase: number;
}
