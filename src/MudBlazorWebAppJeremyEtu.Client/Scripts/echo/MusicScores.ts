// Original compositions for Échos, written as data. Nothing here is borrowed: every
// progression, motif and rhythm was written for this game. The module is pure (no Web
// Audio, no randomness: humanisation is a hash of position), so a score always plays
// the same way and can be tested in Node.
//
// Form. Each score is a loop of bars made of sections. A bar is a grid of steps
// (16 sixteenths, or 12 triplet eighths for the rolling 12/8 feel). Parts are
// grouped in four LAYERS that fade in with intensity:
//   0 pad + bass + motif   1 plucks / arpeggios   2 drums   3 lead + counter-melody
// Cadence scores add a one-off count-in bar (the level's 4-beat lead-in) before the loop.

export type LinePart = 'motif' | 'lead' | 'counter';
export type ScoreSection = {
    name: string;
    chords: string;
    bass?: string | string[];
    pluck?: string | string[];
    drums?: string | null;
    fill?: boolean;
    motif?: (string | null)[];
    lead?: (string | null)[];
    counter?: (string | null)[];
};
export type ScorePatterns = {
    bass: Record<string, string>;
    pluck: Record<string, string>;
    drums: Record<string, Record<string, string>>;
};
export interface ScoreData {
    id: string;
    title: string;
    bpm: number;
    grid: number;
    introBars: number;
    tonic: number;
    minor: boolean;
    ambient: string;
    ambientLevel?: number;
    defaultIntensity: number;
    scale: number[];
    extra?: number[];
    arpBase: number;
    swing?: number;
    layers?: Record<string, number>;
    mix?: Record<string, number>;
    instruments: Record<string, string>;
    count?: { chord: string; accent: number };
    patterns: ScorePatterns;
    sections: ScoreSection[];
}
export type LineNote = { step: number; midi: number; dur: number };
export type PatternNote = { step: number; token: string; dur: number };
export type Chord = { symbol: string; root: number; bass: number; intervals: number[]; tones: number[] };
export type CompiledSection = {
    name: string;
    startBar: number;
    bars: number;
    source: ScoreSection;
    lines: Partial<Record<LinePart, (LineNote[] | null)[]>>;
    drums: Record<string, PatternNote[]> | null;
};
export type MusicScore = Omit<ScoreData, 'sections'> & {
    sections: CompiledSection[];
    chords: Chord[];
    sectionOfBar: number[];
    voicings: number[][];
    parsed: { bass: Record<string, PatternNote[]>; pluck: Record<string, PatternNote[]> };
    bars: number;
    layerOf: Record<string, number>;
    stepsPerBeat: number;
    stepSeconds: number;
    introSteps: number;
    loopSteps: number;
};
export type ScoreEventFields = {
    midi?: number;
    dur?: number;
    vel?: number;
    token?: string;
    accent?: boolean;
    notes?: number[];
    count?: boolean;
    resumed?: boolean;
};
export type ScoreEvent = ScoreEventFields & { part: string; layer: number; vel: number; delay: number };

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

