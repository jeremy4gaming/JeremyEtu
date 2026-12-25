// What a part plays. A theme is a list of them: each one is a desk, with what it takes from the page (the melody, the
// chord, the bass) or a rhythm of its own, and when it is heard.
import { required } from '../../shared/required.ts';
import { DESKS, type Desk } from './desks.ts';
import { above, ladderOf, rhythmOf, voicingOf, type Chord, type Meter, type Stroke, type Written } from './notation.ts';

/** How much of the orchestra plays: 1 when the run is slow, 4 at its best. */
export type Level = 1 | 2 | 3 | 4;

/** A part of a piece, that the crest of an act opens. */
export interface Section {
    /** One for each step, all of the same length. */
    readonly chords: readonly Chord[];
    readonly melody: readonly (Written | null)[];
    readonly counter: readonly (Written | null)[];
}

/** Where the score is. */
export interface Moment {
    readonly section: Section;
    readonly meter: Meter;
    /** Since the start of the section. */
    readonly step: number;
    /** From 0, in the hollows, to 1: where the rider is. */
    readonly height: number;
}

export interface Sound {
    readonly note: number | null;
    /** In steps. */
    readonly length: number;
    /** In dB, over the gain of the part. */
    readonly force: number;
    readonly soft?: boolean;
}

/** When a part is heard. Without anything, always. */
interface When {
    /** The levels of its first and of its last entry. */
    readonly from?: Level;
    readonly to?: Level;
    /** The sections, as letters: « AC ». */
    readonly in?: string;
    /** Only while the board is on the sand, or only while it is not. */
    readonly on?: 'ground' | 'air';
    /** Only the first time that the piece goes through its sections, or only the second one, and so on in turn. */
    readonly pass?: 0 | 1;
    /** How many of the desk play it together. */
    readonly players?: number;
}
export interface Part extends When {
    readonly desk: Desk;
    /** In dB. */
    readonly gain: number;
    readonly play: (moment: Moment) => readonly Sound[];
}

type Register = readonly [low: number, high: number];

const NOTHING: readonly Sound[] = [];
const ACCENT: Stroke = 3;
/** Of a ghost, a note and an accent, in dB. */
const FORCES = [-Infinity, -11, -5, 0] as const;

/** A line of the page, `up` semitones above what is written. `top` is the highest note: the others go on without it. */
function line(
    name: 'melody' | 'counter',
    desk: Desk,
    gain: number,
    up: number,
    { top = Infinity, ...when }: Sung
): Part {
    const play = ({ section: { [name]: notes }, step, meter }: Moment) => {
        const found = notes[step % notes.length];
        if (!found || found.note + up > top) return NOTHING;
        return [{ note: found.note + up, length: found.length, force: step % meter.bar === 0 ? 1 : 0 }];
    };
    return { desk, gain, ...when, play };
}
type Sung = When & { top?: number };

export const melody = (desk: Desk, gain: number, up = 0, when: Sung = {}) => line('melody', desk, gain, up, when);
/** What answers the melody. */
export const counter = (desk: Desk, gain: number, up = 0, when: Sung = {}) => line('counter', desk, gain, up, when);

export const chordAt = ({ chords }: Section, step: number) => required(chords[step % chords.length], 'chord');

/** How many steps the chord of this one still lasts. */
export function chordLeft({ chords }: Section, step: number) {
    const from = step % chords.length;
    const chord = chords[from];
    let length = 1;
    while (chords[from + length] === chord) length++;
    return length;
}

/** The chord in the position that follows best from all those before it, since the start of the section. */
function voicingAt({ chords }: Section, step: number, [low, high]: Register, voices: number) {
    let held: readonly number[] | null = null;
    let last: Chord | null = null;
    for (const chord of chords.slice(0, (step % chords.length) + 1)) {
        if (chord !== last) held = voicingOf(chord, low, high, held, voices);
        last = chord;
    }
    return held ?? [];
}

