import type { MusicScore, ScoreData, CompiledSection, Chord } from './types.ts';
import { LINE_PARTS } from './types.ts';
import { parseChord, parseLine, parsePattern } from './parse.ts';
import { voicePad } from './voicing.ts';
import { SCORE_DATA } from './catalog.ts';
import { required } from '../../shared/required.ts';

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

const compiled = new Map<string, MusicScore>();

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
                  Object.entries(required(data.patterns.drums[section.drums], 'patterns.drums[section.drums]')).map(
                      ([voice, text]) => [voice, parsePattern(text, grid)]
                  )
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
            const voicing = voicePad(required(chords[index], 'chords[index]'), previous);
            voicings[index] = voicing;
            previous = voicing;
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
