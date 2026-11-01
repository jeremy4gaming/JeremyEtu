import * as THREE from 'three';
import type { Rng, Vec3 } from './Types.ts';

export const TAU = Math.PI * 2;
export const GROUND_DEPTH = 6.5;
export const FACE_Z = 2;
export const clamp = (v: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, v));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number): number => {
    const t = clamp((v - a) / (b - a));
    return t * t * (3 - 2 * t);
};
export const mod = (n: number, m: number): number => ((n % m) + m) % m;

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
export function lattice(ix: number, iy: number, seed: number): number {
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
export const noise1 = (x: number, seed = 0): number => noise2(x, 7.31, seed);
export function fbm2(x: number, y: number, seed = 0, octaves = 3): number {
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
export const sample = (pts: Vec3[], n: number): Vec3[] =>
    new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])))
        .getPoints(n)
        .map((v) => [v.x, v.y, v.z]);
export const unit = (v: Vec3): Vec3 => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
};
export const cross = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export function periodicNoise(x: number, period: number, seed = 0, freq = 1): number {
    const t = (x / period) * TAU;
    return noise2(Math.cos(t) * freq + 50, Math.sin(t) * freq + 50, seed);
}
