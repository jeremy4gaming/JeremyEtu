import { createRng } from './dsp.ts';
import { required } from '../../shared/required.ts';

// Pink noise (Paul Kellet's filter) for beds and breath, normalised to `level` RMS.
export function renderPink(sampleRate: number, seconds: number, seed: number, level: number = 0.25) {
    const random = createRng(seed);
    const out = new Float32Array(Math.floor(sampleRate * seconds));
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    let energy = 0;
    for (let index = 0; index < out.length; index++) {
        const white = random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.969 * b2 + white * 0.153852;
        b3 = 0.8665 * b3 + white * 0.3104856;
        b4 = 0.55 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.016898;
        const value = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
        b6 = white * 0.115926;
        out[index] = value;
        energy += value * value;
    }
    const gain = level / Math.sqrt(energy / out.length || 1);
    for (let index = 0; index < out.length; index++) out[index] = required(out[index], 'out[index]') * gain;
    // Cross-fade the loop point so a looped bed has no seam.
    const fade = Math.min(Math.floor(out.length / 8), Math.floor(sampleRate * 0.25));
    for (let index = 0; index < fade; index++) {
        const mix = index / fade;
        const tail = required(out[out.length - fade + index], 'out[out.length - fade + index]');
        out[index] = required(out[index], 'out[index]') * mix + tail * (1 - mix);
    }
    return out.subarray(0, out.length - fade);
}
