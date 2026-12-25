export const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
export const clamp01 = (value: number) => (value > 0 ? (value < 1 ? value : 1) : 0);
export const lerp = (from: number, to: number, share: number) => from + (to - from) * share;
export const hundredth = (value: number) => Math.round(value * 100) / 100;

/** A whole turn, in radians. */
export const TURN = Math.PI * 2;

/** From 0 to 1, slow at both ends. */
export function smooth(progress: number) {
    const t = clamp01(progress);
    return t * t * (3 - 2 * t);
}
/** 0 up to `from`, 1 past `to`. */
export const smoothstep = (value: number, from: number, to: number) => smooth((value - from) / (to - from));

/** The frequency of a MIDI note. */
export const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);
