// Bruit et filtres simulés : biquad RBJ, K-pondération BS.1770 et RMS des filtres.
import { RATE } from './journey-audio-levels-graph.ts';
import type { MockNode, ParamEvent } from './journey-audio-levels-graph.ts';
import { required } from '../../Scripts/shared/required.ts';

export interface FilterRegion {
    rate?: number;
    from?: number;
    to?: number;
}
// ------------------------------------------------------------- noise models
type Biquad = [number, number, number, number, number];
function biquad(type: string, frequency: number, q: number, rate = RATE): Biquad {
    const f = Math.min(frequency, rate * 0.49);
    const w = (2 * Math.PI * f) / rate;
    const cos = Math.cos(w);
    // Web Audio: lowpass/highpass Q is in dB, bandpass Q is linear.
    const alpha = type === 'bandpass' ? Math.sin(w) / (2 * Math.max(q, 1e-4)) : Math.sin(w) / (2 * 10 ** (q / 20));
    let b0: number, b1: number, b2: number;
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
    return [b0 / a0, b1 / a0, b2 / a0, (-2 * cos) / a0, (1 - alpha) / a0];
}

export function filteredRms(
    data: ArrayLike<number>,
    type: string,
    frequency: number,
    q: number,
    { rate = 1, from = 0, to = data.length }: FilterRegion = {}
) {
    // A playback rate r moves the spectrum: filter at f / r on the original data.
    const [b0, b1, b2, a1, a2] = biquad(type, frequency / rate, q);
    let x1 = 0,
        x2 = 0,
        y1 = 0,
        y2 = 0,
        sum = 0;
    const settle = Math.min(2000, (to - from) >> 2);
    for (let index = from; index < to; index++) {
        const x = required(data[index], 'data[index]');
        const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1;
        x1 = x;
        y2 = y1;
        y1 = y;
        if (index - from >= settle) sum += y * y;
    }
    return Math.sqrt(sum / (to - from - settle));
}

// ITU-R BS.1770 K-weighting at 48 kHz (pre-filter shelf + RLB high-pass): the
// LUFS view, so a low bass or sub swell is not over- or under-counted.
const K_STAGES: Biquad[] = [
    [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585],
    [1, -2, 1, -1.99004745483398, 0.99007225036621],
];
export function kWeight(frequency: number) {
    const w = (2 * Math.PI * frequency) / RATE;
    let gain = 1;
    for (const [b0, b1, b2, a1, a2] of K_STAGES) {
        const re = (c0: number, c1: number, c2: number) => c0 + c1 * Math.cos(w) + c2 * Math.cos(2 * w);
        const im = (c1: number, c2: number) => -(c1 * Math.sin(w) + c2 * Math.sin(2 * w));
        gain *= Math.hypot(re(b0, b1, b2), im(b1, b2)) / Math.hypot(re(1, a1, a2), im(a1, a2));
    }
    return gain;
}
export function kFiltered(data: ArrayLike<number>, from = 0, to = data.length) {
    const out = new Float32Array(to - from);
    for (let index = 0; index < out.length; index++) out[index] = required(data[from + index], 'data[from + index]');
    for (const [b0, b1, b2, a1, a2] of K_STAGES) {
        let x1 = 0,
            x2 = 0,
            y1 = 0,
            y2 = 0;
        for (const [index, x] of out.entries()) {
            const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
            x2 = x1;
            x1 = x;
            y2 = y1;
            y1 = y;
            out[index] = y;
        }
    }
    return out;
}

let white: Float32Array | null = null;
function whiteNoise(): Float32Array {
    if (white) return white;
    const raw = new Float32Array(RATE);
    let seed = 0x2f6b1d;
    for (let index = 0; index < raw.length; index++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        raw[index] = seed / 2147483648 - 1;
    }
    white = kFiltered(raw);
    return white;
}
const noiseCache = new Map<string, number>();
export function noiseRms(type: string, frequency: number, q: number, rate = 1) {
    const key = `${type}|${Math.round(frequency)}|${q}|${rate}`;
    if (!noiseCache.has(key)) noiseCache.set(key, filteredRms(whiteNoise(), type, frequency, q, { rate }));
    return noiseCache.get(key)!;
}
// Swept filters: the geometric mean of the start and end frequencies.
export function filterFrequency(filter: MockNode) {
    const values = filter.frequency.events
        .filter((event: ParamEvent) => event[0] !== 'cancel' && event[0] !== 'hold')
        .map((event: ParamEvent) => required(event[1], 'event[1]'));
    if (!values.length) return filter.frequency.value;
    return Math.sqrt(Math.min(...values) * Math.max(...values));
}

const TRIANGLE = 1 / Math.sqrt(3);
export const WAVE: Record<string, number> = { sine: Math.SQRT1_2, triangle: TRIANGLE };
export function waveFactor(type: string | undefined): number {
    return (type === undefined ? undefined : WAVE[type]) ?? TRIANGLE;
}
