import type * as THREE from 'three';
import type { Mesher } from './Mesher.ts';

export type Vec3 = [number, number, number];
export type Rng = () => number;
export type RampStop = [number, THREE.Color, number?];
export type SceneryUniforms = { time: { value: number } };

export type TubeColor =
    THREE.Color | ((t: number, ang: number, dx: number, dy: number, dz: number, p: Vec3) => THREE.Color);
export type TubeOptions = {
    sides?: number;
    bump?: (ang: number, t: number) => number;
    color: TubeColor;
    uRepeat?: number;
    vRepeat?: number;
    sway?: (t: number) => number;
    glow?: number;
    phase?: number;
};
export type SphereOptions = {
    seg?: number;
    rings?: number;
    seed?: number;
    noise?: number;
    color: THREE.Color | ((ux: number, uy: number, uz: number, px: number, py: number, pz: number) => THREE.Color);
    sway?: number;
    glow?: number;
    phase?: number;
};
export type LeafOptions = { segs?: number; bend?: number; dark?: number; sway?: number; glow?: number; phase?: number };
export type GeoColor =
    THREE.Color | ((x: number, y: number, z: number, nx: number, ny: number, nz: number, i: number) => THREE.Color);
export type GeoOptions = { uvScale?: number; sway?: number | ((y: number) => number); glow?: number; phase?: number };
export type GridVertex = {
    x: number;
    y: number;
    z: number;
    nx: number;
    ny: number;
    nz: number;
    c: THREE.Color;
    a: number;
    sway: number;
    glow: number;
    phase: number;
    tu: number;
    tv: number;
};
export type GridFill = (i: number, j: number, u: number, v: number, g: GridVertex) => void;

export type Tone = { light: THREE.Color; mid: THREE.Color; dark: THREE.Color; shade: THREE.Color };
export type GoldTone = Tone & { gold: THREE.Color };
export type StyleTrim = { y: number; h: number; color: THREE.Color; glow: number };
export type Style = {
    lip: THREE.Color[];
    strata: THREE.Color[];
    deep: THREE.Color;
    stone: THREE.Color[];
    moss: THREE.Color;
    root: THREE.Color;
    rootTip: THREE.Color;
    grass: THREE.Color[];
    wood: THREE.Color[];
    drip: number;
    tile: number;
    theme: string;
    trim?: StyleTrim;
};
export type StyleDef = {
    lip: string[];
    strata: string[];
    deep: string;
    stone: string[];
    moss: string;
    root: string;
    rootTip: string;
    grass: string[];
    wood: string[];
    drip: number;
    tile: number;
    trim?: { y: number; h: number; color: string; glow: number };
};
export type FaceInfo = {
    x: number;
    y: number;
    s: number;
    d: number;
    rel: number;
    band: number;
    fr: number;
    n: number;
    thin: boolean;
    plank: boolean;
};
export type LoopVert = [number, number, number, number, number, number, number];
export type PlatformParams = {
    w: number;
    st: Style;
    theme: string;
    kind: string;
    seed: number;
    depthAt: (x: number) => number;
    zAt: (x: number, y: number) => number;
    dripAt: (x: number) => number;
    rows: number;
    power: number;
    thin: boolean;
    plank: boolean;
    thick: number;
};
export type ScenePlatform = { id?: string; x: number; y: number; w: number; h: number; kind?: string };

export type Layer = {
    name: string;
    parallax: number;
    py: number;
    period: number;
    object: THREE.Group;
    inner: THREE.Group;
    follow: THREE.Mesh[];
    groups: THREE.Group[];
};
export type FixedData = {
    order?: number;
    fit?: boolean;
    sx?: number;
    sy?: number;
    dx?: number;
    dy?: number;
    followY?: boolean;
};
export type MoteData = { fx: number; fy: number; vx: number; vy: number; size: number; phase: number };
export type MoteEntry = {
    mesh: THREE.InstancedMesh;
    data: MoteData[];
    count: number;
    parallax: number;
    py: number;
    spread: number;
};
export type MotesOptions = {
    order?: number;
    seed?: number;
    color: string;
    drift: number;
    rise: number;
    size: number;
    z: number;
    parallax?: number;
    py?: number;
    spread?: number;
};

export type TreeStuff = {
    rng: Rng;
    solid: Mesher;
    leaf: Mesher;
    leafCols: THREE.Color[];
    barkDark: THREE.Color;
    barkLight: THREE.Color;
    moss: THREE.Color;
    vineCol: THREE.Color;
};
export type CanopyOptions = {
    sx?: number;
    sy?: number;
    len?: number | undefined;
    sway?: number | undefined;
    glow?: number;
};
export type GiantTreeOptions = {
    lean?: number;
    roots?: number;
    limbs?: number;
    reach?: number;
    canopy?: number;
    leaves?: number;
    leafLen?: number;
    sway?: number;
    vines?: number;
    vineLeaf?: number;
};
export type HillOptions = {
    seed: number;
    base: number;
    y: number;
    amp: number;
    freq: number;
    bottom: THREE.Color;
    top: THREE.Color;
    rim: THREE.Color;
    z: number;
};
