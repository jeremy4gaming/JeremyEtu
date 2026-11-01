import { biquad, createRng, midiHz, normalize } from './dsp.ts';
import type { ModalPartial, ModalSpec, Rendered } from './types.ts';
import { required } from '../../shared/required.ts';

// Struck bars, tines and glass: a few decaying sine partials, the upper ones shorter.
export function renderModal(
    sampleRate: number,
    midi: number,
    {
        seconds,
        partials,
        strike = 0,
        seed = midi,
    }: { seconds: number; partials: readonly ModalPartial[]; strike?: number; seed?: number }
): Rendered {
    const hz = midiHz(midi);
    const out = new Float32Array(Math.floor(sampleRate * seconds));
    for (const partial of partials) {
        const frequency = hz * partial.ratio;
        if (frequency > sampleRate * 0.42) continue;
        const angle = (2 * Math.PI * frequency) / sampleRate;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const decay = Math.exp(-6.9078 / (partial.t60 * sampleRate));
        let re = 1;
        let im = 0;
        let amplitude = partial.amp;
        for (let index = 0; index < out.length; index++) {
            out[index] = required(out[index], 'out[index]') + amplitude * im;
            const nextRe = re * cos - im * sin;
            im = re * sin + im * cos;
            re = nextRe;
            amplitude *= decay;
        }
    }
    if (strike > 0) {
        const random = createRng(seed * 31 + 5);
        const filter = biquad('bandpass', Math.min(3200, hz * 3), 1.2, sampleRate);
        const length = Math.floor(sampleRate * 0.012);
        for (let index = 0; index < length; index++)
            out[index] = required(out[index], 'out[index]') + strike * filter(random() * 2 - 1) * (1 - index / length);
    }
    return { data: normalize(out, 0.9), hz };
}

export const MODAL: Readonly<Record<'marimba' | 'kalimba' | 'bell', ModalSpec>> = Object.freeze({
    marimba: {
        seconds: 1.3,
        refs: [48, 60, 72, 84],
        strike: 0.2,
        partials: [
            { ratio: 1, amp: 1, t60: 0.75 },
            { ratio: 3.98, amp: 0.34, t60: 0.17 },
            { ratio: 9.8, amp: 0.07, t60: 0.05 },
        ],
    },
    kalimba: {
        seconds: 2.2,
        refs: [60, 72, 84],
        strike: 0.12,
        partials: [
            { ratio: 1, amp: 1, t60: 1.7 },
            { ratio: 6.27, amp: 0.2, t60: 0.34 },
            { ratio: 17.5, amp: 0.04, t60: 0.1 },
        ],
    },
    bell: {
        seconds: 3.4,
        refs: [60, 72, 84],
        strike: 0.05,
        partials: [
            { ratio: 1, amp: 1, t60: 3.0 },
            { ratio: 1.0035, amp: 0.55, t60: 2.6 },
            { ratio: 2.76, amp: 0.34, t60: 1.5 },
            { ratio: 5.4, amp: 0.13, t60: 0.7 },
            { ratio: 8.93, amp: 0.05, t60: 0.3 },
        ],
    },
});
