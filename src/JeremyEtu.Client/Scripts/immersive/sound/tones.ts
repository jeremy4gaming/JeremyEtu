import type { Bus, ToneOptions } from './types.ts';

export const noteFrequency = (root: number, semitone: number) => root * 2 ** (semitone / 12);

export function playTone(
    { context, output }: Bus,
    frequency: number,
    duration: number,
    waveform: OscillatorType,
    gain: number,
    start: number,
    options: ToneOptions = {}
) {
    const oscillator = context.createOscillator();
    oscillator.type = waveform;
    oscillator.frequency.setValueAtTime(frequency, start);
    if (options.detune) oscillator.detune.setValueAtTime(options.detune, start);

    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(gain, start + (options.attack ?? 0.015));
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    let last = oscillator.connect(envelope);
    if (options.filterFrequency) {
        const filter = context.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(options.filterFrequency, start);
        if (options.filterEndFrequency) {
            filter.frequency.exponentialRampToValueAtTime(options.filterEndFrequency, start + duration);
        }
        filter.Q.value = options.q ?? 0.8;
        last = last.connect(filter);
    }
    if (options.pan !== undefined) {
        const panner = context.createStereoPanner();
        panner.pan.setValueAtTime(options.pan, start);
        last = last.connect(panner);
    }
    last.connect(output);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
}

/** A tone and two others beside it, a little out of tune: the sound is wider. */
export function playWideTone(
    bus: Bus,
    frequency: number,
    duration: number,
    waveform: OscillatorType,
    gain: number,
    start: number,
    options: ToneOptions & { spread: number }
) {
    const { spread } = options;
    playTone(bus, frequency, duration, waveform, gain, start, options);
    playTone(bus, frequency, duration * 0.94, waveform, gain * 0.42, start + 0.006, {
        ...options,
        detune: -spread,
        pan: -0.18,
    });
    playTone(bus, frequency, duration * 0.98, waveform, gain * 0.38, start + 0.01, {
        ...options,
        detune: spread,
        pan: 0.18,
    });
}

export function playNoise(
    { context, output }: Bus,
    duration: number,
    gain: number,
    start: number,
    filterType: BiquadFilterType,
    frequency: number
) {
    const buffer = context.createBuffer(1, context.sampleRate * duration, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < data.length; index += 1) {
        data[index] = Math.random() * 2 - 1;
    }

    const source = context.createBufferSource();
    source.buffer = buffer;
    const filter = context.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = frequency;
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(gain, start);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter).connect(envelope).connect(output);
    source.start(start);
    source.stop(start + duration);
}
