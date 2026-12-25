// The effects: a few short notes, on the tonic and the fifth of the song that plays. They are never out of tune with it.
import { hz } from '../../shared/math.ts';
import { semitones, tonicFrom } from '../music/song.ts';
import type { Song } from '../music/song.ts';
import type { Bus } from './engine.ts';

interface Note {
    /** Of the scale of the song. */
    degree: number;
    wave: OscillatorType;
    seconds: number;
    gain: number;
    /** Seconds after the start of the effect. */
    delay?: number;
    /** Octaves by which it falls. */
    fall?: number;
}

interface Effect {
    notes: readonly Note[];
    /** A breath: `cutoff` in hertz, what is above is not heard. */
    noise?: { seconds: number; gain: number; cutoff: number };
}

const EFFECTS = {
    pad: {
        notes: [
            { degree: 1, wave: 'square', seconds: 0.14, gain: 0.16 },
            { degree: 8, wave: 'triangle', seconds: 0.24, gain: 0.3, delay: 0.04 },
        ],
    },
    ring: {
        notes: [
            { degree: 8, wave: 'triangle', seconds: 0.1, gain: 0.3 },
            { degree: 12, wave: 'sine', seconds: 0.2, gain: 0.26, delay: 0.05 },
        ],
    },
    coin: {
        notes: [
            { degree: 12, wave: 'triangle', seconds: 0.06, gain: 0.16 },
            { degree: 15, wave: 'triangle', seconds: 0.12, gain: 0.16, delay: 0.04 },
        ],
    },
    bigCoin: {
        notes: [8, 12, 15, 19].map((degree, index) => ({
            degree,
            wave: 'triangle',
            seconds: 0.22,
            gain: 0.3,
            delay: index * 0.06,
        })),
    },
    portal: {
        notes: [
            { degree: 1, wave: 'sawtooth', seconds: 0.3, gain: 0.1 },
            { degree: 5, wave: 'triangle', seconds: 0.36, gain: 0.26, delay: 0.05 },
        ],
        noise: { seconds: 0.35, gain: 0.12, cutoff: 3200 },
    },
    crash: {
        notes: [
            { degree: 1, wave: 'square', seconds: 0.35, gain: 0.3, fall: 3 },
            { degree: -6, wave: 'sine', seconds: 0.5, gain: 0.5, fall: 1.5 },
        ],
        noise: { seconds: 0.4, gain: 0.45, cutoff: 2600 },
    },
    win: {
        notes: [1, 5, 8, 12, 15].map((degree, index) => ({
            degree,
            wave: 'triangle',
            seconds: 0.4,
            gain: 0.26,
            delay: index * 0.08,
        })),
    },
} as const satisfies Record<string, Effect>;

export type SfxKind = keyof typeof EFFECTS;

/** The octave where the first degree is. */
const FROM = 60;
const SILENCE = 0.0001;

function playNote({ context, output }: Bus, frequency: number, start: number, { wave, seconds, gain, fall }: Note) {
    const oscillator = new OscillatorNode(context, { type: wave, frequency });
    if (fall) oscillator.frequency.exponentialRampToValueAtTime(frequency / 2 ** fall, start + seconds);
    oscillator.connect(envelope(context, gain, start, seconds)).connect(output);
    oscillator.start(start);
    oscillator.stop(start + seconds);
}

function envelope(context: AudioContext, gain: number, start: number, seconds: number) {
    const node = new GainNode(context, { gain });
    node.gain.setValueAtTime(gain, start);
    node.gain.exponentialRampToValueAtTime(SILENCE, start + seconds);
    return node;
}

function playNoise({ context, output }: Bus, start: number, { seconds, gain, cutoff }: NonNullable<Effect['noise']>) {
    const buffer = context.createBuffer(1, Math.ceil(context.sampleRate * seconds), context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let index = 0; index < samples.length; index += 1) samples[index] = Math.random() * 2 - 1;
    const source = new AudioBufferSourceNode(context, { buffer });
    source
        .connect(new BiquadFilterNode(context, { type: 'lowpass', frequency: cutoff }))
        .connect(envelope(context, gain, start, seconds))
        .connect(output);
    source.start(start);
}

export function playSfx(bus: Bus, kind: SfxKind, song: Song) {
    const { notes, noise }: Effect = EFFECTS[kind];
    const now = bus.context.currentTime;
    const tonic = tonicFrom(song, FROM);
    for (const note of notes) {
        playNote(bus, hz(tonic + semitones(song, note.degree)), now + (note.delay ?? 0), note);
    }
    if (noise) playNoise(bus, now, noise);
}
