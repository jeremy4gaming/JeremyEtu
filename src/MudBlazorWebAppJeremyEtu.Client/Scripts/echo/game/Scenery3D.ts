import * as THREE from 'three';
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
    attribute,
    diffuseColor,
    float,
    materialColor,
    materialEmissive,
    positionGeometry,
    positionLocal,
    sin,
    uniform,
    vec3,
    vec4,
} from 'three/tsl';
import { WORLD_PALETTES } from './Art.ts';
import type { WorldPalette } from './Art.ts';

export type Vec3 = [number, number, number];
export type Rng = () => number;
export type RampStop = [number, THREE.Color, number?];
export type SceneryUniforms = { time: { value: number } };
export type Materials = ReturnType<typeof createMaterials>;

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

// Lit 3D terrain and layered scenery for the orthographic camera. Everything is built from code:
// merged vertex-coloured geometry, a few procedural canvas textures and small shader tweaks
// (wind sway and per-vertex glow) shared by a handful of materials.
const TAU = Math.PI * 2;
const BASE_Y = 2.2; // camera Y while the hero stands on y = 0 ground
const GROUND_DEPTH = 6.5;
const FACE_Z = 2;

export const clamp = (v: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, v));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number): number => {
    const t = clamp((v - a) / (b - a));
    return t * t * (3 - 2 * t);
};
const mod = (n: number, m: number): number => ((n % m) + m) % m;

export function hashString(text: string) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return h >>> 0;
}
export function makeRandom(seed: number): Rng {
    let s = seed >>> 0 || 1;
    return () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
function lattice(ix: number, iy: number, seed: number): number {
    let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed | 0, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function noise2(x: number, y: number, seed = 0): number {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    return mix(
        mix(lattice(ix, iy, seed), lattice(ix + 1, iy, seed), u),
        mix(lattice(ix, iy + 1, seed), lattice(ix + 1, iy + 1, seed), u),
        v
    );
}
const noise1 = (x: number, seed = 0): number => noise2(x, 7.31, seed);
function fbm2(x: number, y: number, seed = 0, octaves = 3): number {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
        sum += amp * noise2(x, y, seed + i * 17);
        norm += amp;
        x *= 2.03;
        y *= 2.03;
        amp *= 0.5;
    }
    return sum / norm;
}

const col = (hex: string): THREE.Color => new THREE.Color(hex);
function lerpC(out: THREE.Color, a: THREE.Color, b: THREE.Color, t: number): THREE.Color {
    out.r = a.r + (b.r - a.r) * t;
    out.g = a.g + (b.g - a.g) * t;
    out.b = a.b + (b.b - a.b) * t;
    return out;
}
function ramp(out: THREE.Color, stops: [number, THREE.Color][], t: number): THREE.Color {
    if (t <= stops[0][0]) return out.copy(stops[0][1]);
    for (let i = 1; i < stops.length; i++)
        if (t <= stops[i][0])
            return lerpC(out, stops[i - 1][1], stops[i][1], (t - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]));
    return out.copy(stops[stops.length - 1][1]);
}
const scaleC = (out: THREE.Color, k: number): THREE.Color => {
    out.r *= k;
    out.g *= k;
    out.b *= k;
    return out;
};

// Accumulates vertices for one merged BufferGeometry. Attributes: position, normal, color (rgb or rgba), uv, aFx = (sway weight, glow, phase).
class Mesher {
    lit: boolean;
    alpha: boolean;
    swayAdd = 0;
    phaseAdd = 0;
    pos: number[] = [];
    nor: number[] = [];
    col: number[] = [];
    uv: number[] = [];
    fx: number[] = [];
    idx: number[] = [];
    n = 0;
    constructor({ lit = true, alpha = false }: { lit?: boolean; alpha?: boolean } = {}) {
        this.lit = lit;
        this.alpha = alpha;
    }
    vert(
        x: number,
        y: number,
        z: number,
        nx: number,
        ny: number,
        nz: number,
        c: THREE.Color,
        u = 0,
        v = 0,
        sway = 0,
        glow = 0,
        phase = 0,
        a = 1
    ) {
        this.pos.push(x, y, z);
        this.nor.push(nx, ny, nz);
        this.col.push(c.r, c.g, c.b);
        if (this.alpha) this.col.push(a);
        this.uv.push(u, v);
        this.fx.push(sway + this.swayAdd, glow, phase + this.phaseAdd);
        return this.n++;
    }
    tri(a: number, b: number, c: number) {
        this.idx.push(a, b, c);
    }
    quad(a: number, b: number, c: number, d: number) {
        this.idx.push(a, b, c, a, c, d);
    }
    append(other: Mesher) {
        const offset = this.n;
        for (const key of ['pos', 'nor', 'col', 'uv', 'fx'] as const)
            for (const value of other[key]) this[key].push(value);
        for (const value of other.idx) this.idx.push(value + offset);
        this.n += other.n;
        return this;
    }
    // Smooth vertex normals from the triangles (used for the displaced terrain grid).
    smoothNormals() {
        const n = new Float64Array(this.pos.length);
        const p = this.pos;
        for (let i = 0; i < this.idx.length; i += 3) {
            const a = this.idx[i] * 3;
            const b = this.idx[i + 1] * 3;
            const c = this.idx[i + 2] * 3;
            const ux = p[b] - p[a];
            const uy = p[b + 1] - p[a + 1];
            const uz = p[b + 2] - p[a + 2];
            const vx = p[c] - p[a];
            const vy = p[c + 1] - p[a + 1];
            const vz = p[c + 2] - p[a + 2];
            const nx = uy * vz - uz * vy;
            const ny = uz * vx - ux * vz;
            const nz = ux * vy - uy * vx;
            for (const k of [a, b, c]) {
                n[k] += nx;
                n[k + 1] += ny;
                n[k + 2] += nz;
            }
        }
        for (let i = 0; i < n.length; i += 3) {
            const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
            this.nor[i] = n[i] / l;
            this.nor[i + 1] = n[i + 1] / l;
            this.nor[i + 2] = n[i + 2] / l;
        }
        return this;
    }
    // Regular grid surface. fill(i, j, u, v, g) writes x, y, z, c (Color) and optionally a, nx, ny, nz, sway, glow, phase, tu, tv into g.
    grid(nu: number, nv: number, fill: GridFill, flip = false): number {
        const base = this.n;
        const g: GridVertex = {
            x: 0,
            y: 0,
            z: 0,
            nx: 0,
            ny: 0,
            nz: 1,
            c: _c,
            a: 1,
            sway: 0,
            glow: 0,
            phase: 0,
            tu: 0,
            tv: 0,
        };
        for (let j = 0; j <= nv; j++)
            for (let i = 0; i <= nu; i++) {
                g.nx = 0;
                g.ny = 0;
                g.nz = 1;
                g.a = 1;
                g.sway = 0;
                g.glow = 0;
                g.phase = 0;
                g.tu = i / nu;
                g.tv = j / nv;
                fill(i, j, i / nu, j / nv, g);
                this.vert(g.x, g.y, g.z, g.nx, g.ny, g.nz, g.c, g.tu, g.tv, g.sway, g.glow, g.phase, g.a);
            }
        for (let j = 0; j < nv; j++)
            for (let i = 0; i < nu; i++) {
                const a = base + j * (nu + 1) + i;
                const b = a + 1;
                const c = b + nu + 1;
                const d = a + nu + 1;
                if (flip) this.quad(a, d, c, b);
                else this.quad(a, b, c, d);
            }
        return base;
    }
    // Tapered tube along a polyline of [x, y, z]; radii is an array or a function of t.
    tube(points: Vec3[], radii: number | number[] | ((t: number) => number), o: TubeOptions) {
        const sides = o.sides ?? 8;
        const count = points.length;
        const base = this.n;
        const T = new THREE.Vector3();
        const n1 = new THREE.Vector3();
        const n2 = new THREE.Vector3();
        const Z = new THREE.Vector3(0, 0, 1);
        for (let i = 0; i < count; i++) {
            const a = points[Math.max(0, i - 1)];
            const b = points[Math.min(count - 1, i + 1)];
            const p = points[i];
            T.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
            n1.crossVectors(T, Z);
            if (n1.lengthSq() < 1e-4) n1.set(1, 0, 0);
            n1.normalize();
            n2.crossVectors(T, n1);
            const t = i / (count - 1);
            const r = typeof radii === 'function' ? radii(t) : typeof radii === 'number' ? radii : radii[i];
            for (let j = 0; j <= sides; j++) {
                const ang = (j / sides) * TAU;
                const cs = Math.cos(ang);
                const sn = Math.sin(ang);
                const bump = o.bump ? o.bump(ang, t) : 1;
                const dx = n1.x * cs + n2.x * sn;
                const dy = n1.y * cs + n2.y * sn;
                const dz = n1.z * cs + n2.z * sn;
                const c = typeof o.color === 'function' ? o.color(t, ang, dx, dy, dz, p) : o.color;
                this.vert(
                    p[0] + dx * r * bump,
                    p[1] + dy * r * bump,
                    p[2] + dz * r * bump,
                    dx,
                    dy,
                    dz,
                    c,
                    (j / sides) * (o.uRepeat ?? 1),
                    t * (o.vRepeat ?? 1),
                    o.sway ? o.sway(t) : 0,
                    o.glow ?? 0,
                    o.phase ?? 0
                );
            }
        }
        for (let i = 0; i < count - 1; i++)
            for (let j = 0; j < sides; j++) {
                const a = base + i * (sides + 1) + j;
                this.quad(a, a + 1, a + sides + 2, a + sides + 1);
            }
    }
    // Low-poly (optionally noisy) ellipsoid.
    sphere(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, o: SphereOptions) {
        const seg = o.seg ?? 8;
        const rings = o.rings ?? 5;
        const base = this.n;
        const seed = o.seed ?? 0;
        for (let k = 0; k <= rings; k++) {
            const phi = (k / rings) * Math.PI;
            const sp = Math.sin(phi);
            const cp = Math.cos(phi);
            for (let j = 0; j <= seg; j++) {
                const th = (j / seg) * TAU;
                const ux = sp * Math.cos(th);
                const uy = cp;
                const uz = sp * Math.sin(th);
                const k2 = o.noise
                    ? 1 + o.noise * (noise2(ux * 1.7 + uz * 2.3 + seed, uy * 1.9 + uz * 1.1 - seed, seed) - 0.5) * 2
                    : 1;
                const px = cx + ux * rx * k2;
                const py = cy + uy * ry * k2;
                const pz = cz + uz * rz * k2;
                let nx = ux / rx;
                let ny = uy / ry;
                let nz = uz / rz;
                const l = Math.hypot(nx, ny, nz) || 1;
                nx /= l;
                ny /= l;
                nz /= l;
                const c = typeof o.color === 'function' ? o.color(ux, uy, uz, px, py, pz) : o.color;
                this.vert(px, py, pz, nx, ny, nz, c, j / seg, k / rings, o.sway ?? 0, o.glow ?? 0, o.phase ?? 0);
            }
        }
        for (let k = 0; k < rings; k++)
            for (let j = 0; j < seg; j++) {
                const a = base + k * (seg + 1) + j;
                this.quad(a, a + 1, a + seg + 2, a + seg + 1);
            }
    }
    // Alpha-tested leaf card from the atlas: bent quad strip whose lighting normal can be smoothed outward from a cluster.
    leaf(
        p: Vec3,
        up: Vec3,
        side: Vec3,
        len: number,
        wid: number,
        cell: number,
        color: THREE.Color,
        nrm: Vec3,
        o: LeafOptions = {}
    ) {
        const segs = o.segs ?? 1;
        const bend = o.bend ?? 0;
        const base = this.n;
        const gx = side[1] * up[2] - side[2] * up[1];
        const gy = side[2] * up[0] - side[0] * up[2];
        const gz = side[0] * up[1] - side[1] * up[0];
        const flip = gx * nrm[0] + gy * nrm[1] + gz * nrm[2] < 0;
        const u0 = (cell & 1) * 0.5 + 0.004;
        const v0 = (cell >> 1) * 0.5 + 0.004;
        const dark = o.dark ?? 0.62;
        for (let s = 0; s <= segs; s++) {
            const f = s / segs;
            const cx = p[0] + up[0] * len * f + nrm[0] * bend * f * f * len;
            const cy = p[1] + up[1] * len * f + nrm[1] * bend * f * f * len;
            const cz = p[2] + up[2] * len * f + nrm[2] * bend * f * f * len;
            const k = mix(dark, 1, f);
            _leafC.r = color.r * k;
            _leafC.g = color.g * k;
            _leafC.b = color.b * k;
            const sway = (o.sway ?? 0) * (0.35 + 0.65 * f);
            const hw = wid / 2;
            this.vert(
                cx - side[0] * hw,
                cy - side[1] * hw,
                cz - side[2] * hw,
                nrm[0],
                nrm[1],
                nrm[2],
                _leafC,
                u0,
                v0 + f * 0.492,
                sway,
                o.glow ?? 0,
                o.phase ?? 0
            );
            this.vert(
                cx + side[0] * hw,
                cy + side[1] * hw,
                cz + side[2] * hw,
                nrm[0],
                nrm[1],
                nrm[2],
                _leafC,
                u0 + 0.492,
                v0 + f * 0.492,
                sway,
                o.glow ?? 0,
                o.phase ?? 0
            );
        }
        for (let s = 0; s < segs; s++) {
            const a = base + s * 2;
            if (flip) this.quad(a, a + 2, a + 3, a + 1);
            else this.quad(a, a + 1, a + 3, a + 2);
        }
    }
    // Any three.js geometry, baked with a transform and a colour function (x, y, z, nx, ny, nz) -> Color.
    geo(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, color: GeoColor, o: GeoOptions = {}) {
        const pos = geometry.attributes.position;
        const nor = geometry.attributes.normal;
        const uv = geometry.attributes.uv;
        const base = this.n;
        const v = new THREE.Vector3();
        const nv = new THREE.Vector3();
        const nm = new THREE.Matrix3().getNormalMatrix(matrix);
        for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
            nv.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
            const c = typeof color === 'function' ? color(v.x, v.y, v.z, nv.x, nv.y, nv.z, i) : color;
            this.vert(
                v.x,
                v.y,
                v.z,
                nv.x,
                nv.y,
                nv.z,
                c,
                uv ? uv.getX(i) * (o.uvScale ?? 1) : 0,
                uv ? uv.getY(i) * (o.uvScale ?? 1) : 0,
                typeof o.sway === 'function' ? o.sway(v.y) : (o.sway ?? 0),
                o.glow ?? 0,
                o.phase ?? 0
            );
        }
        if (geometry.index) for (let i = 0; i < geometry.index.count; i++) this.idx.push(base + geometry.index.getX(i));
        else for (let i = 0; i < pos.count; i++) this.idx.push(base + i);
    }
    build() {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
        if (this.lit) geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.col, this.alpha ? 4 : 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
        geometry.setAttribute('aFx', new THREE.Float32BufferAttribute(this.fx, 3));
        geometry.setIndex(
            new THREE.BufferAttribute(this.n > 65535 ? new Uint32Array(this.idx) : new Uint16Array(this.idx), 1)
        );
        geometry.computeBoundingSphere();
        geometry.computeBoundingBox();
        return geometry;
    }
}
const _leafC = new THREE.Color();
const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const place = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): THREE.Matrix4 =>
    _m4.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));

// ---------------------------------------------------------------------------------------------
// Procedural textures (canvas -> texture). Only called from createScenery, never at import time.
// ---------------------------------------------------------------------------------------------
const context2d = (canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');
    return ctx;
};
const makeCanvas = (size: number, height = size): HTMLCanvasElement => {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = height;
    return canvas;
};

// Canvas -> RGBA DataTexture whose transparent texels keep a neutral colour, so mip-maps of alpha-tested
// leaves do not get a dark fringe. Rows are flipped so v = 0 is the bottom of the image.
function bakeTexture(canvas: HTMLCanvasElement, fill = 224): THREE.DataTexture {
    const { width, height } = canvas;
    const src = context2d(canvas).getImageData(0, 0, width, height).data;
    const dst = new Uint8Array(src.length);
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
            const s = (y * width + x) * 4;
            const d = ((height - 1 - y) * width + x) * 4;
            const solid = src[s + 3] > 0;
            dst[d] = solid ? src[s] : fill;
            dst[d + 1] = solid ? src[s + 1] : fill;
            dst[d + 2] = solid ? src[s + 2] : fill;
            dst[d + 3] = src[s + 3];
        }
    const texture = new THREE.DataTexture(dst, width, height, THREE.RGBAFormat);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = 4;
    texture.needsUpdate = true;
    return texture;
}
function canvasMap(canvas: HTMLCanvasElement, repeat = false): THREE.CanvasTexture {
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    return texture;
}

// Tileable painterly detail multiplied onto vertex colours: soft mottling, brush strokes, specks, hairline cracks (+ masonry courses for the gallery).
function paintTexture(theme: string, masonry = false): THREE.CanvasTexture {
    const size = 512;
    const canvas = makeCanvas(size);
    const ctx = context2d(canvas);
    const rng = makeRandom(hashString(`paint/${theme}`));
    ctx.fillStyle = '#e0dcd6';
    ctx.fillRect(0, 0, size, size);
    const wrap = (draw: () => void) => {
        for (let dx = -1; dx <= 1; dx++)
            for (let dy = -1; dy <= 1; dy++) {
                ctx.save();
                ctx.translate(dx * size, dy * size);
                draw();
                ctx.restore();
            }
    };
    for (let i = 0; i < 64; i++) {
        const x = rng() * size;
        const y = rng() * size;
        const r = 28 + rng() * 74;
        const dark = rng() < 0.55;
        wrap(() => {
            const g = ctx.createRadialGradient(x, y, 0, x, y, r);
            g.addColorStop(0, dark ? 'rgba(52,44,44,0.26)' : 'rgba(255,252,240,0.34)');
            g.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = g;
            ctx.fillRect(x - r, y - r, r * 2, r * 2);
        });
    }
    ctx.lineCap = 'round';
    for (let i = 0; i < 280; i++) {
        const x = rng() * size;
        const y = rng() * size;
        const len = 16 + rng() * 54;
        const ang = (rng() - 0.5) * 0.8 + (rng() < 0.18 ? 1.5708 : 0);
        const dark = rng() < 0.5;
        ctx.strokeStyle = dark ? `rgba(34,30,30,${0.06 + rng() * 0.12})` : `rgba(255,255,248,${0.12 + rng() * 0.18})`;
        ctx.lineWidth = 2 + rng() * 7;
        wrap(() => {
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.quadraticCurveTo(
                x + Math.cos(ang) * len * 0.5 + (rng() - 0.5) * 8,
                y + Math.sin(ang) * len * 0.5 + (rng() - 0.5) * 8,
                x + Math.cos(ang) * len,
                y + Math.sin(ang) * len
            );
            ctx.stroke();
        });
    }
    for (let i = 0; i < 2600; i++) {
        ctx.fillStyle =
            rng() < 0.5 ? `rgba(30,26,26,${0.07 + rng() * 0.16})` : `rgba(255,255,244,${0.1 + rng() * 0.22})`;
        ctx.beginPath();
        ctx.ellipse(rng() * size, rng() * size, 0.6 + rng() * 2.2, 0.5 + rng() * 1.4, rng() * 3, 0, TAU);
        ctx.fill();
    }
    ctx.lineWidth = 1.1;
    for (let i = 0; i < 26; i++) {
        const x = rng() * size;
        const y = rng() * size;
        ctx.strokeStyle = `rgba(28,22,22,${0.16 + rng() * 0.2})`;
        const steps = Array.from({ length: 7 }, () => [(rng() - 0.35) * 14, rng() * 12]);
        wrap(() => {
            let px = x;
            let py = y;
            ctx.beginPath();
            ctx.moveTo(px, py);
            for (const [sx, sy] of steps) {
                px += sx;
                py += sy;
                ctx.lineTo(px, py);
            }
            ctx.stroke();
        });
    }
    if (masonry) {
        // 8 courses of 0.9 m by 1.8 m blocks over a 7.2 m tile, running bond, bevelled joints.
        for (let row = 0; row < 8; row++) {
            const y = row * 64;
            const shift = row % 2 ? 64 : 0;
            ctx.fillStyle = 'rgba(20,12,8,0.62)';
            ctx.fillRect(0, y - 1.5, size, 3.5);
            ctx.fillStyle = 'rgba(255,238,196,0.3)';
            ctx.fillRect(0, y + 2, size, 2);
            for (let block = 0; block < 4; block++) {
                const x = block * 128 + shift;
                ctx.fillStyle = 'rgba(20,12,8,0.6)';
                ctx.fillRect(x - 1.5, y, 3.5, 64);
                ctx.fillStyle = 'rgba(255,238,196,0.24)';
                ctx.fillRect(x + 2, y + 2, 2, 62);
            }
        }
    }
    return canvasMap(canvas, true);
}

