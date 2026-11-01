import { required } from '../../shared/required.ts';
import type { Theme } from './types.ts';

// Adaptive intensity (GAME-024). Level 0 is the original arrangement; level 1
// adds a rolling harp arpeggio and a light even-eighth shaker; level 2 adds a
// high violin descant and counter-instrument fills in the melody's rests. All
// layer notes are chord tones of the current bar, so they follow each biome's
// key. Changes are committed on beats (rising) or bars (falling) and then
// crescendo/decrescendo note by note: nothing restarts and nothing is cut.
export const INTENSITY = Object.freeze({ CALM: 0, FLOWING: 1, COMBO: 2 });
// [chord tone, octave shift] on beats 0/2/4/6; with the existing offbeat harp
// this forms one continuous eighth-note line (e.g. A D A F# D' A D F# in D).
type Pair = [number, number];
const ARPEGGIO: [Pair, Pair, Pair, Pair] = [
    [1, 0],
    [4, 0],
    [2, 12],
    [2, 0],
];
export const LAYER_RISE = 0.25; // mix per step: full after half a bar
export const LAYER_FALL = 0.125; // one-bar decrescendo
export const MIN_DWELL_STEPS = 8; // one bar between reversals
export const FALL_GRACE_STEPS = 8; // a lower request must hold for a bar

// Recommended mapping from runtime state to a level, with speed hysteresis.
// `previous` is the value this function returned last time.
// Flow V4: retuned for the Horizons 3.0 speed range (Libre floor 5, cap 40,
// Flow up to ~52; passive riders average ~9 u/s, holding ~20, a crest rhythm
// ~26). The flowing layer enters at 21 u/s (about half the cap, like 14.5 was
// for the old 28 cap) and leaves under 17.5, so a steady dive holds it and a
// passive ride never does.
export const INTENSITY_SPEED = Object.freeze({ enter: 21, exit: 17.5 });
export function intensityLevel(speed: number, comboMultiplier = 1, previous = 0) {
    if (comboMultiplier >= 2) return 2;
    return speed >= (previous >= 1 ? INTENSITY_SPEED.exit : INTENSITY_SPEED.enter) ? 1 : 0;
}

export interface StepEvent {
    chord: number[];
    beat: number;
    bar: number;
    note: number | null;
    bassNote: number;
    rhythmNote: number;
    intensity: number;
    pulse: number;
    arpeggio: number | null;
    descant: number | null;
    fill: number | null;
}

// The chord of a bar; themes cycle through their chords.
export function chordAt(theme: Theme, bar: number) {
    return required(theme.chords[bar % theme.chords.length], 'chords[bar]');
}

// Tone `index` of a chord (every chord of a theme holds five tones).
export function toneAt(chord: readonly number[], index: number) {
    return required(chord[index], 'chord tone');
}

export function scoreAt(theme: Theme, step: number, speed: number): StepEvent {
    const bar = Math.floor(step / 8);
    const beat = step % 8;
    const chord = chordAt(theme, bar);
    const phrase = Math.floor(step / 32) % 2;
    const motif = phrase ? theme.answer : theme.melody;
    const offset = required(motif[step % 32], 'motif[step % 32]');
    const arpeggio = required(ARPEGGIO[beat >> 1], 'ARPEGGIO[beat >> 1]');
    return {
        chord,
        beat,
        bar,
        note:
            offset === null
                ? null
                : toneAt(chord, 0) + offset - (offset === 16 && toneAt(chord, 3) - toneAt(chord, 2) === 3 ? 1 : 0),
        bassNote: toneAt(chord, 0) - 12 + required(theme.bass[beat], 'bass[beat]'),
        rhythmNote: toneAt(chord, required(theme.offbeat[Math.floor(beat / 2)], 'offbeat')),
        intensity: Math.min(1, Math.max(0, (speed - 7) / 10)),
        pulse: 60 / (theme.tempo + Math.min(1, Math.max(0, (speed - 7) / 10)) * 22) / 2,
        // Layer 1: even eighths, between the existing offbeat harp notes.
        arpeggio: beat % 2 === 0 ? toneAt(chord, arpeggio[0]) + arpeggio[1] : null,
        // Layer 2: half-note descant (third, then fifth) above the melody...
        descant: beat === 0 ? toneAt(chord, 3) + 12 : beat === 4 ? toneAt(chord, 4) + 12 : null,
        // ...and short answers in rests, clear of the descant and speed counter (beats 3/7).
        fill:
            offset === null && beat !== 0 && beat !== 3 && beat !== 4 && beat !== 7
                ? toneAt(chord, beat % 2 ? 3 : 4) + 12
                : null,
    };
}