/** Each chord, held for as long as it lasts. */
export const pad = (desk: Desk, gain: number, register: Register, when: When & { voices?: number } = {}): Part => ({
    desk,
    gain,
    ...when,
    play: ({ section, step }) => {
        if (step > 0 && chordAt(section, step - 1) === chordAt(section, step)) return NOTHING;
        const length = chordLeft(section, step);
        return voicingAt(section, step, register, when.voices ?? 3).map((note) => ({ note, length, force: 0 }));
    },
});

/** What a rhythm says of this step: how strong, how many strokes came before it in its bar, how long until the next. */
function strokeAt(rhythm: readonly Stroke[], desk: Desk, { step, meter, section }: Moment) {
    const at = step % rhythm.length;
    const stroke = rhythm[at] ?? 0;
    if (stroke === 0) return null;
    const count = rhythm.slice(at - (at % meter.bar), at).filter(Boolean).length;
    let length = 1;
    if (DESKS[desk].manner === 'damped') length = chordLeft(section, step);
    else while (rhythm[(at + length) % rhythm.length] === 0 && length < meter.bar) length++;
    return { accent: stroke === ACCENT, count, sound: { length, force: FORCES[stroke], soft: stroke === 1 } };
}

/** The whole chord, struck in a rhythm. */
export function stabs(
    desk: Desk,
    gain: number,
    register: Register,
    text: string,
    when: When & { voices?: number } = {}
): Part {
    const rhythm = rhythmOf(text);
    const play = (moment: Moment) => {
        const struck = strokeAt(rhythm, desk, moment);
        if (!struck) return NOTHING;
        const notes = voicingAt(moment.section, moment.step, register, when.voices ?? 3);
        return notes.map((note) => ({ note, ...struck.sound }));
    };
    return { desk, gain, ...when, play };
}

/** The bass of the chord in a rhythm, from `low` up. `degrees`, in turn: 1 for the bass, 5 for the fifth, 8 for the octave. */
export function bass(desk: Desk, gain: number, low: number, text: string, degrees = '1', when: When = {}): Part {
    const rhythm = rhythmOf(text);
    const play = (moment: Moment) => {
        const struck = strokeAt(rhythm, desk, moment);
        if (!struck) return NOTHING;
        const chord = chordAt(moment.section, moment.step);
        const root = above(low, chord.bass);
        const degree = degrees[struck.count % degrees.length];
        const fifth = above(root, required(chord.tones[2] ?? chord.tones[1], 'fifth'));
        // The fifth is under a root that is already high.
        const note = degree === '5' ? fifth - (fifth > low + 14 ? 12 : 0) : degree === '8' ? root + 12 : root;
        return [{ note, ...struck.sound }];
    };
    return { desk, gain, ...when, play };
}

/**
 * The notes of the chord one by one, in a rhythm. `shape` says which, in turn: 0 for the lowest one of the register. The
 * accents, or all the notes, go up and down with the rider.
 */
export function figure(
    desk: Desk,
    gain: number,
    [low, high]: Register,
    text: string,
    shape: string,
    when: When & { follow?: 'accents' | 'all' } = {}
): Part {
    const rhythm = rhythmOf(text);
    const degrees = Array.from(shape, Number);
    const play = (moment: Moment) => {
        const struck = strokeAt(rhythm, desk, moment);
        if (!struck) return NOTHING;
        const ladder = ladderOf(chordAt(moment.section, moment.step), low, high);
        const degree = degrees[struck.count % degrees.length] ?? 0;
        const follows = when.follow === 'all' || (when.follow === 'accents' && struck.accent);
        const rise = follows ? Math.round(moment.height * (ladder.length - 1 - Math.max(...degrees))) : 0;
        const note = ladder[Math.min(ladder.length - 1, degree + Math.max(0, rise))];
        return note === undefined ? NOTHING : [{ note, ...struck.sound }];
    };
    return { desk, gain, ...when, play };
}

/** A drum, in a rhythm. */
export function beat(desk: Desk, gain: number, text: string, when: When = {}): Part {
    const rhythm = rhythmOf(text);
    const play = (moment: Moment) => {
        const struck = strokeAt(rhythm, desk, moment);
        return struck ? [{ note: null, ...struck.sound }] : NOTHING;
    };
    return { desk, gain, ...when, play };
}
