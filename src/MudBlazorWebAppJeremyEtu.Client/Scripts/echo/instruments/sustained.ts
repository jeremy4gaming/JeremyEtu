import { midiHz } from './dsp.ts';
import { voiceBuilder } from './voices.ts';
import type { KitContext, Voice } from './types.ts';
import { required } from '../../shared/required.ts';

// Pad timbres: `warm` detuned saws, `hollow` odd harmonics (reed organ), `glass` a clear
// bowed-glass spectrum. Each has its own brightness range and level trim.
type PadTone = { wave: number[] | null; floor: number; span: number; trim: number };
const PAD_TONES: Record<string, PadTone> = {
    warm: { wave: null, floor: 900, span: 1700, trim: 1 },
    hollow: { wave: [1, 0, 0.42, 0, 0.2, 0, 0.1, 0, 0.06], floor: 1200, span: 2200, trim: 1.5 },
    glass: { wave: [1, 0.45, 0.1, 0.22, 0.05, 0.1, 0.02, 0.06], floor: 1500, span: 2600, trim: 1.4 },
};
const WARM = required(PAD_TONES['warm'], 'PAD_TONES.warm');

export function padVoice(
    k: KitContext,
    {
        when,
        notes,
        duration,
        velocity,
        attack = 0.7,
        release = 1.1,
        bright = 0.5,
        tone = 'warm',
    }: {
        when: number;
        notes: number[];
        duration: number;
        velocity: number;
        attack?: number | undefined;
        release?: number | undefined;
        bright?: number | undefined;
        tone?: string | undefined;
    }
): Voice {
    const { context, strips } = k;
    const timbre = PAD_TONES[tone] ?? WARM;
    const built = voiceBuilder();
    const filter = built.add(context.createBiquadFilter());
    filter.type = 'lowpass';
    filter.Q.value = 0.4;
    filter.frequency.value = 420;
    filter.frequency.setTargetAtTime(timbre.floor + timbre.span * bright, when, attack * 0.7);
    const env = built.add(context.createGain());
    env.gain.value = 0;
    env.gain.setValueAtTime(0, when);
    env.gain.setTargetAtTime(velocity * 0.06 * timbre.trim, when, attack / 3);
    env.gain.setTargetAtTime(0, when + duration, release / 3);
    filter.connect(env);
    env.connect(required(strips['pad'], 'strips.pad'));
    const stop = when + duration + release * 1.6 + 0.05;
    for (const note of notes)
        for (const cents of [-8, 8]) {
            const oscillator = context.createOscillator();
            if (timbre.wave) k.setWave(oscillator, `pad-${tone}`, timbre.wave, 'triangle');
            else oscillator.type = 'sawtooth';
            oscillator.frequency.value = midiHz(note);
            oscillator.detune.value = cents;
            oscillator.connect(filter);
            built.source(oscillator, when, stop);
        }
    return built.finish(env);
}

// Bass timbres. `open`/`close` are the filter cutoff at the attack and after it settles (in
// harmonics of the note), `sustain` the level the note falls to while held.
type BassTone = {
    wave: number[];
    open: number;
    close: number;
    settle: number;
    q: number;
    sustain: number;
    fall: number;
    peak: number;
};
const BASS_TONES: Record<string, BassTone> = {
    round: {
        wave: [1, 0.38, 0.14, 0.05],
        open: 6,
        close: 6,
        settle: 0.1,
        q: 0.5,
        sustain: 0.7,
        fall: 0.09,
        peak: 0.55,
    },
    sub: { wave: [1, 0.22, 0.06], open: 5, close: 4, settle: 0.1, q: 0.5, sustain: 0.85, fall: 0.12, peak: 0.6 },
    pick: {
        wave: [1, 0.55, 0.3, 0.18, 0.1, 0.06],
        open: 9,
        close: 3,
        settle: 0.06,
        q: 0.8,
        sustain: 0.4,
        fall: 0.16,
        peak: 0.6,
    },
    synth: {
        wave: [1, 0.7, 0.5, 0.38, 0.3, 0.24, 0.2, 0.16, 0.13, 0.1],
        open: 11,
        close: 3,
        settle: 0.07,
        q: 2.2,
        sustain: 0.75,
        fall: 0.1,
        peak: 0.44,
    },
};
const ROUND = required(BASS_TONES['round'], 'BASS_TONES.round');

export function bassVoice(
    k: KitContext,
    {
        when,
        midi,
        duration,
        velocity,
        tone = 'round',
    }: { when: number; midi: number; duration: number; velocity: number; tone?: string | undefined }
): Voice {
    const { context } = k;
    const timbre = BASS_TONES[tone] ?? ROUND;
    const built = voiceBuilder();
    const hz = midiHz(midi);
    const oscillator = context.createOscillator();
    oscillator.frequency.value = hz;
    k.setWave(oscillator, `bass-${tone}`, timbre.wave, 'triangle');
    const filter = built.add(context.createBiquadFilter());
    filter.type = 'lowpass';
    filter.Q.value = timbre.q;
    const cutoff = (harmonics: number) => Math.min(2600, Math.max(240, hz * harmonics));
    filter.frequency.value = cutoff(timbre.open);
    filter.frequency.setValueAtTime(cutoff(timbre.open), when);
    filter.frequency.setTargetAtTime(cutoff(timbre.close), when + 0.01, timbre.settle);
    const env = built.add(context.createGain());
    env.gain.value = 0;
    const peak = velocity * timbre.peak;
    const held = Math.max(0.05, duration);
    env.gain.setValueAtTime(0, when);
    env.gain.setTargetAtTime(peak, when, 0.004);
    env.gain.setTargetAtTime(peak * timbre.sustain, when + 0.03, timbre.fall);
    env.gain.setTargetAtTime(0, when + held, 0.035);
    oscillator.connect(filter);
    filter.connect(env);
    env.connect(k.bassIn);
    built.source(oscillator, when, when + held + 0.3);
    return built.finish(env);
}

export function riserVoice(
    k: KitContext,
    { when, duration, velocity }: { when: number; duration: number; velocity: number }
): Voice {
    const { context, strips } = k;
    const built = voiceBuilder();
    const source = context.createBufferSource();
    source.buffer = k.white;
    source.loop = true;
    const filter = built.add(context.createBiquadFilter());
    filter.type = 'bandpass';
    filter.Q.value = 1.6;
    filter.frequency.value = 500;
    filter.frequency.setTargetAtTime(7000, when, duration / 2.6);
    const env = built.add(context.createGain());
    env.gain.value = 0;
    env.gain.setValueAtTime(0, when);
    env.gain.setTargetAtTime(velocity * 0.22, when, duration / 3);
    env.gain.setTargetAtTime(0, when + duration, 0.02);
    source.connect(filter);
    filter.connect(env);
    env.connect(required(strips['hat'], 'strips.hat'));
    built.source(source, when, when + duration + 0.12);
    return built.finish(env);
}
