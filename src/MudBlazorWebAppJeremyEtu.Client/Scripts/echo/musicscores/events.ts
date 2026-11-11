import type { Chord, LineNote, MusicScore, ScoreEvent, ScoreEventFields, CompiledSection } from './types.ts';
import { LINE_PARTS } from './types.ts';
import { hash, pick } from './util.ts';
import { bassMidi, nearest } from './voicing.ts';
import { required } from '../../shared/required.ts';

export const BASE_VELOCITY: Record<string, number> = {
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
    return (
        root +
        required(chord.intervals[digit % 4], 'chord.intervals[digit % 4]') +
        12 * Math.floor(digit / 4) +
        octaveShift
    );
}

function bassNote(chord: Chord, token: string): number {
    const root = bassMidi(chord.bass);
    if (token === 'r') return root;
    if (token === '8') return root + 12;
    const fifth = root + (bassMidi(chord.root) + 7 > 47 ? -5 : 7);
    if (token === '5') return fifth;
    if (token === '3') return bassMidi(chord.root) + required(chord.intervals[1], 'chord.intervals[1]');
    return root;
}
const barCache = new Map<string, ScoreEvent[][]>();

type BarBuilder = { score: MusicScore; loopBar: number; pass: number; byStep: ScoreEvent[][] };

// Deterministic humanisation: velocity and timing come from position hashes, never from a
// random source, so a bar always sounds the same way on the same pass.
function addEvent(b: BarBuilder, part: string, step: number, fields: ScoreEventFields): void {
    const { score, loopBar, pass } = b;
    const jitter = hash(loopBar, step * 16 + PART_ORDER.indexOf(part), pass);
    const feel = step % score.stepsPerBeat === 0 ? 1 : 0.84;
    const base =
        (fields.vel ?? required(BASE_VELOCITY[part], 'BASE_VELOCITY[part]')) *
        feel *
        (0.92 + 0.16 * hash(pass + 5, step, loopBar + PART_ORDER.indexOf(part) * 31));
    const swing = score.swing && score.grid === 16 && step % 2 === 1 ? score.swing * score.stepSeconds : 0;
    required(b.byStep[step], 'byStep[step]').push({
        part,
        layer: required(score.layerOf[part], 'score.layerOf[part]'),
        ...fields,
        vel: Math.min(1, base),
        delay: jitter * required(TIMING[part], 'TIMING[part]') + swing,
    });
}

function addBass(b: BarBuilder, chord: Chord, section: CompiledSection, barInSection: number): void {
    const bassName = pick(section.source.bass, barInSection);
    if (!bassName) return;
    for (const note of required(b.score.parsed.bass[bassName], 'parsed.bass[bassName]'))
        addEvent(b, 'bass', note.step, { midi: bassNote(chord, note.token), dur: note.dur });
}

// Plucks / arpeggios: the variant rotates with the pass, so a loop never repeats exactly.
function addPluck(b: BarBuilder, chord: Chord, section: CompiledSection, barInSection: number): void {
    const pluckSpec = section.source.pluck;
    if (!pluckSpec) return;
    const names = Array.isArray(pluckSpec) ? pluckSpec : [pluckSpec];
    const name = required(names[(barInSection + b.pass) % names.length], 'names[index]');
    for (const note of required(b.score.parsed.pluck[name], 'parsed.pluck[name]'))
        addEvent(b, 'pluck', note.step, { midi: arpNote(b.score, chord, Number(note.token)), dur: note.dur });
}

// Melodic lines, with deterministic variation per pass (octaves, thinning, echoes).
function addLines(b: BarBuilder, section: CompiledSection, barInSection: number): void {
    for (const part of LINE_PARTS) {
        const line = section.lines[part]?.[barInSection];
        if (!line) continue;
        const lift = part === 'lead' && b.pass % 4 === 2 && barInSection % 4 === 3 ? 12 : 0;
        for (const note of line) addLineNote(b, part, note, lift);
    }
}

function addLineNote(b: BarBuilder, part: string, note: LineNote, lift: number): void {
    if (part === 'lead' && b.pass % 4 === 3 && note.dur <= 1) return;
    addEvent(b, part, note.step, {
        midi: note.midi + lift,
        dur: note.dur,
        vel: required(BASE_VELOCITY[part], 'BASE_VELOCITY[part]') * (note.dur >= 8 ? 0.92 : 1),
    });
    if (part === 'lead' && b.pass % 2 === 1 && note.dur >= 6 && note.step + 3 < b.score.grid)
        addEvent(b, 'counter', note.step + 3, { midi: note.midi + 12, dur: 3, vel: 0.28 });
}

