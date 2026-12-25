// Draws that can be made again: the same start always gives the same numbers, whatever the device.

const SPAN = 2 ** 32;

/** A start that nobody can guess: a whole number of 32 bits, never 0. */
export const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0] || 1;

/** Always the same start for the same text (FNV-1a). */
export function seedFromString(text: string) {
    let value = 0x811c9dc5;
    for (let index = 0; index < text.length; index++) value = Math.imul(value ^ text.charCodeAt(index), 0x01000193);
    return value >>> 0;
}

/** Spreads the bits of a whole number: two neighbours have nothing in common any more. */
function scramble(value: number) {
    let h = Math.imul(value ^ (value >>> 16), 0x7feb352d);
    h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
    return (h ^ (h >>> 16)) >>> 0;
}

/** What a place draws, from 0 up to 1. The salt tells apart what is asked about the same place. */
export const hash = (index: number, salt = 0) =>
    scramble(Math.imul(index, 0x9e3779b1) ^ Math.imul(salt, 0x85ebca6b)) / SPAN;

/** A salt for each thing that a run asks. */
export const saltOf = (seed: number, channel: number) => seed ^ Math.imul(channel, 0x27d4eb2d);

/** Two whole numbers make another one, of 32 bits. */
export const hash32 = (a: number, b: number) => scramble(a ^ Math.imul(b + 0x9e3779b9, 0x85ebca6b));

/** The next draw, from 0 up to 1, for what is only seen or heard: it allocates nothing. */
export function rand(source: { seed: number }) {
    source.seed = (Math.imul(source.seed, 1664525) + 1013904223) >>> 0;
    return source.seed / SPAN;
}

/** Draws for what is played: close starts give nothing alike (mulberry32). */
export function rng(seed: number) {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), state | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / SPAN;
    };
}