// 2x2 atlas of grey leaf shapes (cell 0 broad leaf, 1 blade, 2 fern frond, 3 ivy), tinted by vertex colours. Cell origin is bottom-left.
function leafAtlas() {
    const S = 512;
    const C = 256;
    const canvas = makeCanvas(S);
    const ctx = context2d(canvas);
    const draw = (cell: number, shape: () => void) => {
        ctx.save();
        ctx.translate((cell & 1) * C, (1 - (cell >> 1)) * C);
        ctx.beginPath();
        ctx.rect(0, 0, C, C);
        ctx.clip();
        ctx.beginPath();
        const g = ctx.createLinearGradient(0, C, 0, 0);
        g.addColorStop(0, '#bdbdbd');
        g.addColorStop(0.55, '#ececec');
        g.addColorStop(1, '#ffffff');
        ctx.fillStyle = g;
        shape();
        ctx.fill();
        ctx.strokeStyle = 'rgba(112,112,112,0.5)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
    };
    const veins = (cell: number) => {
        ctx.save();
        ctx.translate((cell & 1) * C, (1 - (cell >> 1)) * C);
        ctx.strokeStyle = 'rgba(105,105,105,0.55)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(128, 252);
        ctx.quadraticCurveTo(132, 130, 128, 12);
        ctx.stroke();
        ctx.lineWidth = 1.6;
        for (let i = 1; i < 6; i++) {
            const y = 252 - i * 38;
            ctx.beginPath();
            ctx.moveTo(128, y);
            ctx.quadraticCurveTo(128 + 26, y - 14, 128 + 52 - i * 4, y - 40);
            ctx.moveTo(128, y);
            ctx.quadraticCurveTo(128 - 26, y - 14, 128 - 52 + i * 4, y - 40);
            ctx.stroke();
        }
        ctx.restore();
    };
    draw(0, () => {
        ctx.moveTo(128, 252);
        ctx.bezierCurveTo(30, 205, 14, 100, 128, 6);
        ctx.bezierCurveTo(242, 100, 226, 205, 128, 252);
    });
    veins(0);
    draw(1, () => {
        ctx.moveTo(128, 254);
        ctx.bezierCurveTo(88, 170, 100, 74, 134, 4);
        ctx.bezierCurveTo(158, 78, 168, 172, 128, 254);
    });
    draw(3, () => {
        ctx.moveTo(128, 252);
        ctx.bezierCurveTo(70, 242, 18, 192, 22, 128);
        ctx.bezierCurveTo(50, 152, 82, 152, 98, 130);
        ctx.bezierCurveTo(78, 90, 100, 40, 128, 6);
        ctx.bezierCurveTo(156, 40, 178, 90, 158, 130);
        ctx.bezierCurveTo(174, 152, 206, 152, 234, 128);
        ctx.bezierCurveTo(238, 192, 186, 242, 128, 252);
    });
    veins(3);
    // cell 2: fern frond (left column, top row)
    ctx.save();
    ctx.translate(0, 0);
    ctx.beginPath();
    ctx.rect(0, 0, C, C);
    ctx.clip();
    const stem = ctx.createLinearGradient(0, C, 0, 0);
    stem.addColorStop(0, '#b0b0b0');
    stem.addColorStop(1, '#ffffff');
    ctx.strokeStyle = '#a8a8a8';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(128, 254);
    ctx.quadraticCurveTo(124, 130, 128, 6);
    ctx.stroke();
    for (let k = 0; k < 17; k++) {
        const t = k / 17;
        const y = 244 - t * 232;
        const len = 112 * Math.pow(1 - t, 0.75) + 12;
        for (const side of [-1, 1]) {
            ctx.save();
            ctx.translate(128, y);
            ctx.rotate(side * (1.15 - t * 0.35));
            ctx.fillStyle = stem;
            ctx.beginPath();
            ctx.moveTo(0, 0);
            ctx.quadraticCurveTo(len * 0.5, -10, len, 0);
            ctx.quadraticCurveTo(len * 0.5, 9, 0, 0);
            ctx.fill();
            ctx.restore();
        }
    }
    ctx.restore();
    return bakeTexture(canvas);
}

// Black background + white shapes, for additive blending.
function dotTexture() {
    const canvas = makeCanvas(64);
    const ctx = context2d(canvas);
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.18, '#c8c8c8');
    g.addColorStop(0.5, '#3a3a3a');
    g.addColorStop(1, '#000000');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return canvasMap(canvas);
}
function shimmerTexture() {
    const size = 256;
    const canvas = makeCanvas(size);
    const ctx = context2d(canvas);
    const rng = makeRandom(4471);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    ctx.lineCap = 'round';
    for (let i = 0; i < 90; i++) {
        const x = rng() * size;
        const y = rng() * size;
        const len = 10 + rng() * 34;
        ctx.strokeStyle = `rgba(255,255,255,${0.25 + rng() * 0.6})`;
        ctx.lineWidth = 0.8 + rng() * 1.8;
        for (const dx of [-size, 0, size])
            for (const dy of [-size, 0, size]) {
                ctx.beginPath();
                ctx.moveTo(x + dx, y + dy);
                ctx.quadraticCurveTo(x + dx + len / 2, y + dy - 3 - rng() * 3, x + dx + len, y + dy);
                ctx.stroke();
            }
    }
    return canvasMap(canvas, true);
}

// ---------------------------------------------------------------------------------------------
// Materials: a few shared programs with wind sway / bobbing / twinkle and per-vertex glow driven by the aFx attribute.
// ---------------------------------------------------------------------------------------------
// Wind sway / bob run on the vertex stage from the per-vertex aFx attribute (x: weight, y: glow, z: phase), pre-instancing
// (these meshes are merged, not instanced). The time uniform is shared by every material of a scenery.
function patchLit(
    material: MeshStandardNodeMaterial,
    uniforms: SceneryUniforms,
    { sway = 0, bob = 0, glow = 1.15 }: { sway?: number; bob?: number; glow?: number } = {}
): void {
    material.userData.fx = { sway: { value: sway }, bob: { value: bob }, glow: { value: glow } };
    const aFx = attribute('aFx', 'vec3');
    const time = uniforms.time as unknown as Node<'float'>;
    const phase = aFx.z.mul(6.2831853);
    const p = positionLocal;
    const dx = sway
        ? aFx.x
              .mul(sway)
              .mul(
                  sin(time.mul(1.25).add(phase).add(p.y.mul(0.22))).add(
                      sin(time.mul(2.9).add(phase.mul(1.7))).mul(0.45)
                  )
              )
        : float(0);
    const dy = bob ? aFx.x.mul(bob).mul(sin(time.mul(0.55).add(phase))) : float(0);
    material.positionNode = p.add(vec3(dx, dy, 0));
    material.emissiveNode = materialEmissive.add(diffuseColor.rgb.mul(aFx.y.mul(glow)));
}
function patchFlat(
    material: MeshBasicNodeMaterial,
    uniforms: SceneryUniforms,
    { sway = 0, bob = 0, twinkle = 0 }: { sway?: number; bob?: number; twinkle?: number } = {}
): void {
    material.userData.fx = { sway: { value: sway }, bob: { value: bob }, twinkle: { value: twinkle } };
    const aFx = attribute('aFx', 'vec3');
    const time = uniforms.time as unknown as Node<'float'>;
    const phase = aFx.z.mul(6.2831853);
    const dx = sway ? aFx.x.mul(sway).mul(sin(time.mul(0.7).add(phase).add(positionGeometry.x.mul(0.12)))) : float(0);
    const dy = bob ? aFx.x.mul(bob).mul(sin(time.mul(0.55).add(phase))) : float(0);
    if (sway || bob) material.positionNode = positionLocal.add(vec3(dx, dy, 0));
    if (twinkle) {
        const shade = float(1).sub(
            float(twinkle).mul(
                sin(time.mul(aFx.x.mul(3).add(1.4)).add(aFx.z.mul(40)))
                    .mul(0.5)
                    .add(0.5)
            )
        );
        material.colorNode = materialColor.mul(vec4(shade, shade, shade, 1));
    }
}

function createMaterials(theme: string, uniforms: SceneryUniforms) {
    const paint = paintTexture(theme);
    const ground = theme === 'galerie' ? paintTexture(theme, true) : paint;
    const atlas = leafAtlas();
    const dot = dotTexture();
    const shimmer = shimmerTexture();
    const lit = (extra: THREE.MeshStandardMaterialParameters) =>
        new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, ...extra });
    const terrain = lit({ map: ground });
    patchLit(terrain, uniforms, { sway: 0.05 });
    const solid = lit({ map: paint, fog: false });
    patchLit(solid, uniforms, { sway: 0.2 });
    const leaf = lit({
        map: atlas,
        side: THREE.DoubleSide,
        alphaTest: 0.5,
        alphaToCoverage: true,
        roughness: 0.78,
        fog: false,
    });
    patchLit(leaf, uniforms, { sway: 0.26 });
    const floating = lit({ map: paint, fog: false });
    patchLit(floating, uniforms, { bob: 0.32 });
    const glass = lit({ roughness: 0.3, metalness: 0.1, fog: false });
    patchLit(glass, uniforms, { sway: 0, bob: 0.22, glow: 1.5 });
    const unlit = (extra: THREE.MeshBasicMaterialParameters) =>
        new MeshBasicNodeMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide, ...extra });
    const flat = unlit({});
    patchFlat(flat, uniforms);
    const haze = unlit({ transparent: true, depthWrite: false });
    patchFlat(haze, uniforms);
    const glow = unlit({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    patchFlat(glow, uniforms);
    const ribbon = unlit({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
    });
    patchFlat(ribbon, uniforms, { sway: 1.8, bob: 0.5 });
    const sea = unlit({});
    patchFlat(sea, uniforms, { bob: 0.16 });
    const starMaterial = unlit({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    patchFlat(starMaterial, uniforms, { twinkle: 0.8 });
    const rays = unlit({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 1 });
    patchFlat(rays, uniforms);
    const water = new THREE.MeshBasicMaterial({
        map: shimmer,
        color: '#ffffff',
        opacity: 0.4,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
    });
    const dots = new THREE.MeshBasicMaterial({
        map: dot,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
    });
    const textures = [...new Set([paint, ground, atlas, dot, shimmer])];
    const all = [terrain, solid, leaf, floating, glass, flat, haze, glow, ribbon, starMaterial, rays, sea, water, dots];
    return {
        terrain,
        solid,
        leaf,
        floating,
        glass,
        flat,
        haze,
        glow,
        ribbon,
        stars: starMaterial,
        rays,
        sea,
        water,
        dots,
        shimmer,
        textures,
        all,
    };
}

// ---------------------------------------------------------------------------------------------
// Terrain: platforms as merged, vertex-coloured, lit meshes. Pivot = top centre, top surface flat at y = 0,
// horizontal extent exactly platform.w, front face near z = 2, hero stands in front (z ≈ 4.1).
// ---------------------------------------------------------------------------------------------
const STYLE_DEFS: Record<string, StyleDef> = {
    jardins: {
        lip: ['#e6f7a0', '#a9d85f', '#58a64e'],
        strata: ['#84553a', '#b07a45', '#5d4a44', '#8c8068'],
        deep: '#16424a',
        stone: ['#a2a98f', '#7d8873', '#b0a27f', '#8a8c7a'],
        moss: '#7fbc58',
        root: '#5a3b26',
        rootTip: '#243a2f',
        grass: ['#5f9d48', '#a4d65f', '#d7f08a'],
        wood: ['#aa7440', '#7c522d'],
        drip: 0.85,
        tile: 6,
    },
    marees: {
        lip: ['#f9ebbd', '#e2c98e', '#6fb79b'],
        strata: ['#c97e4f', '#b3623e', '#dc9d68', '#8d4d38'],
        deep: '#16393f',
        stone: ['#d9bd8c', '#b88c62', '#cdd0b4', '#8fa89a'],
        moss: '#6fb59a',
        root: '#2f7f74',
        rootTip: '#173a40',
        grass: ['#6fb08f', '#b8d8a4', '#eaf3c6'],
        wood: ['#b88b57', '#8a6238'],
        drip: 0.55,
        tile: 6,
        trim: { y: 0.46, h: 0.11, color: '#d98652', glow: 0.12 },
    },
    orage: {
        lip: ['#eaf8f4', '#b9dadf', '#6f90c6'],
        strata: ['#475a90', '#5b70a8', '#38427a', '#4d5d97'],
        deep: '#0f132c',
        stone: ['#6b7bab', '#505f90', '#8da1ca', '#3f4a7c'],
        moss: '#8fc9c6',
        root: '#4d5d97',
        rootTip: '#1a2146',
        grass: ['#79b0bf', '#bde4de', '#f0fbf7'],
        wood: ['#5f719c', '#3d4a70'],
        drip: 0.7,
        tile: 6,
        trim: { y: 0.4, h: 0.11, color: '#79e8ff', glow: 1.05 },
    },
    galerie: {
        lip: ['#f6dc9e', '#cf9f5c', '#8e6438'],
        strata: ['#7e5f3f', '#917049', '#6c4f36', '#86684a'],
        deep: '#141e1c',
        stone: ['#9c8c6e', '#80715a', '#b29e7a', '#6f6350'],
        moss: '#8aa856',
        root: '#3f6c3b',
        rootTip: '#1e3a28',
        grass: ['#6f9a48', '#a2c768', '#d8e9a0'],
        wood: ['#7c4c2e', '#4f2e1c'],
        drip: 0.5,
        tile: 7.2,
        trim: { y: 0.64, h: 0.14, color: '#f8d06c', glow: 0.4 },
    },
};
const hydrate = (value: unknown): unknown =>
    Array.isArray(value)
        ? value.map(hydrate)
        : typeof value === 'string'
          ? col(value)
          : value && typeof value === 'object'
            ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, hydrate(item)]))
            : value;
const STYLE_CACHE = new Map<string, Style>();
function styleFor(theme: string): Style {
    let style = STYLE_CACHE.get(theme);
    if (!style) {
        const def = STYLE_DEFS[theme] ?? STYLE_DEFS.jardins;
        style = hydrate(def) as Style;
        style.drip = def.drip;
        style.tile = def.tile;
        style.theme = STYLE_DEFS[theme] ? theme : 'jardins';
        if (def.trim && style.trim) style.trim.glow = def.trim.glow;
        STYLE_CACHE.set(theme, style);
    }
    return style;
}

const _c = new THREE.Color();
const _c2 = new THREE.Color();

// Colour of one face vertex: grass/frost/sand lip with a ragged drip line, strata, depth fade towards the dark base, ambient occlusion.
function paintFace(st: Style, out: THREE.Color, o: FaceInfo): number {
    const strata = o.thin ? st.wood : st.strata;
    const idx = Math.floor(o.band);
    lerpC(
        out,
        strata[mod(idx, strata.length)],
        strata[mod(idx + 1, strata.length)],
        clamp(smooth(0.55, 1, o.fr) * 0.55 + (o.n - 0.5) * 0.6)
    );
    scaleC(out, 0.84 + 0.26 * smooth(1, 0.35, o.fr));
    let glow = 0;
    if (!o.plank) {
        const g = 1 - smooth(o.d * 0.5, o.d, -o.y);
        if (g > 0) {
            ramp(
                _c,
                [
                    [0, st.lip[0]],
                    [0.35, st.lip[1]],
                    [1, st.lip[2]],
                ],
                clamp(-o.y / o.d + (o.n - 0.5) * 0.35)
            );
            lerpC(out, out, _c, g);
            if (st.theme === 'galerie') scaleC(out, 0.9 + 0.1 * (Math.floor((o.x + 400) / 1.5) % 2));
        }
        scaleC(out, 0.58 + 0.42 * smooth(o.d, o.d + 0.9, -o.y) + g * 0.4);
    } else scaleC(out, 0.9 + 0.2 * smooth(0.6, 0, -o.y));
    if (st.trim && !o.thin) {
        const t = 1 - smooth(0, st.trim.h, Math.abs(-o.y - st.trim.y));
        if (t > 0) {
            lerpC(out, out, st.trim.color, t);
            glow = t * st.trim.glow;
        }
    }
    if (o.s > 0.3) lerpC(out, out, st.deep, Math.pow(smooth(0.3, 1, o.s), 1.15) * 0.93);
    scaleC(out, clamp(0.62 + 2.1 * o.rel, 0.55, 1.1));
    return glow;
}