// Ghost shakers on the off-beats of alternate passes, only where the bar has a hat or shaker.
function addGhostShakers(b: BarBuilder, drums: Record<string, unknown>): void {
    const { grid } = b.score;
    if (!(b.pass % 2 === 1 && (drums['hat'] || drums['shaker']))) return;
    for (let step = 1; step < grid; step += 2)
        if (
            hash(b.loopBar, step, b.pass) < 0.28 &&
            !required(b.byStep[step], 'byStep[step]').some((event) => event.part === 'shaker')
        )
            addEvent(b, 'shaker', step, {
                token: 'o',
                vel: required(BASE_VELOCITY['shaker'], 'BASE_VELOCITY.shaker') * 0.5,
            });
}

// The fill at the end of a phrase: snare, toms or wood rising into the next bar.
function addFill(b: BarBuilder): void {
    const { grid } = b.score;
    const roll = b.pass % 3;
    const tail = grid / 4;
    for (let index = 0; index < tail; index++) {
        const step = grid - tail + index;
        const rise = 0.55 + (0.45 * (index + 1)) / tail;
        if (roll === 0)
            addEvent(b, 'snare', step, {
                token: 'x',
                vel: required(BASE_VELOCITY['snare'], 'BASE_VELOCITY.snare') * rise,
            });
        else if (roll === 1)
            addEvent(b, 'tom', step, {
                token: 'x',
                vel: required(BASE_VELOCITY['tom'], 'BASE_VELOCITY.tom') * rise,
                midi: required([50, 47, 45, 43][index % 4], 'fill pitch'),
            });
        else
            addEvent(b, 'wood', step, {
                token: 'x',
                vel: required(BASE_VELOCITY['wood'], 'BASE_VELOCITY.wood') * rise,
            });
    }
}

// Drums, with ghost notes that appear on alternating passes and fills at phrase ends.
function addDrums(b: BarBuilder, section: CompiledSection, barInSection: number): void {
    const { drums } = section;
    if (!drums) return;
    for (const [voice, notes] of Object.entries(drums)) {
        for (const note of notes)
            addEvent(b, voice, note.step, {
                token: note.token,
                vel:
                    required(BASE_VELOCITY[voice], 'BASE_VELOCITY[voice]') *
                    (note.token === 'X' ? 1.15 : note.token === 'o' ? 0.5 : 1),
            });
    }
    addGhostShakers(b, drums);
    if (section.source.fill && barInSection === section.bars - 1) addFill(b);
}

// Pure: all events that start in one bar of the loop, grouped by step. Deterministic.
export function barEvents(score: MusicScore, loopBar: number, pass = 0): ScoreEvent[][] {
    const key = `${score.id}|${loopBar}|${pass}`;
    const cached = barCache.get(key);
    if (cached) return cached;
    const chord = required(score.chords[loopBar], 'score.chords[loopBar]');
    const section = required(
        score.sections[required(score.sectionOfBar[loopBar], 'score.sectionOfBar[loopBar]')],
        'score.sections[section]'
    );
    const barInSection = loopBar - section.startBar;
    const b: BarBuilder = { score, loopBar, pass, byStep: Array.from({ length: score.grid }, () => []) };
    addBass(b, chord, section, barInSection);
    addPluck(b, chord, section, barInSection);
    addLines(b, section, barInSection);
    addDrums(b, section, barInSection);
    barCache.set(key, b.byStep);
    if (barCache.size > 400) {
        const oldest = barCache.keys().next().value;
        if (oldest !== undefined) barCache.delete(oldest);
    }
    return b.byStep;
}

// The one-off count-in bar of a cadence: four clear wood-block beats, a quiet pad swell
// and a rising noise sweep that lands on the downbeat of the level.
export function countEvents(score: MusicScore): ScoreEvent[][] {
    const byStep: ScoreEvent[][] = Array.from({ length: score.grid }, () => []);
    const per = score.stepsPerBeat;
    for (let beat = 0; beat < 4; beat++) {
        required(byStep[beat * per], 'byStep[beat * per]').push({
            part: 'wood',
            layer: 0,
            token: beat === 0 ? 'X' : 'x',
            accent: beat === 0,
            vel: beat === 0 ? 0.8 : 0.62,
            delay: 0,
            count: true,
        });
        required(byStep[beat * per + Math.floor(per / 2)], 'byStep[beat * per + half]').push({
            part: 'hat',
            layer: 0,
            token: 'o',
            vel: 0.2,
            delay: 0,
            count: true,
        });
    }
    required(byStep[0], 'byStep[0]').push({
        part: 'pad',
        layer: 0,
        midi: 0,
        notes: required(score.voicings[0], 'score.voicings[0]'),
        dur: score.grid + score.stepsPerBeat,
        vel: 0.5,
        delay: 0,
        count: true,
    });
    required(byStep[2 * per], 'byStep[2 * per]').push({
        part: 'riser',
        layer: 0,
        dur: 2 * per,
        vel: 0.5,
        delay: 0,
        count: true,
    });
    return byStep;
}
