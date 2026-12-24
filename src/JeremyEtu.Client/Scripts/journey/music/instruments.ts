import { nearestSample } from '../instrument-samples.ts';
import { required } from '../../shared/required.ts';

export const midi = (note: number) => 440 * 2 ** ((note - 69) / 12);

// True when `note` is within transposition reach of a recorded pitch of the
// timbre (the loader's 10-semitone rule), whether or not it has decoded yet.
const PRESENT_BUFFER = {} as AudioBuffer;
class AnySampleBank extends Map<string, AudioBuffer> {
    override get() {
        return PRESENT_BUFFER;
    }
}
const ANY_SAMPLE = new AnySampleBank();
export const inSampleRange = (timbre: string, note: number) => nearestSample(timbre, note, ANY_SAMPLE) !== null;

// The combo-bank sting plays chord tones 1-4 at +12 on the counter instrument.
// On low chords (for example F, Dm and E with a flute counter) part of that
// figure would drop to the synth fallback, mixing two timbres in one gesture.
// In that case the whole figure moves up an octave when it fits there.
export function stingLift(timbre: string, chord: number[]) {
    const figure = chord.slice(1, 5).map((note) => note + 12);
    return !figure.every((note) => inSampleRange(timbre, note)) &&
        figure.every((note) => inSampleRange(timbre, note + 12))
        ? 12
        : 0;
}

// Settings of each timbre; one that is missing from a table takes the fallback value.
export function pickTimbre<T>(table: Record<string, T>, timbre: string, fallback: T): T {
    return Object.hasOwn(table, timbre) ? required(table[timbre], 'timbre table') : fallback;
}

export const SAMPLE_ATTACK: Record<string, number> = { strings: 0.055, cello: 0.055 };
export const SAMPLE_RELEASE: Record<string, number> = { harp: 0.16 };

export const SYNTH_FILTER_HZ: Record<string, number> = { horn: 1450, flute: 2600, harp: 4200, bass: 650, cello: 650 };
export const SYNTH_ATTACK: Record<string, number> = { strings: 0.15, cello: 0.15, horn: 0.08, flute: 0.045 };
export const SYNTH_RELEASE: Record<string, number> = { harp: 0.32, strings: 0.42, cello: 0.42 };

const STRINGS_HARMONICS: [number, number][] = [
    [1, 0.52],
    [2, 0.24],
    [3, 0.11],
];
export const HARMONICS: Record<string, [number, number][]> = {
    strings: STRINGS_HARMONICS,
    cello: STRINGS_HARMONICS,
    horn: [
        [1, 0.48],
        [2, 0.32],
        [3, 0.15],
    ],
    flute: [
        [1, 0.83],
        [2, 0.1],
        [3, 0.035],
    ],
    bass: [
        [1, 0.8],
        [2, 0.18],
    ],
};
export const DEFAULT_HARMONICS: [number, number][] = [
    [1, 0.75],
    [2, 0.22],
];
