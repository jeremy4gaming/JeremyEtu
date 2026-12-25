// What the scores say of each step, an eighth: the notes, whatever the speed or the volume.
import { clamp01 } from '../../shared/math.ts';
import { required } from '../../shared/required.ts';
import type { Chord, Theme } from './themes.ts';

export const STEPS_PER_BAR = 8;

export interface StepNotes {
    chord: Chord;
    bar: number;
    beat: number;
    /** Of the melody. Null is a rest, here and below. */
    lead: number | null;
    bass: number;
    /** The harp between two beats. */
    offbeat: number;
    /** The harp on the beats: with the offbeats, it makes one line of eighths. */
    arpeggio: number | null;
    /** A high violin, two notes a bar. */
    descant: number | null;
    /** A short answer in the rests of the melody, away from the descant and from the counterpoint. */
    fill: number | null;
}

// Which note of the chord, and how far above it, on each of the four beats.
const ARPEGGIO = [
    [1, 0],
    [4, 0],
    [2, 12],
    [2, 0],
] as const;

const at = <T>(list: readonly T[], index: number) => required(list[index], 'score');

export const chordAt = (theme: Theme, bar: number) => at(theme.chords, bar % theme.chords.length);

/** The scores are written in major: over a minor chord, the tenth of the melody comes down with the third. */
function melodyNote(chord: Chord, offset: number) {
    const minor = chord[3] - chord[2] === 3;
    return chord[0] + offset - (minor && offset === 16 ? 1 : 0);
}

export function notesAt(theme: Theme, step: number): StepNotes {
    const bar = Math.floor(step / STEPS_PER_BAR);
    const beat = step % STEPS_PER_BAR;
    const chord = chordAt(theme, bar);
    const phrase = bar % 8 < 4 ? theme.melody : theme.answer;
    const offset = phrase[step % phrase.length] ?? null;
    const [tone, above] = at(ARPEGGIO, beat >> 1);
    const strong = beat % 4 === 0;
    return {
        chord,
        bar,
        beat,
        lead: offset === null ? null : melodyNote(chord, offset),
        bass: chord[0] - 12 + at(theme.bass, beat),
        offbeat: at(chord, at(theme.offbeat, beat >> 1)),
        arpeggio: beat % 2 === 0 ? chord[tone] + above : null,
        descant: strong ? chord[beat === 0 ? 3 : 4] + 12 : null,
        fill: offset === null && !strong && beat % 4 !== 3 ? chord[beat % 2 ? 3 : 4] + 12 : null,
    };
}

/** From 0 to 1: how much the speed drives the score. */
export const driveOf = (speed: number) => clamp01((speed - 7) / 10);

/** The length of a step, in seconds. The speed adds up to 22 beats per minute. */
export const pulseOf = (tempo: number, drive: number) => 60 / (tempo + drive * 22) / 2;
