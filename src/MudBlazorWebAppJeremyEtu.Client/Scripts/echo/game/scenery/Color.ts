import * as THREE from 'three/webgpu';
import type { RampStop } from './Types.ts';
import { clamp, mix } from './MathUtil.ts';
import { required } from '../../../shared/required.ts';

export const col = (hex: string): THREE.Color => new THREE.Color(hex);
export function lerpC(out: THREE.Color, a: THREE.Color, b: THREE.Color, t: number): THREE.Color {
    out.r = a.r + (b.r - a.r) * t;
    out.g = a.g + (b.g - a.g) * t;
    out.b = a.b + (b.b - a.b) * t;
    return out;
}
export function ramp(out: THREE.Color, stops: [number, THREE.Color][], t: number): THREE.Color {
    const first = required(stops[0], 'stops[0]');
    if (t <= first[0]) return out.copy(first[1]);
    for (let i = 1; i < stops.length; i++) {
        const prev = required(stops[i - 1], 'stops[i - 1]');
        const next = required(stops[i], 'stops[i]');
        if (t <= next[0]) return lerpC(out, prev[1], next[1], (t - prev[0]) / (next[0] - prev[0]));
    }
    const last = required(stops[stops.length - 1], 'stops[last]');
    return out.copy(last[1]);
}
export const scaleC = (out: THREE.Color, k: number): THREE.Color => {
    out.r *= k;
    out.g *= k;
    out.b *= k;
    return out;
};
export const _leafC = new THREE.Color();
export const _c = new THREE.Color();
export const _c2 = new THREE.Color();
export function rampA(out: THREE.Color, stops: RampStop[], t: number): number {
    let i = 1;
    while (i < stops.length - 1 && t > required(stops[i], 'stops[i]')[0]) i++;
    const a = required(stops[i - 1], 'stops[i - 1]');
    const b = required(stops[i], 'stops[i]');
    const f = clamp((t - a[0]) / (b[0] - a[0] || 1));
    lerpC(out, a[1], b[1], f);
    return mix(a[2] ?? 1, b[2] ?? 1, f);
}
