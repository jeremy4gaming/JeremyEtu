import type { MusicScore, ScoreData, CompiledSection, Chord, PatternNote } from './types.ts';
import { LINE_PARTS } from './types.ts';
import { parseChord, parseLine, parsePattern } from './parse.ts';
import { voicePad } from './voicing.ts';
import { SCORE_DATA } from './catalog.ts';
import { pick } from './util.ts';
import { required } from '../../shared/required.ts';

// The arrangement is complete at layer 0 (pad, bass, melody, kick and snare): the piece is
// always a piece. Intensity adds energy on top: 1 percussion tops, arpeggios and the
// counter-melody · 2 chord stabs and extra percussion · 3 the melody doubled an octave up.
const LAYER_DEFAULT: Record<string, number> = {
    pad: 0,
    bass: 0,
    motif: 0,
    lead: 0,
    kick: 0,
    snare: 0,
    pluck: 1,
    counter: 1,
    hat: 1,
    shaker: 1,
    wood: 1,
    rim: 1,
    tom: 1,
    crash: 1,
    comp: 2,
    clap: 2,
    openHat: 2,
    shine: 3,
};

const compiled = new Map<string, MusicScore>();

function drumPattern(data: ScoreData, name: string): Record<string, PatternNote[]> {
    const voices = required(data.patterns.drums[name], `${data.id}: drum pattern ${name}`);
    return Object.fromEntries(Object.entries(voices).map(([voice, text]) => [voice, parsePattern(text, data.grid)]));
}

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
        const drums = names.map((_, index) => {
            const written = typeof section.fill === 'string' && index === names.length - 1 ? section.fill : null;
            const name = written ?? pick(section.drums, index);
            return name ? drumPattern(data, name) : null;
        });
        sections.push({
            name: section.name,
            startBar: bar,
            bars: names.length,
            source: section,
            lines,
            drums,
            gain: section.gain ?? 1,
        });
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
            const voicing = voicePad(required(chords[index], 'chords[index]'), previous);
            voicings[index] = voicing;
            previous = voicing;
        }
    const patterns: MusicScore['parsed'] = { bass: {}, pluck: {}, comp: {} };
    for (const kind of ['bass', 'pluck', 'comp'] as const)
        for (const [name, text] of Object.entries(data.patterns[kind] ?? {}))
            patterns[kind][name] = parsePattern(text, grid);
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
