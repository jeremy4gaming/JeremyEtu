import type { Chord, LineNote, PatternNote } from './types.ts';
import { required } from '../../shared/required.ts';

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pitchClass = (letter: string): number => required(PC[letter], `PC[${letter}]`);
const groupOf = (match: RegExpExecArray, index: number): string => required(match[index], `match[${index}]`);

function noteNumber(name: string): number | null {
    const match = /^([A-G])([#b]?)(-?\d)$/.exec(name);
    if (!match) return null;
    const accidental = groupOf(match, 2);
    return (
        (Number(groupOf(match, 3)) + 1) * 12 +
        pitchClass(groupOf(match, 1)) +
        (accidental === '#' ? 1 : accidental === 'b' ? -1 : 0)
    );
}

// Four tones per chord: root, third, fifth, colour (7th, 6th, 9th or 4th).
const QUALITY: Record<string, number[]> = {
    '': [0, 4, 7, 14],
    m: [0, 3, 7, 14],
    maj7: [0, 4, 7, 11],
    m7: [0, 3, 7, 10],
    7: [0, 4, 7, 10],
    sus4: [0, 5, 7, 10],
    sus2: [0, 2, 7, 12],
    add9: [0, 4, 7, 14],
    6: [0, 4, 7, 9],
    m9: [0, 3, 7, 14],
    m6: [0, 3, 7, 9],
    '7sus4': [0, 5, 7, 10],
    m7b5: [0, 3, 6, 10],
    // A bare fifth: the "third" slot doubles the root so stingers and effects stay open.
    5: [0, 12, 7, 19],
};

export function parseChord(symbol: string): Chord {
    const match = /^([A-G])([#b]?)([^/]*)(?:\/([A-G])([#b]?))?$/.exec(symbol);
    if (!match) throw new Error(`Unknown chord ${symbol}`);
    const quality = groupOf(match, 3);
    if (!(quality in QUALITY)) throw new Error(`Unknown chord ${symbol}`);
    const root = (pitchClass(groupOf(match, 1)) + (match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0) + 12) % 12;
    const bassLetter = match[4];
    const bass = bassLetter
        ? (pitchClass(bassLetter) + (match[5] === '#' ? 1 : match[5] === 'b' ? -1 : 0) + 12) % 12
        : root;
    const intervals = required(QUALITY[quality], `QUALITY[${quality}]`);
    return { symbol, root, bass, intervals, tones: intervals.map((interval) => (root + interval) % 12) };
}

// ---------------------------------------------------------------------------------
// Patterns and lines
// ---------------------------------------------------------------------------------
// A pattern is one character per step: '.' rest, '-' holds the previous note, anything
// else starts a note (bass: r 3 5 7 8, `a`/`A` a scale step below/above the next bar's root ·
// arpeggio: digit = chord-tone index, 4+ is the octave above · drums and stabs: x normal,
// X accent, o ghost). A line is written in note names with a
// duration in steps: "C5:2 D5:4 r:10".
export function parseLine(text: string, grid: number): LineNote[] {
    const notes: LineNote[] = [];
    let step = 0;
    for (const token of text.trim().split(/\s+/)) {
        const parts = token.split(':');
        const name = required(parts[0], 'token name');
        const dur = Number(parts[1]);
        if (!Number.isInteger(dur) || dur < 1) throw new Error(`Bad duration in "${text}"`);
        if (name !== 'r') {
            const midi = noteNumber(name);
            if (midi === null) throw new Error(`Bad note ${name}`);
            notes.push({ step, midi, dur });
        }
        step += dur;
    }
    if (step !== grid) throw new Error(`Bar "${text}" has ${step} steps, expected ${grid}`);
    return notes;
}

export function parsePattern(text: string, grid: number): PatternNote[] {
    if (text.length !== grid) throw new Error(`Pattern "${text}" has ${text.length} steps, expected ${grid}`);
    const notes: PatternNote[] = [];
    for (let step = 0; step < grid; step++) {
        const token = required(text[step], 'pattern token');
        if (token === '.' || token === '-') continue;
        let dur = 1;
        while (text[step + dur] === '-') dur++;
        notes.push({ step, token, dur });
    }
    return notes;
}
