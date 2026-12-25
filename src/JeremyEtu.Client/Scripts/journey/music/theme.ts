// What a theme is, once its text has been read.
import { required } from '../../shared/required.ts';
import { chordsOf, melodyOf, pitchOf, type Meter } from './notation.ts';
import type { Part, Section } from './parts.ts';

export { chordAt, chordLeft } from './parts.ts';

export interface Theme {
    /** Of its landscape. */
    readonly id: string;
    /** In beats per minute, for a slow rider and for a fast one. */
    readonly tempo: readonly [slow: number, fast: number];
    readonly meter: Meter;
    /** In semitones above C, from its tonic up. */
    readonly scale: readonly number[];
    readonly home: number;
    readonly sections: readonly [Section, Section, Section];
    readonly parts: readonly Part[];
}

type Text = Readonly<Record<keyof Section, string>>;
interface Score extends Omit<Theme, 'scale' | 'home' | 'sections'> {
    readonly scale: string;
    readonly sections: readonly [Text, Text, Text];
}

/** Each crest opens the next section: a theme, its other side, and what makes one long for its return. */
export function compose({ scale, sections: [first, second, third], meter, ...score }: Score): Theme {
    const read = ({ chords, melody, counter }: Text): Section => ({
        chords: chordsOf(chords, meter),
        melody: melodyOf(melody, meter),
        counter: melodyOf(counter, meter),
    });
    const notes = scale.split(' ').map(pitchOf);
    const home = required(notes[0], 'home');
    return { ...score, meter, scale: notes, home, sections: [read(first), read(second), read(third)] };
}

export const sectionOf = ({ theme, section }: { theme: Theme; section: number }) =>
    required(theme.sections[section], 'section');
