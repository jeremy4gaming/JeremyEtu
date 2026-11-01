import type { Chord, LineNote, PatternNote } from './types.ts';

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function noteNumber(name: string): number | null {
    const match = /^([A-G])([#b]?)(-?\d)$/.exec(name);
    if (!match) return null;
    return (Number(match[3]) + 1) * 12 + PC[match[1]] + (match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0);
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
};

export function parseChord(symbol: string): Chord {
    const match = /^([A-G])([#b]?)([^/]*)(?:\/([A-G])([#b]?))?$/.exec(symbol);
    if (!match || !(match[3] in QUALITY)) throw new Error(`Unknown chord ${symbol}`);
    const root = (PC[match[1]] + (match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0) + 12) % 12;
    const bass = match[4] ? (PC[match[4]] + (match[5] === '#' ? 1 : match[5] === 'b' ? -1 : 0) + 12) % 12 : root;
    const intervals = QUALITY[match[3]];
    return { symbol, root, bass, intervals, tones: intervals.map((interval) => (root + interval) % 12) };
}

// ---------------------------------------------------------------------------------
// Patterns and lines
// ---------------------------------------------------------------------------------
// A pattern is one character per step: '.' rest, '-' holds the previous note, anything
// else starts a note (bass: r 5 8 3 · arpeggio: digit = chord-tone index, 4+ is the octave
// above · drums: x normal, X accent, o ghost). A line is written in note names with a
// duration in steps: "C5:2 D5:4 r:10".
export function parseLine(text: string, grid: number): LineNote[] {
    const notes: LineNote[] = [];
    let step = 0;
    for (const token of text.trim().split(/\s+/)) {
        const [name, length] = token.split(':');
        const dur = Number(length);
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
        const token = text[step];
        if (token === '.' || token === '-') continue;
        let dur = 1;
        while (text[step + dur] === '-') dur++;
        notes.push({ step, token, dur });
    }
    return notes;
}
