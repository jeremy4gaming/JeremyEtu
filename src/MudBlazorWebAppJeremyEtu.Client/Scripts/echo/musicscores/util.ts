// Deterministic helpers: a position hash for humanisation, and a picker for per-bar specs.
export const pick = <T>(spec: T | T[] | null | undefined, index: number): T | null =>
    spec === null || spec === undefined ? null : Array.isArray(spec) ? spec[index % spec.length] : spec;

export function hash(a: number, b: number, c: number): number {
    let h = (Math.imul(a + 1, 374761393) + Math.imul(b + 7, 668265263) + Math.imul(c + 13, 2147483647)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
