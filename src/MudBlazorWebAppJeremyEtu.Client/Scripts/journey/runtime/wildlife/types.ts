// Types of the wildlife system (state.wildlife); re-exported by Wildlife.ts.
import type { BufferGeometry, InstancedMesh, Material } from 'three/webgpu';
import type { Conditions, FaunaPlan } from '../../Wildlife.ts';
import type { PaletteKey } from './constants.ts';

type InkKey = 'bird' | 'crane' | 'fur' | 'skink' | 'whale' | 'walker' | 'stem' | 'petal' | 'temp';
export interface Ink {
    r: number;
    g: number;
    b: number;
}
export interface WildlifeFrame {
    camX: number;
    camY: number;
    camZ: number;
    halfW: number;
    halfH: number;
    upX: number;
    upY: number;
    upZ: number;
}
export interface WildlifePool {
    mesh: InstancedMesh;
    matrices: InstancedMesh['instanceMatrix']['array'];
    colors: Float32Array;
    capacity: number;
    cursor: number;
    anchor: number;
    active: boolean;
}
export interface WildlifeSystem {
    meshes: InstancedMesh[];
    birds: WildlifePool;
    motes: WildlifePool;
    figures: WildlifePool;
    pools: WildlifePool[];
    geometries: BufferGeometry[];
    materials: Material[];
    palette: Record<PaletteKey, Ink>;
    disposed: boolean;
    time: number;
    lastX: number;
    seed: number;
    conditions: Conditions;
    plan: FaunaPlan;
    planWeather: string;
    stormW: number;
    mistW: number;
    drizzleW: number;
    dayW: number;
    haze: number;
    memory: string[];
    memoryTag: Int32Array;
    frame: WildlifeFrame;
    flockLive: number;
    perchGround: number;
    flush: { active: boolean; act: number; x: number; y: number; count: number; start: number };
    fennec: { phase: number; act: number; x: number; start: number; speed: number; stride: number };
    skinkGround: Float32Array;
    skinkDart: Float32Array;
    moteKey: Float64Array;
    moteGround: Float32Array;
    moteSpacing: number;
    event: string | null;
    eventAct: number;
    eventAge: number;
    eventSeconds: number;
    eventVariant: number;
    eventCamX: number;
    eventX: number;
    lastEvent: string | null;
    sightings: number;
    checkedAct: number;
    sfx: { kind: string };
    flowerX: Float32Array;
    flowerY: Float32Array;
    flowerZ: Float32Array;
    instances: number;
    draws: number;
    density: number;
    inks: Record<InkKey, Ink>;
}