function blade(
    b: Mesher,
    x: number,
    y: number,
    z: number,
    h: number,
    wd: number,
    lean: number,
    c0: THREE.Color,
    c1: THREE.Color,
    phase = 0
): void {
    const down = h < 0;
    const mx = x + lean * 0.4;
    const my = y + h * 0.55;
    const tx = x + lean;
    const ty = y + h;
    const ny = down ? -0.3 : 0.4;
    const ids = [
        b.vert(x - wd / 2, y, z, lean * 0.3, ny, 1, c0, 0, 0, 0, 0, phase),
        b.vert(x + wd / 2, y, z, lean * 0.3, ny, 1, c0, 1, 0, 0, 0, phase),
        b.vert(mx - wd * 0.36, my, z, lean * 0.3, ny, 1, c1, 0, 0.5, 0.45, 0, phase),
        b.vert(mx + wd * 0.36, my, z, lean * 0.3, ny, 1, c1, 1, 0.5, 0.45, 0, phase),
        b.vert(tx, ty, z, lean * 0.3, ny, 1, c1, 0.5, 1, 1, 0, phase),
    ];
    const back = [
        b.vert(x - wd / 2, y, z, lean * 0.3, ny, -1, c0, 0, 0, 0, 0, phase),
        b.vert(x + wd / 2, y, z, lean * 0.3, ny, -1, c0, 1, 0, 0, 0, phase),
        b.vert(mx - wd * 0.36, my, z, lean * 0.3, ny, -1, c1, 0, 0.5, 0.45, 0, phase),
        b.vert(mx + wd * 0.36, my, z, lean * 0.3, ny, -1, c1, 1, 0.5, 0.45, 0, phase),
        b.vert(tx, ty, z, lean * 0.3, ny, -1, c1, 0.5, 1, 1, 0, phase),
    ];
    const [a0, a1, a2, a3, a4] = ids;
    const [d0, d1, d2, d3, d4] = back;
    if (!down) {
        b.tri(a0, a1, a3);
        b.tri(a0, a3, a2);
        b.tri(a2, a3, a4);
        b.tri(d0, d3, d1);
        b.tri(d0, d2, d3);
        b.tri(d2, d4, d3);
    } else {
        b.tri(a0, a3, a1);
        b.tri(a0, a2, a3);
        b.tri(a2, a4, a3);
        b.tri(d0, d1, d3);
        b.tri(d0, d3, d2);
        b.tri(d2, d3, d4);
    }
}
function tuft(b: Mesher, x: number, z: number, rng: Rng, st: Style, maxH: number, bladeCount: number): void {
    for (let k = 0; k < bladeCount; k++) {
        const h = maxH * (0.45 + rng() * 0.55);
        const lean = (rng() - 0.5) * 0.16;
        const t = rng();
        lerpC(_c, st.grass[0], st.grass[1], t);
        lerpC(_c2, st.grass[1], st.grass[2], rng());
        blade(
            b,
            x + (k - bladeCount / 2) * 0.04 + (rng() - 0.5) * 0.04,
            -0.02,
            z + rng() * 0.12,
            h,
            0.06 + rng() * 0.05,
            lean * 1.2,
            _c,
            _c2,
            rng()
        );
    }
}
function rock(
    b: Mesher,
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    st: { stone: THREE.Color[]; moss: THREE.Color },
    rng: Rng,
    mossy = 0.7,
    angular = false
): void {
    const pick = st.stone[(rng() * st.stone.length) | 0];
    const seed = (rng() * 1000) | 0;
    const bright = 0.86 + rng() * 0.3;
    b.sphere(x, y, z, rx, ry, rz, {
        seg: angular ? 5 : 7,
        rings: angular ? 3 : 4,
        noise: angular ? 0.3 : 0.2,
        seed,
        color: (ux, uy, uz) => {
            lerpC(_c, pick, st.moss, smooth(0.15, 0.85, uy) * mossy * (0.6 + noise2(ux * 3, uz * 3, seed) * 0.8));
            scaleC(_c, bright * (0.55 + 0.45 * smooth(-0.9, 0.35, uy)));
            return _c;
        },
    });
}
function hangRoot(b: Mesher, x: number, y: number, z: number, len: number, st: Style, rng: Rng, thick = 0.07): void {
    const pts: Vec3[] = [];
    const sway = (rng() - 0.5) * 0.9;
    const seg = 5;
    for (let i = 0; i <= seg; i++) {
        const t = i / seg;
        pts.push([
            x + Math.sin(t * 3 + sway * 4) * 0.14 * len + sway * t * 0.5,
            y - t * len,
            z + Math.sin(t * 5 + x) * 0.03,
        ]);
    }
    b.tube(pts, (t) => thick * (1 - t * 0.82) + 0.01, {
        sides: 5,
        phase: rng(),
        sway: (t) => t,
        color: (t) => {
            lerpC(_c, st.root, st.rootTip, Math.pow(t, 0.8));
            scaleC(_c, 1.05 - t * 0.2);
            return _c;
        },
    });
}
function crystal(
    b: Mesher,
    x: number,
    y: number,
    z: number,
    h: number,
    r: number,
    tilt: number,
    c0: THREE.Color,
    c1: THREE.Color,
    glow = 1
): void {
    const sides = 6;
    const ca = Math.cos(tilt);
    const sa = Math.sin(tilt);
    const ring0: Vec3[] = [];
    const ring1: Vec3[] = [];
    const at = (lx: number, ly: number, lz: number): Vec3 => [x + lx * ca - ly * sa, y + lx * sa + ly * ca, z + lz];
    for (let j = 0; j < sides; j++) {
        const a = (j / sides) * TAU;
        ring0.push(at(Math.cos(a) * r, 0, Math.sin(a) * r * 0.7));
        ring1.push(at(Math.cos(a) * r * 0.9, h * 0.72, Math.sin(a) * r * 0.63));
    }
    const tip = at(0.0, h, 0);
    const face = (
        p: Vec3,
        q: Vec3,
        rr: Vec3,
        c?: THREE.Color,
        gl?: number
    ): [number, number, number, THREE.Color | undefined, number | undefined] => {
        const ux = q[0] - p[0];
        const uy = q[1] - p[1];
        const uz = q[2] - p[2];
        const vx = rr[0] - p[0];
        const vy = rr[1] - p[1];
        const vz = rr[2] - p[2];
        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l;
        ny /= l;
        nz /= l;
        return [nx, ny, nz, c, gl];
    };
    for (let j = 0; j < sides; j++) {
        const k = (j + 1) % sides;
        const a = ring0[j];
        const bb = ring0[k];
        const c = ring1[k];
        const d = ring1[j];
        const [nx, ny, nz] = face(a, bb, c);
        const shade = 0.78 + 0.22 * Math.cos(j * 1.7);
        const ia = b.vert(a[0], a[1], a[2], nx, ny, nz, scaleC(_c.copy(c0), shade), 0, 0, 0, glow * 0.25);
        const ib = b.vert(bb[0], bb[1], bb[2], nx, ny, nz, _c, 1, 0, 0, glow * 0.25);
        const ic = b.vert(c[0], c[1], c[2], nx, ny, nz, scaleC(lerpC(_c2, c0, c1, 0.7), shade), 1, 1, 0, glow * 0.8);
        const id = b.vert(d[0], d[1], d[2], nx, ny, nz, _c2, 0, 1, 0, glow * 0.8);
        b.quad(ia, ib, ic, id);
        const [tx, ty, tz] = face(d, c, tip);
        const it0 = b.vert(d[0], d[1], d[2], tx, ty, tz, scaleC(lerpC(_c2, c0, c1, 0.8), shade), 0, 0, 0, glow * 0.9);
        const it1 = b.vert(c[0], c[1], c[2], tx, ty, tz, _c2, 1, 0, 0, glow * 0.9);
        const it2 = b.vert(tip[0], tip[1], tip[2], tx, ty, tz, c1, 0.5, 1, 0, glow);
        b.tri(it0, it1, it2);
    }
}
function mushroom(
    b: Mesher,
    x: number,
    y: number,
    z: number,
    s: number,
    cap: THREE.Color,
    stem: THREE.Color,
    glow: number,
    rng: Rng
): void {
    b.tube(
        [
            [x, y - 0.02, z],
            [x + 0.01, y + 0.5 * s, z],
            [x, y + s, z],
        ],
        [0.05 * s, 0.035 * s, 0.03 * s],
        { sides: 5, color: stem }
    );
    b.sphere(x, y + s * 1.02, z, 0.2 * s, 0.13 * s, 0.18 * s, {
        seg: 7,
        rings: 3,
        noise: 0.08,
        seed: (rng() * 99) | 0,
        glow,
        color: (ux, uy) => {
            lerpC(_c, cap, stem, smooth(0.55, 1, uy) * 0.5);
            return _c;
        },
    });
}
function flower(
    b: Mesher,
    x: number,
    y: number,
    z: number,
    s: number,
    petal: THREE.Color,
    centre: THREE.Color,
    rng: Rng
): void {
    const top = y + s;
    b.tube(
        [
            [x, y - 0.02, z],
            [x + (rng() - 0.5) * 0.04, y + s * 0.55, z],
            [x, top, z],
        ],
        0.012,
        { sides: 4, color: _c.set('#4e8a3d'), sway: (t) => t }
    );
    const n = 5;
    const rot = rng() * TAU;
    for (let k = 0; k < n; k++) {
        const a = rot + (k / n) * TAU;
        b.leaf(
            [x, top, z + 0.01],
            [Math.cos(a), Math.sin(a), 0.0],
            [-Math.sin(a), Math.cos(a), 0],
            0.1 * s * 3.2,
            0.075 * s * 3,
            0,
            petal,
            [0, 0.3, 1],
            { dark: 0.85, glow: 0.12, sway: 0.5 }
        );
    }
    b.sphere(x, top, z + 0.02, 0.022 * s * 3, 0.022 * s * 3, 0.02 * s * 3, {
        seg: 5,
        rings: 3,
        color: centre,
        glow: 0.5,
    });
}

// Build the geometry of one chunk of a platform body, then its decoration.
function massChunk(P: PlatformParams, x0: number, x1: number, chunk: number): Mesher {
    const { w, st, seed, depthAt, zAt, dripAt, rows, power, thin, plank } = P;
    const half = w / 2;
    const rng = makeRandom(hashString(`${seed}/${chunk}`));
    const b = new Mesher();
    const n = Math.max(2, Math.ceil((x1 - x0) / (thin ? 0.3 : 0.42)));
    const xs: number[] = [];
    for (let i = 0; i <= n; i++)
        xs.push(
            i === 0 || i === n
                ? x0 + ((x1 - x0) * i) / n
                : x0 + ((x1 - x0) * (i + (noise1(i * 3.7 + chunk * 13.1, seed) - 0.5) * 0.4)) / n
        );
    const loops: LoopVert[][] = [];
    const o = { x: 0, y: 0, s: 0, d: 0, rel: 0, band: 0, fr: 0, n: 0, thin: thin || plank, plank };
    const tileU = 1 / st.tile;
    const uOff = (seed % 97) / 97;
    const bandSize = thin ? 0.6 : 1.3;
    for (let i = 0; i <= n; i++) {
        const x = xs[i];
        const D = depthAt(x);
        const d = dripAt(x);
        const loop: LoopVert[] = [];
        const ptop = b.vert(x, 0, 0, 0, 1, 0, scaleC(_c.copy(st.lip[1]), 0.9), (x + half) * tileU + uOff, 0, 0, 0, 0);
        loop.push([ptop, x, 0, 0, 0, 1, 0]);
        for (let r = 0; r <= rows; r++) {
            const s = Math.pow(r / rows, power);
            const y = -s * D;
            const z = zAt(x, y);
            const hs = 0.11;
            const dzx = (zAt(x + hs, y) - zAt(x - hs, y)) / (2 * hs);
            const dzy = (zAt(x, y + 0.08) - zAt(x, y - 0.08)) / 0.16;
            let nx = -dzx;
            let ny = -dzy;
            let nz = 1;
            const l = Math.hypot(nx, ny, nz);
            nx /= l;
            ny /= l;
            nz /= l;
            if (r === 0) {
                ny = 0.55;
                nz = 0.83;
            }
            const band = -y / bandSize + 0.55 * noise1(x * 0.3, seed + 5);
            const rel = (zAt(x, y) - FACE_Z) * 1.6;
            o.x = x;
            o.y = y;
            o.s = s;
            o.d = d;
            o.rel = 0.34 + rel * 0.5;
            o.band = band;
            o.fr = band - Math.floor(band);
            o.n = fbm2(x * 1.4, y * 1.4, seed + 3, 2);
            const glow = paintFace(st, _c, o);
            loop.push([
                b.vert(x, y, z, nx, ny, nz, _c, (x + half) * tileU + uOff, y * tileU, 0, glow, 0),
                x,
                y,
                z,
                nx,
                ny,
                nz,
            ]);
        }
        const pb = b.vert(
            x,
            -D,
            0,
            0,
            0,
            -1,
            scaleC(_c.copy(st.deep), 0.8),
            (x + half) * tileU + uOff,
            -D * tileU,
            0,
            0,
            0
        );
        loop.push([pb, x, -D, 0, 0, 0, -1]);
        loops.push(loop);
    }
    for (let i = 0; i < n; i++)
        for (let r = 0; r < loops[i].length - 1; r++) {
            const a = loops[i][r][0];
            const bb = loops[i + 1][r][0];
            const c = loops[i + 1][r + 1][0];
            const d = loops[i][r + 1][0];
            b.tri(a, c, bb);
            b.tri(a, d, c);
        }
    // the back strip closes the volume for shadows: top-back to bottom-back
    for (let i = 0; i < n; i++) {
        const first = loops[i][0][0];
        const nextFirst = loops[i + 1][0][0];
        const last = loops[i][loops[i].length - 1][0];
        const nextLast = loops[i + 1][loops[i + 1].length - 1][0];
        b.quad(first, nextFirst, nextLast, last);
    }
    // end caps (only at the true ends of the platform)
    for (const [i, side] of [
        [0, -1],
        [n, 1],
    ]) {
        if ((side < 0 && Math.abs(xs[i] + half) > 1e-6) || (side > 0 && Math.abs(xs[i] - half) > 1e-6)) continue;
        const loop = loops[i];
        let cy = 0;
        let cz = 0;
        for (const p of loop) {
            cy += p[2];
            cz += p[3];
        }
        cy /= loop.length;
        cz /= loop.length;
        const ids = loop.map((p) => b.vert(p[1], p[2], p[3], side, 0, 0, scaleC(_c.copy(st.deep), 0.9), 0, 0));
        const centre = b.vert(xs[i], cy, cz, side, 0, 0, scaleC(_c.copy(st.deep), 0.9), 0, 0);
        for (let k = 0; k < ids.length - 1; k++) {
            if (side > 0) b.tri(centre, ids[k], ids[k + 1]);
            else b.tri(centre, ids[k + 1], ids[k]);
        }
        if (side > 0) b.tri(centre, ids[ids.length - 1], ids[0]);
        else b.tri(centre, ids[0], ids[ids.length - 1]);
    }
    const decor = new Mesher();
    decorate(decor, P, x0, x1, rng);
    // decoration may overhang the exact collision width by a few centimetres only
    for (let i = 0; i < decor.pos.length; i += 3) decor.pos[i] = clamp(decor.pos[i], -half - 0.1, half + 0.1);
    return b.append(decor);
}

function decorate(b: Mesher, P: PlatformParams, x0: number, x1: number, rng: Rng): void {
    const { w, st, theme, kind, depthAt, zAt, dripAt, thin, plank, thick } = P;
    const half = w / 2;
    const lo = Math.max(x0, -half + 0.13);
    const hi = Math.min(x1, half - 0.13);
    const ground = kind === 'ground' || kind === 'wall';
    // grass / reed / frost tufts along the top edge, never more than ~0.2 m above the surface
    if (!plank)
        for (let x = lo + rng() * 0.3; x < hi; x += 0.4 + rng() * 0.55)
            tuft(b, x, 1.2 + rng() * 0.8, rng, st, theme === 'marees' ? 0.26 : 0.19, 3 + ((rng() * 3) | 0));
    // fringe drooping over the lip
    if (!plank)
        for (let x = lo + 0.1; x < hi; x += 0.34 + rng() * 0.3) {
            const d = dripAt(x);
            const len = Math.min(0.9, d * (0.45 + rng() * 0.7));
            ramp(
                _c,
                [
                    [0, st.lip[0]],
                    [1, st.lip[2]],
                ],
                0.2 + rng() * 0.5
            );
            lerpC(_c2, st.lip[1], st.lip[2], 0.6 + rng() * 0.4);
            blade(b, x, -0.04, zAt(x, -0.1) + 0.04, -len, 0.1 + rng() * 0.07, (rng() - 0.5) * 0.24, _c, _c2, rng());
        }
    if (ground) {
        const count = Math.floor((hi - lo) * 0.42) + 1;
        for (let k = 0; k < count; k++) {
            const x = mix(lo, hi, rng());
            const y = -(0.95 + Math.pow(rng(), 1.5) * (GROUND_DEPTH - 2.2));
            const s = 0.2 + rng() * 0.5 + (rng() < 0.15 ? 0.45 : 0);
            rock(
                b,
                x,
                y,
                zAt(x, y) - 0.02,
                s,
                s * (0.55 + rng() * 0.3),
                0.32 + rng() * 0.12,
                st,
                rng,
                0.8 * (1 - smooth(0.2, 0.8, -y / GROUND_DEPTH)),
                rng() < 0.35
            );
        }
        // surface roots meandering down the face
        if (theme === 'jardins' || theme === 'marees')
            for (let x = lo + 0.8; x < hi - 0.5; x += 1.6 + rng() * 2.4) {
                const len = 1.2 + rng() * 2.8;
                const dir = rng() < 0.5 ? -1 : 1;
                const drift = (0.4 + rng() * 1.1) * dir;
                const y0 = -dripAt(x) * 0.7;
                const phase = rng() * 6;
                const ctrl: Vec3[] = [];
                for (let i = 0; i <= 4; i++) {
                    const t = i / 4;
                    const px = clamp(
                        x + drift * Math.sin(t * 1.7 + phase) * 0.6 + drift * t * 0.5,
                        -half + 0.2,
                        half - 0.2
                    );
                    const py = y0 - t * len;
                    ctrl.push([px, py, zAt(px, py) + 0.14]);
                }
                b.tube(sample(ctrl, 14), (t) => 0.075 * (1 - t * 0.8) + 0.014, {
                    sides: 5,
                    phase: rng(),
                    color: (t) => {
                        lerpC(_c, st.root, st.rootTip, Math.pow(t, 1.2));
                        scaleC(_c, 1.15 - 0.2 * t);
                        return _c;
                    },
                });
            }
        // moss hanging from the strata
        if (theme !== 'galerie')
            for (let k = 0; k < Math.floor((hi - lo) / 1.5); k++) {
                const x = mix(lo, hi, rng());
                const y = -(1.3 + Math.pow(rng(), 1.3) * (GROUND_DEPTH - 3));
                const z = zAt(x, y) + 0.07;
                for (let j = 0; j < 4; j++) {
                    lerpC(_c, st.moss, st.lip[2], rng() * 0.7);
                    lerpC(_c2, st.lip[1], st.moss, rng());
                    blade(
                        b,
                        x + (j - 1.5) * 0.09,
                        y,
                        z,
                        -(0.18 + rng() * 0.32),
                        0.09 + rng() * 0.05,
                        (rng() - 0.5) * 0.12,
                        _c,
                        _c2,
                        rng()
                    );
                }
            }
        // dangling roots under the ragged bottom
        for (let x = lo + 0.3; x < hi - 0.2; x += 0.9 + rng() * 1.3) {
            const D = depthAt(x);
            hangRoot(b, x, -D + 0.12, 0.6 + rng() * 0.7, 0.5 + rng() * 1.6, st, rng, 0.06 + rng() * 0.04);
        }
    } else if (thin) {
        for (let x = lo + 0.2; x < hi - 0.2; x += 0.6 + rng() * 1.1)
            hangRoot(b, x, -depthAt(x) + 0.1, 0.5 + rng() * 1.2, 0.35 + rng() * 0.9, st, rng, 0.04 + rng() * 0.03);
        for (let k = 0; k < Math.floor((hi - lo) / 1.5) + 1; k++) {
            const x = mix(lo, hi, rng());
            const y = -(0.12 + rng() * 0.35);
            rock(b, x, y, zAt(x, y) - 0.02, 0.14 + rng() * 0.2, 0.1 + rng() * 0.12, 0.2, st, rng, 0.9);
        }
    } else {
        // plank: rope lashings, nails, seams
        const post = _c.set('#4a3626');
        for (const sx of [-1, 1]) {
            const x = sx * (half - 0.28);
            b.tube(
                [
                    [x, 0.02, zAt(x, 0) + 0.06],
                    [x, -0.3, zAt(x, -0.3) + 0.08],
                    [x, -thick + 0.02, zAt(x, -thick) + 0.05],
                ],
                0.055,
                { sides: 6, color: post }
            );
        }
        for (const sx of [-1, 1]) rock(b, sx * (half - 0.12), -0.3, FACE_Z + 0.04, 0.045, 0.045, 0.04, st, rng, 0);
    }
    accents(b, P, lo, hi, rng, ground);
}

