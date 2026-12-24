// Tiny deterministic LCG in [0, 1) (visual jitter only; no Math.random, no allocation).
export function rand(fx: { seed: number }) {
    fx.seed = (Math.imul(fx.seed, 1664525) + 1013904223) >>> 0;
    return fx.seed / 4294967296;
}
