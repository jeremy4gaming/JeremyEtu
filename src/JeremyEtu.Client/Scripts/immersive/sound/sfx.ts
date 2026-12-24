import { openBus } from './engine.ts';
import { noteFrequency, playNoise, playTone } from './tones.ts';
import type { AudioProfile, AudioSettings } from './types.ts';

interface Note {
    /** Above the bass of the theme. */
    semitone: number;
    duration: number;
    /** That of the theme by default. */
    waveform?: OscillatorType;
    gain: number;
    delay?: number;
}

interface Effect {
    notes: readonly Note[];
    noise?: { duration: number; gain: number; delay: number };
}

const SFX = {
    start: {
        notes: [
            { semitone: 12, duration: 0.12, gain: 0.1 },
            { semitone: 19, duration: 0.18, gain: 0.08, delay: 0.08 },
        ],
    },
    jump: {
        notes: [
            { semitone: 12, duration: 0.11, waveform: 'triangle', gain: 0.08 },
            { semitone: 19, duration: 0.09, waveform: 'sine', gain: 0.05, delay: 0.04 },
        ],
    },
    pad: {
        notes: [
            { semitone: 7, duration: 0.16, waveform: 'square', gain: 0.09 },
            { semitone: 19, duration: 0.22, waveform: 'sine', gain: 0.07, delay: 0.05 },
        ],
    },
    ring: {
        notes: [
            { semitone: 16, duration: 0.08, waveform: 'sine', gain: 0.09 },
            { semitone: 24, duration: 0.14, waveform: 'sine', gain: 0.06, delay: 0.06 },
        ],
    },
    coin: {
        notes: [
            { semitone: 24, duration: 0.07, waveform: 'triangle', gain: 0.08 },
            { semitone: 28, duration: 0.11, waveform: 'triangle', gain: 0.05, delay: 0.05 },
        ],
    },
    bigCoin: {
        notes: [
            { semitone: 19, duration: 0.1, waveform: 'triangle', gain: 0.1 },
            { semitone: 24, duration: 0.14, waveform: 'sine', gain: 0.08, delay: 0.05 },
            { semitone: 31, duration: 0.18, waveform: 'triangle', gain: 0.06, delay: 0.11 },
        ],
    },
    portal: {
        notes: [
            { semitone: 5, duration: 0.2, waveform: 'sawtooth', gain: 0.07 },
            { semitone: 17, duration: 0.18, waveform: 'sine', gain: 0.06, delay: 0.09 },
        ],
    },
    death: {
        notes: [
            { semitone: 5, duration: 0.22, waveform: 'sawtooth', gain: 0.1 },
            { semitone: -5, duration: 0.32, waveform: 'square', gain: 0.07, delay: 0.08 },
        ],
        noise: { duration: 0.18, gain: 0.06, delay: 0 },
    },
    win: {
        notes: [12, 16, 19, 24].map((semitone, index) => ({
            semitone,
            duration: 0.18,
            waveform: 'triangle',
            gain: 0.08,
            delay: index * 0.09,
        })),
        noise: { duration: 0.24, gain: 0.035, delay: 0.18 },
    },
} as const satisfies Record<string, Effect>;

export type SfxKind = keyof typeof SFX;

export function playSfx(settings: AudioSettings, kind: SfxKind, profile: AudioProfile) {
    const bus = openBus(settings, 'sfx');
    if (!bus) return;
    const now = bus.context.currentTime;
    const { notes, noise }: Effect = SFX[kind];
    for (const { semitone, duration, waveform = profile.waveform, gain, delay = 0 } of notes) {
        playTone(bus, noteFrequency(profile.bass, semitone), duration, waveform, gain, now + delay);
    }
    if (noise) playNoise(bus, noise.duration, noise.gain, now + noise.delay, 'highpass', 900);
}
