import type { BufferGeometry } from 'three/webgpu';

/** False for a mesh with nothing to draw: WebGPU warns about it. Three itself skips an instanced mesh with no instance. */
export function hasDrawRange({
    geometry,
    count,
}: {
    geometry?: BufferGeometry | undefined;
    count?: number | undefined;
}) {
    if (!geometry || count === 0) return true;
    const { index, attributes, drawRange } = geometry;
    const items = index ? index.count : (attributes['position']?.count ?? Infinity);
    const start = Math.max(0, drawRange.start);
    return Math.min(items, start + drawRange.count) > start;
}
