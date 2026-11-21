// Notes et timbres frappés communs aux recettes (ré majeur ; verre, cloche, bois) pour tools/echo2_audio.ts.

import { envelope, mixIn, samples, shape, sine, strike, type Sig } from './dsp.ts';

/** Notes (Hz) : ré majeur. */
export const D4 = 293.66;
export const A4 = 440;
export const D5 = 587.33;
export const E5 = 659.26;
export const FS5 = 739.99;
export const A5 = 880;
export const CS6 = 1108.73;
export const D6 = 1174.66;
export const E6 = 1318.51;
export const FS6 = 1479.98;
export const A6 = 1760;
export const D7 = 2349.32;

/** Verre (partiels d'une lame libre), cloche, et bois (lame de marimba). */
export const GLASS: [number, number, number][] = [
    [1, 1, 0.45],
    [2.76, 0.32, 0.14],
    [5.4, 0.12, 0.06],
    [8.93, 0.05, 0.03],
];
export const BELL: [number, number, number][] = [
    [1, 1, 1.3],
    [2, 0.5, 0.8],
    [3, 0.22, 0.5],
    [4.2, 0.18, 0.3],
    [5.4, 0.08, 0.2],
];
export const MALLET: [number, number, number][] = [
    [1, 1, 0.28],
    [4, 0.22, 0.05],
    [9.9, 0.05, 0.012],
];

/** Arpège : notes frappées à intervalle `gap`. */
export function arpeggio(
    d: number,
    notes: number[],
    gap: number,
    partials: [number, number, number][],
    amp = 0.5
): Sig {
    const out = new Float32Array(samples(d));
    notes.forEach((f, i) => mixIn(out, strike(d - i * gap, f, partials), i * gap, amp));
    return out;
}

/** Nappe : sinus lents légèrement désaccordés (chœur), qui montent en `attack` s puis s'éteignent. */
export function pad(d: number, notes: number[], attack: number, amp: number): Sig {
    const out = new Float32Array(samples(d));
    const e = envelope(
        d,
        [
            [0, 0],
            [attack, 1],
            [d * 0.7, 0.7],
            [d, 0],
        ],
        2
    );
    for (const f of notes) {
        mixIn(out, shape(sine(d, f * 0.998), e), 0, amp);
        mixIn(out, shape(sine(d, f * 1.002, 1), e), 0, amp);
    }
    return out;
}
