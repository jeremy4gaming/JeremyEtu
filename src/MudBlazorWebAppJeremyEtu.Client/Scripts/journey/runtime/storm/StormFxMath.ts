// Tiny deterministic LCG in [0, 1) (visual jitter only; no Math.random, no allocation).
export function rand(fx: { seed: number }) {
    fx.seed = (Math.imul(fx.seed, 1664525) + 1013904223) >>> 0;
    return fx.seed / 4294967296;
}

export function smooth01(value: number) {
    const t = value > 0 ? (value < 1 ? value : 1) : 0;
    return t * t * (3 - 2 * t);
}
