import { required } from '../../shared/required.ts';

// Deterministic helpers: a position hash for humanisation, and a picker for per-bar specs.
export const pick = <T>(spec: T | T[] | null | undefined, index: number): T | null => {
    if (spec === null || spec === undefined) return null;
    if (!Array.isArray(spec)) return spec;
    return spec.length === 0 ? null : required(spec[index % spec.length], 'pick(spec)');
};

export function hash(a: number, b: number, c: number): number {
    let h = (Math.imul(a + 1, 374761393) + Math.imul(b + 7, 668265263) + Math.imul(c + 13, 2147483647)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
