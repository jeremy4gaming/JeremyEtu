import type { Chord, LineNote, MusicScore, ScoreEvent, ScoreEventFields, CompiledSection } from './types.ts';
import { LINE_PARTS } from './types.ts';
import { hash, pick } from './util.ts';
import { bassMidi, nearest } from './voicing.ts';
import { required } from '../../shared/required.ts';

export const BASE_VELOCITY: Record<string, number> = {
    pad: 0.55,
    bass: 0.85,
    motif: 0.62,
    pluck: 0.46,
    comp: 0.34,
    lead: 0.74,
    counter: 0.42,
    shine: 0.24,
    kick: 0.9,
    snare: 0.62,
    clap: 0.5,
    rim: 0.42,
    hat: 0.32,
    openHat: 0.3,
    shaker: 0.28,
    wood: 0.46,
    tom: 0.72,
    crash: 0.42,
};
const PART_ORDER: string[] = Object.keys(BASE_VELOCITY);
// Timing offsets only ever delay (never before the grid) and stay tiny: the level plays on the beat.
const TIMING: Record<string, number> = {
    pad: 0.004,
    bass: 0.002,
    motif: 0.008,
    pluck: 0.006,
    comp: 0.005,
    lead: 0.007,
    counter: 0.007,
    shine: 0.009,
    kick: 0.0015,
    snare: 0.003,
    clap: 0.004,
    rim: 0.003,
    hat: 0.004,
    openHat: 0.004,
    shaker: 0.004,
    wood: 0.0015,
    tom: 0.002,
    crash: 0.002,
};
const TOKEN_GAIN: Record<string, number> = { X: 1.18, o: 0.5 };
const TOM_PITCHES = [50, 48, 45, 43];

function arpNote(score: MusicScore, chord: Chord, digit: number): number {
    const root = nearest(chord.root, score.arpBase);
    return root + required(chord.intervals[digit % 4], 'chord.intervals[digit % 4]') + 12 * Math.floor(digit / 4);
}

// A scale step below (or above) the next bar's bass note: the walk that leads into it.
function approach(score: MusicScore, next: Chord, direction: -1 | 1): number {
    const target = bassMidi(next.bass);
    const scale = new Set([...score.scale, ...(score.extra ?? [])]);
    const near = target + direction;
    return scale.has(((near % 12) + 12) % 12) ? near : target + 2 * direction;
}

// The lowest note of a pitch class at or above a floor.
const above = (pc: number, floor: number): number => floor + ((((pc - floor) % 12) + 12) % 12);

// Bass tokens are chord degrees placed around the bass note (which a slash chord may move
// off the root), kept low enough to stay a bass.
function bassNote(score: MusicScore, chord: Chord, next: Chord, token: string): number {
    const root = bassMidi(chord.bass);
    const interval = (index: number) => required(chord.intervals[index], `chord.intervals[${index}]`);
    const degree = (semitones: number, ceiling: number) => {
        const note = above((chord.root + semitones) % 12, root);
        return note > ceiling ? note - 12 : note;
    };
    const seventh = interval(3) % 12 === 11 ? 11 : interval(3) % 12 === 9 ? 9 : 10;
    const notes: Record<string, () => number> = {
        '8': () => root + 12,
        '5': () => degree(interval(2), 47),
        '3': () => degree(interval(1), 48),
        '7': () => degree(seventh, 50),
        a: () => approach(score, next, -1),
        A: () => approach(score, next, 1),
    };
    return (notes[token] ?? (() => root))();
}
const barCache = new Map<string, ScoreEvent[][]>();

type BarBuilder = { score: MusicScore; loopBar: number; pass: number; gain: number; byStep: ScoreEvent[][] };

// Deterministic humanisation: velocity and timing come from position hashes, never from a
// random source, so a bar always sounds the same way on the same pass.
function addEvent(b: BarBuilder, part: string, step: number, fields: ScoreEventFields): void {
    const { score, loopBar, pass } = b;
    const order = PART_ORDER.indexOf(part);
    const jitter = hash(loopBar, step * 16 + order, pass);
    const feel = step % score.stepsPerBeat === 0 ? 1 : 0.86;
    const base =
        (fields.vel ?? required(BASE_VELOCITY[part], 'BASE_VELOCITY[part]')) *
        feel *
        b.gain *
        (0.93 + 0.14 * hash(pass + 5, step, loopBar + order * 31));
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
    const next = required(b.score.chords[(b.loopBar + 1) % b.score.bars], 'next chord');
    for (const note of required(b.score.parsed.bass[bassName], `parsed.bass[${bassName}]`))
        addEvent(b, 'bass', note.step, { midi: bassNote(b.score, chord, next, note.token), dur: note.dur });
}

// Plucks / arpeggios: the variant rotates with the pass, so a loop never repeats exactly.
function addPluck(b: BarBuilder, chord: Chord, section: CompiledSection, barInSection: number): void {
    const pluckSpec = section.source.pluck;
    if (!pluckSpec) return;
    const names = Array.isArray(pluckSpec) ? pluckSpec : [pluckSpec];
    const name = required(names[(barInSection + b.pass) % names.length], 'names[index]');
    for (const note of required(b.score.parsed.pluck[name], `parsed.pluck[${name}]`))
        addEvent(b, 'pluck', note.step, { midi: arpNote(b.score, chord, Number(note.token)), dur: note.dur });
}