// Theme-specific small details: flowers & mushrooms (jardins), shells & copper (marees), crystals (orage), ivy & studs (galerie).
function accents(b: Mesher, P: PlatformParams, lo: number, hi: number, rng: Rng, ground: boolean): void {
    const { st, theme, zAt, thin, plank } = P;
    if (hi <= lo) return;
    const area = hi - lo;
    if (theme === 'jardins') {
        const pals = [
            ['#fff1c4', '#f0a63a'],
            ['#ffd2dc', '#e8587f'],
            ['#ffffff', '#f7c548'],
            ['#d8d0ff', '#f4a8d0'],
        ];
        if (!plank)
            for (let k = 0; k < Math.floor(area / (thin ? 3.2 : 4.4)) + (area > 1 ? 1 : 0); k++) {
                const [p, c] = pals[(rng() * pals.length) | 0];
                flower(b, mix(lo, hi, rng()), -0.02, 0.9 + rng() * 0.9, 0.2 + rng() * 0.09, col(p), col(c), rng);
            }
        if (!plank)
            for (let k = 0; k < Math.floor(area / 8) + (rng() < 0.5 ? 1 : 0); k++)
                mushroom(
                    b,
                    mix(lo, hi, rng()),
                    -0.02,
                    0.7 + rng() * 0.7,
                    0.15 + rng() * 0.1,
                    col(rng() < 0.6 ? '#e8693f' : '#f2b448'),
                    col('#f6e9c9'),
                    0.4,
                    rng
                );
        if (ground)
            for (let k = 0; k < Math.floor(area / 7); k++) {
                const x = mix(lo, hi, rng());
                const y = -(1.2 + rng() * 3);
                mushroom(
                    b,
                    x + 0.05,
                    y - 0.1,
                    zAt(x, y) + 0.1,
                    0.22 + rng() * 0.18,
                    col(rng() < 0.5 ? '#6fd6c2' : '#a58bff'),
                    col('#e9f4de'),
                    0.9,
                    rng
                );
            }
    } else if (theme === 'marees') {
        if (!plank)
            for (let k = 0; k < Math.floor(area / 3.5) + 1; k++) {
                const x = mix(lo, hi, rng());
                rock(
                    b,
                    x,
                    -0.04,
                    0.9 + rng() * 1,
                    0.1 + rng() * 0.07,
                    0.07,
                    0.06,
                    { ...st, stone: [col('#fff0dc'), col('#f6c9c0')] },
                    rng,
                    0
                );
            }
        if (ground) {
            for (let k = 0; k < Math.floor(area / 3.2); k++) {
                const x = mix(lo, hi, rng());
                const y = -(0.9 + rng() * 3.4);
                const z = zAt(x, y);
                for (let j = 0; j < 3; j++)
                    rock(
                        b,
                        x + (rng() - 0.5) * 0.4,
                        y + (rng() - 0.5) * 0.3,
                        z + 0.02,
                        0.07 + rng() * 0.05,
                        0.06,
                        0.05,
                        { ...st, stone: [col('#efe6cf'), col('#d7c8a8')] },
                        rng,
                        0
                    );
            }
            for (let x = lo + 1.5; x < hi - 1; x += 3.5 + rng() * 3.5) {
                const y = -(1.2 + rng() * 2.8);
                b.sphere(x, y, zAt(x, y) + 0.04, 0.24, 0.24, 0.05, {
                    seg: 8,
                    rings: 2,
                    color: (ux, uy) => {
                        lerpC(_c, col('#d98652'), col('#b9d9b0'), smooth(0.2, 1, Math.hypot(ux, uy)));
                        return _c;
                    },
                    glow: 0.12,
                });
            }
        }
    } else if (theme === 'orage') {
        const cols = [
            ['#2a4ea8', '#7fe9ff'],
            ['#5a2f9c', '#d6a4ff'],
            ['#2a6ea8', '#a6fff0'],
        ];
        const topCount = plank ? 0 : Math.floor(area / (thin ? 4 : 3.6)) + 1;
        for (let k = 0; k < topCount; k++) {
            const [a, c] = cols[(rng() * cols.length) | 0];
            const x = mix(lo, hi, rng());
            const z = 0.8 + rng() * 1.1;
            for (let j = 0; j < 3; j++)
                crystal(
                    b,
                    x + (j - 1) * 0.1,
                    -0.03,
                    z + j * 0.05,
                    (0.12 + rng() * 0.12) * (j === 1 ? 1.35 : 1),
                    0.04 + rng() * 0.02,
                    (rng() - 0.5) * 0.5,
                    col(a),
                    col(c),
                    1
                );
        }
        if (ground)
            for (let k = 0; k < Math.floor(area / 3); k++) {
                const [a, c] = cols[(rng() * cols.length) | 0];
                const x = mix(lo, hi, rng());
                const y = -(0.9 + rng() * 3.8);
                const z = zAt(x, y) + 0.04;
                for (let j = 0; j < 3; j++)
                    crystal(
                        b,
                        x + (j - 1) * 0.12,
                        y,
                        z + j * 0.04,
                        0.3 + rng() * 0.3,
                        0.06 + rng() * 0.03,
                        (j - 1) * 0.5 + (rng() - 0.5) * 0.3 - Math.PI / 2 + Math.PI / 2,
                        col(a),
                        col(c),
                        1
                    );
            }
    } else if (theme === 'galerie') {
        const gold = _c.set('#f2c866');
        if (st.trim && !plank && !thin)
            for (let x = lo + 0.8; x < hi - 0.4; x += 1.5)
                rock(b, x, -st.trim.y, zAt(x, -0.5) + 0.06, 0.07, 0.07, 0.05, { ...st, stone: [gold.clone()] }, rng, 0);
        for (let x = lo + 1.2; x < hi - 0.6; x += 2.8 + rng() * 5)
            hangIvy(b, x, -0.1, zAt(x, -0.2) + 0.12, ground ? 0.8 + rng() * 2.3 : 0.3 + rng() * 0.5, st, rng);
    }
}
function hangIvy(b: Mesher, x: number, y: number, z: number, len: number, st: Style, rng: Rng): void {
    const pts: Vec3[] = [];
    for (let i = 0; i <= 6; i++) {
        const t = i / 6;
        pts.push([x + Math.sin(t * 4 + x) * 0.12, y - t * len, z + 0.02]);
    }
    b.tube(pts, 0.018, { sides: 4, color: st.root, sway: (t) => t, phase: rng() });
    for (let i = 1; i <= Math.floor(len * 3.4); i++) {
        const t = i / (len * 3.4 + 1);
        const py = y - t * len;
        const side = i % 2 ? 1 : -1;
        lerpC(_c, st.moss, st.root, rng() * 0.6);
        b.leaf(
            [x + Math.sin(t * 4 * 1 + x) * 0.12, py, z + 0.03],
            [side * 0.5, -0.8, 0.1],
            [0.8, side * 0.5, 0],
            0.2 + rng() * 0.09,
            0.19,
            3,
            _c,
            [0, 0.2, 1],
            { sway: 0.8, phase: rng(), dark: 0.8 }
        );
    }
}

const CHUNK_WIDTH = 24;
// Pure: geometry (array of chunk geometries, in platform-local coordinates) for one platform. Deterministic from platform id, size, kind and theme.
export function buildPlatformGeometries(platform: ScenePlatform, themeId = 'jardins'): THREE.BufferGeometry[] {
    const st = styleFor(themeId);
    const theme = st.theme;
    const w = platform.w;
    const half = w / 2;
    const kind = platform.kind ?? 'ground';
    const ground = kind === 'ground' || kind === 'wall';
    const plank = kind === 'plank';
    const thin = kind === 'ledge';
    const rag = theme === 'galerie' ? 0.2 : 1;
    const seed = hashString(`${platform.id ?? 'p'}|${w.toFixed(2)}|${kind}|${theme}`);
    const thick = plank ? clamp(platform.h ?? 0.6, 0.3, 1) : thin ? clamp(platform.h ?? 0.38, 0.2, 0.8) : GROUND_DEPTH;
    const depthAt: (x: number) => number = ground
        ? (x) => {
              const u = x + half;
              const e = Math.min(u, w - u);
              let d = GROUND_DEPTH * (1 - 0.2 * rag + 0.2 * rag * fbm2(u * 0.22, 3.1, seed, 3));
              d -= 1.5 * rag * Math.max(0, noise1(u * 1.1, seed + 9) - 0.55) * 3;
              d -= 2.8 * Math.pow(1 - smooth(0, 2.6, e), 2);
              return clamp(d, 1.6, GROUND_DEPTH);
          }
        : thin
          ? (x) => {
                const u = x + half;
                const lens = Math.pow(Math.sin(Math.PI * clamp(u / w)), 0.75);
                return thick + lens * (0.5 + 0.25 * noise1(u * 0.7, seed)) + 0.1 * noise1(u * 2.3, seed + 2) * lens;
            }
          : () => thick;
    const dripBase = st.drip * (thin ? 0.55 : 1);
    const dripAt = (x: number): number =>
        dripBase * (0.55 + 0.9 * fbm2(x * 1.35 + 4, 9.2, seed + 7, 2) + 0.25 * Math.abs(Math.sin(x * 2.3 + seed)));
    const cracks: [number, number][] = [];
    {
        const rng = makeRandom(seed ^ 0x9e3779b9);
        const count = ground ? Math.floor(w / 6) : 0;
        for (let i = 0; i < count; i++) cracks.push([mix(-half + 1, half - 1, rng()), 1.3 + rng() * 3.2]);
    }
    const zAt = (x: number, y: number): number => {
        const D = depthAt(x);
        const s = clamp(-y / D);
        let z = FACE_Z;
        const amp = ground ? 1 : thin ? 0.35 : 0.1;
        z += (fbm2(x * 0.9 + 11, y * 0.9, seed, 3) - 0.5) * 0.46 * amp;
        if (ground) {
            const bf = -y / 1.3 + 0.55 * noise1(x * 0.3, seed + 5);
            const fr = bf - Math.floor(bf);
            z += 0.15 * (smooth(0, 0.78, fr) - smooth(0.78, 1, fr)) * smooth(0.4, 1.4, -y);
            for (const [cx, len] of cracks)
                z -=
                    0.3 * Math.exp(-(((x - cx) / 0.17) ** 2)) * smooth(0.5, 1.3, -y) * (1 - smooth(len * 0.6, len, -y));
        }
        if (!plank) {
            const d = dripAt(x);
            z += (thin ? 0.2 : 0.3) * (1 - smooth(0.2 * d, d, -y)) * (0.55 + 0.45 * smooth(0, 0.12, -y));
        } else z += 0.04 * (1 - smooth(0, 0.12, -y));
        const e = Math.min(x + half, half - x);
        z -= (thin || plank ? 0.9 : 1.0) * Math.pow(1 - smooth(0, thin || plank ? 0.45 : 0.7, e), 2);
        z -= (ground ? 1.5 : thin ? 1.45 : 1.3) * Math.pow(smooth(ground ? 0.82 : 0.5, 1, s), 1.5);
        return Math.max(0.25, z);
    };
    const P: PlatformParams = {
        w,
        st,
        theme,
        kind,
        seed,
        depthAt,
        zAt,
        dripAt,
        rows: ground ? 20 : thin ? 8 : 5,
        power: ground ? 1.7 : 1,
        thin,
        plank,
        thick,
    };
    const chunks = Math.max(1, Math.ceil(w / (ground ? CHUNK_WIDTH : 40)));
    const out: THREE.BufferGeometry[] = [];
    for (let i = 0; i < chunks; i++) {
        const geometry = massChunk(P, -half + (w * i) / chunks, -half + (w * (i + 1)) / chunks, i).build();
        geometry.userData = { width: w, kind, chunk: i, offsetX: 0 };
        out.push(geometry);
    }
    return out;
}

// ---------------------------------------------------------------------------------------------
// Layers
// ---------------------------------------------------------------------------------------------
const sample = (pts: Vec3[], n: number): Vec3[] =>
    new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])))
        .getPoints(n)
        .map((v) => [v.x, v.y, v.z]);
const unit = (v: Vec3): Vec3 => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
};
const cross = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export function periodicNoise(x: number, period: number, seed = 0, freq = 1): number {
    const t = (x / period) * TAU;
    return noise2(Math.cos(t) * freq + 50, Math.sin(t) * freq + 50, seed);
}

class Kit {
    theme: string;
    pal: WorldPalette;
    mats: Materials;
    layers: Layer[] = [];
    geometries: THREE.BufferGeometry[] = [];
    motes: MoteEntry[] = [];
    ticks: ((t: number, calm: boolean) => void)[] = [];
    extras: THREE.Object3D[] = [];
    mist: THREE.Color;
    constructor(theme: string, palette: WorldPalette, mats: Materials) {
        this.theme = theme;
        this.pal = palette;
        this.mats = mats;
        this.mist = col(palette.mist);
    }
    // parallax: horizontal factor (lead applies it to object.x); py: vertical factor handled in update(); period: repeat length (0 = screen-following layer)
    layer(name: string, parallax: number, py: number, period = 0): Layer {
        const layer: Layer = {
            name,
            parallax,
            py,
            period,
            object: new THREE.Group(),
            inner: new THREE.Group(),
            follow: [],
            groups: [],
        };
        layer.inner.userData.anchor = 'world';
        layer.groups.push(layer.inner);
        layer.object.name = `scenery-${name}`;
        layer.object.add(layer.inner);
        this.layers.push(layer);
        return layer;
    }
    // Extra group of a periodic layer pinned to the 'top' or 'bottom' edge of the screen (framing foliage).
    anchor(layer: Layer, where: string) {
        const group = new THREE.Group();
        group.userData.anchor = where;
        layer.object.add(group);
        layer.groups.push(group);
        return group;
    }
    geometry(mesher: Mesher) {
        const geometry = mesher.build();
        this.geometries.push(geometry);
        return geometry;
    }
    periodic(
        layer: Layer,
        mesher: Mesher,
        material: THREE.Material,
        z: number,
        order = 0,
        group: THREE.Group = layer.inner
    ) {
        const geometry = this.geometry(mesher);
        for (const i of [-1, 0, 1]) {
            const mesh = new THREE.Mesh(geometry, material);
            mesh.position.set(i * layer.period, 0, z);
            mesh.renderOrder = order;
            group.add(mesh);
        }
    }
    // Follows the camera: userData { fit, sx, sy, dx, dy, followY }.
    fixed(layer: Layer, mesher: Mesher, material: THREE.Material, z: number, data: FixedData = {}) {
        const mesh = new THREE.Mesh(this.geometry(mesher), material);
        mesh.position.z = z;
        mesh.frustumCulled = false;
        mesh.renderOrder = data.order ?? 0;
        Object.assign(mesh.userData, { followY: true }, data);
        layer.object.add(mesh);
        layer.follow.push(mesh);
        return mesh;
    }
    tint(color: THREE.Color, k: number, to: THREE.Color = this.mist) {
        return color.clone().lerp(to, k);
    }
    // Vertical gradient quad of unit size (scaled to the viewport by update): stops are [v, Color, alpha?].
    gradientQuad(
        layer: Layer,
        stops: RampStop[],
        z: number,
        material: THREE.Material = this.mats.flat,
        alpha = false,
        data: FixedData = {}
    ) {
        const b = new Mesher({ lit: false, alpha });
        b.grid(1, 18, (i, j, u, v, g) => {
            g.x = u - 0.5;
            g.y = v - 0.5;
            g.z = 0;
            g.a = rampA(_c, stops, v);
            g.c = _c;
        });
        return this.fixed(layer, b, material, z, { fit: true, ...data });
    }
    // Soft round glow: stops are [radius 0..1, Color, alpha].
    radial(
        layer: Layer,
        z: number,
        radius: number,
        stops: RampStop[],
        data: FixedData,
        material: THREE.Material = this.mats.glow,
        rx = 1,
        ry = 1
    ) {
        const b = new Mesher({ lit: false, alpha: true });
        b.grid(28, 10, (i, j, u, v, g) => {
            const a = u * TAU;
            g.x = Math.cos(a) * v * radius * rx;
            g.y = Math.sin(a) * v * radius * ry;
            g.z = 0;
            g.a = rampA(_c, stops, v);
            g.c = _c;
        });
        return this.fixed(layer, b, material, z, data);
    }
}
function rampA(out: THREE.Color, stops: RampStop[], t: number): number {
    let i = 1;
    while (i < stops.length - 1 && t > stops[i][0]) i++;
    const a = stops[i - 1];
    const b = stops[i];
    const f = clamp((t - a[0]) / (b[0] - a[0] || 1));
    lerpC(out, a[1], b[1], f);
    return mix(a[2] ?? 1, b[2] ?? 1, f);
}

// An additive light shaft between two points, soft on both sides.
function shaft(
    b: Mesher,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    w0: number,
    w1: number,
    color: THREE.Color,
    a0: number,
    a1: number
): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const l = Math.hypot(dx, dy);
    const px = -dy / l;
    const py = dx / l;
    b.grid(4, 8, (i, j, u, v, g) => {
        const w = mix(w0, w1, v) * (u - 0.5);
        g.x = x0 + dx * v + px * w;
        g.y = y0 + dy * v + py * w;
        g.z = 0;
        g.c = color;
        g.a = mix(a0, a1, v) * Math.sin(Math.PI * u) ** 1.5 * (1 - 0.3 * Math.abs(Math.sin(v * 7 + x0)));
    });
}

function leafCard(
    b: Mesher,
    p: Vec3,
    upIn: Vec3,
    nrmIn: Vec3,
    len: number,
    wid: number,
    cell: number,
    color: THREE.Color,
    o: LeafOptions = {}
): void {
    const up = unit(upIn);
    let fn = unit(nrmIn);
    const d = dot(fn, up);
    fn = unit([fn[0] - up[0] * d, fn[1] - up[1] * d, fn[2] - up[2] * d]);
    const side = unit(cross(up, fn));
    b.leaf(p, up, side, len, wid, cell, color, unit(nrmIn), o);
}

// Foliage cluster: a dark core + alpha-cut leaf cards whose lighting normals point outward, so the clump shades like a volume.
function canopyCluster(
    S: TreeStuff,
    cx: number,
    cy: number,
    cz: number,
    rr: number,
    count: number,
    o: CanopyOptions = {}
): void {
    const { rng, solid, leaf } = S;
    const sx = o.sx ?? 1.15;
    const sy = o.sy ?? 0.82;
    const len0 = o.len ?? rr * 0.3;
    const phase = rng();
    solid.sphere(cx, cy - rr * 0.04, cz - 0.9, rr * 0.42 * sx, rr * 0.34 * sy, rr * 0.12, {
        seg: 12,
        rings: 6,
        noise: 0.18,
        seed: (rng() * 99) | 0,
        color: (ux, uy) => {
            lerpC(_c, S.leafCols[0], S.leafCols[1], 0.2 + 0.3 * uy);
            return scaleC(_c, 0.6);
        },
    });
    for (let i = 0; i < count * 0.35; i++) {
        const th = rng() * TAU;
        const r = rr * (0.08 + 0.4 * Math.sqrt(rng()));
        const px = cx + Math.cos(th) * r * sx;
        const py = cy + Math.sin(th) * r * sy;
        const ang = rng() * TAU;
        lerpC(_c, S.leafCols[0], S.leafCols[1], rng() * 0.6);
        scaleC(_c, 0.8);
        leafCard(
            leaf,
            [px, py, cz - 0.1 + rng() * 0.4],
            [Math.cos(ang), Math.sin(ang) - 0.2, 0.1],
            [Math.cos(th) * 0.5, Math.sin(th) * 0.5 + 0.2, 0.9],
            len0 * 0.85,
            len0 * 0.6,
            0,
            _c,
            { sway: o.sway ?? 0.55, phase: phase + rng() * 0.15, dark: 0.7, glow: o.glow ?? 0.2 }
        );
    }
    for (let i = 0; i < count; i++) {
        const th = rng() * TAU;
        const r = rr * (0.42 + 0.58 * Math.sqrt(rng()));
        const ex = Math.cos(th);
        const ey = Math.sin(th);
        const px = cx + ex * r * sx;
        const py = cy + ey * r * sy;
        const pz = cz + (rng() - 0.35) * rr * 0.45;
        const nrm = unit([ex * 0.8, ey * 0.8 + 0.28, 0.75 + rng() * 0.2]);
        const ang = Math.atan2(ey, ex) + (rng() - 0.5) * 1.5;
        const up: Vec3 = [Math.cos(ang), Math.sin(ang) - 0.38, (rng() - 0.3) * 0.3];
        const lightness = clamp(
            0.48 + 0.55 * ey * (r / rr) + (noise2(px * 0.5, py * 0.5, 4) - 0.5) * 0.45 + (rng() - 0.5) * 0.18
        );
        ramp(
            _c,
            [
                [0, S.leafCols[0]],
                [0.5, S.leafCols[1]],
                [1, S.leafCols[2]],
            ],
            lightness
        );
        const len = len0 * (0.75 + rng() * 0.6);
        leafCard(leaf, [px, py, pz], up, nrm, len, len * (0.62 + rng() * 0.25), rng() < 0.15 ? 3 : 0, _c, {
            sway: o.sway ?? 0.55,
            phase: phase + rng() * 0.15,
            dark: 0.7 + 0.2 * (r / rr),
            bend: 0.12,
            glow: o.glow ?? 0.2,
        });
    }
}

function vine(
    S: TreeStuff,
    x: number,
    y: number,
    len: number,
    z: number,
    o: { seg?: number; r?: number; leaf?: number | undefined } = {}
): void {
    const { rng, solid, leaf } = S;
    const pts: Vec3[] = [];
    const seg = o.seg ?? 8;
    const phase = rng();
    const bendX = (rng() - 0.5) * 0.7;
    for (let i = 0; i <= seg; i++) {
        const t = i / seg;
        pts.push([x + bendX * Math.sin(t * 2.4) * 0.5, y - t * len, z]);
    }
    solid.tube(pts, o.r ?? 0.045, { sides: 4, phase, sway: (t) => t, color: S.vineCol });
    const leafLen = o.leaf ?? 0.5;
    const n = Math.floor(len / (leafLen * 0.9));
    for (let i = 1; i <= n; i++) {
        const t = i / (n + 1);
        const p = pts[Math.min(seg, Math.round(t * seg))];
        const side = i % 2 ? 1 : -1;
        lerpC(_c, S.leafCols[0], S.leafCols[2], rng() * 0.8);
        leafCard(
            leaf,
            [p[0], p[1], p[2] + 0.02],
            [side * 0.55, -0.82, 0.1],
            [0, 0.1, 1],
            leafLen * (0.8 + rng() * 0.5),
            leafLen * 0.8,
            rng() < 0.6 ? 3 : 0,
            _c,
            { sway: 0.4 + t, phase, dark: 0.7 }
        );
    }
}

