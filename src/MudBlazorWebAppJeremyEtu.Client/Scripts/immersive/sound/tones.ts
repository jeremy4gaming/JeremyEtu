import { ensureAudio, getAudioDestination } from './engine.ts';
import type { ToneOptions } from './types.ts';

function isOscillatorType(value: unknown): value is OscillatorType {
    return value === 'sine' || value === 'square' || value === 'sawtooth' || value === 'triangle' || value === 'custom';
}

function isFilterType(value: unknown): value is BiquadFilterType {
    return (
        value === 'lowpass' ||
        value === 'highpass' ||
        value === 'bandpass' ||
        value === 'lowshelf' ||
        value === 'highshelf' ||
        value === 'peaking' ||
        value === 'notch' ||
        value === 'allpass'
    );
}

export function playTone(
    frequency: number,
    duration = 0.12,
    type = 'sine',
    gain = 0.08,
    when = 0,
    options: ToneOptions = {}
) {
    const context = ensureAudio();
    const destination = getAudioDestination();
    if (!context || !destination) {
        return;
    }

    const start = when || context.currentTime;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    if (isOscillatorType(type)) {
        oscillator.type = type;
    }
    oscillator.frequency.setValueAtTime(frequency, start);
    if (options.detune) {
        oscillator.detune.setValueAtTime(options.detune, start);
    }

    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(gain, start + (options.attack ?? 0.015));
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    let output: AudioNode = envelope;
    if (options.filterFrequency) {
        output = connectFilter(context, envelope, options.filterFrequency, options, start, duration);
    }

    if (typeof options.pan === 'number') {
        output = connectPanner(context, output, options.pan, start);
    }

    oscillator.connect(envelope);
    output.connect(destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
}

function connectFilter(
    context: AudioContext,
    source: AudioNode,
    frequency: number,
    options: ToneOptions,
    start: number,
    duration: number
) {
    const filter = context.createBiquadFilter();
    const filterType = options.filterType || 'lowpass';
    if (isFilterType(filterType)) {
        filter.type = filterType;
    }
    filter.frequency.setValueAtTime(frequency, start);
    if (options.filterEndFrequency) {
        filter.frequency.exponentialRampToValueAtTime(Math.max(20, options.filterEndFrequency), start + duration);
    }
    filter.Q.value = options.q ?? 0.8;
    source.connect(filter);
    return filter;
}

function connectPanner(context: AudioContext, source: AudioNode, pan: number, start: number): AudioNode {
    if (!context.createStereoPanner) {
        return source;
    }
    const panner = context.createStereoPanner();
    panner.pan.setValueAtTime(pan, start);
    source.connect(panner);
    return panner;
}

export function playLayeredTone(
    frequency: number,
    duration: number,
    type: string,
    gain: number,
    when: number,
    options: ToneOptions = {}
) {
    playTone(frequency, duration, type, gain, when, options);
    if (options.spread) {
        playTone(frequency, duration * 0.94, type, gain * 0.42, when + 0.006, {
            ...options,
            detune: (options.detune || 0) - options.spread,
            pan: -0.18,
        });
        playTone(frequency, duration * 0.98, type, gain * 0.38, when + 0.01, {
            ...options,
            detune: (options.detune || 0) + options.spread,
            pan: 0.18,
        });
    }
}

export function playPluck(frequency: number, when: number, gain: number, type = 'sawtooth', pan = 0, filter = 3400) {
    playLayeredTone(frequency, 0.11, type, gain, when, {
        attack: 0.004,
        filterFrequency: filter,
        filterEndFrequency: filter * 0.38,
        q: 1.4,
        spread: 9,
        pan,
    });
}

export function playNoise(
    duration = 0.08,
    gain = 0.05,
    when = 0,
    filterType: BiquadFilterType = 'highpass',
    frequency = 900
) {
    const context = ensureAudio();
    const destination = getAudioDestination();
    if (!context || !destination) {
        return;
    }

    const start = when || context.currentTime;
    const buffer = context.createBuffer(1, Math.max(1, context.sampleRate * duration), context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < data.length; index += 1) {
        data[index] = Math.random() * 2 - 1;
    }

    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const envelope = context.createGain();
    source.buffer = buffer;
    filter.type = filterType;
    filter.frequency.value = frequency;
    envelope.gain.setValueAtTime(gain, start);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(destination);
    source.start(start);
    source.stop(start + duration);
}
