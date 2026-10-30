// @ts-check
import * as THREE from 'three/webgpu';

// A deterministic, seamless bump (height) map per surface kind. World UVs repeat
// these maps; they are generated once per level and shared by every streamed chunk.
//
// ISS-015 (R4): single-channel R8 DataTextures (1 B/texel instead of a 4 B RGBA
// canvas, no retained canvas / ImageData), 2048² on wide stages instead of 4096²,
// 1024² otherwise and on the reduced-effects tier. Equivalent look: the sand tile
// spans 1 world unit (u = x / 5, repeat 5), i.e. ~40 px at 1280×720 and <= ~180 px
// at photo zoom 2.2 on DPR 2, so even 1024² is always minified and only mip
// levels coarser than 2048² are ever sampled. The strata are functions of the
// UV (resolution-independent); the per-texel grain is scaled by size / 4096 so a
// box-filtered footprint keeps the 4096² reference's grain variance (offline
// check in tests/journey-environment.test.mjs). Rows are stored bottom-up, as the
// flipped canvas upload placed them, so the pattern keeps its orientation.
export const SURFACE_REFERENCE_SIZE = 4096;

// Pure generator (Node-testable): heights 0..255 in `out` (Uint8Array size²),
// row 0 = v 0 (the bottom row of the historical canvas).
/**
 * @param {string} kind
 * @param {number} size
 * @param {Uint8Array} [out]
 * @param {number} [grainScale]
 */
export function surfaceHeights(kind, size, out = new Uint8Array(size * size), grainScale = size / SURFACE_REFERENCE_SIZE) {
    const rock = kind === 'rock';
    const waveX = new Float32Array(size);
    const waveY = new Float32Array(size);
    for (let i = 0; i < size; i++) {
        const angle = i * Math.PI * 2 / size;
        waveX[i] = Math.sin(angle * (rock ? 7 : 12)) * 16 + Math.sin(angle * (rock ? 23 : 37)) * 9;
        waveY[i] = Math.sin(angle * (rock ? 15 : 22)) * 18 + Math.cos(angle * (rock ? 31 : 41)) * 7;
    }
    const grainAmount = (rock ? 0.2 : 0.28) * grainScale;
    for (let y = 0; y < size; y++) {
        const row = (size - 1 - y) * size;
        for (let x = 0; x < size; x++) {
            const hash = Math.imul(x ^ (y * 65537), 0x45d9f3b) >>> 0;
            const grain = ((hash ^ (hash >>> 13)) & 255) - 128;
            const strata = rock ? waveY[y] * 1.8 + waveX[(x + y * 3) % size] * 0.3
                : waveX[x] * 0.8 + waveY[(y + x * 2) % size] * 0.6;
            // Uint8Array stores truncate; round like the canvas' Uint8ClampedArray.
            const value = 128 + strata + grain * grainAmount;
            out[row + x] = value <= 0 ? 0 : value >= 255 ? 255 : Math.round(value);
        }
    }
    return out;
}

/**
 * @param {string} kind
 * @param {number} size
 */
export function createSurfaceTextures(kind, size) {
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

/** @param {number} [size] */
export function createFabricTexture(size = 2048) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D context unavailable.');
    const image = context.createImageData(size, size);
    const data = image.data;
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const weave = (x % 8 < 4 ? 16 : -16) + (y % 8 < 4 ? 16 : -16);
            const hash = Math.imul(x + y * size, 1103515245) >>> 0;
            const fiber = ((hash >>> 16) & 31) - 16;
            const value = Math.max(0, Math.min(255, 128 + weave + fiber));
            const index = (y * size + x) * 4;
            data[index] = data[index + 1] = data[index + 2] = value;
            data[index + 3] = 255;
        }
    }
    context.putImageData(image, 0, 0);
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(4, 4);
    texture.anisotropy = 8;
    return texture;
}
