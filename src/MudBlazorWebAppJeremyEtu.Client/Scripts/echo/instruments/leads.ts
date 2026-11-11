import { midiHz } from './dsp.ts';
import { voiceBuilder } from './voices.ts';
import type { KitContext, Voice } from './types.ts';
import { required } from '../../shared/required.ts';

type LeadParams = {
    when: number;
    midi: number;
    duration: number;
    velocity: number;
    detune?: number;
    destination?: AudioNode | undefined;
};

const leadOut = (k: KitContext, destination: AudioNode | undefined): AudioNode =>
    destination ?? required(k.strips['lead'], 'strips.lead');

// A vibrato that only blooms once the note is held, shared by every oscillator of a voice.
function vibrato(
    k: KitContext,
    built: ReturnType<typeof voiceBuilder>,
    { when, stop, cents, onset }: { when: number; stop: number; cents: number; onset: number },
    targets: OscillatorNode[]
) {
    const lfo = k.context.createOscillator();
    lfo.frequency.value = 4.9 + k.rng() * 0.8;
    const depth = built.add(k.context.createGain());
    depth.gain.value = 0;
    depth.gain.setTargetAtTime(cents, when + onset, 0.25);
    lfo.connect(depth);
    for (const target of targets) depth.connect(target.detune);
    built.source(lfo, when, stop);
}

// Breath flute: a soft harmonic wave with a gentle scoop, delayed vibrato and a noisy chiff.
export function fluteVoice(
    k: KitContext,
    { when, midi, duration, velocity, detune = 0, destination }: LeadParams
): Voice {
    const { context } = k;
    const built = voiceBuilder();
    const hz = midiHz(midi);
    const stop = when + duration + 0.6;
    const oscillator = context.createOscillator();
    k.setWave(oscillator, 'flute', [1, 0.17, 0.06, 0.02], 'sine');
    oscillator.frequency.setValueAtTime(hz * 0.985, when);
    oscillator.frequency.setTargetAtTime(hz, when, 0.03);
    if (detune) oscillator.detune.value = detune;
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
    out.connect(leadOut(k, destination));
    built.source(oscillator, when, stop);
    vibrato(k, built, { when, stop, cents: 13, onset: 0.2 }, [oscillator]);
    built.source(breath, when, stop);
    return built.finish(out);
}

// Soft brass: a reedy wave whose filter opens with the breath, then settles. Warm, vocal.
export function reedVoice(
    k: KitContext,
    { when, midi, duration, velocity, detune = 0, destination }: LeadParams
): Voice {
    const { context } = k;
    const built = voiceBuilder();
    const hz = midiHz(midi);
    const stop = when + duration + 0.5;
    const oscillator = context.createOscillator();
    k.setWave(oscillator, 'reed', [1, 0.55, 0.42, 0.28, 0.2, 0.13, 0.09, 0.06, 0.04], 'sawtooth');
    oscillator.frequency.setValueAtTime(hz * 0.975, when);
    oscillator.frequency.setTargetAtTime(hz, when, 0.025);
    if (detune) oscillator.detune.value = detune;
    const filter = built.add(context.createBiquadFilter());
    filter.type = 'lowpass';
    filter.Q.value = 0.9;
    filter.frequency.value = hz * 1.3;
    filter.frequency.setValueAtTime(hz * 1.3, when);
    filter.frequency.setTargetAtTime(Math.min(5200, hz * (3.2 + 1.6 * velocity)), when, 0.045);
    filter.frequency.setTargetAtTime(Math.min(4200, hz * 2.8), when + 0.14, 0.22);
    const env = context.createGain();
    env.gain.value = 0;
    env.gain.setValueAtTime(0, when);
    env.gain.setTargetAtTime(velocity * 0.42, when, 0.018);
    env.gain.setTargetAtTime(0, when + duration, 0.07);
    oscillator.connect(filter);
    filter.connect(env);
    env.connect(leadOut(k, destination));
    built.source(oscillator, when, stop);
    vibrato(k, built, { when, stop, cents: 9, onset: 0.22 }, [oscillator]);
    return built.finish(env);
}

// Synth lead: two detuned saws through a resonant filter that snaps shut. Bright and urgent.
export function synthVoice(
    k: KitContext,
    { when, midi, duration, velocity, detune = 0, destination }: LeadParams
): Voice {
    const { context } = k;
    const built = voiceBuilder();
    const hz = midiHz(midi);
    const stop = when + duration + 0.4;
    const filter = built.add(context.createBiquadFilter());
    filter.type = 'lowpass';
    filter.Q.value = 1.8;
    filter.frequency.value = Math.min(7000, hz * 7);
    filter.frequency.setValueAtTime(Math.min(7000, hz * 7), when);
    filter.frequency.setTargetAtTime(Math.min(4500, hz * 3), when + 0.01, 0.12);
    const env = context.createGain();
    env.gain.value = 0;
    const peak = velocity * 0.2;
    env.gain.setValueAtTime(0, when);
    env.gain.setTargetAtTime(peak, when, 0.006);
    env.gain.setTargetAtTime(peak * 0.75, when + 0.04, 0.15);
    env.gain.setTargetAtTime(0, when + duration, 0.05);
    filter.connect(env);
    env.connect(leadOut(k, destination));
    const oscillators = [-9, 9].map((cents) => {
        const oscillator = context.createOscillator();
        oscillator.type = 'sawtooth';
        oscillator.frequency.value = hz;
        oscillator.detune.value = cents + detune;
        oscillator.connect(filter);
        return built.source(oscillator, when, stop);
    });
    vibrato(k, built, { when, stop, cents: 7, onset: 0.25 }, oscillators);
    return built.finish(env);
}
