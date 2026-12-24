// Small pure helpers shared by the world/ modules.
import type { Color } from 'three/webgpu';
import type { MatrixArray } from './types.ts';

// rockMaterial multiplies instanceColor twice (colorNode and the node material's
// instancing), so authored colours are stored as their square root.
export function stoneColor(target: Color, hex: number | string, shade = 1) {
    target.set(hex).multiplyScalar(shade / 0.82);
    target.r = Math.sqrt(Math.min(1, target.r));
    target.g = Math.sqrt(Math.min(1, target.g));
    target.b = Math.sqrt(Math.min(1, target.b));
    return target;
}

// One instance's column-major transform: rotation about z, scale, translation.
export function writeInstance(
    matrices: MatrixArray,
    index: number,
    x: number,
    y: number,
    z: number,
    angle: number,
    sx: number,
    sy: number,
    sz: number
) {
    const offset = index * 16,
        c = Math.cos(angle),
        s = Math.sin(angle);
    matrices[offset] = c * sx;
    matrices[offset + 1] = s * sx;
    matrices[offset + 2] = 0;
    matrices[offset + 3] = 0;
    matrices[offset + 4] = -s * sy;
    matrices[offset + 5] = c * sy;
    matrices[offset + 6] = 0;
    matrices[offset + 7] = 0;
    matrices[offset + 8] = 0;
    matrices[offset + 9] = 0;
    matrices[offset + 10] = sz;
    matrices[offset + 11] = 0;
    matrices[offset + 12] = x;
    matrices[offset + 13] = y;
    matrices[offset + 14] = z;
    matrices[offset + 15] = 1;
}