// Chord stabs: the three upper voices of the bar's pad voicing, struck on a rhythm.
function addComp(b: BarBuilder, section: CompiledSection, barInSection: number): void {
    const name = pick(section.source.comp, barInSection);
    if (!name) return;
    const notes = required(b.score.voicings[b.loopBar], 'voicings[loopBar]').slice(1);
    for (const note of required(b.score.parsed.comp[name], `parsed.comp[${name}]`))
        addEvent(b, 'comp', note.step, {
            notes,
            dur: note.dur,
            vel: required(BASE_VELOCITY['comp'], 'BASE_VELOCITY.comp') * (TOKEN_GAIN[note.token] ?? 1),
        });
}

// Melodic lines, with deterministic variation per pass (an octave lift, echoes, a doubling).
function addLines(b: BarBuilder, section: CompiledSection, barInSection: number): void {
    for (const part of LINE_PARTS) {
        const line = section.lines[part]?.[barInSection];
        if (!line) continue;
        const lift = part === 'lead' && b.pass % 4 === 2 && barInSection % 4 === 3 ? 12 : 0;
        for (const note of line) addLineNote(b, part, note, lift);
    }
}

function addLineNote(b: BarBuilder, part: string, note: LineNote, lift: number): void {
    const midi = note.midi + (lift && note.midi + lift <= 88 ? lift : 0);
    addEvent(b, part, note.step, {
        midi,
        dur: note.dur,
        vel: required(BASE_VELOCITY[part], 'BASE_VELOCITY[part]') * (note.dur >= 8 ? 0.94 : 1),
    });
    if (part !== 'lead') return;
    // The top layer doubles the melody an octave up: the piece catches fire without changing.
    if (note.dur >= 2 && midi + 12 <= 96) addEvent(b, 'shine', note.step, { midi: midi + 12, dur: note.dur });
    if (b.pass % 2 === 1 && note.dur >= 6 && note.step + 3 < b.score.grid)
        addEvent(b, 'counter', note.step + 3, { midi: midi + 12, dur: 3, vel: 0.24 });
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

// The stock fill at the end of a phrase: snare, toms or wood rising into the next bar.
function addFill(b: BarBuilder): void {
    const { grid } = b.score;
    const voice = required(['snare', 'tom', 'wood'][b.pass % 3], 'fill voice');
    const tail = grid / 4;
    for (let index = 0; index < tail; index++)
        addEvent(b, voice, grid - tail + index, {
            token: 'x',
            vel: required(BASE_VELOCITY[voice], 'BASE_VELOCITY[voice]') * (0.55 + (0.45 * (index + 1)) / tail),
            ...(voice === 'tom' ? { midi: required(TOM_PITCHES[index % 4], 'fill pitch') } : {}),
        });
}

// Drums, with ghost notes that appear on alternating passes and fills at phrase ends.
// Written tom patterns descend across the bar, like a hand going round the kit.
function addDrums(b: BarBuilder, section: CompiledSection, barInSection: number): void {
    const drums = section.drums[barInSection];
    if (!drums) return;
    for (const [voice, notes] of Object.entries(drums)) {
        notes.forEach((note, index) =>
            addEvent(b, voice, note.step, {
                token: note.token,
                vel: required(BASE_VELOCITY[voice], `BASE_VELOCITY[${voice}]`) * (TOKEN_GAIN[note.token] ?? 1),
                ...(voice === 'tom'
                    ? { midi: required(TOM_PITCHES[Math.min(3, Math.floor((index * 4) / notes.length))], 'tom') }
                    : {}),
            })
        );
    }
    addGhostShakers(b, drums);
    if (section.source.fill === true && barInSection === section.bars - 1) addFill(b);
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
    const b: BarBuilder = {
        score,
        loopBar,
        pass,
        gain: section.gain,
        byStep: Array.from({ length: score.grid }, () => []),
    };
    addBass(b, chord, section, barInSection);
    addPluck(b, chord, section, barInSection);
    addComp(b, section, barInSection);
    addLines(b, section, barInSection);
    addDrums(b, section, barInSection);
    barCache.set(key, b.byStep);
    if (barCache.size > 400) {
        const oldest = barCache.keys().next().value;
        if (oldest !== undefined) barCache.delete(oldest);
    }
    return b.byStep;
}

// The one-off count-in bar of a cadence: four clear wood-block beats, a quiet pad swell,
// a rising noise sweep and a two-note tom pickup that lands on the downbeat of the level.
export function countEvents(score: MusicScore): ScoreEvent[][] {
    const byStep: ScoreEvent[][] = Array.from({ length: score.grid }, () => []);
    const per = score.stepsPerBeat;
    const at = (step: number) => required(byStep[step], `byStep[${step}]`);
    for (let beat = 0; beat < 4; beat++) {
        at(beat * per).push({
            part: 'wood',
            layer: 0,
            token: beat === 0 ? 'X' : 'x',
            accent: beat === 0,
            vel: beat === 0 ? 0.8 : 0.62,
            delay: 0,
            count: true,
        });
        at(beat * per + Math.floor(per / 2)).push({
            part: 'hat',
            layer: 0,
            token: 'o',
            vel: 0.2,
            delay: 0,
            count: true,
        });
    }
    at(0).push({
        part: 'pad',
        layer: 0,
        midi: 0,
        notes: required(score.voicings[0], 'score.voicings[0]'),
        dur: score.grid + score.stepsPerBeat,
        vel: 0.5,
        delay: 0,
        count: true,
    });
    at(2 * per).push({ part: 'riser', layer: 0, dur: 2 * per, vel: 0.5, delay: 0, count: true });
    for (const [step, midi, vel] of [
        [score.grid - Math.max(2, Math.floor(per / 2)), 50, 0.4],
        [score.grid - 1, 45, 0.5],
    ] as const)
        at(step).push({ part: 'tom', layer: 0, token: 'x', midi, vel, delay: 0, count: true });
    return byStep;
}
