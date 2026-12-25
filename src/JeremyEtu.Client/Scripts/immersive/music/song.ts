// A song, as it is written, and how its signs are read.
import { required } from '../../shared/required.ts';
import type { BandName } from './bands.ts';

export const BEATS_PER_BAR = 4;
const SIGNS_PER_BAR = 16;

const SCALES = {
    major: [0, 2, 4, 5, 7, 9, 11],
    minor: [0, 2, 3, 5, 7, 8, 10],
    phrygian: [0, 1, 3, 5, 7, 8, 10],
    harmonic: [0, 2, 3, 5, 7, 8, 11],
} as const;
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export type SectionKind = 'intro' | 'verse' | 'build' | 'drop' | 'break' | 'outro';

/**
 * The melodies hold one sign per sixteenth note, a space between two bars:
 * - 1 to F: a degree of the scale, 8 is the octave of 1 and F the one of 8;
 * - `-`: the note goes on;
 * - `.`: silence.
 */
export interface Song {
    /** Beats per minute: also the speed of the course. */
    tempo: number;
    key: (typeof KEYS)[number];
    scale: keyof typeof SCALES;
    band: BandName;
    /**
     * One chord per bar, by the degree that carries it, a space between two bars: `5/7` is the fifth one over the seventh
     * note, in the bass. They come back when the song goes on.
     */
    chords: string;
    /** What is sung before the drops. */
    verse: string;
    /** What nobody forgets: the drops play it, and the rest of the song announces it. */
    hook: string;
    /** Notes of the chord, from its lowest: 4 is the octave of 1. */
    arpeggio: string;
    form: readonly (readonly [kind: SectionKind, bars: number])[];
}

/** One sign of a pattern and the time that it holds, in beats from the start of its bar. */
export interface Sign {
    sign: string;
    at: number;
    beats: number;
}

/** The signs of each bar of a pattern. */
export function readPattern(pattern: string): Sign[][] {
    const signs = pattern.replaceAll(' ', '');
    const bars: Sign[][] = Array.from({ length: Math.ceil(signs.length / SIGNS_PER_BAR) }, () => []);
    for (const { 0: held, index } of signs.matchAll(/[^.-]-*/g)) {
        required(bars[Math.floor(index / SIGNS_PER_BAR)], 'bar of a pattern').push({
            sign: held.charAt(0),
            at: ((index % SIGNS_PER_BAR) * BEATS_PER_BAR) / SIGNS_PER_BAR,
            beats: (held.length * BEATS_PER_BAR) / SIGNS_PER_BAR,
        });
    }
    return bars;
}

export const degreeOf = (sign: string) => Number.parseInt(sign, 16);

export interface Chord {
    /** Degree that carries it, then the one under it. */
    root: number;
    bass: number;
}

/** The chord of each bar. */
export const chordsOf = ({ chords }: Pick<Song, 'chords'>): Chord[] =>
    chords.split(' ').map((written) => {
        const [root = '', bass = root] = written.split('/');
        return { root: degreeOf(root), bass: degreeOf(bass) };
    });

/** Semitones from the first degree of the scale to this one, whatever its octave. */
export function semitones({ scale }: Song, degree: number) {
    const steps = SCALES[scale];
    const octave = Math.floor((degree - 1) / steps.length);
    return octave * 12 + required(steps[degree - 1 - octave * steps.length], 'degree of a scale');
}

/** The first degree of the song, in the octave that starts at `lowest`. */
export function tonicFrom({ key }: Song, lowest: number) {
    return lowest + ((((KEYS.indexOf(key) - lowest) % 12) + 12) % 12);
}

export interface Place {
    kind: SectionKind;
    /** Bars since the start of the section, and those that it lasts. */
    bar: number;
    bars: number;
    /** How many sections of this kind came before. */
    again: number;
}

export const barsOf = ({ form }: Song) => form.reduce((total, [, bars]) => total + bars, 0);

/** Where a bar of the song is in its form. */
export function placeOf({ form }: Song, bar: number): Place {
    let first = 0;
    const heard = new Map<SectionKind, number>();
    for (const [kind, bars] of form) {
        const again = heard.get(kind) ?? 0;
        if (bar < first + bars) return { kind, bar: bar - first, bars, again };
        heard.set(kind, again + 1);
        first += bars;
    }
    throw new RangeError(`Bar ${bar} is after the end of the song`);
}
