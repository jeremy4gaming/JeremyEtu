import { biquad, createRng, normalize } from './dsp.ts';
import type { Rendered } from './types.ts';
import { required } from '../../shared/required.ts';

type Noise = () => number;
type DrumRenderer = (sampleRate: number, noise: Noise) => Rendered;

const TAU = 2 * Math.PI;
const envelope = (t: number, attack: number, decay: number) => (1 - Math.exp(-t / attack)) * Math.exp(-t / decay);
const make = (sampleRate: number, seconds: number) => new Float32Array(Math.floor(sampleRate * seconds));

// Six detuned square waves: the metallic shimmer of a cymbal, before any filtering.
const METAL = [263, 400, 421, 474, 587, 845];
function metal(t: number, scale: number): number {
    let sum = 0;
    for (const hz of METAL) sum += Math.sin(TAU * hz * scale * t) >= 0 ? 1 : -1;
    return sum / METAL.length;
}

// A deep, punchy kick: a fast pitch drop into a long sub tail, a beater click on top.
function kick(sampleRate: number, noise: Noise): Rendered {
    const out = make(sampleRate, 0.55);
    let phase = 0;
    const click = biquad('lowpass', 3200, 0.7, sampleRate);
    for (let index = 0; index < out.length; index++) {
        const t = index / sampleRate;
        phase += (TAU * (46 + 150 * Math.exp(-t / 0.018) + 26 * Math.exp(-t / 0.07))) / sampleRate;
        const body = Math.sin(phase) * (0.75 * Math.exp(-t / 0.2) + 0.25 * Math.exp(-t / 0.05));
        out[index] = Math.tanh(1.9 * body * Math.min(1, t / 0.001)) + 0.3 * click(noise()) * Math.exp(-t / 0.0035);
    }
    return { data: normalize(out, 0.9), hz: 55 };
}

// Snare: two shell modes under a bright, short rattle of wires.
function snare(sampleRate: number, noise: Noise): Rendered {
    const out = make(sampleRate, 0.36);
    const band = biquad('bandpass', 2100, 0.6, sampleRate);
    const air = biquad('highpass', 4800, 0.7, sampleRate);
    for (let index = 0; index < out.length; index++) {
        const t = index / sampleRate;
        const drop = 1 + 0.22 * Math.exp(-t / 0.014);
        const body =
            Math.sin(TAU * 186 * drop * t) * Math.exp(-t / 0.055) +
            0.5 * Math.sin(TAU * 332 * drop * t) * Math.exp(-t / 0.03);
        out[index] =
            Math.min(1, t / 0.0006) *
            (0.6 * body + 0.85 * band(noise()) * Math.exp(-t / 0.07) + 0.3 * air(noise()) * Math.exp(-t / 0.11));
    }
    return { data: normalize(out, 0.85), hz: 180 };
}

function hat(sampleRate: number, noise: Noise, open: boolean): Rendered {
    const out = make(sampleRate, open ? 0.6 : 0.16);
    const high = biquad('highpass', 7200, 0.8, sampleRate);
    const low = biquad('lowpass', 13000, 0.7, sampleRate);
    for (let index = 0; index < out.length; index++) {
        const t = index / sampleRate;
        out[index] = low(high(0.6 * metal(t, 13.2) + 0.5 * noise())) * envelope(t, 0.0015, open ? 0.14 : 0.026);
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
            (Math.sin(TAU * 1046.5 * t) * Math.exp(-t / 0.032) +
                0.38 * Math.sin(TAU * 1046.5 * 2.27 * t) * Math.exp(-t / 0.016)) *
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
        phase += (TAU * (82 + 68 * Math.exp(-t / 0.05))) / sampleRate;
        out[index] =
            Math.min(1, t / 0.001) *
            (Math.sin(phase) * Math.exp(-t / 0.24) +
                0.25 * Math.sin(phase * 1.59) * Math.exp(-t / 0.11) +
                0.3 * skin(noise()) * Math.exp(-t / 0.018));
    }
    return { data: normalize(out, 0.9), hz: 82 };
}

// Hand clap: three quick slaps, then the room.
function clap(sampleRate: number, noise: Noise): Rendered {
    const out = make(sampleRate, 0.3);
    const band = biquad('bandpass', 1350, 0.9, sampleRate);
    const air = biquad('highpass', 2600, 0.7, sampleRate);
    for (let index = 0; index < out.length; index++) {
        const t = index / sampleRate;
        let slaps = 0;
        for (const start of [0, 0.011, 0.023]) if (t >= start) slaps += Math.exp(-(t - start) / 0.006);
        const source = noise();
        out[index] = (0.8 * band(source) + 0.35 * air(source)) * (0.7 * slaps + (t > 0.023 ? Math.exp(-t / 0.075) : 0));
    }
    return { data: normalize(out, 0.85), hz: 1 };
}

// Crash cymbal: a wash of metal and noise that opens fast and dies slowly.
function crash(sampleRate: number, noise: Noise): Rendered {
    const out = make(sampleRate, 1.7);
    const high = biquad('highpass', 3400, 0.7, sampleRate);
    const low = biquad('lowpass', 11000, 0.7, sampleRate);
    for (let index = 0; index < out.length; index++) {
        const t = index / sampleRate;
        const wash = 0.5 * metal(t, 9.7) + 0.35 * metal(t, 6.1) + 0.7 * noise();
        out[index] = low(high(wash)) * (0.6 * envelope(t, 0.002, 0.42) + 0.4 * envelope(t, 0.004, 0.1));
    }
    return { data: normalize(out, 0.8), hz: 1 };
}

// Rim click: a dry, woody knock.
function rim(sampleRate: number, noise: Noise): Rendered {
    const out = make(sampleRate, 0.1);
    const tick = biquad('bandpass', 2400, 2, sampleRate);
    for (let index = 0; index < out.length; index++) {
        const t = index / sampleRate;
        out[index] =
            Math.min(1, t / 0.0003) *
            (Math.sin(TAU * 1720 * t) * Math.exp(-t / 0.009) +
                0.6 * Math.sin(TAU * 498 * t) * Math.exp(-t / 0.014) +
                0.5 * tick(noise()) * Math.exp(-t / 0.003));
    }
    return { data: normalize(out, 0.85), hz: 1 };
}

const DRUM_RENDERERS: Record<string, DrumRenderer> = {
    kick,
    snare,
    hat: (sampleRate, noise) => hat(sampleRate, noise, false),
    openHat: (sampleRate, noise) => hat(sampleRate, noise, true),
    shaker,
    wood,
    tom,
    clap,
    crash,
    rim,
};
export const DRUM_NAMES = Object.keys(DRUM_RENDERERS);

export function renderDrum(sampleRate: number, name: string): Rendered {
    const random = createRng(name.length * 977 + name.charCodeAt(0) * 131);
    const noise = () => random() * 2 - 1;
    if (!Object.hasOwn(DRUM_RENDERERS, name)) throw new Error(`Unknown drum ${name}`);
    const render = required(DRUM_RENDERERS[name], 'DRUM_RENDERERS[name]');
    return render(sampleRate, noise);
}
