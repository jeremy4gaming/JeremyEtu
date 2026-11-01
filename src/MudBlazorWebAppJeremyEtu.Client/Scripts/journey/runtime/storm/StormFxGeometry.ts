import * as THREE from 'three/webgpu';
import { STORM_LAYERS, stormLayerExtent, STORM_PLUME } from '../../VfxRules.ts';
import type { StormQuad } from '../StormFx.ts';

// Quads of the body mesh, back to front (one draw, blended in this order): the
// V4 layers with the two plume quads slotted in by depth. Plume quads are
// rewritten every frame (positions, stormA.x = edge, stormC).
const PLUME_BACK = Object.freeze({
    name: 'plumeBack',
    plume: true,
    kind: 0,
    z: STORM_PLUME.backZ,
    shade: 0.86,
    scroll: 0.8,
});
const PLUME_FRONT = Object.freeze({
    name: 'plumeFront',
    plume: true,
    kind: 1,
    z: STORM_PLUME.frontZ,
    shade: 1,
    scroll: 1.4,
});
const QUADS: StormQuad[] = [...STORM_LAYERS, PLUME_BACK, PLUME_FRONT];
export const STORM_QUADS = Object.freeze(QUADS.sort((a, b) => a.z - b.z));
export const BACK_QUAD = STORM_QUADS.indexOf(PLUME_BACK),
    FRONT_QUAD = STORM_QUADS.indexOf(PLUME_FRONT);

export function bodyGeometry(): THREE.BufferGeometry {
    const count = STORM_QUADS.length;
    const positions = new Float32Array(count * 12),
        a = new Float32Array(count * 16),
        b = new Float32Array(count * 16);
    const c = new Float32Array(count * 16);
    const uvs = new Float32Array(count * 8),
        indices = new Uint16Array(count * 6);
    STORM_QUADS.forEach((layer, i) => {
        // Plume quads start collapsed (no area) until the first frame places them.
        const x1 = layer.plume ? 0 : stormLayerExtent(layer),
            x0 = layer.plume ? 0 : layer.x0;
        const corners: [number, number][] = layer.plume
            ? [
                  [0, 0],
                  [0, 0],
                  [0, 0],
                  [0, 0],
              ]
            : [
                  [x0, layer.y0],
                  [x1, layer.y0],
                  [x1, layer.y1],
                  [x0, layer.y1],
              ];
        for (const [v, [x, y]] of corners.entries()) {
            const o = i * 4 + v;
            positions.set([x, y, layer.z], o * 3);
            uvs.set([v === 1 || v === 2 ? 1 : 0, v >= 2 ? 1 : 0], o * 2);
            if (layer.plume) {
                a.set([0, 0, 1, 1], o * 4);
                b.set([layer.kind === 1 ? STORM_PLUME.frontHeight : 1, layer.shade, layer.scroll, layer.kind], o * 4);
                c.set([0, 0, 1, STORM_PLUME.freq], o * 4);
            } else {
                a.set([layer.front, layer.lean, layer.wobble, layer.soft], o * 4);
                b.set([layer.y1, layer.shade, layer.scroll, layer.kind], o * 4);
                c.set([0, 1, 1, 1], o * 4); // ground offset, strength, height scale, noise frequency
            }
        }
        indices.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    });
    const geometry = new THREE.BufferGeometry();
    const dynamic = (array: Float32Array) => {
        const bufferAttribute = new THREE.BufferAttribute(array, array === positions ? 3 : 4);
        if (THREE.DynamicDrawUsage !== undefined) bufferAttribute.setUsage?.(THREE.DynamicDrawUsage);
        return bufferAttribute;
    };
    geometry.setAttribute('position', dynamic(positions));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setAttribute('stormA', dynamic(a));
    geometry.setAttribute('stormB', new THREE.BufferAttribute(b, 4));
    geometry.setAttribute('stormC', dynamic(c));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    return geometry;
}
