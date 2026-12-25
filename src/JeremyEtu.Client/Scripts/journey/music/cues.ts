// What the score answers to an event of the run, in the key of the moment and on its next step.
import { PAD_PANS } from './arrangement.ts';
import { stop, type Engine } from './engine.ts';
import type { Timbre } from './instruments.ts';
import { calm } from './intensity.ts';
import { isRecorded } from './samples.ts';
import { chordAt } from './score.ts';
import type { Chord, Theme } from './themes.ts';
import { stepAhead } from './transition.ts';

export type StingKind = 'comboBank' | 'wipeout' | 'flow';

/** In seconds: closer than that, a note would start late. */
const TOO_CLOSE = 0.012;
/** Between two stings. */
const STING_GAP = 0.3;

const isHeard = ({ phase, muted }: Engine) => phase === 'playing' && !muted;

/** Three horns, at once. */
export function accent(e: Engine) {
    if (!isHeard(e)) return;
    const { theme, bar } = stepAhead(e);
    const at = e.context.currentTime + TOO_CLOSE;
    for (const [index, note] of chordAt(theme, bar).slice(2).entries())
        e.voices.play({
            timbre: 'horn',
            note: note + 12,
            at: at + index * 0.06,
            length: 0.75,
            volume: 0.035,
            pan: (index - 1) * 0.3,
        });
}

export function sting(e: Engine, kind: StingKind) {
    if (kind === 'wipeout') calm(e);
    const now = e.context.currentTime;
    if (!isHeard(e) || now - e.lastSting < STING_GAP) return;
    e.lastSting = now;
    const { at, theme, bar } = nextStep(e);
    const chord = chordAt(theme, bar);
    if (kind === 'flow') playRun(e, at, chord);
    else if (kind === 'comboBank') playFanfare(e, at, chord, theme.counter);
    else playSigh(e, at, chord);
}

/** The next step that can still be joined, handed over already or not. */
function nextStep(e: Engine) {
    const soonest = e.context.currentTime + TOO_CLOSE;
    const queued = e.queue.find(({ before }) => before.time >= soonest);
    if (queued) return { at: queued.before.time, theme: queued.theme, bar: queued.bar };
    return { at: Math.max(soonest, e.cursor.time), ...stepAhead(e) };
}

/** Flow: plucked sixteenths up the chord, to high strings that hold it. */
function playRun({ voices: { play }, pulse }: Engine, at: number, chord: Chord) {
    for (const [index, note] of chord.entries())
        play({
            timbre: 'pluck',
            note: note + 12,
            at: at + (index * pulse) / 2,
            length: pulse * 0.45,
            volume: 0.03 + index * 0.002,
            pan: -0.3 + index * 0.15,
        });
    const top = at + pulse * 2.5;
    for (const [index, note] of chord.slice(2).entries())
        play({
            timbre: 'strings',
            note: note + 12,
            at: top,
            length: pulse * 5,
            volume: 0.016,
            pan: PAD_PANS[index] ?? 0,
        });
    play({ timbre: 'harp', note: chord[4], at: top, length: pulse * 1.6, volume: 0.045, pan: -0.15 });
}

/** A combo in the bank: sixteenths up the chord, to a fifth that rings. */
function playFanfare({ voices: { play }, pulse }: Engine, at: number, chord: Chord, timbre: Timbre) {
    const lift = fanfareLift(timbre, chord);
    for (const [index, note] of chord.slice(1, 4).entries())
        play({
            timbre,
            note: note + lift,
            at: at + (index * pulse) / 2,
            length: pulse * 0.45,
            volume: 0.036,
            pan: -0.1 + index * 0.1,
        });
    const top = at + pulse * 1.5;
    play({ timbre, note: chord[4] + lift, at: top, length: pulse * 2.4, volume: 0.042, pan: 0.25 });
    play({ timbre: 'harp', note: chord[4], at: top, length: pulse * 1.6, volume: 0.045, pan: -0.15 });
}

/** An octave, or two when a low chord would leave some notes without a recording: one gesture has one timbre. */
export function fanfareLift(timbre: Timbre, chord: Chord) {
    const fits = (lift: number) => chord.slice(1).every((note) => isRecorded(timbre, note + lift));
    return !fits(12) && fits(24) ? 24 : 12;
}

/** A fall: the harp comes down the chord, over a low cello. */
function playSigh({ voices: { play }, pulse }: Engine, at: number, chord: Chord) {
    play({ timbre: 'cello', note: chord[0], at, length: pulse * 5, volume: 0.016, pan: -0.2 });
    for (const [index, note] of chord.slice(1).reverse().entries())
        play({
            timbre: 'harp',
            note,
            at: at + index * pulse,
            length: pulse * 0.9,
            volume: 0.042 - index * 0.006,
            pan: 0.3 - index * 0.15,
        });
}

/** The end of the Voyage: the score stops on its tonic, and its last chord rings for about three seconds. */
export function resolve(e: Engine) {
    const heard = isHeard(e);
    const { at, theme } = nextStep(e);
    stop(e);
    if (!heard) return;
    e.bus.open(e.mood.room);
    playCoda(e, at, theme);
}

function playCoda({ voices: { play }, pulse }: Engine, at: number, { chords: [chord], lead }: Theme) {
    if (!chord) return;
    const long = pulse * 14;
    for (const [index, note] of chord.slice(2).entries())
        play({ timbre: 'strings', note, at, length: long, volume: 0.016, pan: (index - 1) * 0.55 });
    play({ timbre: 'cello', note: chord[0], at, length: long, volume: 0.02, pan: -0.4 });
    play({ timbre: 'bass', note: chord[0] - 12, at, length: pulse * 4, volume: 0.09, pan: -0.25 });
    for (const [index, note] of chord.slice(1).entries())
        play({
            timbre: 'harp',
            note,
            at: at + index * pulse,
            length: pulse * 2.4,
            volume: 0.042 - index * 0.004,
            pan: -0.15 + index * 0.15,
        });
    play({ timbre: lead, note: chord[2] + 12, at: at + pulse * 4, length: pulse * 8, volume: 0.05, pan: 0.2 });
}