function parseChord(symbol: string): Chord {
    const match = /^([A-G])([#b]?)([^/]*)(?:\/([A-G])([#b]?))?$/.exec(symbol);
    if (!match || !(match[3] in QUALITY)) throw new Error(`Unknown chord ${symbol}`);
    const root = (PC[match[1]] + (match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0) + 12) % 12;
    const bass = match[4] ? (PC[match[4]] + (match[5] === '#' ? 1 : match[5] === 'b' ? -1 : 0) + 12) % 12 : root;
    const intervals = QUALITY[match[3]];
    return { symbol, root, bass, intervals, tones: intervals.map((interval) => (root + interval) % 12) };
}

const bassMidi = (pc: number): number => (pc < 9 ? 36 + pc : 24 + pc);
const nearest = (pc: number, target: number): number => target + ((((pc - target) % 12) + 18) % 12) - 6;

function voicePad(chord: Chord, previous: number[] | null): number[] {
    const targets = [57, 62, 67, 72];
    const base = chord.tones.map((pc, index) => nearest(pc, targets[index]));
    let best: number[] | null = null;
    let bestCost = Infinity;
    for (let mask = 0; mask < 81; mask++) {
        let rest = mask;
        const notes = base.map((note) => {
            const shifted = note + ((rest % 3) - 1) * 12;
            rest = Math.floor(rest / 3);
            return shifted;
        });
        notes.sort((a, b) => a - b);
        if (notes[0] < 55 || notes[3] > 79 || notes[3] - notes[0] > 22 || new Set(notes).size < 4) continue;
        const mean = (notes[0] + notes[1] + notes[2] + notes[3]) / 4;
        const cost = previous
            ? notes.reduce((sum, note, index) => sum + Math.abs(note - previous[index]), 0) + Math.abs(mean - 66) * 0.2
            : Math.abs(mean - 66);
        if (cost < bestCost) {
            bestCost = cost;
            best = notes;
        }
    }
    return best ?? base.toSorted((a, b) => a - b);
}

// ---------------------------------------------------------------------------------
// Patterns and lines
// ---------------------------------------------------------------------------------
// A pattern is one character per step: '.' rest, '-' holds the previous note, anything
// else starts a note (bass: r 5 8 3 · arpeggio: digit = chord-tone index, 4+ is the octave
// above · drums: x normal, X accent, o ghost). A line is written in note names with a
// duration in steps: "C5:2 D5:4 r:10".
function parseLine(text: string, grid: number): LineNote[] {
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

function parsePattern(text: string, grid: number): PatternNote[] {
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

// ---------------------------------------------------------------------------------
// The compositions
// ---------------------------------------------------------------------------------
const LINE_PARTS: LinePart[] = ['motif', 'lead', 'counter'];
const LAYER_DEFAULT: Record<string, number> = {
    pad: 0,
    bass: 0,
    motif: 0,
    pluck: 1,
    lead: 3,
    counter: 3,
    kick: 2,
    snare: 2,
    hat: 2,
    shaker: 2,
    wood: 2,
    tom: 2,
};

// Jardins: F major, warm and open, a dawn that slowly lifts. 96 BPM. 32 bars:
// intro 4 · A 8 · B 8 · bridge 4 · A' 8. Plucked strings and breath.
const JARDINS: ScoreData = {
    id: 'jardins',
    title: 'Les jardins suspendus',
    bpm: 96,
    grid: 16,
    introBars: 0,
    tonic: 53,
    minor: false,
    ambient: 'wind',
    defaultIntensity: 0.3,
    scale: [5, 7, 9, 10, 0, 2, 4],
    arpBase: 57,
    instruments: { pluck: 'pluck', motif: 'kalimba', lead: 'flute', counter: 'bell' },
    patterns: {
        bass: { calm: 'r---------5-----', flow: 'r-----r---5-r---' },
        pluck: { a: '0.2.1.2.3.2.1.2.', b: '0.1.2.3.4.3.2.1.', c: '0..2..1..2..3.2.' },
        drums: {
            soft: { kick: 'X.......x.......', hat: 'x.o.x.o.x.o.x.o.', shaker: '..o...o...o...o.' },
            groove: {
                kick: 'X.....x.x.......',
                snare: '....x.......x...',
                hat: 'x.x.x.x.x.x.x.x.',
                shaker: '.o.o.o.o.o.o.o.o',
                wood: '......o.......o.',
            },
        },
    },
    sections: [
        {
            name: 'intro',
            chords: 'Fadd9 Fmaj7 Bbmaj7 C',
            bass: 'calm',
            pluck: 'c',
            drums: null,
            motif: ['r:4 C5:4 D5:4 F5:4', 'A5:8 G5:4 F5:4', 'D5:8 C5:4 Bb4:4', 'G4:4 C5:4 E5:8'],
        },
        {
            name: 'A',
            chords: 'Fmaj7 Bbmaj7 Gm7 C Fmaj7 Am7 Bbmaj7 Csus4',
            bass: ['calm', 'calm', 'flow', 'flow'],
            pluck: ['a', 'b'],
            drums: 'soft',
            lead: [
                'r:2 C5:2 D5:4 F5:8',
                'D5:6 C5:2 Bb4:4 A4:4',
                'r:4 G4:2 Bb4:2 D5:4 C5:4',
                'E5:6 D5:2 C5:8',
                'r:2 C5:2 D5:4 F5:4 A5:4',
                'G5:6 E5:2 C5:8',
                'D5:4 F5:4 A5:4 G5:2 F5:2',
                'E5:2 D5:2 C5:4 G4:8',
            ],
        },
        {
            name: 'B',
            chords: 'Dm7 Bbmaj7 F/A Gm7 Dm7 Bbmaj7 Gm7 C',
            bass: 'flow',
            pluck: ['b', 'a', 'c'],
            drums: 'groove',
            lead: [
                'A4:4 D5:4 F5:6 E5:2',
                'D5:8 F5:4 E5:2 D5:2',
                'C5:6 D5:2 C5:4 A4:4',
                'Bb4:4 D5:4 G5:6 F5:2',
                'A5:6 F5:2 D5:8',
                'F5:4 D5:4 C5:4 Bb4:4',
                'D5:6 Bb4:2 G4:4 F4:4',
                'C5:4 E5:4 G5:8',
            ],
            counter: [null, 'F4:2 A4:2 C5:4 r:8', null, 'D4:2 F4:2 Bb4:4 r:8', null, null, null, 'G4:2 C5:2 E5:4 r:8'],
        },
        {
            name: 'bridge',
            chords: 'Bbmaj7 Am7 Gm7 Csus4',
            bass: 'calm',
            pluck: 'c',
            drums: null,
            motif: ['r:16', 'r:16', 'r:16', 'r:16'],
            lead: ['D5:12 C5:4', 'E5:12 D5:4', 'D5:8 Bb4:4 G4:4', 'G4:8 C5:4 D5:2 E5:2'],
            counter: ['F4:16', 'E4:16', 'D4:16', 'C4:16'],
        },
        {
            name: "A'",
            chords: 'Fmaj7 Bbmaj7 Gm7 C Fmaj7 Bbmaj7 Gm7 C',
            bass: ['calm', 'flow', 'flow', 'flow'],
            pluck: ['a', 'b'],
            drums: 'groove',
            fill: true,
            lead: [
                'r:2 C5:2 D5:4 F5:6 G5:2',
                'A5:6 G5:2 F5:4 D5:4',
                'r:4 G4:2 Bb4:2 D5:4 G5:4',
                'E5:6 D5:2 C5:8',
                'r:2 C5:2 D5:4 F5:4 A5:4',
                'A5:8 F5:4 D5:4',
                'G5:8 F5:4 D5:4',
                'C5:8 r:8',
            ],
            counter: [null, 'F4:2 A4:2 D5:4 r:8', null, 'G4:2 C5:2 E5:4 r:8', null, 'F4:2 A4:2 D5:4 r:8', null, null],
        },
    ],
};

// Marées: D dorian, a rolling 12/8 groove at 112 BPM (12 triplet steps per bar).
// 32 bars: intro 4 · A 8 · B 8 · bridge 4 · A' 8. Mallets and soft brass-like breath.
const MAREES: ScoreData = {
    id: 'marees',
    title: 'La fabrique des marées',
    bpm: 112,
    grid: 12,
    introBars: 0,
    tonic: 50,
    minor: true,
    ambient: 'water',
    defaultIntensity: 0.3,
    scale: [2, 4, 5, 7, 9, 11, 0],
    arpBase: 57,
    instruments: { pluck: 'pluck', motif: 'marimba', lead: 'marimba', counter: 'flute' },
    patterns: {
        bass: { calm: 'r-----5-----', flow: 'r--.--r-5-8-', roll: 'r--r--5--r5-' },
        pluck: { a: '021321021321', b: '0.2.1.3.2.1.', c: '0..2..1..3..' },
        drums: {
            roll: { kick: 'X.....x.....', shaker: 'xooxooxooxoo', wood: '..x..o..x..o' },
            drive: {
                kick: 'X.....x..x..',
                snare: '...o.....x..',
                shaker: 'xooxooxooxoo',
                wood: '..x..o..x..o',
                tom: '......x.....',
            },
        },
    },
    sections: [
        {
            name: 'intro',
            chords: 'Dm9 Dm9 G6 Am7',
            bass: 'calm',
            pluck: 'c',
            drums: null,
            motif: ['r:6 A4:3 D5:3', 'F5:6 E5:3 D5:3', 'B4:6 G4:3 B4:3', 'C5:6 E5:6'],
        },
        {
            name: 'A',
            chords: 'Dm9 G6 Dm9 Am7 Cmaj7 G6 Em7 Am7',
            bass: ['calm', 'flow', 'flow', 'roll'],
            pluck: ['a', 'b'],
            drums: 'roll',
            lead: [
                'A4:2 B4:1 C5:3 A4:3 D5:3',
                'D5:3 B4:3 G4:3 A4:3',
                'F5:2 E5:1 D5:3 A4:3 D5:3',
                'E5:6 C5:3 A4:3',
                'E5:2 G5:1 E5:3 C5:3 E5:3',
                'D5:2 E5:1 G5:3 B4:3 D5:3',
                'B4:3 D5:3 E5:3 G5:3',
                'A5:6 E5:3 C5:3',
            ],
        },
        {
            name: 'B',
            chords: 'Fmaj7 Cmaj7 G6 Dm7 Fmaj7 Cmaj7 Em7 Am7',
            bass: 'roll',
            pluck: ['a', 'b'],
            drums: 'drive',
            lead: [
                'C5:3 F5:3 A5:3 G5:3',
                'G5:6 E5:3 D5:3',
                'D5:3 G5:3 B5:3 A5:3',
                'A5:6 F5:3 D5:3',
                'A5:3 F5:3 C5:3 F5:3',
                'G5:3 E5:3 C5:6',
                'B4:3 E5:3 G5:3 D5:3',
                'E5:6 C5:3 A4:3',
            ],
            counter: [null, 'E4:12', null, 'F4:12', null, 'G4:12', null, 'E4:12'],
        },
        {
            name: 'bridge',
            chords: 'Em7 Am7 Cmaj7 G6',
            bass: 'calm',
            pluck: 'c',
            drums: null,
            motif: ['r:12', 'r:12', 'r:12', 'r:12'],
            lead: ['E5:6 B4:6', 'C5:6 A4:6', 'G4:6 C5:3 E5:3', 'D5:6 B4:6'],
            counter: ['G4:12', 'E4:12', 'E4:12', 'D4:12'],
        },
        {
            name: "A'",
            chords: 'Dm9 G6 Dm9 Am7 Cmaj7 G6 Am7 Am7',
            bass: ['calm', 'flow', 'roll', 'roll'],
            pluck: ['a', 'b'],
            drums: 'drive',
            fill: true,
            lead: [
                'A4:2 B4:1 C5:3 D5:3 F5:3',
                'D5:3 G5:3 B4:3 D5:3',
                'F5:2 E5:1 D5:3 A4:3 D5:3',
                'E5:3 C5:3 A4:6',
                'G5:3 E5:3 C5:3 E5:3',
                'D5:2 E5:1 G5:3 B4:3 D5:3',
                'C5:3 E5:3 A5:3 G5:3',
                'E5:6 r:6',
            ],
            counter: ['F4:12', 'D4:12', 'F4:12', 'E4:12', 'G4:12', 'D4:12', 'E4:12', 'C4:12'],
        },
    ],
};

// Orage: A minor, glassy arpeggios and a driving pulse at 128 BPM.
// 32 bars: intro 4 · A 8 · B 8 · bridge 4 · A' 8. The E chord keeps the leading tone.
const ORAGE: ScoreData = {
    id: 'orage',
    title: 'La constellation d’orage',
    bpm: 128,
    grid: 16,
    introBars: 0,
    tonic: 57,
    minor: true,
    ambient: 'night',
    defaultIntensity: 0.3,
    scale: [9, 11, 0, 2, 4, 5, 7],
    extra: [8],
    arpBase: 60,
    instruments: { pluck: 'bell', motif: 'bell', lead: 'flute', counter: 'bell' },
    patterns: {
        bass: { calm: 'r-------5-------', flow: 'r-r-r-r-r-r-5-8-', drive: 'r-r-r-5-r-r-8-5-' },
        pluck: { a: '0.1.2.3.2.1.0.1.', b: '0123432101234321', c: '0.1.2.3.4.3.2.1.' },
        drums: {
            pulse: { kick: 'X.......X...x...', hat: 'x.x.x.x.x.x.x.x.', shaker: '..o...o...o...o.' },
            drive: {
                kick: 'X..x..x.X..x....',
                snare: '....X.......X...',
                hat: 'xoxoxoxoxoxoxoxo',
                shaker: '..o...o...o...o.',
                tom: '..............x.',
            },
        },
    },
    sections: [
        {
            name: 'intro',
            chords: 'Am Am Fmaj7 E',
            bass: 'calm',
            pluck: 'c',
            drums: null,
            motif: ['r:4 E5:4 A5:8', 'G5:4 E5:4 C5:8', 'A5:8 F5:8', 'G#5:8 B4:8'],
        },
        {
            name: 'A',
            chords: 'Am C Fmaj7 E Am G Fmaj7 E',
            bass: ['calm', 'flow'],
            pluck: ['a', 'c'],
            drums: 'pulse',
            lead: [
                'A4:4 E5:4 A5:8',
                'G5:6 E5:2 C5:8',
                'A5:4 G5:4 E5:4 C5:4',
                'B4:8 G#4:4 E5:4',
                'A4:4 E5:4 A5:4 G5:4',
                'D5:6 B4:2 G4:8',
                'A4:4 C5:4 E5:4 A5:4',
                'E5:8 B4:4 G#4:4',
            ],
        },
        {
            name: 'B',
            chords: 'Fmaj7 C G Am Fmaj7 C Dm7 E',
            bass: 'drive',
            pluck: ['b', 'a'],
            drums: 'drive',
            lead: [
                'C5:4 F5:4 A5:8',
                'G5:4 E5:4 C5:8',
                'D5:4 G5:4 A5:4 G5:4',
                'A5:8 E5:4 C5:4',
                'A4:4 C5:4 F5:4 A5:4',
                'G5:4 E5:4 D5:4 C5:4',
                'A5:6 F5:2 D5:8',
                'B4:4 G#4:4 B4:4 E5:4',
            ],
            counter: [
                null,
                'E4:2 G4:2 C5:4 r:8',
                null,
                'E4:2 A4:2 C5:4 r:8',
                null,
                'E4:2 G4:2 C5:4 r:8',
                null,
                'G#4:4 B4:4 E5:8',
            ],
        },
        {
            name: 'bridge',
            chords: 'Fmaj7 Dm7 Am7 E',
            bass: 'calm',
            pluck: 'c',
            drums: null,
            motif: ['r:16', 'r:16', 'r:16', 'r:16'],
            counter: ['A4:8 C5:8', 'D5:8 F5:8', 'E5:8 C5:8', 'B4:8 G#4:8'],
            lead: ['C5:16', 'D5:16', 'E5:16', 'B4:16'],
        },
        {
            name: "A'",
            chords: 'Am C Fmaj7 E Am G Fmaj7 E',
            bass: ['flow', 'drive'],
            pluck: ['b', 'a'],
            drums: 'drive',
            fill: true,
            lead: [
                'A4:4 E5:4 A5:8',
                'G5:6 E5:2 C5:8',
                'A5:4 G5:4 E5:4 C5:4',
                'B4:8 G#4:4 E5:4',
                'A4:4 E5:4 A5:4 G5:4',
                'D5:6 B4:2 G4:8',
                'A4:4 C5:4 E5:4 A5:4',
                'E5:8 B4:4 G#4:4',
            ],
            counter: [
                null,
                'E4:2 G4:2 C5:4 r:8',
                null,
                'G#4:2 B4:2 E5:4 r:8',
                null,
                'D4:2 G4:2 B4:4 r:8',
                null,
                'G#4:4 B4:4 E5:8',
            ],
        },
    ],
};

// La galerie: G major, almost nothing. A music box over a soft pad, no pulse to follow.
// 16 bars: intro 4 · A 4 · B 4 · A' 4. It loops, and the intensity only adds breath.
const GALERIE: ScoreData = {
    id: 'galerie',
    title: 'La galerie des voix',
    bpm: 96,
    grid: 16,
    introBars: 0,
    tonic: 55,
    minor: false,
    ambient: 'hall',
    defaultIntensity: 0.25,
    scale: [7, 9, 11, 0, 2, 4, 6],
    arpBase: 59,
    instruments: { pluck: 'kalimba', motif: 'kalimba', lead: 'flute', counter: 'bell' },
    layers: { kick: 2 },
    patterns: {
        bass: { calm: 'r---------------', pulse: 'r-----------5---' },
        pluck: { a: '0...2...3...2...', b: '0.......2.......', c: '..2...1...3...2.' },
        drums: { air: { hat: '..o.......o.....', shaker: '......o.......o.' } },
    },
    sections: [
        {
            name: 'intro',
            chords: 'Gadd9 Gadd9 Cmaj7 Cmaj7',
            bass: 'calm',
            pluck: 'b',
            drums: null,
            motif: ['r:4 D5:4 B4:4 G4:4', 'r:4 A4:4 B4:4 D5:4', 'E5:8 G5:4 E5:4', 'D5:8 B4:8'],
        },
        {
            name: 'A',
            chords: 'Gadd9 Em7 Cmaj7 Dsus4',
            bass: 'pulse',
            pluck: ['a', 'b'],
            drums: 'air',
            motif: ['B4:4 D5:4 G5:4 D5:4', 'E5:8 D5:4 B4:4', 'G5:8 E5:4 D5:4', 'A4:8 D5:4 G4:4'],
        },
        {
            name: 'B',
            chords: 'Em7 Cmaj7 Am7 D',
            bass: 'pulse',
            pluck: ['c', 'a'],
            drums: 'air',
            motif: ['B4:4 E5:4 G5:4 B5:4', 'A5:8 G5:4 E5:4', 'E5:4 C5:4 A4:4 C5:4', 'F#5:8 D5:8'],
            lead: ['B4:16', 'G4:16', 'E4:16', 'A4:16'],
        },
        {
            name: "A'",
            chords: 'Gadd9 Em7 Cmaj7 D',
            bass: 'pulse',
            pluck: ['a', 'c'],
            drums: 'air',
            motif: ['D5:4 G5:4 B5:4 A5:4', 'G5:8 E5:4 B4:4', 'E5:4 G5:4 E5:4 D5:4', 'A4:8 r:8'],
            lead: ['D5:16', 'B4:16', 'G4:16', 'F#4:16'],
        },
    ],
};

// Cadences: three tight 16-bar loops written for beat-synced play. Bar 0 is the level's
// four-beat count-in (played once); the loop starts on the first beat of the level, and
// every four-bar section lines up with a four-bar phrase of the level.
const CADENCE_LAYERS = { kick: 0, wood: 0 };
const aubeDrums = {
    pulse: { kick: 'X...x...X...x...', wood: '..x...x...x...x.' },
    groove: {
        kick: 'X...x...X...x...',
        wood: '..x...x...x...x.',
        snare: '....x.......x...',
        hat: 'x.x.x.x.x.x.x.x.',
        shaker: '.o.o.o.o.o.o.o.o',
    },
};
const CADENCE_AUBE: ScoreData = {
    id: 'cadence-aube',
    title: 'Cadence d’aube',
    bpm: 96,
    grid: 16,
    introBars: 1,
    tonic: 53,
    minor: false,
    ambient: 'wind',
    ambientLevel: 0.6,
    defaultIntensity: 0.55,
    scale: [5, 7, 9, 10, 0, 2, 4],
    arpBase: 57,
    layers: CADENCE_LAYERS,
    instruments: { pluck: 'pluck', motif: 'kalimba', lead: 'flute', counter: 'kalimba' },
    count: { chord: 'F', accent: 84 },
    patterns: {
        bass: { drive: 'r-r-r-r-r-r-5-5-', calm: 'r---r---5---r---' },
        pluck: { a: '0.2.1.2.0.2.1.2.', b: '0.1.2.3.4.3.2.1.' },
        drums: aubeDrums,
    },
    sections: [
        {
            name: 'A',
            chords: 'F Dm Bb C',
            bass: 'drive',
            pluck: ['a', 'b'],
            drums: 'groove',
            lead: [
                'C5:2 F5:2 A5:2 F5:2 C5:2 F5:2 A5:4',
                'D5:2 F5:2 A5:2 F5:2 D5:4 r:4',
                'Bb4:2 D5:2 F5:2 D5:2 Bb4:2 D5:2 F5:4',
                'G5:4 E5:4 C5:4 r:4',
            ],
        },
        {
            name: 'B',
            chords: 'F Am Bb C',
            bass: 'drive',
            pluck: ['b', 'a'],
            drums: 'groove',
            lead: [
                'A5:4 F5:2 C5:2 A4:4 C5:4',
                'E5:2 A5:2 E5:2 C5:2 E5:4 r:4',
                'D5:2 F5:2 A5:2 F5:2 D5:4 C5:4',
                'E5:4 G5:4 E5:4 D5:4',
            ],
            counter: [null, 'r:8 C5:2 E5:2 A4:4', null, 'r:8 G4:2 C5:2 E5:4'],
        },
        {
            name: 'C',
            chords: 'Dm Bb Gm C',
            bass: 'calm',
            pluck: 'a',
            drums: 'pulse',
            lead: ['A4:8 D5:8', 'D5:8 F5:8', 'D5:8 Bb4:4 G4:4', 'E5:8 G5:8'],
            counter: ['F4:16', 'D4:16', 'Bb3:16', 'C4:16'],
        },
        {
            name: "A'",
            chords: 'F Dm Bb C',
            bass: 'drive',
            pluck: ['a', 'b'],
            drums: 'groove',
            fill: true,
            lead: [
                'C5:2 F5:2 A5:2 F5:2 A5:2 F5:2 C5:4',
                'D5:2 F5:2 A5:2 F5:2 D5:4 r:4',
                'Bb4:2 D5:2 F5:2 D5:2 Bb4:2 D5:2 F5:4',
                'G5:2 E5:2 C5:2 E5:2 G5:8',
            ],
            counter: [null, 'r:8 A4:2 D5:2 F5:4', null, 'r:8 E5:2 G5:2 C5:4'],
        },
    ],
};

const CADENCE_CUIVRE: ScoreData = {
    id: 'cadence-cuivre',
    title: 'Cadence de cuivre',
    bpm: 112,
    grid: 16,
    introBars: 1,
    tonic: 50,
    minor: true,
    ambient: 'water',
    ambientLevel: 0.6,
    defaultIntensity: 0.55,
    swing: 0.14,
    scale: [2, 4, 5, 7, 9, 11, 0],
    arpBase: 57,
    layers: CADENCE_LAYERS,
    instruments: { pluck: 'pluck', motif: 'marimba', lead: 'marimba', counter: 'flute' },
    count: { chord: 'Dm7', accent: 86 },
    patterns: {
        bass: { drive: 'r--r--5-r--r--5-', calm: 'r-----5-r-----5-', run: 'r-r-r-5-8-5-r-5-' },
        pluck: { a: '0.2.1.3.2.1.0.1.', b: '0..2..1..3..2.1.' },
        drums: {
            pulse: { kick: 'X...x...X..xx...', wood: '..x...x...x...x.' },
            groove: {
                kick: 'X...x...X..xx...',
                wood: '..x...x...x...x.',
                snare: '....x.......x..o',
                hat: 'x.xox.xox.xox.xo',
                shaker: '.o.o.o.o.o.o.o.o',
            },
        },
    },
    sections: [
        {
            name: 'A',
            chords: 'Dm7 G6 Dm7 Am7',
            bass: 'drive',
            pluck: ['a', 'b'],
            drums: 'groove',
            lead: [
                'D5:3 F5:3 A5:2 G5:2 F5:2 D5:4',
                'B4:3 D5:3 G5:2 E5:2 D5:2 B4:4',
                'F5:3 A5:3 G5:2 F5:2 E5:2 D5:4',
                'E5:3 G5:3 A5:2 G5:2 E5:2 C5:4',
            ],
        },
        {
            name: 'B',
            chords: 'Fmaj7 C G6 Dm7',
            bass: ['drive', 'run'],
            pluck: ['b', 'a'],
            drums: 'groove',
            lead: [
                'A5:4 F5:4 C5:4 F5:4',
                'G5:3 E5:3 D5:2 E5:2 G5:2 C5:4',
                'D5:4 G5:4 B4:4 D5:4',
                'A5:3 F5:3 D5:2 F5:2 A5:2 D5:4',
            ],
            counter: ['r:8 C5:4 A4:4', null, 'r:8 B4:4 D5:4', null],
        },
        {
            name: 'C',
            chords: 'Em7 Am7 Cmaj7 G6',
            bass: 'calm',
            pluck: 'a',
            drums: 'pulse',
            lead: ['B4:8 E5:8', 'C5:8 E5:8', 'G4:8 C5:4 E5:4', 'D5:8 B4:4 G4:4'],
            counter: ['G4:16', 'E4:16', 'E4:16', 'D4:16'],
        },
        {
            name: "A'",
            chords: 'Dm7 G6 Em7 Am7',
            bass: ['drive', 'run'],
            pluck: ['a', 'b'],
            drums: 'groove',
            fill: true,
            lead: [
                'D5:3 F5:3 A5:2 G5:2 F5:2 D5:4',
                'B4:3 D5:3 G5:2 E5:2 D5:2 B4:4',
                'G5:3 B4:3 D5:2 E5:2 G5:2 B4:4',
                'E5:4 G5:4 A5:8',
            ],
            counter: [null, 'r:8 D5:4 B4:4', null, 'r:8 C5:4 E5:4'],
        },
    ],
};

const CADENCE_VERRE: ScoreData = {
    id: 'cadence-verre',
    title: 'Cadence de verre',
    bpm: 128,
    grid: 16,
    introBars: 1,
    tonic: 57,
    minor: true,
    ambient: 'night',
    ambientLevel: 0.6,
    defaultIntensity: 0.55,
    scale: [9, 11, 0, 2, 4, 5, 7],
    extra: [8],
    arpBase: 60,
    layers: CADENCE_LAYERS,
    instruments: { pluck: 'bell', motif: 'bell', lead: 'bell', counter: 'flute' },
    count: { chord: 'Am', accent: 88 },
    patterns: {
        bass: { drive: 'r-r-r-r-r-r-5-r-', calm: 'r-------5-------', run: 'r-r-r-5-r-r-8-5-' },
        pluck: { a: '0123432101234321', b: '0.1.2.3.2.1.0.1.' },
        drums: {
            pulse: { kick: 'X...x...X...x...', wood: '..x...x...x...x.' },
            groove: {
                kick: 'X...x...X...x...',
                wood: '..x...x...x...x.',
                snare: '....X.......X...',
                hat: 'xoxoxoxoxoxoxoxo',
                shaker: '..o...o...o...o.',
            },
        },
    },
    sections: [
        {
            name: 'A',
            chords: 'Am C Fmaj7 E',
            bass: 'drive',
            pluck: ['b', 'a'],
            drums: 'groove',
            lead: [
                'E5:2 A5:2 E5:2 C5:2 E5:2 A5:2 E5:4',
                'G5:2 E5:2 C5:2 E5:2 G5:2 E5:2 D5:4',
                'A5:2 C5:2 A5:2 E5:2 C5:2 A4:2 C5:4',
                'B4:2 E5:2 B4:2 G#4:2 B4:4 E5:4',
            ],
        },
        {
            name: 'B',
            chords: 'Fmaj7 C G Am',
            bass: ['drive', 'run'],
            pluck: ['a', 'b'],
            drums: 'groove',
            lead: ['C5:4 A4:4 F5:4 E5:4', 'G5:4 E5:4 C5:4 D5:4', 'D5:4 G5:4 A5:4 G5:4', 'E5:4 C5:4 A4:4 C5:4'],
            counter: ['r:8 A4:4 C5:4', null, 'r:8 B4:4 D5:4', null],
        },
        {
            name: 'C',
            chords: 'Dm7 Am7 Fmaj7 E',
            bass: 'calm',
            pluck: 'b',
            drums: 'pulse',
            lead: ['A4:8 D5:8', 'E5:8 C5:8', 'A4:8 F5:8', 'G#4:8 B4:8'],
            counter: ['F4:16', 'E4:16', 'C4:16', 'E4:16'],
        },
        {
            name: "A'",
            chords: 'Am C Fmaj7 E',
            bass: ['drive', 'run'],
            pluck: ['a', 'b'],
            drums: 'groove',
            fill: true,
            lead: [
                'E5:2 A5:2 E5:2 C5:2 E5:2 A5:2 E5:4',
                'G5:2 E5:2 C5:2 E5:2 G5:2 E5:2 D5:4',
                'A5:2 C5:2 A5:2 E5:2 C5:2 A4:2 C5:4',
                'E5:2 B4:2 G#4:2 B4:2 E5:8',
            ],
            counter: [null, 'r:8 G4:4 C5:4', null, 'r:8 G#4:4 B4:4'],
        },
    ],
};

const SCORE_DATA: readonly ScoreData[] = Object.freeze([
    JARDINS,
    MAREES,
    ORAGE,
    GALERIE,
    CADENCE_AUBE,
    CADENCE_CUIVRE,
    CADENCE_VERRE,
]);
export const SCORE_IDS = Object.freeze(SCORE_DATA.map((score) => score.id));

// ---------------------------------------------------------------------------------
// Compilation
// ---------------------------------------------------------------------------------
const compiled = new Map<string, MusicScore>();
const pick = <T>(spec: T | T[] | null | undefined, index: number): T | null =>
    spec === null || spec === undefined ? null : Array.isArray(spec) ? spec[index % spec.length] : spec;

function compile(data: ScoreData): MusicScore {
    const { grid } = data;
    const sections: CompiledSection[] = [];
    const chords: Chord[] = [];
    const sectionOfBar: number[] = [];
    let bar = 0;
    for (const section of data.sections) {
        const names = section.chords.trim().split(/\s+/);
        const lines: CompiledSection['lines'] = {};
        for (const part of LINE_PARTS) {
            const source = section[part];
            if (!source) continue;
            if (source.length !== names.length)
                throw new Error(
                    `${data.id}/${section.name}: ${part} has ${source.length} bars, expected ${names.length}`
                );
            lines[part] = source.map((text) => (text ? parseLine(text, grid) : null));
        }
        const drums = section.drums
            ? Object.fromEntries(
                  Object.entries(data.patterns.drums[section.drums]).map(([voice, text]) => [
                      voice,
                      parsePattern(text, grid),
                  ])
              )
            : null;
        sections.push({ name: section.name, startBar: bar, bars: names.length, source: section, lines, drums });
        for (const name of names) {
            chords.push(parseChord(name));
            sectionOfBar.push(sections.length - 1);
        }
        bar += names.length;
    }
    // Voice-led pad voicings, settled over two passes so the loop point is smooth too.
    const voicings: number[][] = [];
    let previous: number[] | null = null;
    for (let pass = 0; pass < 2; pass++)
        for (let index = 0; index < chords.length; index++) {
            voicings[index] = voicePad(chords[index], previous);
            previous = voicings[index];
        }
    const patterns: MusicScore['parsed'] = { bass: {}, pluck: {} };
    for (const kind of ['bass', 'pluck'] as const)
        for (const [name, text] of Object.entries(data.patterns[kind])) patterns[kind][name] = parsePattern(text, grid);
    return {
        ...data,
        sections,
        chords,
        sectionOfBar,
        voicings,
        parsed: patterns,
        bars: chords.length,
        layerOf: { ...LAYER_DEFAULT, ...(data.layers ?? {}) },
        stepsPerBeat: grid / 4,
        stepSeconds: 60 / data.bpm / (grid / 4),
        introSteps: data.introBars * grid,
        loopSteps: chords.length * grid,
    };
}

export function getMusicScore(id: string): MusicScore | null {
    let score = compiled.get(id);
    if (!score) {
        const data = SCORE_DATA.find((entry) => entry.id === id);
        if (!data) return null;
        score = compile(data);
        compiled.set(id, score);
    }
    return score;
}

// Which composition plays for a track. Cadences have their own, histoire and infini use
// their theme, and the gallery mood always plays the quiet music box.
export function resolveScoreId(track: { id?: string; theme?: string } | null | undefined, mood = 'level'): string {
    if (mood === 'gallery') return 'galerie';
    if (track?.id !== undefined && SCORE_IDS.includes(track.id) && track.id !== 'galerie') return track.id;
    if (track?.theme !== undefined && SCORE_IDS.includes(track.theme) && track.theme !== 'galerie') return track.theme;
    return 'jardins';
}

export function layerWeights(intensity: number): number[] {
    const value = Number.isFinite(intensity) ? Math.min(1, Math.max(0, intensity)) : 0;
    const smooth = (from: number, to: number): number => {
        const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
        return t * t * (3 - 2 * t);
    };
    return [1, smooth(0.12, 0.36), smooth(0.38, 0.62), smooth(0.64, 0.88)];
}

// ---------------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------------
export function hash(a: number, b: number, c: number): number {
    let h = (Math.imul(a + 1, 374761393) + Math.imul(b + 7, 668265263) + Math.imul(c + 13, 2147483647)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const BASE_VELOCITY: Record<string, number> = {
    pad: 0.55,
    bass: 0.85,
    motif: 0.62,
    pluck: 0.5,
    lead: 0.66,
    counter: 0.44,
    kick: 0.9,
    snare: 0.55,
    hat: 0.34,
    shaker: 0.3,
    wood: 0.5,
    tom: 0.75,
};
const PART_ORDER: string[] = [
    'pad',
    'bass',
    'motif',
    'pluck',
    'lead',
    'counter',
    'kick',
    'snare',
    'hat',
    'shaker',
    'wood',
    'tom',
];
// Timing offsets only ever delay (never before the grid) and stay tiny: the level plays on the beat.
const TIMING: Record<string, number> = {
    pad: 0.004,
    bass: 0.002,
    motif: 0.008,
    pluck: 0.006,
    lead: 0.007,
    counter: 0.007,
    kick: 0.0015,
    snare: 0.003,
    hat: 0.004,
    shaker: 0.004,
    wood: 0.0015,
    tom: 0.002,
};

function arpNote(score: MusicScore, chord: Chord, digit: number, octaveShift = 0): number {
    const root = nearest(chord.root, score.arpBase);
    return root + chord.intervals[digit % 4] + 12 * Math.floor(digit / 4) + octaveShift;
}

function bassNote(chord: Chord, token: string): number {
    const root = bassMidi(chord.bass);
    if (token === 'r') return root;
    if (token === '8') return root + 12;
    const fifth = root + (bassMidi(chord.root) + 7 > 47 ? -5 : 7);
    if (token === '5') return fifth;
    if (token === '3') return bassMidi(chord.root) + chord.intervals[1];
    return root;
}

const barCache = new Map<string, ScoreEvent[][]>();

// Pure: all events that start in one bar of the loop, grouped by step. Deterministic.
export function barEvents(score: MusicScore, loopBar: number, pass = 0): ScoreEvent[][] {
    const key = `${score.id}|${loopBar}|${pass}`;
    const cached = barCache.get(key);
    if (cached) return cached;
    const grid = score.grid;
    const chord = score.chords[loopBar];
    const section = score.sections[score.sectionOfBar[loopBar]];
    const barInSection = loopBar - section.startBar;
    const byStep: ScoreEvent[][] = Array.from({ length: grid }, () => []);
    const add = (part: string, step: number, fields: ScoreEventFields): void => {
        const jitter = hash(loopBar, step * 16 + PART_ORDER.indexOf(part), pass);
        const feel = step % score.stepsPerBeat === 0 ? 1 : 0.84;
        const base =
            (fields.vel ?? BASE_VELOCITY[part]) *
            feel *
            (0.92 + 0.16 * hash(pass + 5, step, loopBar + PART_ORDER.indexOf(part) * 31));
        const swing = score.swing && grid === 16 && step % 2 === 1 ? score.swing * score.stepSeconds : 0;
        byStep[step].push({
            part,
            layer: score.layerOf[part],
            ...fields,
            vel: Math.min(1, base),
            delay: jitter * TIMING[part] + swing,
        });
    };

    // Bass.
    const bassName = pick(section.source.bass, barInSection);
    if (bassName)
        for (const note of score.parsed.bass[bassName])
            add('bass', note.step, { midi: bassNote(chord, note.token), dur: note.dur });

    // Plucks / arpeggios: the variant rotates with the pass, so a loop never repeats exactly.
    const pluckSpec = section.source.pluck;
    if (pluckSpec) {
        const names = Array.isArray(pluckSpec) ? pluckSpec : [pluckSpec];
        const name = names[(barInSection + pass) % names.length];
        for (const note of score.parsed.pluck[name])
            add('pluck', note.step, { midi: arpNote(score, chord, Number(note.token)), dur: note.dur });
    }

    // Melodic lines, with deterministic variation per pass (octaves, thinning, echoes).
    for (const part of LINE_PARTS) {
        const line = section.lines[part]?.[barInSection];
        if (!line) continue;
        const lift = part === 'lead' && pass % 4 === 2 && barInSection % 4 === 3 ? 12 : 0;
        for (const note of line) {
            if (part === 'lead' && pass % 4 === 3 && note.dur <= 1) continue;
            add(part, note.step, {
                midi: note.midi + lift,
                dur: note.dur,
                vel: BASE_VELOCITY[part] * (note.dur >= 8 ? 0.92 : 1),
            });
            if (part === 'lead' && pass % 2 === 1 && note.dur >= 6 && note.step + 3 < grid)
                add('counter', note.step + 3, { midi: note.midi + 12, dur: 3, vel: 0.28 });
        }
    }

    // Drums, with ghost notes that appear on alternating passes and fills at phrase ends.
    if (section.drums) {
        for (const [voice, notes] of Object.entries(section.drums)) {
            for (const note of notes)
                add(voice, note.step, {
                    token: note.token,
                    vel: BASE_VELOCITY[voice] * (note.token === 'X' ? 1.15 : note.token === 'o' ? 0.5 : 1),
                });
        }
        if (pass % 2 === 1 && (section.drums.hat || section.drums.shaker)) {
            for (let step = 1; step < grid; step += 2)
                if (hash(loopBar, step, pass) < 0.28 && !byStep[step].some((event) => event.part === 'shaker'))
                    add('shaker', step, { token: 'o', vel: BASE_VELOCITY.shaker * 0.5 });
        }
        if (section.source.fill && barInSection === section.bars - 1) {
            const roll = pass % 3;
            const tail = grid / 4;
            for (let index = 0; index < tail; index++) {
                const step = grid - tail + index;
                const rise = 0.55 + (0.45 * (index + 1)) / tail;
                if (roll === 0) add('snare', step, { token: 'x', vel: BASE_VELOCITY.snare * rise });
                else if (roll === 1)
                    add('tom', step, { token: 'x', vel: BASE_VELOCITY.tom * rise, midi: [50, 47, 45, 43][index % 4] });
                else add('wood', step, { token: 'x', vel: BASE_VELOCITY.wood * rise });
            }
        }
    }
    barCache.set(key, byStep);
    if (barCache.size > 400) {
        const oldest = barCache.keys().next().value;
        if (oldest !== undefined) barCache.delete(oldest);
    }
    return byStep;
}

// The one-off count-in bar of a cadence: four clear wood-block beats, a quiet pad swell
// and a rising noise sweep that lands on the downbeat of the level.
function countEvents(score: MusicScore): ScoreEvent[][] {
    const byStep: ScoreEvent[][] = Array.from({ length: score.grid }, () => []);
    const per = score.stepsPerBeat;
    for (let beat = 0; beat < 4; beat++) {
        byStep[beat * per].push({
            part: 'wood',
            layer: 0,
            token: beat === 0 ? 'X' : 'x',
            accent: beat === 0,
            vel: beat === 0 ? 0.8 : 0.62,
            delay: 0,
            count: true,
        });
        byStep[beat * per + Math.floor(per / 2)].push({
            part: 'hat',
            layer: 0,
            token: 'o',
            vel: 0.2,
            delay: 0,
            count: true,
        });
    }
    byStep[0].push({
        part: 'pad',
        layer: 0,
        midi: 0,
        notes: score.voicings[0],
        dur: score.grid + score.stepsPerBeat,
        vel: 0.5,
        delay: 0,
        count: true,
    });
    byStep[2 * per].push({ part: 'riser', layer: 0, dur: 2 * per, vel: 0.5, delay: 0, count: true });
    return byStep;
}

export function position(score: MusicScore, step: number) {
    if (step < score.introSteps)
        return { counting: true, pass: -1, loopBar: 0, barStep: step % score.grid, bar: Math.floor(step / score.grid) };
    const local = step - score.introSteps;
    const loopBar = Math.floor(local / score.grid) % score.bars;
    return {
        counting: false,
        pass: Math.floor(local / score.loopSteps),
        loopBar,
        barStep: local % score.grid,
        bar: Math.floor(step / score.grid),
    };
}

// Where a pad chord that started on an earlier bar still has to sound (after a seek or a start).
function padHold(score: MusicScore, loopBar: number) {
    let start = loopBar;
    while (start > 0 && score.chords[start - 1].symbol === score.chords[loopBar].symbol) start--;
    let end = loopBar + 1;
    while (end < score.bars && score.chords[end].symbol === score.chords[loopBar].symbol) end++;
    return { startBar: start, endBar: end };
}

export function stepEvents(
    score: MusicScore,
    step: number,
    { resume = false }: { resume?: boolean } = {}
): ScoreEvent[] {
    const at = position(score, Math.max(0, Math.trunc(step)));
    if (at.counting) return countEvents(score)[at.barStep];
    const events = barEvents(score, at.loopBar, at.pass)[at.barStep].slice();
    const hold = padHold(score, at.loopBar);
    if (at.barStep === 0 && (hold.startBar === at.loopBar || resume)) {
        events.unshift({
            part: 'pad',
            layer: 0,
            midi: 0,
            notes: score.voicings[at.loopBar],
            dur: (hold.endBar - at.loopBar) * score.grid,
            vel: BASE_VELOCITY.pad,
            delay: 0,
        });
    } else if (resume) {
        events.unshift({
            part: 'pad',
            layer: 0,
            midi: 0,
            notes: score.voicings[at.loopBar],
            dur: (hold.endBar - at.loopBar) * score.grid - at.barStep,
            vel: BASE_VELOCITY.pad,
            delay: 0,
            resumed: true,
        });
    }
    return events;
}

// The harmony at a transport step: what the effects and stingers use to stay in key.
export function harmonyAt(score: MusicScore, step: number) {
    const at = position(score, Math.max(0, Math.trunc(step)));
    const chord = score.chords[at.loopBar];
    const section = score.sections[score.sectionOfBar[at.loopBar]];
    return {
        chord: chord.symbol,
        root: chord.root,
        bass: chord.bass,
        tones: chord.tones,
        intervals: chord.intervals,
        tonic: score.tonic,
        minor: score.minor,
        scale: score.scale,
        bar: at.loopBar,
        section: section.name,
        pass: at.pass,
        counting: at.counting,
    };
}

// Objective writing checks, used by the tests (and by anyone adding a score).
export function validateMusicScore(score: MusicScore): string[] {
    const issues: string[] = [];
    const scale = new Set([...score.scale, ...(score.extra ?? [])]);
    score.sections.forEach((section) => {
        for (const part of LINE_PARTS) {
            section.lines[part]?.forEach((line, index) => {
                if (!line) return;
                const chord = score.chords[section.startBar + index];
                for (const note of line) {
                    if (!scale.has(note.midi % 12))
                        issues.push(
                            `${score.id}/${section.name} bar ${index + 1} ${part}: pitch ${note.midi} is outside the key`
                        );
                    if (note.dur >= 4 && !chord.tones.includes(note.midi % 12)) {
                        const clash = chord.tones.find(
                            (tone) => Math.min((note.midi - tone + 120) % 12, (tone - note.midi + 120) % 12) === 1
                        );
                        if (clash !== undefined)
                            issues.push(
                                `${score.id}/${section.name} bar ${index + 1} ${part}: long note ${note.midi} grinds against ${chord.symbol}`
                            );
                    }
                }
            });
        }
    });
    return issues;
}