function fern(S: TreeStuff, x: number, y: number, z: number, size: number, count = 8, dark = 0.7): void {
    const { rng, leaf } = S;
    for (let i = 0; i < count; i++) {
        const a = (i / (count - 1) - 0.5) * 2.3 + (rng() - 0.5) * 0.25;
        const up: Vec3 = [Math.sin(a), Math.cos(a) * 0.9, 0.18 + rng() * 0.2];
        lerpC(_c, S.leafCols[0], S.leafCols[1], 0.35 + rng() * 0.5);
        leafCard(
            leaf,
            [x, y, z + rng() * 0.3],
            up,
            [Math.sin(a) * 0.25, 0.5, 1],
            size * (0.7 + rng() * 0.4),
            size * 0.46,
            2,
            _c,
            { segs: 2, bend: 0.28, sway: 0.5, phase: rng(), dark }
        );
    }
}

function giantTree(
    S: TreeStuff,
    x: number,
    baseY: number,
    height: number,
    R: number,
    o: GiantTreeOptions = {}
): Vec3[] {
    const { rng, solid } = S;
    const lean = (rng() - 0.5) * (o.lean ?? 8);
    const seed = (rng() * 1000) | 0;
    const ctrl: Vec3[] = [
        [x, baseY - 1, 0],
        [x + lean * 0.12, baseY + height * 0.25, 0.2],
        [x + lean * 0.7, baseY + height * 0.62, -0.2],
        [x + lean, baseY + height, 0],
    ];
    const pts = sample(ctrl, 24);
    const N = pts.length - 1;
    solid.tube(pts, (t) => R * (1 - 0.5 * t) * (1 + 1.25 * Math.exp(-((t * 9) ** 2))), {
        sides: 14,
        uRepeat: 2,
        vRepeat: height / 8,
        bump: (a, t) => 1 + 0.09 * (noise2(a * 1.9 + seed, t * 6, seed) - 0.5) * 2 + 0.035 * Math.sin(a * 9 + t * 3),
        color: (t, a, dx, dy) => {
            const ridge = noise2(a * 2.3 + seed, t * 9, seed + 3);
            lerpC(_c, S.barkDark, S.barkLight, 0.25 + ridge * 0.6);
            const m =
                smooth(0.52, 0.82, noise2(a * 1.1 + t * 3, t * 4, seed + 8)) * (1 - 0.6 * t) +
                smooth(0.05, 0.0, t) * 0.4;
            lerpC(_c, _c, S.moss, clamp(m * 0.75));
            return scaleC(_c, 0.8 + 0.3 * ridge);
        },
    });
    // flared root arches
    const roots = o.roots ?? 4;
    for (let k = 0; k < roots; k++) {
        const dir = k % 2 ? 1 : -1;
        const reach = R + 1.8 + rng() * 2.6;
        const rp = sample(
            [
                [x + dir * R * 0.3, baseY + R * 2.4, 0.2],
                [x + dir * (R + 0.8), baseY + R * 1.2, 0.5],
                [x + dir * (reach * 0.85), baseY + 0.2, 0.7],
                [x + dir * reach, baseY - 1.2, 0.9],
            ],
            9
        );
        solid.tube(rp, (t) => R * 0.38 * (1 - t * 0.7) + 0.08, {
            sides: 7,
            color: (t) => {
                lerpC(_c, S.barkLight, S.barkDark, 0.4);
                lerpC(_c, _c, S.moss, smooth(0.4, 1, t) * 0.55);
                return _c;
            },
        });
    }
    // limbs with canopy clusters
    const clusters: Vec3[] = [];
    for (let k = 0; k < (o.limbs ?? 3); k++) {
        const t0 = 0.5 + 0.18 * k + rng() * 0.05;
        const bi = Math.min(N, Math.round(t0 * N));
        const base = pts[bi];
        const side = k % 2 ? 1 : -1;
        const end: Vec3 = [
            base[0] + side * (o.reach ?? 6) * (0.7 + rng() * 0.6),
            base[1] + 1.5 + rng() * 3.5,
            base[2] + (rng() - 0.5) * 2,
        ];
        const lp = sample(
            [
                base,
                [base[0] + side * 1.8, base[1] + 0.8, base[2]],
                [(base[0] + end[0]) / 2, (base[1] + end[1]) / 2 + 0.6, base[2]],
                end,
            ],
            8
        );
        solid.tube(lp, (t) => R * 0.42 * (1 - t * 0.78) * (1 - 0.35 * t0) + 0.06, {
            sides: 7,
            color: (t) => {
                lerpC(_c, S.barkDark, S.barkLight, 0.5);
                lerpC(_c, _c, S.moss, smooth(0.5, 1, t) * 0.5);
                return _c;
            },
        });
        clusters.push(end);
    }
    clusters.push(pts[N]);
    for (const [cx, cy, cz] of clusters)
        canopyCluster(S, cx, cy, cz, (o.canopy ?? 4) * (0.8 + rng() * 0.45), o.leaves ?? 80, {
            len: o.leafLen,
            sway: o.sway,
        });
    if (o.vines)
        for (let k = 0; k < o.vines; k++) {
            const [cx, cy] = clusters[(rng() * clusters.length) | 0];
            vine(S, cx + (rng() - 0.5) * (o.canopy ?? 4) * 1.4, cy - (o.canopy ?? 4) * 0.45, 3 + rng() * 6, 0.4, {
                leaf: o.vineLeaf,
            });
        }
    return clusters;
}

function treeStuff(K: Kit, tone: number, seed: number): TreeStuff {
    const pal = K.pal;
    const lightK = tone;
    return {
        rng: makeRandom(seed),
        solid: new Mesher(),
        leaf: new Mesher(),
        leafCols: [
            K.tint(col(pal.dark), 0.1 + lightK).lerp(col('#1a5a48'), 0.5),
            K.tint(col(pal.green), lightK),
            K.tint(col(pal.leaf), lightK * 0.8),
        ],
        barkDark: K.tint(col('#3a2c26'), lightK),
        barkLight: K.tint(col('#7a634a'), lightK),
        moss: K.tint(col(pal.green).lerp(col('#6aa84f'), 0.4), lightK),
        vineCol: K.tint(col('#3f6a3a'), lightK),
    };
}

function hillBand(b: Mesher, P: number, o: HillOptions): void {
    b.grid(Math.round(P / 2), 4, (i, j, u, v, g) => {
        const x = (u - 0.5) * P;
        const top =
            o.y +
            o.amp * (periodicNoise(x + P / 2, P, o.seed, o.freq) - 0.35) * 2 +
            o.amp * 0.3 * (periodicNoise(x + P / 2, P, o.seed + 5, o.freq * 3.1) - 0.5);
        g.x = x;
        g.y = mix(o.base, top, v);
        g.z = o.z;
        lerpC(_c, o.bottom, o.top, smooth(0, 1, v) ** 0.8);
        if (v > 0.96) lerpC(_c, _c, o.rim, 0.5);
        g.c = _c;
    });
}
// Unlit bumpy silhouette (overlapping flat discs with a vertical colour gradient): soft foliage for far layers.
function bumpy(
    b: Mesher,
    cx: number,
    cy: number,
    z: number,
    R: number,
    rng: Rng,
    low: THREE.Color,
    high: THREE.Color,
    lobes = 7
): void {
    let layer = 0;
    const disc = (x: number, y: number, rx: number, ry: number): number =>
        b.grid(14, 1, (i, j, u, v, g) => {
            const a = u * TAU;
            g.x = x + Math.cos(a) * v * rx;
            g.y = y + Math.sin(a) * v * ry;
            g.z = z + layer * 0.004;
            lerpC(_c, low, high, smooth(-1, 1, (g.y - cy) / R));
            g.c = _c;
        });
    disc(cx, cy, R, R * 0.8);
    layer++;
    for (let k = 0; k < lobes; k++) {
        const a = (k / lobes) * TAU + rng() * 0.5;
        const r = R * (0.62 + rng() * 0.2);
        const rr = R * (0.36 + rng() * 0.2);
        disc(cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.78, rr, rr * 0.85);
        layer++;
    }
}
function flatTree(
    b: Mesher,
    x: number,
    baseY: number,
    h: number,
    R: number,
    lobes: number,
    rng: Rng,
    trunkC: THREE.Color,
    leafLow: THREE.Color,
    leafHigh: THREE.Color,
    z: number
): void {
    const pts = sample(
        [
            [x, baseY, z],
            [x + (rng() - 0.5) * 2, baseY + h * 0.5, z],
            [x + (rng() - 0.5) * 3, baseY + h, z],
        ],
        8
    );
    b.tube(pts, (t) => R * (1 - 0.5 * t) + 0.12, { sides: 6, color: trunkC });
    const top = pts[pts.length - 1];
    for (let k = 0; k < lobes; k++) {
        const a = (k / lobes) * TAU + rng();
        const r = k === 0 ? 0 : R * (2.4 + rng() * 1.6);
        bumpy(
            b,
            top[0] + Math.cos(a) * r,
            top[1] + Math.sin(a) * r * 0.55 + R,
            z + 0.1 + k * 0.05,
            R * (2.5 + rng() * 1.4),
            rng,
            leafLow,
            leafHigh
        );
    }
}
function motes(K: Kit, count: number, o: MotesOptions) {
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), K.mats.dots, count);
    mesh.frustumCulled = false;
    mesh.renderOrder = o.order ?? 5;
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
    const rng = makeRandom(o.seed ?? 11);
    const data: MoteData[] = [];
    const color = col(o.color);
    for (let i = 0; i < count; i++) {
        data.push({
            fx: rng(),
            fy: rng(),
            vx: (rng() - 0.3) * o.drift,
            vy: (rng() - 0.35) * o.rise,
            size: o.size * (0.5 + rng()),
            phase: rng() * TAU,
        });
        _c.copy(color).multiplyScalar(0.5 + rng() * 0.8);
        mesh.setColorAt(i, _c);
    }
    mesh.position.z = o.z;
    K.motes.push({ mesh, data, count, parallax: o.parallax ?? 0.75, py: o.py ?? 0.5, spread: o.spread ?? 1.25 });
    return mesh;
}

function buildJardins(K: Kit) {
    const { mats } = K;
    const base: RampStop[] = [
        [0, col('#08242a')],
        [0.2, col('#12525a')],
        [0.4, col('#3c9684')],
        [0.5, col('#86cf9c')],
        [0.6, col('#4fae9c')],
        [0.8, col('#2b7f92')],
        [1, col('#0d3a5c')],
    ];
    const sky = K.layer('sky', 0.08, 0);
    K.gradientQuad(sky, base, -40);
    K.radial(
        sky,
        -39,
        11,
        [
            [0, col('#fff2b8'), 0.62],
            [0.1, col('#ffe097'), 0.5],
            [0.35, col('#ffc760'), 0.26],
            [1, col('#ff9f4a'), 0],
        ],
        { sx: -0.22, sy: 0.27 }
    );
    {
        const b = new Mesher({ lit: false, alpha: true });
        for (const [ang, w, len] of [
            [-18, 2.6, 34],
            [-30, 3.4, 40],
            [-43, 2.2, 36],
            [-56, 3.0, 32],
            [-68, 1.8, 28],
        ]) {
            const a = (ang * Math.PI) / 180;
            shaft(b, 0, 0, Math.cos(a) * len, Math.sin(a) * len, 1, w * 2.8, col('#ffe7a0'), 0.24, 0);
        }
        K.fixed(sky, b, mats.rays, -38.5, { sx: -0.22, sy: 0.27, order: 1 });
    }

    const far = K.layer('far', 0.2, 0.12, 96);
    {
        const b = new Mesher({ lit: false });
        const rng = makeRandom(31);
        hillBand(b, 96, {
            seed: 3,
            base: -12,
            y: 1.8,
            amp: 3.6,
            freq: 1.5,
            bottom: K.tint(col('#276f70'), 0.15),
            top: K.tint(col('#4a9e8c'), 0.2),
            rim: col('#a8dca6'),
            z: -4,
        });
        hillBand(b, 96, {
            seed: 8,
            base: -12,
            y: 0.4,
            amp: 3.2,
            freq: 1.9,
            bottom: K.tint(col('#1f5f62'), 0.15),
            top: K.tint(col('#3f8e84'), 0.22),
            rim: col('#a6d8a2'),
            z: -2,
        });
        for (let k = 0; k < 7; k++) {
            const x = ((k + 0.5) * 96) / 7 - 48 + (rng() - 0.5) * 5;
            flatTree(
                b,
                x,
                -6,
                12 + rng() * 9,
                0.55 + rng() * 0.3,
                5,
                rng,
                K.tint(col('#2a6a64'), 0.3),
                K.tint(col('#2f7c70'), 0.28),
                K.tint(col('#7cc294'), 0.25),
                0
            );
        }
        K.periodic(far, b, mats.flat, -34);
    }
    {
        const haze = K.layer('haze-far', 0.2, 0.2, 0);
        K.gradientQuad(
            haze,
            [
                [0.3, col('#6fc0a0'), 0.0],
                [0.48, col('#8cd0a0'), 0.16],
                [0.7, col('#6fc0a0'), 0.0],
            ],
            -30,
            mats.haze,
            true
        );
    }

    const mid = K.layer('mid', 0.45, 0.3, 84);
    {
        const S = treeStuff(K, 0.34, 4242);
        const rng = S.rng;
        for (const x of [-29, 3, 30])
            giantTree(S, x + (rng() - 0.5) * 6, -7, 26, 1.1, {
                canopy: 4.4,
                leaves: 70,
                limbs: 2,
                vines: 2,
                reach: 6,
                lean: 7,
                leafLen: 1.35,
                roots: 2,
            });
        // low bushes behind the ground line
        for (let k = 0; k < 9; k++)
            canopyCluster(
                S,
                ((k + 0.5) * 84) / 9 - 42 + (rng() - 0.5) * 6,
                -1 - rng() * 1.4,
                0,
                2.2 + rng() * 1.1,
                46,
                { len: 1.0 }
            );
        K.periodic(mid, S.solid, mats.solid, -24);
        K.periodic(mid, S.leaf, mats.leaf, -24);
    }
    {
        const b = new Mesher({ lit: false, alpha: true });
        for (const [x, w] of [
            [-26, 4.8],
            [-4, 3.6],
            [18, 5.2],
            [38, 3.2],
        ])
            shaft(b, x, 22, x + 15, -9, 1.6, w * 1.6, col('#ffecab'), 0.2, 0.0);
        K.periodic(mid, b, mats.rays, -22, 2);
    }

    const near = K.layer('near', 0.75, 0.5, 96);
    {
        const S = treeStuff(K, 0.08, 9191);
        const rng = S.rng;
        for (const x of [-25, 23])
            giantTree(S, x + (rng() - 0.5) * 4, -8, 34, 1.75, {
                canopy: 6.6,
                leaves: 120,
                limbs: 4,
                vines: 7,
                reach: 8.5,
                lean: 9,
                leafLen: 2.0,
                roots: 4,
                vineLeaf: 0.8,
            });
        for (const x of [-4, 45])
            for (let k = 0; k < 3; k++)
                vine(S, x + (rng() - 0.5) * 12, 17 + rng() * 3, 4 + rng() * 6, 0.5, { r: 0.06, leaf: 0.8 });
        K.periodic(near, S.solid, mats.solid, -8);
        K.periodic(near, S.leaf, mats.leaf, -8);
    }
    {
        const haze = K.layer('mist-near', 0.6, 0.35, 0);
        K.gradientQuad(
            haze,
            [
                [0, col('#0a3036'), 0.6],
                [0.2, col('#1f6a68'), 0.3],
                [0.4, col('#5fb596'), 0.08],
                [0.55, col('#5fb596'), 0.0],
            ],
            -12,
            mats.haze,
            true
        );
    }
    motes(K, 70, { color: '#ffe9a0', size: 0.14, drift: 0.5, rise: 0.4, z: -4, seed: 5, parallax: 0.85 });

    const fg = K.layer('foreground', 1.3, 0, 56);
    const fgBottom = K.anchor(fg, 'bottom');
    const fgTop = K.anchor(fg, 'top');
    {
        const S = treeStuff(K, -0.2, 777);
        const rng = S.rng;
        S.leafCols = [col('#0a3036'), col('#1a5a4a'), col('#3c8a60')];
        const B = { ...S, solid: new Mesher(), leaf: new Mesher() };
        const T = { ...S, solid: new Mesher(), leaf: new Mesher() };
        for (let k = 0; k < 8; k++)
            fern(B, ((k + 0.5) * 56) / 8 - 28 + (rng() - 0.5) * 3, -0.2, 0, 1.9 + rng() * 1.3, 8, 0.45);
        for (let k = 0; k < 6; k++)
            rock(
                B.solid,
                ((k + 0.3) * 56) / 6 - 28 + rng() * 3,
                -0.1,
                0.4,
                0.9 + rng() * 0.8,
                0.55 + rng() * 0.4,
                0.8,
                { stone: [col('#08201f'), col('#0c2a28')], moss: col('#1b5a40') },
                rng,
                0.5
            );
        for (let k = 0; k < 7; k++) {
            const x = ((k + 0.5) * 56) / 7 - 28 + (rng() - 0.5) * 4;
            canopyCluster(T, x, 0.5, 0, 2.2 + rng() * 1.2, 26, { len: 1.5, sy: 0.7 });
            vine(T, x + (rng() - 0.5) * 3, 0.6, 1.4 + rng() * 1.4, 0, { r: 0.05, leaf: 0.9 });
        }
        K.periodic(fg, B.solid, mats.solid, 6.8, 0, fgBottom);
        K.periodic(fg, B.leaf, mats.leaf, 6.8, 0, fgBottom);
        K.periodic(fg, T.solid, mats.solid, 6.8, 0, fgTop);
        K.periodic(fg, T.leaf, mats.leaf, 6.8, 0, fgTop);
    }
}

// --- shared architectural / organic motifs --------------------------------------------------
const _geoCache: Map<string, THREE.BufferGeometry> = new Map();
const sharedGeo = (key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry => {
    let geometry = _geoCache.get(key);
    if (!geometry) {
        geometry = make();
        _geoCache.set(key, geometry);
    }
    return geometry;
};

function spinner(
    K: Kit,
    layer: Layer,
    mesher: Mesher,
    material: THREE.Material,
    positions: Vec3[],
    z: number,
    speed: number
): void {
    const geometry = K.geometry(mesher);
    const meshes: [THREE.Mesh, number, number][] = [];
    for (const i of [-1, 0, 1])
        for (const [x, y, dir] of positions) {
            const mesh = new THREE.Mesh(geometry, material);
            mesh.position.set(x + i * layer.period, y, z);
            layer.inner.add(mesh);
            meshes.push([mesh, dir, x]);
        }
    K.ticks.push((t, calm) => {
        for (const [mesh, dir, x] of meshes) mesh.rotation.z = (calm ? 0 : t * speed * dir) + x * 0.37;
    });
}

function arcade(
    b: Mesher,
    x0: number,
    y0: number,
    n: number,
    span: number,
    pier: number,
    h: number,
    depth: number,
    tone: Tone
): number {
    const plinth = 0.9;
    const cornice = 1.1;
    const total = n * span + (n + 1) * pier;
    const shape = new THREE.Shape();
    const trim = { ...tone, gold: tone.light };
    shape.moveTo(0, 0);
    shape.lineTo(total, 0);
    shape.lineTo(total, h);
    shape.lineTo(0, h);
    shape.lineTo(0, 0);
    for (let i = 0; i < n; i++) {
        const hx = pier + i * (span + pier);
        const spring = h - cornice - span / 2 - 0.7;
        const hole = new THREE.Path();
        hole.moveTo(hx, plinth);
        hole.lineTo(hx + span, plinth);
        hole.lineTo(hx + span, spring);
        hole.absarc(hx + span / 2, spring, span / 2, 0, Math.PI, false);
        hole.lineTo(hx, plinth);
        shape.holes.push(hole);
    }
    const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 10 });
    b.geo(
        geometry,
        new THREE.Matrix4().makeTranslation(x0, y0, -depth / 2),
        (x, y, z, nx, ny, nz) => {
            const u = (y - y0) / h;
            const streak = noise2(x * 0.5, y * 0.1, 3);
            lerpC(_c, tone.dark, tone.mid, smooth(0, 0.5, u) * 0.9 + streak * 0.3);
            lerpC(_c, _c, tone.light, smooth(h - cornice - y0, h - y0, y) * 0.5);
            scaleC(_c, 0.6 + 0.4 * Math.abs(nz) + (ny > 0.5 ? 0.15 : 0));
            lerpC(_c, _c, tone.shade, (1 - Math.abs(nz)) * 0.3);
            return _c;
        },
        { uvScale: 0.1 }
    );
    geometry.dispose();
    const box = sharedGeo('box', () => new THREE.BoxGeometry(1, 1, 1));
    b.geo(
        box,
        place(x0 + total / 2, y0 + h - cornice * 0.45, 0, 0, 0, 0, total + 0.6, cornice * 0.8, depth + 0.7),
        (px, py, pz, nx, ny) => lerpC(_c, tone.mid, tone.light, 0.55 + 0.35 * smooth(-0.2, 0.9, ny)),
        { uvScale: 0.1 }
    );
    b.geo(
        box,
        place(x0 + total / 2, y0 + 0.25, 0, 0, 0, 0, total + 0.4, 0.7, depth + 0.4),
        tone.dark.clone().lerp(tone.shade, 0.3),
        { uvScale: 0.1 }
    );
    for (let i = 0; i < n; i++) {
        const cx = x0 + pier + i * (span + pier) + span / 2;
        const rad = span / 2 + 0.16;
        archRib(b, cx - rad, cx + rad, y0 + h - cornice - span / 2 - 0.7, 0.2, trim, depth / 2 + 0.03, 1);
    }
    return total;
}

