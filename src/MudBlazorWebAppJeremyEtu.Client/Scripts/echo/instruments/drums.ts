import { biquad, createRng, normalize } from './dsp.ts';
import type { Rendered } from './types.ts';
import { required } from '../../shared/required.ts';

type Noise = () => number;
type DrumRenderer = (sampleRate: number, noise: Noise) => Rendered;

const envelope = (t: number, attack: number, decay: number) => (1 - Math.exp(-t / attack)) * Math.exp(-t / decay);
const make = (sampleRate: number, seconds: number) => new Float32Array(Math.floor(sampleRate * seconds));

function kick(sampleRate: number, noise: Noise): Rendered {
    const out = make(sampleRate, 0.5);
    let phase = 0;
    const click = biquad('lowpass', 2500, 0.7, sampleRate);
    for (let index = 0; index < out.length; index++) {
        const t = index / sampleRate;
        phase += (2 * Math.PI * (44 + 112 * Math.exp(-t / 0.026))) / sampleRate;
        out[index] =
            Math.tanh(1.5 * Math.sin(phase) * Math.exp(-t / 0.17) * Math.min(1, t / 0.0012)) +
            0.22 * click(noise()) * Math.exp(-t / 0.004);
    }
    return { data: normalize(out, 0.9), hz: 55 };
}

function snare(sampleRate: number, noise: Noise): Rendered {
    const out = make(sampleRate, 0.34);
    const band = biquad('bandpass', 2300, 0.7, sampleRate);
    const air = biquad('highpass', 5200, 0.7, sampleRate);
    for (let index = 0; index < out.length; index++) {
        const t = index / sampleRate;
        const body = Math.sin(2 * Math.PI * (178 + 40 * Math.exp(-t / 0.02)) * t) * Math.exp(-t / 0.045);
        out[index] =
            Math.min(1, t / 0.0008) *
            (0.62 * body + 0.9 * band(noise()) * Math.exp(-t / 0.075) + 0.22 * air(noise()) * Math.exp(-t / 0.13));
    }
    return { data: normalize(out, 0.85), hz: 180 };
}

function hat(sampleRate: number, noise: Noise, open: boolean): Rendered {
    const out = make(sampleRate, open ? 0.55 : 0.2);
    const high = biquad('highpass', 6800, 0.8, sampleRate);
    const low = biquad('lowpass', 12000, 0.7, sampleRate);
    for (let index = 0; index < out.length; index++) {
        const t = index / sampleRate;
        out[index] = low(high(noise())) * envelope(t, 0.004, open ? 0.12 : 0.03);
    }
    return { data: normalize(out, 0.8), hz: 1 };
}

function shaker(sampleRate: number, noise: Noise): Rendered {
    const out = make(sampleRate, 0.16);
    const band = biquad('bandpass', 5600, 1.1, sampleRate);
    for (let index = 0; index < out.length; index++) {
        const t = index / sampleRate;
        out[index] = band(noise()) * envelope(t, 0.014, 0.045);
    }
    return { data: normalize(out, 0.8), hz: 1 };
}

function wood(sampleRate: number, noise: Noise): Rendered {
    const out = make(sampleRate, 0.18);
    const tick = biquad('bandpass', 3200, 1.4, sampleRate);
    for (let index = 0; index < out.length; index++) {
        const t = index / sampleRate;
        out[index] =
            (Math.sin(2 * Math.PI * 1046.5 * t) * Math.exp(-t / 0.032) +
                0.38 * Math.sin(2 * Math.PI * 1046.5 * 2.27 * t) * Math.exp(-t / 0.016)) *
                Math.min(1, t / 0.0004) +
            0.25 * tick(noise()) * Math.exp(-t / 0.004);
    }
    return { data: normalize(out, 0.85), hz: 1046.5 };
}

function tom(sampleRate: number, noise: Noise): Rendered {
    const out = make(sampleRate, 0.9);
    let phase = 0;
    const skin = biquad('bandpass', 900, 1, sampleRate);
    for (let index = 0; index < out.length; index++) {
        const t = index / sampleRate;
        phase += (2 * Math.PI * (82 + 68 * Math.exp(-t / 0.05))) / sampleRate;
        out[index] =
            Math.min(1, t / 0.001) *
            (Math.sin(phase) * Math.exp(-t / 0.24) +
                0.25 * Math.sin(phase * 1.59) * Math.exp(-t / 0.11) +
                0.3 * skin(noise()) * Math.exp(-t / 0.018));
    }
    return { data: normalize(out, 0.9), hz: 82 };
}

const DRUM_RENDERERS: Record<string, DrumRenderer> = {
    kick,
    snare,
    hat: (sampleRate, noise) => hat(sampleRate, noise, false),
    openHat: (sampleRate, noise) => hat(sampleRate, noise, true),
    shaker,
    wood,
    tom,
};

export function renderDrum(sampleRate: number, name: string): Rendered {
    const random = createRng(name.length * 977 + name.charCodeAt(0) * 131);
    const noise = () => random() * 2 - 1;
    if (!Object.hasOwn(DRUM_RENDERERS, name)) throw new Error(`Unknown drum ${name}`);
    const render = required(DRUM_RENDERERS[name], 'DRUM_RENDERERS[name]');
    return render(sampleRate, noise);
}
