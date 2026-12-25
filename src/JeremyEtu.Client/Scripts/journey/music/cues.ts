// What the score answers to an event of the run: a landing, a crest, a chain in the bank, a fall. On a landing, the drums
// strike as the board touches the sand; the others wait for the next step, and play the chord of the moment.
import { above, ladderOf, type Chord } from './notation.ts';
import type { Desk } from './desks.ts';
import type { Engine } from './engine.ts';
import { chordAt } from './theme.ts';

export type StingKind = 'comboBank' | 'wipeout' | 'flow';

/** In seconds: closer than that, a note would start late. */
const TOO_CLOSE = 0.12;
/** Between two stings, and between two strikes of the big drums. */
const STING_GAP = 0.4;
const STRIKE_GAP = 0.5;

/** The big drums and the basses together, for as long as the chord lasts. `force` is in dB; a slow run softens it. */
export function strike({ cursor, voices, calm }: Engine, at: number, { bass }: Chord, length: number, force = 0) {
    if (at - cursor.struck < STRIKE_GAP) return;
    cursor.struck = at;
    const { intensity } = cursor;
    const gain = force - Math.max(0, 2 - intensity) * 7 - (calm ? 4 : 0);
    const hit = (desk: Desk, note: number | null, level: number) =>
        voices.play({ desk, note, at, length, gain: gain + level });
    hit('giant', null, 1);
    hit('bass-drum', null, -3);
    hit('timpani', above(43, bass), -2);
    hit('basses.short', above(28, bass), 0);
    if (intensity > 2) hit('tuba.short', above(34, bass), -5);
}

/** The first beat of a section, or of the run. */
export function playCrest(e: Engine, chord: Chord, length: number) {
    const { cursor, voices } = e;
    const { time: at } = cursor;
    const slow = cursor.intensity < 1.5;
    strike(e, at, chord, length, 1);
    for (const [index, note] of ladderOf(chord, 48, 84).entries())
        voices.play({ desk: 'harp', note, at: at + index * 0.018, length, gain: -9 });
    if (slow) voices.play({ desk: 'triangle', note: null, at, length: 1, gain: -12 });
    else voices.play({ desk: 'crash', note: null, at, length: 1, gain: cursor.intensity > 2.5 ? -5 : -9 });
}

/** The next step that has not been heard, with its chord. */
function nextStep({ queue, context, phase, muted }: Engine) {
    if (phase !== 'playing' || muted) return null;
    const next = queue.find(({ before }) => before.time >= context.currentTime + TOO_CLOSE);
    return next ? { at: next.before.time, chord: next.chord, pulse: next.pulse } : null;
}

export function sting(e: Engine, kind: StingKind) {
    const next = nextStep(e);
    if (!next || next.at - e.lastSting < STING_GAP) return;
    e.lastSting = next.at;
    if (kind === 'flow') playFlight(e, next);
    else if (kind === 'comboBank') playFanfare(e, next);
    else playSigh(e, next);
}
type Next = NonNullable<ReturnType<typeof nextStep>>;

/** Flow: the harp and the bells run up the chord, to a cymbal. */
function playFlight({ voices: { play } }: Engine, { at, chord, pulse }: Next) {
    for (const [index, note] of ladderOf(chord, 60, 89).slice(-8).entries()) {
        const time = at + (index * pulse) / 2;
        play({ desk: 'harp', note, at: time, length: pulse * 6, gain: -5 + index * 0.5 });
        if (note >= 76) play({ desk: 'glock', note, at: time, length: pulse, gain: -13 });
    }
    play({ desk: 'crash', note: null, at: at + pulse * 4, length: 1, gain: -8 });
}

/** A chain in the bank: the trumpets climb the chord and hold its top, over the horns. */
function playFanfare({ voices: { play } }: Engine, { at, chord, pulse }: Next) {
    const [first, second, third, top] = ladderOf(chord, 65, 86);
    for (const [index, note] of [first, second, third].entries())
        if (note !== undefined)
            play({ desk: 'trumpets.short', note, at: at + index * pulse, length: pulse, gain: -4 + index, players: 2 });
    if (top !== undefined)
        play({ desk: 'trumpets', note: top, at: at + pulse * 3, length: pulse * 5, gain: -3, players: 2 });
    for (const note of ladderOf(chord, 53, 64).slice(0, 3))
        play({ desk: 'horns', note, at: at + pulse * 3, length: pulse * 5, gain: -7 });
}

/** A fall: the harp comes down the chord, over a low cello. */
function playSigh({ voices: { play } }: Engine, { at, chord, pulse }: Next) {
    play({ desk: 'cellos', note: above(36, chord.bass), at, length: pulse * 12, gain: -6 });
    for (const [index, note] of ladderOf(chord, 57, 80).slice(-6).reverse().entries())
        play({ desk: 'harp', note, at: at + index * pulse * 2, length: pulse * 4, gain: -6 - index });
}

/** The horns, when the sky clears. */
export function accent(e: Engine) {
    const next = nextStep(e);
    if (!next) return;
    const { at, chord, pulse } = next;
    for (const note of ladderOf(chord, 53, 66).slice(0, 4))
        e.voices.play({ desk: 'horns', note, at, length: pulse * 10, gain: -4 });
    for (const note of ladderOf(chord, 76, 91).slice(0, 3))
        e.voices.play({ desk: 'glock', note, at, length: pulse, gain: -11 });
}

/** The end of the Voyage, at once: the crest has already brought it when the score saw it coming. */
export function resolve(e: Engine) {
    const next = nextStep(e);
    if (!next) return;
    e.voices.silence(0.15);
    playCoda(e, next.at);
}

/** The last chord, then the call that all the themes share, a last time: the tonic, its fifth, its octave. */
export function playCoda(e: Engine, at: number) {
    const { cursor, voices, muted } = e;
    const { theme } = cursor;
    e.phase = 'stopped';
    if (muted) return;
    const chord = chordAt(theme.sections[0], 0);
    const beat = 0.42;
    const tutti = (time: number, length: number, gain: number) => {
        for (const note of ladderOf(chord, 50, 64))
            voices.play({ desk: 'horns', note, at: time, length, gain: gain - 4 });
        for (const note of ladderOf(chord, 67, 86))
            voices.play({ desk: 'violins', note, at: time, length, gain: gain - 6 });
        for (const note of ladderOf(chord, 52, 64))
            voices.play({ desk: 'violas', note, at: time, length, gain: gain - 7 });
        voices.play({ desk: 'cellos', note: above(36, theme.home), at: time, length, gain: gain - 2 });
        cursor.struck = -Infinity;
        strike(e, time, chord, length, gain + 2);
        voices.play({ desk: 'crash', note: null, at: time, length, gain: gain - 4 });
    };
    tutti(at, beat * 4, 0);
    for (const [index, note] of ladderOf(chord, 52, 88).entries())
        voices.play({ desk: 'harp', note, at: at + index * 0.07, length: beat * 4, gain: -6 });
    const home = above(60, theme.home);
    for (const [index, note] of [home, home + 7].entries())
        voices.play({
            desk: 'trumpets',
            note,
            at: at + beat * (3 + index / 2),
            length: beat / 2,
            gain: -2,
            players: 2,
        });
    voices.play({ desk: 'trumpets', note: home + 12, at: at + beat * 4, length: beat * 5, gain: -1, players: 2 });
    tutti(at + beat * 4, beat * 5, 1);
}
