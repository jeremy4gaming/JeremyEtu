// How a score is written: notes, chords, melodies and rhythms, as text.
import { required } from '../../shared/required.ts';

/** How a bar is counted, in steps: a sixteenth in 4/4, an eighth in 12/8. */
export interface Meter {
    readonly bar: number;
    readonly beat: number;
    readonly eighth: number;
}
export const FOUR_FOUR: Meter = { bar: 16, beat: 4, eighth: 2 };
export const TWELVE_EIGHT: Meter = { bar: 12, beat: 3, eighth: 1 };

export interface Chord {
    /** From the root up, in semitones above C: the root, the third or what suspends it, the fifth, then the seventh. */
    readonly tones: readonly number[];
    readonly bass: number;
}
/** A note of a melody, and how many steps it lasts. */
export interface Written {
    readonly note: number;
    readonly length: number;
}
/** What a rhythm says of a step: nothing, a ghost, a note or an accent. */
export type Stroke = 0 | 1 | 2 | 3;

const LETTERS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 } as const;
const SIGNS = { '#': 1, b: -1 } as const;
const QUALITIES = {
    '': [0, 4, 7],
    m: [0, 3, 7],
    5: [0, 7],
    7: [0, 4, 7, 10],
    m7: [0, 3, 7, 10],
    maj7: [0, 4, 7, 11],
    m7b5: [0, 3, 6, 10],
    sus4: [0, 5, 7],
    '7sus4': [0, 5, 7, 10],
} as const;
const STROKES = { '.': 0, o: 1, x: 2, X: 3 } as const satisfies Record<string, Stroke>;

/** In semitones above C: « F# » is 6. */
export function pitchOf(name: string) {
    const letter = LETTERS[name[0] as keyof typeof LETTERS] as number | undefined;
    const sign = name.length > 1 ? (SIGNS[name[1] as keyof typeof SIGNS] as number | undefined) : 0;
    if (letter === undefined || sign === undefined || name.length > 2) throw new Error(`Not a note: ${name}`);
    return (letter + sign + 12) % 12;
}

/** As a MIDI number: « C4 » is 60. */
export const noteOf = (name: string) => pitchOf(name.slice(0, -1)) + 12 * (Number(name.at(-1)) + 1);

/** « Bm7 », « Asus4 », « C/D » for a C over a D. */
export function chordOf(symbol: string): Chord {
    const [, root = '', quality = '', bass = root] = /^([A-G][#b]?)([^/]*)(?:\/(.+))?$/.exec(symbol) ?? [];
    const steps = QUALITIES[quality as keyof typeof QUALITIES] as readonly number[] | undefined;
    if (!steps) throw new Error(`Not a chord: ${symbol}`);
    const from = pitchOf(root);
    return { tones: steps.map((step) => (from + step) % 12), bass: pitchOf(bass) };
}

export const rootOf = ({ tones: [root] }: Chord) => required(root, 'root');

const barsOf = (text: string) => text.split('|').map((bar) => bar.trim());

/** « D | Asus4 A »: the chord of each step. A bar is shared out equally between its chords. */
export function chordsOf(text: string, { bar }: Meter): readonly Chord[] {
    return barsOf(text).flatMap((symbols) => {
        const chords = symbols.split(/\s+/).map(chordOf);
        return Array.from({ length: bar }, (_, step) =>
            required(chords[Math.floor((step * chords.length) / bar)], text)
        );
    });
}

/** « D4:3 A4 _:4 »: for each step, the note that starts there. The lengths are in eighths, 1 when left out; _ is a rest. */
export function melodyOf(text: string, { bar, eighth }: Meter): readonly (Written | null)[] {
    return barsOf(text).flatMap((notes) => {
        const steps = notes.split(/\s+/).flatMap((written) => {
            const [name = '', eighths = '1'] = written.split(':');
            const length = Number(eighths) * eighth;
            const rests = Array.from({ length: length - 1 }, () => null);
            return [name === '_' ? null : { note: noteOf(name), length }, ...rests];
        });
        if (steps.length !== bar) throw new Error(`${steps.length} steps instead of ${bar}: ${notes}`);
        return steps;
    });
}

/** « X..x|x.x. »: one sign per step, one bar after the other. */
export function rhythmOf(text: string): readonly Stroke[] {
    return Array.from(text.replaceAll(/[\s|]/g, ''), (sign) => {
        const stroke = STROKES[sign as keyof typeof STROKES] as Stroke | undefined;
        if (stroke === undefined) throw new Error(`Not a rhythm: ${text}`);
        return stroke;
    });
}

/** Every note of a chord between two others, from the lowest up. */
export const ladderOf = ({ tones }: Chord, low: number, high: number) =>
    Array.from({ length: high - low + 1 }, (_, step) => low + step).filter((note) => tones.includes(note % 12));

/** The note of this pitch that is the nearest above `low`. */
export const above = (low: number, pitch: number) => low + ((((pitch - low) % 12) + 12) % 12);

/** How a section holds a chord: in the position that moves the least after the last one. */
export function voicingOf(chord: Chord, low: number, high: number, last: readonly number[] | null, voices = 3) {
    const ladder = ladderOf(chord, low, high);
    const middle = (low + high) / 2;
    const effort = (notes: readonly number[]) =>
        notes.reduce((sum, note, voice) => sum + Math.abs(note - (last?.[voice] ?? middle)), 0);
    let best: readonly number[] = ladder.slice(0, voices);
    for (let first = 1; first + voices <= ladder.length; first++) {
        const notes = ladder.slice(first, first + voices);
        if (effort(notes) < effort(best)) best = notes;
    }
    return best;
}