function tower(
    b: Mesher,
    x: number,
    baseY: number,
    h: number,
    r: number,
    tone: Tone,
    roofColor: THREE.Color,
    windows = true
): void {
    const cyl = sharedGeo('cyl14', () => new THREE.CylinderGeometry(0.82, 1, 1, 14, 1, false));
    const cone = sharedGeo('cone14', () => new THREE.ConeGeometry(1, 1, 14, 1));
    b.geo(cyl, place(x, baseY + h / 2, 0, 0, 0, 0, r, h, r), (px, py, pz, nx, ny) => {
        const u = (py - baseY) / h;
        lerpC(_c, tone.dark, tone.mid, 0.35 + 0.5 * smooth(0, 0.7, u) + (noise2(px * 1.3, py * 0.3, 5) - 0.5) * 0.3);
        lerpC(
            _c,
            _c,
            tone.light,
            smooth(0.9, 1, u) * 0.6 + 0.35 * smooth(0.04, 0, Math.abs(((u * 4) % 1) - 0.5) - 0.46)
        );
        return scaleC(_c, 0.72 + 0.28 * smooth(-0.6, 0.8, nx * -0.6 + ny * 0.2 + 0.4));
    });
    b.geo(cone, place(x, baseY + h + r * 0.62, 0, 0, 0, 0, r * 1.32, r * 1.25, r * 1.32), (px, py, pz, nx, ny) => {
        lerpC(_c, roofColor, col('#58b79e'), smooth(0.2, 1, noise2(px * 1.7, py * 1.7, 8)) * 0.55);
        return scaleC(_c, 0.75 + 0.35 * smooth(-0.4, 0.9, ny + nx * -0.4));
    });
    b.sphere(x, baseY + h + r * 1.28 + r * 0.55, 0, r * 0.13, r * 0.13, r * 0.13, {
        seg: 6,
        rings: 4,
        color: col('#f2c866'),
        glow: 0.7,
    });
    if (windows)
        for (let k = 0; k < 3; k++) {
            const wy = baseY + h * (0.22 + k * 0.26);
            b.geo(
                sharedGeo('box', () => new THREE.BoxGeometry(1, 1, 1)),
                place(x, wy, r * 0.9, 0, 0, 0, r * 0.26, r * 0.5, 0.2),
                (px, py) => {
                    lerpC(_c, col('#ffcf7a'), col('#ff9d52'), smooth(wy - r * 0.25, wy + r * 0.25, py));
                    return _c;
                },
                { glow: 1 }
            );
        }
}

function copperColor(out: THREE.Color, seed: number, x: number, y: number): THREE.Color {
    lerpC(out, col('#a85a34'), col('#e39a5b'), noise2(x * 0.9, y * 0.9, seed));
    return lerpC(out, out, col('#4fae98'), smooth(0.55, 0.85, noise2(x * 0.5 + 9, y * 0.5, seed + 3)) * 0.6);
}
function wheel(b: Mesher, R: number, seed: number): void {
    const ring = (r: number, w: number, z: number): void => {
        const pts: Vec3[] = [];
        for (let i = 0; i <= 30; i++) {
            const a = (i / 30) * TAU;
            pts.push([Math.cos(a) * r, Math.sin(a) * r, z]);
        }
        b.tube(pts, w, { sides: 6, color: (t, a, dx, dy, dz, p) => copperColor(_c, seed, p[0], p[1]) });
    };
    ring(R, 0.24, 0.45);
    ring(R * 0.8, 0.17, 0.45);
    ring(R, 0.24, -0.45);
    ring(R * 0.8, 0.17, -0.45);
    const box = sharedGeo('box', () => new THREE.BoxGeometry(1, 1, 1));
    for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        const cs = Math.cos(a);
        const sn = Math.sin(a);
        for (const z of [0.3, -0.3])
            b.tube(
                [
                    [cs * R * 0.1, sn * R * 0.1, z],
                    [cs * R * 0.8, sn * R * 0.8, z],
                ],
                0.12,
                { sides: 5, color: (t, an, dx, dy, dz, p) => copperColor(_c, seed + 1, p[0], p[1]) }
            );
        b.geo(box, place(cs * (R + 0.2), sn * (R + 0.2), 0, 0, 0, a, 0.9, 1.5, 1.05), (px, py) =>
            copperColor(_c, seed + 2, px, py)
        );
    }
    b.sphere(0, 0, 0, 0.7, 0.7, 0.7, { seg: 8, rings: 5, color: col('#d9a45a'), glow: 0.1 });
}

function reedClump(S: TreeStuff, x: number, y: number, z: number, height: number, count: number): void {
    const { rng, leaf } = S;
    for (let i = 0; i < count; i++) {
        const a = (rng() - 0.5) * 0.7;
        lerpC(_c, S.leafCols[0], S.leafCols[2], rng());
        const h = height * (0.55 + rng() * 0.6);
        leafCard(
            leaf,
            [x + (rng() - 0.5) * 0.9, y, z + rng() * 0.5],
            [Math.sin(a), Math.cos(a), 0],
            [0, 0.25, 1],
            h,
            h * 0.13,
            1,
            _c,
            { segs: 2, bend: 0.14 + rng() * 0.2, sway: 0.7, phase: rng(), dark: 0.6 }
        );
    }
}

function cloud(
    b: Mesher,
    x: number,
    y: number,
    w: number,
    h: number,
    color: THREE.Color,
    alpha: number,
    rng: Rng
): void {
    for (let k = 0; k < 4; k++) {
        const cx = x + (rng() - 0.5) * w * 0.55;
        const cy = y + (rng() - 0.5) * h * 0.4;
        const rx = w * (0.22 + rng() * 0.2);
        const ry = h * (0.3 + rng() * 0.25);
        b.grid(18, 4, (i, j, u, v, g) => {
            const a = u * TAU;
            g.x = cx + Math.cos(a) * v * rx;
            g.y = cy + Math.sin(a) * v * ry;
            g.z = 0;
            g.c = color;
            g.a = alpha * (1 - v) ** 1.4;
        });
    }
}

function buildMarees(K: Kit) {
    const { mats } = K;
    const rng = makeRandom(555);
    const sky = K.layer('sky', 0.08, 0, 100);
    K.gradientQuad(
        sky,
        [
            [0, col('#0d3f4a')],
            [0.22, col('#2b8e94')],
            [0.4, col('#8fd8c6')],
            [0.495, col('#ffe0aa')],
            [0.58, col('#ffc58c')],
            [0.72, col('#68bcc8')],
            [0.9, col('#2b80a2')],
            [1, col('#14507c')],
        ],
        -40
    );
    K.radial(
        sky,
        -39,
        9,
        [
            [0, col('#ffeab8'), 0.7],
            [0.1, col('#ffd896'), 0.5],
            [0.35, col('#ffb870'), 0.2],
            [1, col('#ff9858'), 0],
        ],
        { sx: -0.2, sy: 0.04 }
    );
    {
        const b = new Mesher({ lit: false, alpha: true });
        for (let k = 0; k < 5; k++)
            cloud(
                b,
                ((k + 0.5) * 100) / 5 - 50 + (rng() - 0.5) * 6,
                3.5 + rng() * 6,
                11 + rng() * 8,
                1.6 + rng(),
                col(k % 2 ? '#ffd6c0' : '#fff0dc'),
                0.42,
                rng
            );
        K.periodic(sky, b, mats.glow, -38.5);
    }
    {
        const b = new Mesher({ lit: false, alpha: true });
        for (const [ang, w, len] of [
            [-24, 2.4, 34],
            [-38, 3.2, 40],
            [-52, 2.0, 32],
        ]) {
            const a = (ang * Math.PI) / 180;
            shaft(b, 0, 0, Math.cos(a) * len, Math.sin(a) * len, 1, w * 2.4, col('#ffe0a8'), 0.14, 0);
        }
        K.fixed(sky, b, mats.rays, -38.4, { sx: -0.2, sy: 0.04, order: 1 });
    }

    const far = K.layer('far', 0.2, 0.1, 110);
    {
        const b = new Mesher({ lit: false });
        const warm = col('#ffcfa6');
        const tone = {
            light: K.tint(col('#f6cfa6'), 0.4, warm),
            mid: K.tint(col('#e0a074'), 0.42, warm),
            dark: K.tint(col('#c27a62'), 0.45, warm),
            shade: K.tint(col('#8a5a60'), 0.4, warm),
        };
        hillBand(b, 110, {
            seed: 12,
            base: -12,
            y: 0.4,
            amp: 1.3,
            freq: 2.2,
            bottom: K.tint(col('#5fa2a0'), 0.4),
            top: K.tint(col('#9fd0bc'), 0.5),
            rim: col('#e6f2c4'),
            z: -6,
        });
        arcade(b, -50, -3, 6, 5.4, 1.6, 9, 1.2, tone);
        arcade(b, 8, -3, 5, 5.4, 1.6, 9, 1.2, tone);
        for (const x of [-4, 52]) tower(b, x, -3, 12, 1.5, tone, K.tint(col('#7fb8a4'), 0.4), false);
        for (let k = 0; k < 3; k++) {
            const x = ((k + 0.5) * 110) / 3 - 55 + rng() * 6;
            b.grid(1, 1, (i, j, u, v, g) => {
                g.x = x + (u - 0.5) * 2.4 * (1 - v);
                g.y = 0.9 + v * 3.2;
                g.z = -3;
                g.c = col('#fff1dc').lerp(K.mist, 0.3);
            });
        }
        K.periodic(far, b, mats.flat, -34);
    }
    {
        const haze = K.layer('haze-far', 0.2, 0.2, 0);
        K.gradientQuad(
            haze,
            [
                [0.3, col('#ffd7b0'), 0.0],
                [0.5, col('#ffe0b0'), 0.36],
                [0.62, col('#ffd0a0'), 0.0],
            ],
            -31,
            mats.haze,
            true
        );
    }

    const mid = K.layer('mid', 0.45, 0.3, 84);
    {
        const S = treeStuff(K, 0.3, 612);
        S.leafCols = [K.tint(col('#2f6f5f'), 0.25), K.tint(col('#5fa585'), 0.25), K.tint(col('#c1ca82'), 0.22)];
        const tone = {
            light: K.tint(col('#f4c892'), 0.28),
            mid: K.tint(col('#d98a56'), 0.3),
            dark: K.tint(col('#a9573a'), 0.32),
            shade: K.tint(col('#6a3836'), 0.3),
        };
        arcade(S.solid, -40, -3, 5, 6.2, 1.7, 13, 2.4, tone);
        arcade(S.solid, 8, -3, 3, 6.2, 1.7, 13, 2.4, tone);
        tower(S.solid, -44, -3, 18, 2.1, tone, K.tint(col('#4fa58f'), 0.2));
        tower(S.solid, 38, -3, 15, 1.8, tone, K.tint(col('#e08a52'), 0.2));
        for (let k = 0; k < 8; k++)
            reedClump(S, ((k + 0.5) * 84) / 8 - 42 + (rng() - 0.5) * 5, -2, 0, 3 + rng() * 1.6, 12);
        K.periodic(mid, S.solid, mats.solid, -22);
        K.periodic(mid, S.leaf, mats.leaf, -22);
        const wheels = new Mesher();
        wheel(wheels, 4.6, 11);
        spinner(K, mid, wheels, mats.solid, [[0, 4.4, 1]], -20, 0.22);
    }

    const sea = K.layer('sea', 0.55, 0.4, 66);
    {
        const b = new Mesher({ lit: false });
        const P = 66;
        const top = 2.3;
        b.grid(44, 6, (i, j, u, v, g) => {
            const x = (u - 0.5) * P;
            g.x = x;
            g.y = mix(-14, top + (v === 1 ? 0 : 0), v) + (j === 6 ? Math.sin(x * 0.9) * 0.05 : 0);
            g.z = 0;
            ramp(
                _c,
                [
                    [0, col('#0b3946')],
                    [0.5, col('#17707d')],
                    [0.85, col('#2fb1ad')],
                    [1, col('#8fe6d2')],
                ],
                v
            );
            g.c = _c;
            g.sway = j === 6 ? 1 : 0;
            g.phase = ((x / P + 0.5) * 3) % 1;
        });
        K.periodic(sea, b, mats.sea, -12);
        const s = new Mesher({ lit: false, alpha: true });
        const tile = 7;
        s.grid(1, 1, (i, j, u, v, g) => {
            g.x = (u - 0.5) * P;
            g.y = mix(-3.5, top - 0.15, v);
            g.z = 0;
            g.tu = (u * P) / tile;
            g.tv = ((v * 5.8) / tile) * 1.5;
            g.c = col('#8fdcd4');
            g.a = 1;
        });
        K.periodic(sea, s, mats.water, -11.8, 3);
        K.ticks.push((t, calm) => {
            mats.shimmer.offset.set(calm ? 0 : t * 0.012, calm ? 0 : Math.sin(t * 0.3) * 0.02);
        });
    }
    {
        const haze = K.layer('mist-sea', 0.6, 0.35, 0);
        K.gradientQuad(
            haze,
            [
                [0.22, col('#fff0d6'), 0.0],
                [0.4, col('#ffe9c8'), 0.22],
                [0.52, col('#fff4dc'), 0.3],
                [0.64, col('#ffe9c8'), 0.0],
            ],
            -10.5,
            mats.haze,
            true
        );
    }

    const near = K.layer('near', 0.75, 0.5, 96);
    {
        const S = treeStuff(K, 0.06, 818);
        S.leafCols = [col('#1d5b52'), col('#3b8a6e'), col('#bfcf7e')];
        const wood = (px: number, py: number): THREE.Color =>
            lerpC(_c, col('#3d2a1f'), col('#7a5436'), noise2(px * 2.1, py * 0.4, 2) * 0.8);
        const xs = [-34, -12, 14, 38];
        for (const x of xs) {
            const h = 12 + rng() * 5;
            S.solid.tube(
                sample(
                    [
                        [x, -8, 0],
                        [x + 0.2, -8 + h / 2, 0],
                        [x, -8 + h, 0],
                    ],
                    6
                ),
                (t) => 0.62 * (1 - 0.18 * t),
                { sides: 10, color: (t, a, dx, dy, dz, p) => wood(p[0], p[1]), bump: (a) => 1 + 0.04 * Math.sin(a * 7) }
            );
            for (const u of [0.35, 0.7])
                S.solid.geo(
                    sharedGeo('cyl14', () => new THREE.CylinderGeometry(0.82, 1, 1, 14, 1, false)),
                    place(x, -8 + h * u, 0, 0, 0, 0, 0.78, 0.34, 0.78),
                    (px, py) => copperColor(_c, 6, px, py)
                );
            S.solid.sphere(x, -8 + h + 0.15, 0, 0.8, 0.32, 0.8, { seg: 10, rings: 4, color: col('#5a3d28') });
        }
        for (let k = 0; k < xs.length; k++) {
            const x1 = xs[k];
            const x2 = k + 1 < xs.length ? xs[k + 1] : xs[0] + 96;
            const y1 = 3.6 + (k % 2) * 1.4;
            const mx = (x1 + x2) / 2;
            const pts: Vec3[] = [];
            for (let i = 0; i <= 12; i++) {
                const t = i / 12;
                pts.push([mix(x1, x2, t), y1 - Math.sin(t * Math.PI) * 1.4, 0.3]);
            }
            S.solid.tube(pts, 0.05, { sides: 4, sway: (t) => Math.sin(t * Math.PI), color: col('#8a6a46') });
            lamp(S.solid, mx, y1 - 1.4, 0.8, col('#ffc875'));
            drape(S.solid, mix(x1, x2, 0.25), y1 - 0.5, 1.4, 2.4, col('#c85a3a'), col('#f3d9b0'), k);
        }
        for (let k = 0; k < 12; k++)
            reedClump(S, ((k + 0.5) * 96) / 12 - 48 + (rng() - 0.5) * 6, -1.5 - rng(), 0, 2.4 + rng() * 2, 14);
        for (let k = 0; k < 2; k++) {
            const x = -3 + k * 50;
            for (let r = 0; r < 3; r++) {
                const px = x + (r - 1) * 3.6;
                S.solid.tube(
                    sample(
                        [
                            [px, 17, 0],
                            [px + 0.4, 14, 0],
                            [px - 0.3, 11, 0],
                            [px + 0.2, 8, 0],
                        ],
                        8
                    ),
                    0.07,
                    { sides: 4, sway: (t) => t, color: col('#5d3e2a') }
                );
            }
        }
        K.periodic(near, S.solid, mats.solid, -8);
        K.periodic(near, S.leaf, mats.leaf, -8);
        const wheels = new Mesher();
        wheel(wheels, 6.2, 31);
        spinner(K, near, wheels, mats.solid, [[4, 6.5, -1]], -9, 0.17);
    }
    motes(K, 60, { color: '#ffe2b0', size: 0.12, drift: 0.7, rise: 0.3, z: -4, seed: 9, parallax: 0.85 });

    const fg = K.layer('foreground', 1.3, 0, 56);
    const fgBottom = K.anchor(fg, 'bottom');
    const fgTop = K.anchor(fg, 'top');
    {
        const S = treeStuff(K, -0.2, 313);
        S.leafCols = [col('#04171a'), col('#0b2e2b'), col('#1a5546')];
        const B = { ...S, solid: new Mesher(), leaf: new Mesher() };
        const T = { ...S, solid: new Mesher(), leaf: new Mesher() };
        for (let k = 0; k < 9; k++)
            reedClump(B, ((k + 0.5) * 56) / 9 - 28 + (rng() - 0.5) * 4, -0.3, 0, 2.2 + rng() * 1.4, 10);
        for (let k = 0; k < 3; k++)
            rock(
                B.solid,
                k * 19 - 24 + rng() * 5,
                -0.2,
                0.3,
                1.2 + rng(),
                0.6 + rng() * 0.3,
                0.8,
                { stone: [col('#1a1c20'), col('#232a2d')], moss: col('#15473a') },
                rng,
                0.5
            );
        for (let k = 0; k < 5; k++) {
            const x = ((k + 0.5) * 56) / 5 - 28 + (rng() - 0.5) * 4;
            for (let l = 0; l < 3; l++) {
                const a = (l - 1) * 0.6 + (rng() - 0.5) * 0.5;
                lerpC(_c, col('#0c3330'), col('#1f6a58'), rng());
                leafCard(
                    T.leaf,
                    [x, 0.4, 0],
                    [Math.sin(a), -Math.cos(a), 0.1],
                    [0, 0.2, 1],
                    1.7 + rng() * 1.1,
                    0.62,
                    1,
                    _c,
                    { segs: 2, bend: -0.2, sway: 0.5, phase: rng(), dark: 0.6, glow: 0.1 }
                );
            }
        }
        K.periodic(fg, B.solid, mats.solid, 6.8, 0, fgBottom);
        K.periodic(fg, B.leaf, mats.leaf, 6.8, 0, fgBottom);
        K.periodic(fg, T.leaf, mats.leaf, 6.8, 0, fgTop);
    }
}

