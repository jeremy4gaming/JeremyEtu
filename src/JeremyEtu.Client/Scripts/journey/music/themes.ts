// The scores: eight bars of chords, a melody over the first four and an answer over the others.
import type { Timbre } from './instruments.ts';

/** Five notes, from the root up, as MIDI numbers. */
export type Chord = readonly [number, number, number, number, number];

export interface Theme {
    /** Of its landscape. */
    readonly id: string;
    readonly lead: Timbre;
    readonly counter: Timbre;
    /** In beats per minute, before what the speed adds. */
    readonly tempo: number;
    readonly chords: readonly Chord[];
    readonly melody: readonly (number | null)[];
    readonly answer: readonly (number | null)[];
    /** Above the root, an octave lower, at each step of a bar. */
    readonly bass: readonly number[];
    /** Which note of the chord the harp plays between two beats. */
    readonly offbeat: readonly number[];
}

/** Four bars of eight steps, in semitones above the root of the chord. A dot is a rest. */
const motif = (...bars: [string, string, string, string]) =>
    bars.flatMap((bar) => bar.split(' ').map((step) => (step === '.' ? null : Number(step))));

export const THEMES: readonly [Theme, ...Theme[]] = [
    // D - G - Bm - A, then D - G - Em - A: bright, with a short rising cadence.
    {
        id: 'aube-des-dunes',
        lead: 'trumpet',
        counter: 'flute',
        tempo: 144,
        chords: [
            [50, 57, 62, 66, 69],
            [43, 50, 55, 59, 62],
            [47, 54, 59, 62, 66],
            [45, 52, 57, 61, 64],
            [50, 57, 62, 66, 69],
            [43, 50, 55, 59, 62],
            [40, 47, 52, 55, 59],
            [45, 52, 57, 61, 64],
        ],
        melody: motif(
            '12 . 16 19 . 24 19 16',
            '12 16 . 19 21 . 19 16',
            '19 24 . 20 19 . 15 14',
            '16 . 19 16 14 12 . 19'
        ),
        answer: motif(
            '24 . 21 19 16 19 . 21',
            '19 21 . 24 26 . 24 21',
            '19 . 15 14 15 19 21 .',
            '24 21 19 . 16 14 12 .'
        ),
        bass: [0, 0, 7, 12, 0, 7, 12, 7],
        offbeat: [2, 3, 4, 3],
    },
    // Bb - Eb - Gm - F, then Bb - Eb - Cm - F.
    {
        id: 'les-falaises-roses',
        lead: 'horn',
        counter: 'trumpet',
        tempo: 140,
        chords: [
            [46, 53, 58, 62, 65],
            [39, 46, 51, 55, 58],
            [43, 50, 55, 58, 62],
            [41, 48, 53, 57, 60],
            [46, 53, 58, 62, 65],
            [39, 46, 51, 55, 58],
            [36, 43, 48, 51, 55],
            [41, 48, 53, 57, 60],
        ],
        melody: motif(
            '12 19 24 21 19 16 19 .',
            '12 16 19 24 21 19 16 .',
            '19 20 24 20 19 15 14 12',
            '14 16 19 21 19 16 12 .'
        ),
        answer: motif(
            '24 21 19 16 19 21 24 .',
            '19 21 24 26 24 21 19 .',
            '15 19 21 24 21 19 15 14',
            '19 16 14 12 14 16 12 .'
        ),
        bass: [0, 0, 7, 10, 0, 7, 12, 7],
        offbeat: [2, 3, 4, 3],
    },
    // E - A - C#m - B, then E - A - F#m - B. The flute sings high: its recordings do not reach below D4.
    {
        id: 'jardins-du-ciel',
        lead: 'flute',
        counter: 'trumpet',
        tempo: 136,
        chords: [
            [52, 59, 64, 68, 71],
            [45, 52, 57, 61, 64],
            [49, 56, 61, 64, 68],
            [47, 54, 59, 63, 66],
            [52, 59, 64, 68, 71],
            [45, 52, 57, 61, 64],
            [42, 49, 54, 57, 61],
            [47, 54, 59, 63, 66],
        ],
        melody: motif(
            '31 28 31 36 33 31 28 .',
            '24 28 31 33 36 33 31 .',
            '27 31 32 36 32 31 27 26',
            '24 26 28 31 33 31 28 .'
        ),
        answer: motif(
            '36 38 36 33 31 28 31 .',
            '31 33 36 33 31 28 26 .',
            '24 27 31 33 36 33 31 27',
            '31 28 26 24 26 28 24 .'
        ),
        bass: [0, 0, 7, 12, 0, 7, 12, 7],
        offbeat: [2, 3, 4, 3],
    },
    // Am - F - C - G, then Am - F - Dm - E, whose G# leads back to A. Slower, with more space than the others. The
    // violin sighs down from A4 and rises again, always above its lowest string; the last bar ends on G#-A-G#.
    {
        id: 'arches-de-lune',
        lead: 'strings',
        counter: 'flute',
        tempo: 128,
        chords: [
            [45, 52, 57, 60, 64],
            [41, 48, 53, 57, 60],
            [48, 55, 60, 64, 67],
            [43, 50, 55, 59, 62],
            [45, 52, 57, 60, 64],
            [41, 48, 53, 57, 60],
            [38, 45, 50, 53, 57],
            [40, 47, 52, 56, 59],
        ],
        melody: motif('24 . 19 15 . 12 14 .', '16 . 19 24 . 23 19 .', '. 19 . 24 23 . 19 .', '19 . 16 14 16 . 19 .'),
        answer: motif('12 15 19 . 24 19 . 17', '24 . 21 19 . 16 19 .', '24 . 27 . 26 24 . 21', '19 . 24 . 28 29 28 .'),
        // The root held through half a bar, then the octave and the fifth.
        bass: [0, 0, 0, 7, 0, 7, 12, 7],
        // The harp comes down instead of going up.
        offbeat: [4, 3, 2, 3],
    },
    // The end of the Voyage. G - Bm - C - G, then Em - C - D - G: the D of the dunes, now a step on the way to G, where
    // the phrase comes to rest. The flute opens on the rising notes of the dunes, and the answer sinks back to G.
    {
        id: 'aube-retrouvee',
        lead: 'flute',
        counter: 'harp',
        tempo: 132,
        chords: [
            [43, 50, 55, 59, 62],
            [47, 54, 59, 62, 66],
            [48, 55, 60, 64, 67],
            [43, 50, 55, 59, 62],
            [40, 47, 52, 55, 59],
            [48, 55, 60, 64, 67],
            [50, 57, 62, 66, 69],
            [43, 50, 55, 59, 62],
        ],
        melody: motif('19 . 24 . 28 . 26 28', '27 . 24 . 19 . 22 .', '19 . 24 . 28 26 24 .', '28 . 26 . 24 . . .'),
        answer: motif('31 . 27 . 36 . 34 .', '24 . 28 . 31 . 28 .', '28 . 26 24 . 19 . 16', '28 26 24 . . . . .'),
        // The root, then up to the fifth and the octave, and back.
        bass: [0, 0, 0, 7, 12, 7, 7, 0],
        // The harp hovers between the third and the fifth.
        offbeat: [2, 4, 3, 4],
    },
];

/** A landscape without a score of its own has that of the dunes. */
export const themeOf = (id: string) => THEMES.find((theme) => theme.id === id) ?? THEMES[0];
