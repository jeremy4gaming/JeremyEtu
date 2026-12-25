import * as THREE from 'three/webgpu';
import { required } from '../shared/required.ts';
import { TURN } from '../shared/math.ts';

// The bump map of a kind of surface: deterministic, seamless, made once per level and shared by every chunk.
//
// One channel, so one byte per texel, and 2048² at most: a tile of sand covers one unit of the world, which never takes
// more than about 180 pixels on the screen. The strata depend on the UV, whatever the size. The grain is scaled by
// size / 4096, so that it keeps the same variance once the mip levels have averaged it.
export const SURFACE_REFERENCE_SIZE = 4096;

// Heights from 0 to 255, in `out` (size²). Row 0 is v = 0.
export function surfaceHeights(
    kind: string,
    size: number,
    out: Uint8Array = new Uint8Array(size * size),
    grainScale: number = size / SURFACE_REFERENCE_SIZE
): Uint8Array {
    const rock = kind === 'rock';
    const waveX = new Float32Array(size);
    const waveY = new Float32Array(size);
    for (let i = 0; i < size; i++) {
        const angle = (i * TURN) / size;
        waveX[i] = Math.sin(angle * (rock ? 7 : 12)) * 16 + Math.sin(angle * (rock ? 23 : 37)) * 9;
        waveY[i] = Math.sin(angle * (rock ? 15 : 22)) * 18 + Math.cos(angle * (rock ? 31 : 41)) * 7;
    }
    const grainAmount = (rock ? 0.2 : 0.28) * grainScale;
    for (let y = 0; y < size; y++) {
        const row = (size - 1 - y) * size;
        for (let x = 0; x < size; x++) {
            const hash = Math.imul(x ^ (y * 65537), 0x45d9f3b) >>> 0;
            const grain = ((hash ^ (hash >>> 13)) & 255) - 128;
            const strata = rock
                ? required(waveY[y], 'waveY[y]') * 1.8 + required(waveX[(x + y * 3) % size], 'waveX[x + 3y]') * 0.3
                : required(waveX[x], 'waveX[x]') * 0.8 + required(waveY[(y + x * 2) % size], 'waveY[y + 2x]') * 0.6;
            // Uint8Array stores truncate; round like the canvas' Uint8ClampedArray.
            const value = 128 + strata + grain * grainAmount;
            out[row + x] = value <= 0 ? 0 : value >= 255 ? 255 : Math.round(value);
        }
    }
    return out;
}

export function createSurfaceTextures(kind: string, size: number) {
    const rock = kind === 'rock';
    const bump = new THREE.DataTexture(surfaceHeights(kind, size), size, size, THREE.RedFormat, THREE.UnsignedByteType);
    bump.name = `Journey_surface_${kind}_${size}`;
    bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
    // DataTexture defaults to nearest filtering and no mipmaps: restore the canvas sampling.
    bump.magFilter = THREE.LinearFilter;
    bump.minFilter = THREE.LinearMipmapLinearFilter;
    bump.generateMipmaps = true;
    bump.repeat.set(rock ? 2 : 5, rock ? 2 : 3);
    bump.anisotropy = 8;
    bump.needsUpdate = true;
    return bump;
}