function crystalEdges(
    b: Mesher,
    x: number,
    y: number,
    z: number,
    h: number,
    r: number,
    tilt: number,
    color: THREE.Color
): void {
    const ca = Math.cos(tilt);
    const sa = Math.sin(tilt);
    const at = (lx: number, ly: number, lz: number): Vec3 => [x + lx * ca - ly * sa, y + lx * sa + ly * ca, z + lz];
    for (let j = 0; j < 6; j++) {
        const a = (j / 6) * TAU;
        b.tube(
            [
                at(Math.cos(a) * r, 0, Math.sin(a) * r * 0.7),
                at(Math.cos(a) * r * 0.9, h * 0.72, Math.sin(a) * r * 0.63),
                at(0, h, 0),
            ],
            [r * 0.032 + 0.016, r * 0.03 + 0.012, 0.01],
            { sides: 4, color, glow: 1 }
        );
    }
}
function spire(
    b: Mesher,
    x: number,
    y: number,
    z: number,
    h: number,
    r: number,
    tilt: number,
    c0: THREE.Color,
    c1: THREE.Color,
    edge: THREE.Color,
    solidMesh: Mesher = b
): void {
    crystal(b, x, y, z, h, r, tilt, c0, c1, 0.42);
    crystalEdges(solidMesh, x, y, z, h, r * 1.01, tilt, edge);
}
function island(
    F: Mesher,
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rng: Rng,
    st: { rockLow: THREE.Color; rockHigh: THREE.Color; top: THREE.Color }
): void {
    const I = new Mesher();
    const seed = (rng() * 99) | 0;
    I.grid(14, 8, (i, j, u, v, g) => {
        const a = u * TAU;
        const phi = v * Math.PI;
        const sp = Math.sin(phi);
        let r =
            rx *
            Math.pow(sp, 0.7) *
            (phi > Math.PI / 2 ? 1 - 0.78 * Math.pow((phi - Math.PI / 2) / (Math.PI / 2), 1.3) : 1);
        r *= 1 + 0.16 * (noise2(Math.cos(a) * 1.7 + seed, Math.sin(a) * 1.7 + v * 2, seed) - 0.5);
        const yy =
            phi < Math.PI / 2
                ? ry * 0.22 * Math.cos(phi)
                : ry * Math.cos(phi) * (1 + 0.7 * noise2(i * 0.7, seed, seed));
        g.x = x + Math.cos(a) * r;
        g.y = y + yy;
        g.z = z + Math.sin(a) * r * 0.62;
        g.tu = u;
        g.tv = v;
        const topK = smooth(0.25, 0.0, v);
        lerpC(_c, st.rockLow, st.rockHigh, smooth(0, 0.6, v) ** 0.7 * 0.8 + (noise2(a * 2, v * 4, seed) - 0.5) * 0.4);
        lerpC(_c, st.rockHigh, st.top, 0);
        lerpC(_c, _c, st.top, topK);
        scaleC(_c, 0.6 + 0.5 * (1 - v));
        g.c = _c;
    });
    I.smoothNormals();
    F.append(I);
}

function stars(K: Kit, layer: Layer, count: number, rng: Rng, P: number): void {
    const b = new Mesher({ lit: false });
    for (let k = 0; k < count; k++) {
        const x = (rng() - 0.5) * P;
        const y = -7 + rng() * 24;
        const big = rng() < 0.08;
        const s = big ? 0.16 + rng() * 0.12 : 0.04 + rng() * 0.07;
        const flare = big ? 2.4 : 1.2;
        _c.set(rng() < 0.3 ? '#ffe7c4' : rng() < 0.5 ? '#bfd8ff' : '#ffffff');
        const bright = 0.45 + rng() * 0.55;
        const centre = b.vert(x, y, 0, 0, 0, 1, scaleC(_c.clone(), bright), 0, 0, rng(), 0, rng());
        const a = b.vert(x - s * flare, y, 0, 0, 0, 1, _leafC.setRGB(0, 0, 0), 0, 0, 0, 0, 0);
        const c = b.vert(x, y + s, 0, 0, 0, 1, _leafC, 0, 0, 0, 0, 0);
        const d = b.vert(x + s * flare, y, 0, 0, 0, 1, _leafC, 0, 0, 0, 0, 0);
        const e = b.vert(x, y - s, 0, 0, 0, 1, _leafC, 0, 0, 0, 0, 0);
        b.tri(centre, a, c);
        b.tri(centre, c, d);
        b.tri(centre, d, e);
        b.tri(centre, e, a);
    }
    K.periodic(layer, b, K.mats.stars, -39.5);
}
function aurora(
    b: Mesher,
    x0: number,
    len: number,
    y0: number,
    h: number,
    seed: number,
    c0: THREE.Color,
    c1: THREE.Color
): void {
    b.grid(64, 8, (i, j, u, v, g) => {
        const x = x0 + u * len;
        const wave = Math.sin(u * 7 + seed) * 1.3 + Math.sin(u * 15 + seed * 2) * 0.45;
        g.x = x;
        g.y = y0 + v * h + wave;
        g.z = 0;
        g.sway = v;
        g.phase = (u * 2 + seed * 0.1) % 1;
        lerpC(_c, c0, c1, smooth(0.1, 1, v));
        g.c = _c;
        g.a =
            (0.6 + 0.4 * noise2(u * 9, seed, seed)) *
            Math.sin(Math.PI * u) ** 0.6 *
            smooth(0, 0.18, v) *
            (1 - smooth(0.5, 1, v)) *
            0.65;
    });
}
function peaks(b: Mesher, P: number, o: HillOptions): void {
    b.grid(Math.round(P), 3, (i, j, u, v, g) => {
        const x = (u - 0.5) * P;
        const n = periodicNoise(x + P / 2, P, o.seed, o.freq);
        const top =
            o.y +
            o.amp *
                Math.pow(Math.abs(n - 0.5) * 2, 0.8) *
                2.2 *
                (0.5 + periodicNoise(x + P / 2, P, o.seed + 4, o.freq * 2.3));
        g.x = x;
        g.y = mix(o.base, top, v);
        g.z = o.z;
        lerpC(_c, o.bottom, o.top, smooth(0, 1, v));
        if (v > 0.97) lerpC(_c, _c, o.rim, 0.6);
        g.c = _c;
    });
}

function buildOrage(K: Kit) {
    const { mats } = K;
    const rng = makeRandom(8080);
    const sky = K.layer('sky', 0.08, 0, 90);
    K.gradientQuad(
        sky,
        [
            [0, col('#0a1030')],
            [0.22, col('#1a2564')],
            [0.42, col('#403b8c')],
            [0.52, col('#7a559e')],
            [0.62, col('#3b3a88')],
            [0.8, col('#1b2468')],
            [1, col('#080c2a')],
        ],
        -40
    );
    K.radial(
        sky,
        -39,
        8,
        [
            [0, col('#e4efff'), 0.95],
            [0.22, col('#d6e6ff'), 0.95],
            [0.27, col('#b4cffb'), 0.5],
            [0.5, col('#7f9cf5'), 0.16],
            [1, col('#5b6df0'), 0],
        ],
        { sx: 0.24, sy: 0.27 }
    );
    stars(K, sky, 250, rng, 90);
    {
        const b = new Mesher({ lit: false, alpha: true });
        for (let k = 0; k < 3; k++)
            aurora(
                b,
                -45 + k * 30,
                34,
                4 + (k % 2) * 3,
                8 + k,
                k * 3.1,
                col(k === 1 ? '#7aa8ff' : '#6dffc0'),
                col(k === 2 ? '#ff7ad6' : '#a46bff')
            );
        K.periodic(sky, b, mats.ribbon, -39.2, 1);
    }

    const far = K.layer('far', 0.2, 0.1, 110);
    {
        const b = new Mesher({ lit: false });
        peaks(b, 110, {
            seed: 21,
            base: -12,
            y: -0.5,
            amp: 3.4,
            freq: 2.2,
            bottom: K.tint(col('#242c6c'), 0.25),
            top: K.tint(col('#4a54a2'), 0.35),
            rim: col('#9fb8ff'),
            z: -6,
        });
        peaks(b, 110, {
            seed: 34,
            base: -12,
            y: -2,
            amp: 2.6,
            freq: 2.9,
            bottom: K.tint(col('#1b2258'), 0.2),
            top: K.tint(col('#37428e'), 0.3),
            rim: col('#7f9cf0'),
            z: -3,
        });
        for (let k = 0; k < 9; k++) {
            const x = ((k + 0.5) * 110) / 9 - 55 + (rng() - 0.5) * 5;
            const h = 5 + rng() * 9;
            spire(
                b,
                x,
                -3,
                -1,
                h,
                0.5 + rng() * 0.7,
                (rng() - 0.5) * 0.3,
                K.tint(col('#2a3a8a'), 0.3),
                K.tint(col('#7fd9ff'), 0.25),
                K.tint(col('#a8f0ff'), 0.2)
            );
        }
        for (let k = 0; k < 4; k++) {
            const F = new Mesher({ lit: false });
            island(
                F,
                ((k + 0.5) * 110) / 4 - 55 + (rng() - 0.5) * 8,
                5 + rng() * 5,
                0,
                2.2 + rng() * 1.6,
                1.6 + rng(),
                rng,
                {
                    rockLow: K.tint(col('#252e66'), 0.3),
                    rockHigh: K.tint(col('#3f4c92'), 0.3),
                    top: K.tint(col('#8fb8d8'), 0.3),
                }
            );
            b.append(F);
        }
        K.periodic(far, b, mats.flat, -34);
    }
    {
        const haze = K.layer('haze-far', 0.2, 0.2, 0);
        K.gradientQuad(
            haze,
            [
                [0.25, col('#7e6cc8'), 0.0],
                [0.48, col('#a384d8'), 0.3],
                [0.62, col('#6a62c4'), 0.0],
            ],
            -30,
            mats.haze,
            true
        );
    }

    const mid = K.layer('mid', 0.45, 0.3, 84);
    {
        const S = { solid: new Mesher(), glassM: new Mesher(), floating: new Mesher() };
        const icy = [
            [col('#0c1a52'), col('#4ab0f0')],
            [col('#1c1058'), col('#a07af0')],
            [col('#0a3560'), col('#52d8d0')],
        ];
        for (const cx of [-28, 24])
            for (let k = 0; k < 3; k++) {
                const [c0, c1] = icy[(rng() * icy.length) | 0];
                const h = (k === 1 ? 15 : 7) + rng() * 4;
                spire(
                    S.glassM,
                    cx + (k - 1) * 2.4 + (rng() - 0.5),
                    -5,
                    -0.4 + rng() * 0.8,
                    h,
                    0.7 + rng() * 0.5,
                    (k - 1.5) * 0.08 + (rng() - 0.5) * 0.12,
                    K.tint(c0, 0.18),
                    K.tint(c1, 0.15),
                    K.tint(col('#9fe8ff'), 0.12)
                );
            }
        for (const [x, y, rx] of [
            [-14, 8.5, 3.6],
            [17, 11, 3],
            [41, 7, 2.6],
        ]) {
            S.floating.phaseAdd = rng();
            S.floating.swayAdd = 1;
            island(S.floating, x, y, 0, rx, 2.4, rng, {
                rockLow: col('#2a3478'),
                rockHigh: col('#4a5aa8'),
                top: col('#c5e4e0'),
            });
            for (let c = 0; c < 3; c++)
                spire(
                    S.floating,
                    x + (c - 1) * 0.7,
                    y + 0.5,
                    (c - 1) * 0.3,
                    1.4 + rng() * 1.6,
                    0.25 + rng() * 0.15,
                    (c - 1) * 0.3,
                    col('#2c4aa8'),
                    col('#8ff0ff'),
                    col('#c5faff')
                );
            spire(S.floating, x + 0.6, y - 1.5, 0.2, 2.2, 0.3, Math.PI, col('#3a2c92'), col('#b78bff'), col('#d9c5ff'));
            S.floating.swayAdd = 0;
            S.floating.phaseAdd = 0;
        }
        K.periodic(mid, S.glassM, mats.glass, -22);
        K.periodic(mid, S.floating, mats.floating, -22);
    }
    {
        const haze = K.layer('mist-low', 0.5, 0.35, 0);
        K.gradientQuad(
            haze,
            [
                [0, col('#10143c'), 0.7],
                [0.2, col('#3a4a96'), 0.35],
                [0.4, col('#8ea0e0'), 0.12],
                [0.55, col('#a8b8f0'), 0.0],
            ],
            -14,
            mats.haze,
            true
        );
    }

    const near = K.layer('near', 0.75, 0.5, 96);
    {
        const S = { glassM: new Mesher(), floating: new Mesher() };
        const icy = [
            [col('#0a1850'), col('#44a8ee')],
            [col('#1a1056'), col('#9a72f0')],
        ];
        for (const [cx, n] of [
            [-26, 3],
            [31, 1],
        ])
            for (let k = 0; k < n; k++) {
                const [c0, c1] = icy[(k + (cx > 0 ? 1 : 0)) % 2];
                spire(
                    S.glassM,
                    cx + (k - (n - 1) / 2) * 3.6 + (rng() - 0.5),
                    -8,
                    -0.5,
                    (k === 1 || n === 1 ? 27 : 15) + rng() * 4,
                    1.1 + rng() * 0.5,
                    (k - 1) * 0.06,
                    c0,
                    c1,
                    col('#aef4ff')
                );
            }
        for (const [x, y, rx] of [
            [0, 13, 4.4],
            [50, 15, 3.6],
        ]) {
            S.floating.phaseAdd = rng();
            S.floating.swayAdd = 1;
            island(S.floating, x, y, 0, rx, 3, rng, {
                rockLow: col('#1c2358'),
                rockHigh: col('#3c4a98'),
                top: col('#cfeee8'),
            });
            for (let c = 0; c < 4; c++)
                spire(
                    S.floating,
                    x + (c - 1.5) * 0.9,
                    y + 0.6,
                    (c - 1.5) * 0.3,
                    2 + rng() * 2.4,
                    0.35 + rng() * 0.2,
                    (c - 1.5) * 0.18,
                    col('#2744a0'),
                    col('#7ff3ff'),
                    col('#d0fbff')
                );
            spire(S.floating, x, y - 2.2, 0.2, 3.4, 0.4, Math.PI, col('#35238a'), col('#c29aff'), col('#e5d4ff'));
            S.floating.swayAdd = 0;
            S.floating.phaseAdd = 0;
        }
        K.periodic(near, S.glassM, mats.glass, -8);
        K.periodic(near, S.floating, mats.floating, -8);
    }
    motes(K, 70, { color: '#9fe6ff', size: 0.12, drift: 0.4, rise: 0.5, z: -4, seed: 3, parallax: 0.85 });

    const fg = K.layer('foreground', 1.3, 0, 56);
    const fgBottom = K.anchor(fg, 'bottom');
    const fgTop = K.anchor(fg, 'top');
    {
        const B = new Mesher();
        const T = new Mesher();
        const dark = col('#04061c');
        const glint = col('#1c2f78');
        for (let k = 0; k < 9; k++) {
            const x = ((k + 0.5) * 56) / 9 - 28 + (rng() - 0.5) * 3;
            for (let c = 0; c < 3; c++)
                crystal(
                    B,
                    x + (c - 1) * 0.5,
                    -0.4,
                    0.2 * c,
                    1.1 + rng() * 1.5,
                    0.28 + rng() * 0.2,
                    (c - 1) * 0.28 + (rng() - 0.5) * 0.2,
                    dark,
                    glint,
                    0.5
                );
        }
        for (let k = 0; k < 6; k++) {
            const x = ((k + 0.5) * 56) / 6 - 28 + (rng() - 0.5) * 4;
            for (let c = 0; c < 3; c++)
                crystal(
                    T,
                    x + (c - 1) * 0.6,
                    0.4,
                    0.2 * c,
                    1.0 + rng() * 1.6,
                    0.26 + rng() * 0.2,
                    Math.PI + (c - 1) * 0.26,
                    dark,
                    glint,
                    0.5
                );
        }
        K.periodic(fg, B, mats.glass, 6.8, 0, fgBottom);
        K.periodic(fg, T, mats.glass, 6.8, 0, fgTop);
    }
}

function halo(b: Mesher, x: number, y: number, r: number, color: THREE.Color, alpha: number): void {
    b.grid(20, 5, (i, j, u, v, g) => {
        const a = u * TAU;
        g.x = x + Math.cos(a) * v * r;
        g.y = y + Math.sin(a) * v * r;
        g.z = 0;
        g.c = color;
        g.a = alpha * (1 - v) ** 2;
    });
}
function column(b: Mesher, x: number, y0: number, y1: number, R: number, tone: GoldTone, seed: number, z = 0): void {
    const cyl = sharedGeo('cyl24', () => new THREE.CylinderGeometry(1, 1, 1, 24, 1));
    const h = y1 - y0;
    const stone = (px: number, py: number, pz: number, nx: number, ny: number): THREE.Color => {
        lerpC(
            _c,
            tone.dark,
            tone.mid,
            0.4 + 0.5 * smooth(-0.8, 0.9, nx * -0.8 + 0.2) + (noise2(px * 2, py * 0.3, seed) - 0.5) * 0.3
        );
        lerpC(_c, _c, tone.light, smooth(y1 - 2.2, y1, py) * 0.4);
        return _c;
    };
    b.tube(
        sample(
            [
                [x, y0 + 0.8, z],
                [x, y0 + h * 0.5, z],
                [x, y1 - 1.1, z],
            ],
            6
        ),
        (t) => R * (1 - 0.1 * t),
        {
            sides: 24,
            bump: (a) => 1 + 0.06 * Math.cos(a * 12),
            color: (t, a, dx, dy, dz, p) => stone(p[0], p[1], p[2], dx, dy),
        }
    );
    b.geo(cyl, place(x, y0 + 0.2, z, 0, 0, 0, R * 1.42, 0.4, R * 1.42), stone);
    b.geo(cyl, place(x, y0 + 0.65, z, 0, 0, 0, R * 1.18, 0.5, R * 1.18), stone);
    b.geo(
        sharedGeo('cyl24f', () => new THREE.CylinderGeometry(1.5, 0.92, 1, 24, 1)),
        place(x, y1 - 0.55, z, 0, 0, 0, R, 1.1, R),
        stone
    );
    b.geo(
        sharedGeo('box', () => new THREE.BoxGeometry(1, 1, 1)),
        place(x, y1 + 0.12, z, 0, 0, 0, R * 3.3, 0.36, R * 3.3),
        stone
    );
    b.geo(cyl, place(x, y1 - 1.3, z, 0, 0, 0, R * 1.04, 0.14, R * 1.04), tone.gold, { glow: 0.2 });
}
function archRib(
    b: Mesher,
    xa: number,
    xb: number,
    ySpring: number,
    rib: number,
    tone: GoldTone,
    z = 0,
    rise = 0.9
): void {
    const cx = (xa + xb) / 2;
    const rad = (xb - xa) / 2;
    const pts: Vec3[] = [];
    for (let i = 0; i <= 16; i++) {
        const a = Math.PI - (i / 16) * Math.PI;
        pts.push([cx + Math.cos(a) * rad, ySpring + Math.sin(a) * rad * rise, z]);
    }
    b.tube(pts, rib, {
        sides: 8,
        color: (t, a, dx, dy) => {
            lerpC(_c, tone.dark, tone.mid, 0.4 + 0.4 * smooth(-0.6, 0.8, dy) + 0.2 * Math.sin(t * 9));
            return lerpC(_c, _c, tone.gold, smooth(0.6, 0.9, Math.abs(dy)) * 0.35);
        },
    });
}
function lamp(b: Mesher, x: number, y: number, len: number, glowColor: THREE.Color): void {
    b.tube(
        [
            [x, y, 0],
            [x, y - len, 0],
        ],
        0.035,
        { sides: 4, color: col('#d9ab55') }
    );
    const cyl = sharedGeo('cyl8', () => new THREE.CylinderGeometry(0.9, 0.72, 1, 8, 1));
    const cone = sharedGeo('cone8', () => new THREE.ConeGeometry(1, 1, 8, 1));
    b.geo(cyl, place(x, y - len - 0.6, 0, 0, 0, 0, 0.45, 1.1, 0.45), glowColor, { glow: 1.2 });
    b.geo(cone, place(x, y - len + 0.12, 0, 0, 0, 0, 0.62, 0.5, 0.62), col('#7a5a2e'));
    b.sphere(x, y - len - 1.25, 0, 0.15, 0.2, 0.15, { seg: 6, rings: 4, color: col('#d9ab55'), glow: 0.3 });
}
function drape(
    b: Mesher,
    x: number,
    yTop: number,
    w: number,
    len: number,
    c0: THREE.Color,
    c1: THREE.Color,
    seed: number
): void {
    const D = new Mesher();
    D.grid(
        16,
        12,
        (i, j, u, v, g) => {
            const fold = Math.sin(u * Math.PI * 7 + seed) * 0.5 + 0.5;
            g.x = x + (u - 0.5) * w * (1 - 0.1 * v) + Math.sin(v * 2.4 + seed) * 0.12 * v;
            g.y = yTop - v * len - Math.abs(u - 0.5) * 0.9 * smooth(0.65, 1, v) * 0.6;
            g.z = 0.25 + fold * 0.42 * (0.3 + v);
            g.sway = v;
            g.phase = (seed * 0.13) % 1;
            lerpC(_c, c0, c1, fold * 0.8 + v * 0.2);
            scaleC(_c, 0.65 + 0.5 * fold);
            if (v < 0.07) lerpC(_c, _c, col('#e6b85a'), 0.8);
            g.c = _c;
            g.glow = v < 0.07 ? 0.2 : 0;
            g.tu = u * 2;
            g.tv = v * 3;
        },
        true
    );
    D.smoothNormals();
    b.append(D);
}

