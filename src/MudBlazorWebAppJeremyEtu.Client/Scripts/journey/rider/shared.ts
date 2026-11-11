import * as THREE from 'three/webgpu';
import { clampLuminance } from '../runtime/Cosmetics.ts';

export type Rgb = { r: number; g: number; b: number };
export type OwnedMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
export type CosmeticsInput = { scarf?: unknown; board?: unknown; outfit?: unknown };

export function isMesh(object: THREE.Object3D): object is OwnedMesh {
    return (object as { isMesh?: boolean }).isMesh === true;
}

// GLTFLoader sanitises node names (spaces -> '_', duplicates get '_1', …) and keeps
// the authored name in userData.name; accept either form.
export function findNamed(root: THREE.Object3D, name: string): THREE.Object3D | null {
    const sanitized = name.replace(/\s/g, '_');
    let found: THREE.Object3D | null = null;
    root.traverse((object) => {
        if (!found && (object.userData['name'] === name || object.name === name || object.name === sanitized))
            found = object;
    });
    return found;
}

const cosmeticScratch = new THREE.Color();

// setCosmetics input -> linear colour in `out` (clamped to the slot band), or null
// for the default look. Accepts {r,g,b} (linear, e.g. from Cosmetics.js), a
// THREE.Color, a CSS/hex string or a hex number.
export function cosmeticInput(value: unknown, slot: string, out: Rgb): Rgb | null {
    if (value === null || value === undefined || value === false) return null;
    if (typeof value === 'string' || typeof value === 'number') {
        cosmeticScratch.set(value);
        out.r = cosmeticScratch.r;
        out.g = cosmeticScratch.g;
        out.b = cosmeticScratch.b;
    } else if (
        Number.isFinite((value as Rgb).r) &&
        Number.isFinite((value as Rgb).g) &&
        Number.isFinite((value as Rgb).b)
    ) {
        const rgb = value as Rgb;
        out.r = rgb.r;
        out.g = rgb.g;
        out.b = rgb.b;
    } else {
        return null;
    }
    return clampLuminance(out, slot);
}

export const clamp01 = (value: number) => (value > 0 ? (value < 1 ? value : 1) : 0);
export const smooth = (value: number) => value * value * (3 - 2 * value);
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
