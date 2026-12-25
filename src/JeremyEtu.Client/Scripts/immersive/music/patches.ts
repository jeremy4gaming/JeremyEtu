// The instruments of the songs.
import type { Patch } from './synth/voice.ts';

const PLAIN = { drive: 0, resonance: 0.1, echo: 0, room: 0, sweep: 0, sweepFall: 0.1 };

/** Seven saws out of tune: the wall of a drop. */
const wall: Patch = {
    ...PLAIN,
    layers: [
        { shape: 'saw', gain: 1, voices: 7, detune: 30, width: 1 },
        { shape: 'saw', gain: 0.3, voices: 2, detune: 14, width: 0.8, shift: 12 },
    ],
    attack: 0.004,
    decay: 0.4,
    sustain: 0.8,
    release: 0.05,
    cutoff: 6200,
    sweep: 0.8,
    sweepFall: 0.18,
    drive: 0.12,
    gain: 0.28,
    room: 0.3,
};

/** The same wall, cut short. */
const stab: Patch = { ...wall, decay: 0.12, sustain: 0.12, sweep: 1.4, sweepFall: 0.09, gain: 0.33, echo: 0.12 };

/** A veil behind the quiet parts. */
const veil: Patch = {
    ...PLAIN,
    layers: [
        { shape: 'saw', gain: 0.8, voices: 5, detune: 24, width: 1 },
        { shape: 'triangle', gain: 0.6, shift: -12 },
    ],
    attack: 0.25,
    decay: 1,
    sustain: 0.85,
    release: 0.25,
    cutoff: 1300,
    gain: 0.17,
    room: 0.55,
};

const sawLead: Patch = {
    ...PLAIN,
    layers: [
        { shape: 'saw', gain: 0.9, voices: 5, detune: 20, width: 0.7 },
        { shape: 'pulse', gain: 0.35, shift: 12, duty: 0.3 },
        { shape: 'saw', gain: 0.35, shift: -12 },
    ],
    attack: 0.003,
    decay: 0.3,
    sustain: 0.72,
    release: 0.05,
    cutoff: 6800,
    sweep: 1,
    sweepFall: 0.12,
    resonance: 0.15,
    drive: 0.25,
    gain: 0.3,
    echo: 0.26,
    room: 0.22,
};

/** The two pulses of an old console. */
const chipLead: Patch = {
    ...PLAIN,
    layers: [
        { shape: 'pulse', gain: 0.75, duty: 0.25, voices: 2, detune: 9, width: 0.5 },
        { shape: 'pulse', gain: 0.4, duty: 0.5, shift: 12 },
    ],
    attack: 0.001,
    decay: 0.22,
    sustain: 0.62,
    release: 0.025,
    cutoff: 11000,
    gain: 0.28,
    echo: 0.24,
    room: 0.12,
};

/** It bites: for the hardest songs. */
const screech: Patch = {
    ...PLAIN,
    layers: [
        { shape: 'saw', gain: 1, voices: 3, detune: 26, width: 0.6 },
        { shape: 'pulse', gain: 0.6, duty: 0.18, shift: 12 },
        { shape: 'saw', gain: 0.5, shift: -12 },
    ],
    attack: 0.002,
    decay: 0.25,
    sustain: 0.8,
    release: 0.04,
    cutoff: 3400,
    sweep: 1.5,
    sweepFall: 0.09,
    resonance: 0.5,
    drive: 0.7,
    gain: 0.29,
    echo: 0.22,
    room: 0.2,
};

const pluck: Patch = {
    ...PLAIN,
    layers: [{ shape: 'saw', gain: 1, voices: 3, detune: 14, width: 0.8 }],
    attack: 0.001,
    decay: 0.15,
    sustain: 0,
    release: 0.08,
    cutoff: 1500,
    sweep: 2.4,
    sweepFall: 0.06,
    resonance: 0.25,
    gain: 0.38,
    echo: 0.34,
    room: 0.25,
};

