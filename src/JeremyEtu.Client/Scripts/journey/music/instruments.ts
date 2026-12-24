import { nearestPitch } from '../instrument-samples.ts';
import type { Percussion, Timbre } from './types.ts';

export const midi = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** Whether a recording reaches this note, loaded or not. */
export const inSampleRange = (timbre: Timbre, note: number) => nearestPitch(timbre, note) !== null;

// The combo-bank sting plays chord tones 1-4 at +12 on the counter instrument.
// On low chords (for example F, Dm and E with a flute counter) part of that
// figure would drop to the synth fallback, mixing two timbres in one gesture.
// In that case the whole figure moves up an octave when it fits there.
export function stingLift(timbre: Timbre, chord: number[]) {
    const figure = chord.slice(1, 5).map((note) => note + 12);
    return !figure.every((note) => inSampleRange(timbre, note)) &&
        figure.every((note) => inSampleRange(timbre, note + 12))
        ? 12
        : 0;
}

/** A recording has its own attack and its own end: these two only avoid a click. */
export const sampledAttack = (timbre: Timbre) => (timbre === 'strings' || timbre === 'cello' ? 0.055 : 0.012);
export const sampledRelease = (timbre: Timbre) => (timbre === 'harp' ? 0.16 : 0.13);

type Harmonics = readonly (readonly [multiple: number, amount: number])[];
interface SynthSettings {
    wave: OscillatorType;
    cutoff: number;
    attack: number;
    release: number;
    harmonics: Harmonics;
}

const PLAIN: Harmonics = [
    [1, 0.75],
    [2, 0.22],
];
const BOWED: Harmonics = [
    [1, 0.52],
    [2, 0.24],
    [3, 0.11],
];
const BRASS: Harmonics = [
    [1, 0.48],
    [2, 0.32],
    [3, 0.15],
];
const BREATH: Harmonics = [
    [1, 0.83],
    [2, 0.1],
    [3, 0.035],
];
const LOW: Harmonics = [
    [1, 0.8],
    [2, 0.18],
];

/** What plays until the recordings are there. `bass` and `pluck` have no recording: this is their only voice. */
export const SYNTH: Readonly<Record<Timbre, SynthSettings>> = Object.freeze({
    trumpet: { wave: 'triangle', cutoff: 1800, attack: 0.008, release: 0.23, harmonics: PLAIN },
    horn: { wave: 'triangle', cutoff: 1450, attack: 0.08, release: 0.23, harmonics: BRASS },
    flute: { wave: 'sine', cutoff: 2600, attack: 0.045, release: 0.23, harmonics: BREATH },
    strings: { wave: 'triangle', cutoff: 1800, attack: 0.15, release: 0.42, harmonics: BOWED },
    cello: { wave: 'triangle', cutoff: 650, attack: 0.15, release: 0.42, harmonics: BOWED },
    harp: { wave: 'sine', cutoff: 4200, attack: 0.008, release: 0.32, harmonics: PLAIN },
    bass: { wave: 'triangle', cutoff: 650, attack: 0.008, release: 0.23, harmonics: LOW },
    pluck: { wave: 'triangle', cutoff: 1800, attack: 0.008, release: 0.23, harmonics: PLAIN },
});

/** Filtered noise. */
export const PERCUSSION: Readonly<Record<Percussion, { type: BiquadFilterType; cutoff: number; length: number }>> =
    Object.freeze({
        timpani: { type: 'lowpass', cutoff: 210, length: 0.21 },
        brush: { type: 'highpass', cutoff: 1800, length: 0.12 },
        shaker: { type: 'highpass', cutoff: 5200, length: 0.045 },
        hat: { type: 'highpass', cutoff: 7200, length: 0.03 },
    });
