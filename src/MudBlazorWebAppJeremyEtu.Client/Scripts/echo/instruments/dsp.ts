import { required } from '../../shared/required.ts';

export const midiHz = (note: number) => 440 * 2 ** ((note - 69) / 12);

export function createRng(seed: number = 1): () => number {
    let state = seed >>> 0 || 1;
    return () => {
        state ^= state << 13;
        state ^= state >>> 17;
        state ^= state << 5;
        return (state >>> 0) / 4294967296;
    };
}

// Offline DSP (pure: Float32Array in, Float32Array out; testable without a context).
export function biquad(
    type: 'lowpass' | 'highpass' | 'bandpass',
    frequency: number,
    q: number,
    sampleRate: number
): (x: number) => number {
    const w = (2 * Math.PI * Math.min(frequency, sampleRate * 0.45)) / sampleRate;
    const alpha = Math.sin(w) / (2 * q);
    const cos = Math.cos(w);
    let b0;
    let b1;
    let b2;
    if (type === 'lowpass') {
        b0 = (1 - cos) / 2;
        b1 = 1 - cos;
        b2 = b0;
    } else if (type === 'highpass') {
        b0 = (1 + cos) / 2;
        b1 = -(1 + cos);
        b2 = b0;
    } else {
        b0 = alpha;
        b1 = 0;
        b2 = -alpha;
    }
    const a0 = 1 + alpha;
    const a1 = (-2 * cos) / a0;
    const a2 = (1 - alpha) / a0;
    b0 /= a0;
    b1 /= a0;
    b2 /= a0;
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    return (x) => {
        const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1;
        x1 = x;
        y2 = y1;
        y1 = y;
        return y;
    };
}

export function normalize(data: Float32Array, peak: number) {
    let max = 0;
    for (const sample of data) max = Math.max(max, Math.abs(sample));
    if (max > 0) {
        const scale = peak / max;
        for (let index = 0; index < data.length; index++) data[index] = required(data[index], 'data[index]') * scale;
    }
    // A short fade keeps every one-shot click-free even when it is cut by its length.
    const fade = Math.min(data.length, 256);
    for (let index = 0; index < fade; index++) {
        const at = data.length - 1 - index;
        data[at] = required(data[at], 'data[at]') * (index / fade);
    }
    return data;
}
