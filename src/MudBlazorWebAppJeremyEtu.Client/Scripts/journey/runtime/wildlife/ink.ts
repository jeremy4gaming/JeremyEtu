// Ink helpers: palette colours and the hazed silhouette shading.
import * as THREE from 'three/webgpu';
import type { Ink } from './types.ts';

export function colour(hex: number): Ink {
    const value = new THREE.Color(hex);
    return { r: value.r, g: value.g, b: value.b };
}

export function ink(): Ink {
    return { r: 0, g: 0, b: 0 };
}

export function mixInk(out: Ink, a: Ink, b: Ink, t: number): Ink {
    out.r = a.r + (b.r - a.r) * t;
    out.g = a.g + (b.g - a.g) * t;
    out.b = a.b + (b.b - a.b) * t;
    return out;
}

// Silhouette ink: base -> dark by `dark`, then toward the fog colour by `haze`.
export function shade(out: Ink, fog: Ink, base: Ink, dark: Ink, darkness: number, haze: number): Ink {
    mixInk(out, base, dark, Math.max(0, Math.min(1, darkness)));
    return mixInk(out, out, fog, Math.max(0, Math.min(0.97, haze)));
}
