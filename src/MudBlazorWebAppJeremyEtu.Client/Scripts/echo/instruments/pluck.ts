import { createRng, midiHz, normalize } from './dsp.ts';
import type { Rendered } from './types.ts';
import { required } from '../../shared/required.ts';

// A warm plucked string: a lowpassed, comb-shaped noise burst circulating in a delay line.
export function renderPluck(
    sampleRate: number,
    midi: number,
    {
        seconds = 1.8,
        t60 = 1.2,
        brightness = 0.5,
        seed = midi,
    }: { seconds?: number; t60?: number; brightness?: number; seed?: number } = {}
): Rendered {
    const hz = midiHz(midi);
    const delay = Math.max(4, Math.round(sampleRate / hz - 0.5));
    const exact = sampleRate / (delay + 0.5);
    const random = createRng(seed * 7919);
    const ring = new Float32Array(delay);
    const raw = new Float32Array(delay);
    let smooth = 0;
    for (let index = 0; index < delay; index++) {
        smooth += brightness * (random() * 2 - 1 - smooth);
        raw[index] = smooth;
    }
    const pick = Math.max(1, Math.round(delay * 0.18));
    for (let index = 0; index < delay; index++)
        ring[index] =
            required(raw[index], 'raw[index]') - 0.55 * required(raw[(index + pick) % delay], 'raw[index + pick]');
    const loss = 10 ** (-3 / (t60 * exact));
    const out = new Float32Array(Math.floor(sampleRate * seconds));
    let at = 0;
    let body = 0;
    for (let index = 0; index < out.length; index++) {
        const current = required(ring[at], 'ring[at]');
        const next = required(ring[(at + 1) % delay], 'ring[(at + 1) % delay]');
        ring[at] = (current + next) * 0.5 * loss;
        body += 0.32 * (current - body);
        out[index] = body;
        at = (at + 1) % delay;
    }
    return { data: normalize(out, 0.9), hz: exact };
}
