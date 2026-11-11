import { midiHz } from './dsp.ts';
import { voiceBuilder } from './voices.ts';
import type { KitContext, Voice } from './types.ts';
import { required } from '../../shared/required.ts';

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
    }: {
        when: number;
        notes: number[];
        duration: number;
        velocity: number;
        attack?: number | undefined;
        release?: number | undefined;
        bright?: number | undefined;
    }
): Voice {
    const { context, strips } = k;
    const built = voiceBuilder();
    const filter = built.add(context.createBiquadFilter());
    filter.type = 'lowpass';
    filter.Q.value = 0.4;
    filter.frequency.value = 420;
    filter.frequency.setTargetAtTime(900 + 1700 * bright, when, attack * 0.7);
    const env = built.add(context.createGain());
    env.gain.value = 0;
    env.gain.setValueAtTime(0, when);
    env.gain.setTargetAtTime(velocity * 0.06, when, attack / 3);
    env.gain.setTargetAtTime(0, when + duration, release / 3);
    filter.connect(env);
    env.connect(required(strips['pad'], 'strips.pad'));
    const stop = when + duration + release * 1.6 + 0.05;
    for (const note of notes)
        for (const cents of [-8, 8]) {
            const oscillator = context.createOscillator();
            oscillator.type = 'sawtooth';
            oscillator.frequency.value = midiHz(note);
            oscillator.detune.value = cents;
            oscillator.connect(filter);
            built.source(oscillator, when, stop);
        }
    return built.finish(env);
}

export function bassVoice(
    k: KitContext,
    { when, midi, duration, velocity }: { when: number; midi: number; duration: number; velocity: number }
): Voice {
    const { context, strips } = k;
    const built = voiceBuilder();
    const hz = midiHz(midi);
    const oscillator = context.createOscillator();
    oscillator.frequency.value = hz;
    k.setWave(oscillator, 'bass', [1, 0.38, 0.14, 0.05], 'triangle');
    const filter = built.add(context.createBiquadFilter());
    filter.type = 'lowpass';
    filter.Q.value = 0.5;
    filter.frequency.value = Math.min(1100, Math.max(260, hz * 6));
    const env = built.add(context.createGain());
    env.gain.value = 0;
    const peak = velocity * 0.55;
    env.gain.setValueAtTime(0, when);
    env.gain.setTargetAtTime(peak, when, 0.004);
    env.gain.setTargetAtTime(peak * 0.7, when + 0.03, 0.09);
    env.gain.setTargetAtTime(0, when + Math.max(0.05, duration), 0.035);
    oscillator.connect(filter);
    filter.connect(env);
    env.connect(required(strips['bass'], 'strips.bass'));
    built.source(oscillator, when, when + Math.max(0.05, duration) + 0.3);
    return built.finish(env);
}

// Breath flute: a soft harmonic wave with a gentle scoop, delayed vibrato and a noisy chiff.
export function fluteVoice(
    k: KitContext,
    {
        when,
        midi,
        duration,
        velocity,
        detune = 0,
    }: { when: number; midi: number; duration: number; velocity: number; detune?: number }
): Voice {
    const { context, strips } = k;
    const built = voiceBuilder();
    const hz = midiHz(midi);
    const stop = when + duration + 0.6;
    const oscillator = context.createOscillator();
    k.setWave(oscillator, 'flute', [1, 0.17, 0.06, 0.02], 'sine');
    oscillator.frequency.setValueAtTime(hz * 0.985, when);
    oscillator.frequency.setTargetAtTime(hz, when, 0.03);
    if (detune) oscillator.detune.value = detune;
    const vibrato = context.createOscillator();
    vibrato.frequency.value = 4.9 + k.rng() * 0.8;
    const depth = built.add(context.createGain());
    depth.gain.value = 0;
    depth.gain.setTargetAtTime(13, when + 0.2, 0.25);
    vibrato.connect(depth);
    depth.connect(oscillator.detune);
    const tone = built.add(context.createGain());
    tone.gain.value = 0;
    const peak = velocity * 0.5;
    tone.gain.setValueAtTime(0, when);
    tone.gain.setTargetAtTime(peak, when, 0.022);
    tone.gain.setTargetAtTime(0, when + duration, 0.06);
    const breath = context.createBufferSource();
    breath.buffer = k.white;
    breath.loop = true;
    const band = built.add(context.createBiquadFilter());
    band.type = 'bandpass';
    band.frequency.value = Math.min(5200, hz * 4.5);
    band.Q.value = 0.9;
    const air = built.add(context.createGain());
    air.gain.value = 0;
    air.gain.setValueAtTime(0, when);
    air.gain.setTargetAtTime(velocity * 0.2, when, 0.006);
    air.gain.setTargetAtTime(velocity * 0.03, when + 0.025, 0.05);
    air.gain.setTargetAtTime(0, when + duration, 0.05);
    const out = context.createGain();
    out.gain.value = 1;
    oscillator.connect(tone);
    tone.connect(out);
    breath.connect(band);
    band.connect(air);
    air.connect(out);
    out.connect(required(strips['lead'], 'strips.lead'));
    built.source(oscillator, when, stop);
    built.source(vibrato, when, stop);
    built.source(breath, when, stop);
    return built.finish(out);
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