const chipPluck: Patch = {
    ...PLAIN,
    layers: [{ shape: 'pulse', gain: 0.8, duty: 0.125, voices: 2, detune: 8, width: 0.8 }],
    attack: 0.001,
    decay: 0.09,
    sustain: 0.05,
    release: 0.03,
    cutoff: 9000,
    gain: 0.22,
    echo: 0.3,
    room: 0.1,
};

const bell: Patch = {
    ...PLAIN,
    layers: [
        { shape: 'sine', gain: 0.8, ring: { ratio: 3.01, depth: 2.4, fall: 0.09 } },
        { shape: 'sine', gain: 0.35, shift: 12, ring: { ratio: 1.41, depth: 1.2, fall: 0.2 } },
    ],
    attack: 0.001,
    decay: 0.34,
    sustain: 0.08,
    release: 0.25,
    cutoff: 12000,
    gain: 0.2,
    echo: 0.4,
    room: 0.5,
};

const roundBass: Patch = {
    ...PLAIN,
    layers: [
        { shape: 'sine', gain: 0.95 },
        { shape: 'saw', gain: 0.6, shift: 12, voices: 3, detune: 14, width: 0.3 },
    ],
    attack: 0.003,
    decay: 0.2,
    sustain: 0.72,
    release: 0.025,
    cutoff: 480,
    sweep: 2.4,
    sweepFall: 0.08,
    resonance: 0.3,
    drive: 0.35,
    gain: 0.52,
};

/** Short and dry, for the lines that run in sixteenths. */
const quickBass: Patch = { ...roundBass, decay: 0.09, sustain: 0.35, sweepFall: 0.05, cutoff: 620, gain: 0.54 };

const chipBass: Patch = {
    ...PLAIN,
    layers: [
        { shape: 'triangle', gain: 1 },
        { shape: 'pulse', gain: 0.4, duty: 0.5, shift: 12 },
    ],
    attack: 0.002,
    decay: 0.18,
    sustain: 0.7,
    release: 0.02,
    cutoff: 2600,
    drive: 0.2,
    gain: 0.5,
};

/** Its phase is torn by another sine, and its filter speaks: the voice of a dubstep drop. */
const growl: Patch = {
    ...PLAIN,
    layers: [
        { shape: 'sine', gain: 0.8 },
        { shape: 'sine', gain: 0.7, shift: 12, ring: { ratio: 1, depth: 2.6, fall: 3 } },
        { shape: 'saw', gain: 0.6, shift: 12, voices: 3, detune: 22, width: 0.6 },
    ],
    attack: 0.004,
    decay: 0.5,
    sustain: 0.9,
    release: 0.03,
    cutoff: 3600,
    resonance: 0.45,
    drive: 0.7,
    gain: 0.42,
};

/** Saws that beat against each other: the bass of drum and bass. */
const reese: Patch = {
    ...PLAIN,
    layers: [
        { shape: 'sine', gain: 0.95 },
        { shape: 'saw', gain: 0.85, shift: 12, voices: 4, detune: 44, width: 0.6 },
    ],
    attack: 0.004,
    decay: 0.4,
    sustain: 0.85,
    release: 0.03,
    cutoff: 950,
    sweep: 1.2,
    sweepFall: 0.14,
    resonance: 0.2,
    drive: 0.5,
    gain: 0.36,
};

export const PATCHES = {
    wall,
    stab,
    veil,
    sawLead,
    chipLead,
    screech,
    pluck,
    chipPluck,
    bell,
    roundBass,
    quickBass,
    chipBass,
    growl,
    reese,
} as const;

/** Air that opens until the drop. A song lasts longer or shorter: `seconds` is the time that it has to climb. */
export const riser = (seconds: number): Patch => ({
    ...PLAIN,
    layers: [
        { shape: 'noise', gain: 0.8 },
        { shape: 'saw', gain: 0.22, voices: 3, detune: 30, width: 1, climb: 24 },
    ],
    attack: seconds,
    decay: 1,
    sustain: 1,
    release: 0.02,
    cutoff: 9000,
    sweep: -5.5,
    sweepFall: seconds * 0.45,
    resonance: 0.35,
    gain: 0.16,
    room: 0.3,
});