function buildGalerie(K: Kit) {
    const { mats } = K;
    const rng = makeRandom(1717);
    const stone = {
        light: col('#e9cf94'),
        mid: col('#a98a5c'),
        dark: col('#5f4a34'),
        gold: col('#f0c565'),
        shade: col('#2b2018'),
    };
    const sky = K.layer('sky', 0.08, 0, 60);
    K.gradientQuad(
        sky,
        [
            [0, col('#070e0d')],
            [0.25, col('#122420')],
            [0.5, col('#25382b')],
            [0.7, col('#322f24')],
            [1, col('#09130f')],
        ],
        -40
    );
    K.radial(
        sky,
        -39,
        15,
        [
            [0, col('#ffe3a0'), 0.55],
            [0.3, col('#ffc470'), 0.28],
            [1, col('#ff9a50'), 0],
        ],
        { sx: -0.12, sy: 0.18 },
        mats.glow,
        1.6,
        1
    );
    {
        const b = new Mesher({ lit: false });
        const xs = [-22.5, -7.5, 7.5, 22.5];
        const wood = col('#4d3320');
        b.grid(1, 4, (i, j, u, v, g) => {
            g.x = (u - 0.5) * 60;
            g.y = mix(-12, 3.4, v);
            g.z = 0.2;
            lerpC(_c, col('#1c120c'), col('#4a2e1b'), smooth(0.35, 1, v));
            g.c = _c;
        });
        for (let px = -28.5; px < 30; px += 3.75) {
            b.grid(1, 1, (i, j, u, v, g) => {
                g.x = px + (u - 0.5) * 2.7;
                g.y = mix(0.3, 3.0, v);
                g.z = 0.25;
                g.c = _c.set('#7d5430');
            });
            b.grid(1, 3, (i, j, u, v, g) => {
                g.x = px + (u - 0.5) * 2.3;
                g.y = mix(0.5, 2.8, v);
                g.z = 0.3;
                lerpC(_c, col('#2a170e'), col('#4d301c'), v);
                g.c = _c;
            });
        }
        b.grid(1, 1, (i, j, u, v, g) => {
            g.x = (u - 0.5) * 60;
            g.y = mix(3.3, 3.75, v);
            g.z = 0.35;
            g.c = _c.set('#e0b458');
        });
        for (const wx of xs) {
            const W = 2.2;
            const H0 = -2;
            const H1 = 8.6;
            const frame = new THREE.Shape();
            frame.moveTo(wx - W, H0);
            frame.lineTo(wx + W, H0);
            frame.lineTo(wx + W, H1);
            frame.absarc(wx, H1, W, 0, Math.PI, false);
            frame.lineTo(wx - W, H0);
            const glass = new THREE.ExtrudeGeometry(frame, { depth: 0.1, bevelEnabled: false, curveSegments: 12 });
            b.geo(glass, new THREE.Matrix4().makeTranslation(0, 0, 0), (x, y, z, nx, ny, nz) => {
                const glowV = smooth(-2, 11, y);
                lerpC(_c, col('#e0a050'), col('#fff0bc'), glowV);
                lerpC(_c, _c, col('#fffbe0'), smooth(2, 0, Math.abs(x - wx)) * 0.3);
                return nz > 0.5 ? _c : _c.set('#5a3d24');
            });
            glass.dispose();
            b.grid(1, 1, (i, j, u, v, g) => {
                g.x = wx + (u - 0.5) * 0.12;
                g.y = mix(-2, 10.8, v);
                g.z = 0.2;
                g.c = wood;
            });
            for (const my of [1.6, 5, 8])
                b.grid(1, 1, (i, j, u, v, g) => {
                    g.x = wx + (u - 0.5) * 4.4;
                    g.y = my + (v - 0.5) * 0.14;
                    g.z = 0.2;
                    g.c = wood;
                });
            b.grid(1, 1, (i, j, u, v, g) => {
                g.x = wx + (u - 0.5) * 5.8;
                g.y = mix(-2.2, -1.7, v);
                g.z = 0.12;
                g.c = _c.set('#7a5630');
            });
        }
        for (const px of [-30, -15, 0, 15, 30]) {
            b.grid(1, 4, (i, j, u, v, g) => {
                g.x = px + (u - 0.5) * 1.1;
                g.y = mix(3.7, 12.6, v);
                g.z = 0.1;
                lerpC(_c, col('#35291d'), col('#5a4630'), 0.5 + 0.4 * u);
                g.c = _c;
            });
            b.grid(1, 1, (i, j, u, v, g) => {
                g.x = px + (u - 0.5) * 1.6;
                g.y = mix(12.4, 13, v);
                g.z = 0.15;
                g.c = _c.set('#d8aa52');
            });
        }
        for (const [fx, fy, fw, fh] of [
            [-15, 7.6, 3.2, 2.7],
            [0, 6.6, 3.4, 4.2],
            [15, 7.6, 3.2, 2.7],
            [30, 6.6, 3.4, 4.2],
            [-30, 6.6, 3.4, 4.2],
        ]) {
            b.grid(1, 1, (i, j, u, v, g) => {
                g.x = fx + (u - 0.5) * (fw + 0.5);
                g.y = fy + (v - 0.5) * (fh + 0.5);
                g.z = 0.25;
                g.c = _c.set('#c99a46');
            });
            b.grid(1, 4, (i, j, u, v, g) => {
                g.x = fx + (u - 0.5) * fw;
                g.y = fy + (v - 0.5) * fh;
                g.z = 0.3;
                lerpC(_c, col('#1d2a2a'), col('#7a6a3c'), smooth(0.2, 1, v) * (0.5 + 0.5 * u));
                g.c = _c;
            });
        }
        K.periodic(sky, b, mats.flat, -38);
    }
    {
        const b = new Mesher({ lit: false, alpha: true });
        for (const wx of [-22.5, -7.5, 7.5, 22.5])
            for (const [dx, w] of [
                [-0.8, 1.3],
                [0.5, 1.7],
            ])
                shaft(b, wx + dx, 6, wx + dx + 9 + dx, -16, w * 1.0, w * 2.6, col('#ffe0a0'), 0.16, 0.0);
        K.periodic(sky, b, mats.rays, -37.5, 1);
    }

    const far = K.layer('far', 0.2, 0.1, 80);
    {
        const b = new Mesher({ lit: false });
        const tone = {
            light: K.tint(col('#b8955a'), 0.12),
            mid: K.tint(col('#6a4f30'), 0.12),
            dark: K.tint(col('#2e2218'), 0.1),
            gold: K.tint(col('#d9b565'), 0.1),
            shade: col('#1c1a16'),
        };
        for (let k = 0; k < 10; k++) {
            const x = (k + 0.5) * 8 - 40;
            column(b, x, -6, 11, 0.5, tone, k, 0);
            if (k < 9) archRib(b, x, x + 8, 11.2, 0.3, tone, 0, 0.8);
        }
        b.grid(1, 1, (i, j, u, v, g) => {
            g.x = (u - 0.5) * 80;
            g.y = mix(-12, -2.6, v);
            g.z = 2;
            lerpC(_c, K.tint(col('#2a2218'), 0.2), K.tint(col('#6a5438'), 0.35), v);
            g.c = _c;
        });
        K.periodic(far, b, mats.flat, -30);
    }
    {
        const haze = K.layer('haze-far', 0.2, 0.2, 0);
        K.gradientQuad(
            haze,
            [
                [0.3, col('#d3a766'), 0.0],
                [0.55, col('#e2b676'), 0.2],
                [0.8, col('#d3a766'), 0.0],
            ],
            -27,
            mats.haze,
            true
        );
    }

    const mid = K.layer('mid', 0.45, 0.3, 72);
    {
        const S = treeStuff(K, 0.22, 2323);
        S.leafCols = [K.tint(col('#233d26'), 0.2), K.tint(col('#4f7a3a'), 0.2), K.tint(col('#a7c25e'), 0.2)];
        const halos = new Mesher({ lit: false, alpha: true });
        const t = {
            light: K.tint(stone.light, 0.22),
            mid: K.tint(stone.mid, 0.25),
            dark: K.tint(stone.dark, 0.25),
            gold: stone.gold,
            shade: stone.shade,
        };
        for (const x of [-26, 10]) {
            column(S.solid, x, -6, 13, 1.0, t, 3);
            column(S.solid, x + 36, -6, 13, 1.0, t, 4);
            archRib(S.solid, x, x + 36, 13.4, 0.55, t, 0, 0.5);
        }
        for (const [x, y, l] of [
            [-8, 13, 4],
            [28, 13, 5.5],
            [-44, 13, 3.2],
        ]) {
            lamp(S.solid, x, y, l, col('#ffd27a'));
            halo(halos, x, y - l - 0.6, 6, col('#ffc86a'), 0.5);
        }
        for (const [x, w] of [
            [-3, 4.4],
            [-8, 4],
            [24, 4.6],
        ])
            drape(S.solid, x, 12.4, w, 11 + rng() * 3, col('#43101c'), col('#8e2e3a'), x);
        for (let k = 0; k < 6; k++) vine(S, (k + 0.3) * 12 - 36 + rng() * 4, 13.2, 3 + rng() * 3, 0.3, { leaf: 0.5 });
        K.periodic(mid, S.solid, mats.solid, -22);
        K.periodic(mid, S.leaf, mats.leaf, -22);
        K.periodic(mid, halos, mats.rays, -21.5, 2);
    }
    {
        const haze = K.layer('mist-gold', 0.5, 0.35, 0);
        K.gradientQuad(
            haze,
            [
                [0, col('#241a12'), 0.6],
                [0.25, col('#6a4c28'), 0.22],
                [0.5, col('#c89a58'), 0.06],
                [0.7, col('#ffd48a'), 0.0],
            ],
            -13,
            mats.haze,
            true
        );
    }

    const near = K.layer('near', 0.75, 0.5, 96);
    {
        const S = treeStuff(K, 0.04, 4141);
        S.leafCols = [col('#1e381f'), col('#46722f'), col('#a2c258')];
        const halos = new Mesher({ lit: false, alpha: true });
        const t = {
            light: col('#f0d8a2'),
            mid: col('#b08e5e'),
            dark: col('#64492f'),
            gold: stone.gold,
            shade: stone.shade,
        };
        for (const x of [-30, 18]) {
            column(S.solid, x, -9, 22, 1.7, t, 9);
            column(S.solid, x + 48, -9, 22, 1.7, t, 10);
            archRib(S.solid, x, x + 48, 22.3, 0.9, t, 0, 0.55);
        }
        for (const [x, y, l] of [
            [-6, 21, 7],
            [42, 21, 5],
        ]) {
            lamp(S.solid, x, y, l, col('#ffd27a'));
            halo(halos, x, y - l - 0.6, 8, col('#ffbf5e'), 0.55);
        }
        for (const [x, w] of [
            [-34, 6],
            [14, 6.4],
        ])
            drape(S.solid, x, 20, w, 17, col('#3a0e1a'), col('#7d2433'), x * 0.3);
        for (let k = 0; k < 9; k++)
            vine(S, (k + 0.4) * 10.7 - 48 + rng() * 3, 21.4, 4 + rng() * 6, 0.6, { r: 0.05, leaf: 0.8 });
        K.periodic(near, S.solid, mats.solid, -8);
        K.periodic(near, S.leaf, mats.leaf, -8);
        K.periodic(near, halos, mats.rays, -7.5, 2);
    }
    K.ticks.push((t, calm) => {
        mats.rays.opacity = calm ? 1 : 0.9 + 0.1 * Math.sin(t * 1.7);
    });
    motes(K, 90, { color: '#ffdca0', size: 0.09, drift: 0.25, rise: 0.25, z: -3, seed: 17, parallax: 0.85 });

    const fg = K.layer('foreground', 1.3, 0, 56);
    const fgBottom = K.anchor(fg, 'bottom');
    const fgTop = K.anchor(fg, 'top');
    {
        const S = treeStuff(K, -0.2, 3131);
        S.leafCols = [col('#050f0b'), col('#0f2a18'), col('#1d4a26')];
        const B = { ...S, solid: new Mesher(), leaf: new Mesher() };
        const T = { ...S, solid: new Mesher(), leaf: new Mesher() };
        for (let k = 0; k < 7; k++)
            fern(B, (k + 0.5) * 8 - 28 + (rng() - 0.5) * 2, -0.2, 0, 1.8 + rng() * 1.2, 8, 0.45);
        for (let k = 0; k < 4; k++) {
            const x = k * 14 - 22 + rng() * 4;
            drape(T.solid, x, 0.6, 3.2, 1.8 + rng() * 1.2, col('#1a060c'), col('#4a1522'), x);
        }
        for (let k = 0; k < 6; k++) {
            const x = ((k + 0.5) * 56) / 6 - 28 + rng() * 3;
            vine(T, x, 0.6, 1.2 + rng() * 1.6, 0, { r: 0.05, leaf: 0.8 });
        }
        K.periodic(fg, B.leaf, mats.leaf, 6.8, 0, fgBottom);
        K.periodic(fg, T.solid, mats.solid, 6.8, 0, fgTop);
        K.periodic(fg, T.leaf, mats.leaf, 6.8, 0, fgTop);
    }
}

const THEME_BUILDERS: Record<string, (K: Kit) => void> = {
    jardins: buildJardins,
    marees: buildMarees,
    orage: buildOrage,
    galerie: buildGalerie,
};
const FOG_FOR: Record<string, [string, number, number]> = {
    jardins: ['#4da6a0', 55, 150],
    marees: ['#8db9a4', 55, 150],
    orage: ['#777aa0', 55, 150],
    galerie: ['#59715b', 55, 150],
};
const SKY_FOR: Record<string, string> = { jardins: '#2c6f6c', marees: '#28657a', orage: '#1b294b', galerie: '#172b2c' };
const _mat = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scl = new THREE.Vector3();

export function createScenery(
    level: { theme?: string } | null | undefined,
    { theme, palette, reduced = false }: { theme?: string; palette?: WorldPalette; reduced?: boolean } = {}
) {
    const themeId = theme ?? level?.theme ?? 'jardins';
    const resolved = THEME_BUILDERS[themeId] ? themeId : 'jardins';
    const pal = palette ?? WORLD_PALETTES[resolved] ?? WORLD_PALETTES.jardins;
    const uniforms = { time: uniform(0) };
    const mats = createMaterials(resolved, uniforms);
    const kit = new Kit(resolved, pal, mats);
    THEME_BUILDERS[resolved](kit);
    const root = new THREE.Group();
    root.name = 'scenery3d';
    for (const layer of kit.layers) root.add(layer.object);
    for (const extra of kit.extras) root.add(extra);
    for (const mote of kit.motes) root.add(mote.mesh);
    const [mist, near, far] = FOG_FOR[resolved] ?? FOG_FOR.jardins;
    root.userData.background = new THREE.Color(SKY_FOR[resolved] ?? pal.sky);
    root.userData.fog = { color: new THREE.Color(mist), near, far };
    const terrain = new Map<string, THREE.BufferGeometry[]>();
    let disposed = false;
    const geometriesFor = (platform: ScenePlatform) => {
        const key = `${platform.id ?? ''}|${platform.w}|${platform.kind}`;
        let geometries = terrain.get(key);
        if (!geometries) {
            geometries = buildPlatformGeometries(platform, resolved);
            terrain.set(key, geometries);
        }
        return geometries;
    };
    const instances = new WeakSet();
    const api = {
        root,
        layers: kit.layers.map((layer) => ({ object: layer.object, parallax: layer.parallax })),
        // World-space mesh for one platform; pivot at the top centre of the platform (set position.y each frame for moving platforms).
        platformMesh(platform: ScenePlatform) {
            const geometries = geometriesFor(platform);
            const make = (geometry: THREE.BufferGeometry) => {
                const mesh = new THREE.Mesh(geometry, mats.terrain);
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                mesh.name = `platform-${platform.id ?? ''}`;
                return mesh;
            };
            const object = geometries.length === 1 ? make(geometries[0]) : new THREE.Group();
            if (geometries.length > 1) for (const geometry of geometries) object.add(make(geometry));
            object.position.set(platform.x + platform.w / 2, platform.y + platform.h, 0);
            instances.add(object);
            return object;
        },
        update({
            time = 0,
            cameraX = 0,
            cameraY = BASE_Y,
            viewW = 32,
            viewH = 18,
            reduced: calmNow,
        }: {
            time?: number;
            cameraX?: number;
            cameraY?: number;
            viewW?: number;
            viewH?: number;
            reduced?: boolean;
        } = {}) {
            if (disposed) return;
            const calm = calmNow ?? reduced;
            const t = calm ? 0 : time;
            uniforms.time.value = t;
            const layers = kit.layers;
            for (let li = 0; li < layers.length; li++) {
                const layer = layers[li];
                const u = cameraX * layer.parallax;
                layer.object.position.y = (1 - layer.py) * (cameraY - BASE_Y);
                const snapped = layer.period ? Math.round(u / layer.period) * layer.period : 0;
                for (let gi = 0; gi < layer.groups.length; gi++) {
                    const group = layer.groups[gi];
                    group.position.x = snapped;
                    const anchor = group.userData.anchor;
                    if (anchor !== 'world')
                        group.position.y =
                            cameraY - layer.object.position.y + (anchor === 'top' ? viewH / 2 : -viewH / 2);
                }
                for (let fi = 0; fi < layer.follow.length; fi++) {
                    const mesh = layer.follow[fi];
                    const data = mesh.userData;
                    mesh.position.x = u + (data.sx ?? 0) * viewW + (data.dx ?? 0);
                    mesh.position.y =
                        (data.followY ? cameraY - layer.object.position.y : 0) +
                        (data.sy ?? 0) * viewH +
                        (data.dy ?? 0);
                    if (data.fit) mesh.scale.set(viewW * 1.25, viewH * 1.25, 1);
                }
            }
            const spanX = viewW * 1.3;
            const spanY = viewH * 1.2;
            for (let mi = 0; mi < kit.motes.length; mi++) {
                const mote = kit.motes[mi];
                for (let i = 0; i < mote.count; i++) {
                    const d = mote.data[i];
                    const sx = mod(d.fx * spanX + t * d.vx - cameraX * mote.parallax, spanX) - spanX / 2;
                    const sy =
                        mod(
                            d.fy * spanY + t * d.vy - (cameraY - BASE_Y) * mote.py + Math.sin(t * 0.6 + d.phase) * 0.3,
                            spanY
                        ) -
                        spanY / 2;
                    const s = d.size * (0.75 + 0.25 * Math.sin(t * 1.3 + d.phase));
                    _mat.compose(_pos.set(cameraX + sx, cameraY + sy, 0), _quat.identity(), _scl.set(s, s, 1));
                    mote.mesh.setMatrixAt(i, _mat);
                }
                mote.mesh.instanceMatrix.needsUpdate = true;
            }
            for (let ti = 0; ti < kit.ticks.length; ti++) kit.ticks[ti](t, calm);
        },
        dispose() {
            if (disposed) return;
            disposed = true;
            for (const geometries of terrain.values()) for (const geometry of geometries) geometry.dispose();
            terrain.clear();
            for (const geometry of kit.geometries) geometry.dispose();
            for (const mote of kit.motes) {
                mote.mesh.geometry.dispose();
                mote.mesh.dispose();
            }
            for (const material of mats.all) material.dispose();
            for (const texture of mats.textures) texture.dispose();
            root.clear();
        },
    };
    return api;
}
