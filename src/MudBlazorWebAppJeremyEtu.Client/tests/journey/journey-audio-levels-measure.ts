// Mesure des niveaux (RMS et crête en dBFS) et chaîne maîtresse (compresseur, compensation).
import { paramAt } from './journey-audio-levels-graph.ts';
import type { MockParam } from './journey-audio-levels-graph.ts';
import { required } from '../../Scripts/shared/required.ts';

export interface Volumes {
    master: number;
    music: number;
    sfx: number;
    ambient: number;
}
export interface LevelRow {
    group: string;
    name: string;
    variant?: string;
    role: string;
    rms: number;
    peak: number;
}
export interface Component {
    param: MockParam;
    factor: number;
    gain?: number;
}
export interface Measurement {
    rms: number;
    peak: number;
}
export const MASTER = 0.24; // runtime/Audio.js master gain at volume 1
export const DEFAULT_VOLUMES: Readonly<Volumes> = Object.freeze({ master: 1, music: 1, sfx: 1, ambient: 0.35 });
export const db = (value: number) => (value > 0 ? 20 * Math.log10(value) : -Infinity);
// ------------------------------------------------------------ measurement
// components: [{ param, factor, scale }] -> loudest 100 ms RMS and worst-case peak.
export function measure(
    components: Component[],
    from: number,
    to: number,
    scale = 1,
    dt = 0.002,
    window = 0.1
): Measurement {
    const steps = Math.ceil((to - from) / dt);
    const power = new Float64Array(steps);
    let peak = 0;
    for (let index = 0; index < steps; index++) {
        const time = from + index * dt;
        let sum = 0,
            amplitude = 0;
        for (const { param, factor, gain = 1 } of components) {
            const value = paramAt(param, time) * gain;
            sum += (value * factor) ** 2;
            amplitude += value;
        }
        power[index] = sum;
        peak = Math.max(peak, amplitude);
    }
    const width = Math.max(1, Math.round(window / dt));
    let running = 0,
        best = 0;
    for (const [index, energy] of power.entries()) {
        running += energy;
        if (index >= width) running -= required(power[index - width], 'power[index - width]');
        best = Math.max(best, running / Math.min(width, index + 1));
    }
    return { rms: Math.sqrt(best) * scale, peak: peak * scale };
}

// Static DynamicsCompressor curve in dB (spec § 1.19: identity up to the
// threshold, UA-defined knee from threshold to threshold + knee, modelled here
// as a quadratic, then 1/ratio) and its fixed makeup gain (1/curve(0 dB))^0.6.
export function compressorCurve(x: number, threshold: number, knee: number, ratio: number) {
    if (x <= threshold) return x;
    if (knee > 0 && x < threshold + knee) return x + ((1 / ratio - 1) * (x - threshold) ** 2) / (2 * knee);
    const end = knee > 0 ? threshold + (knee * (1 + 1 / ratio)) / 2 : threshold;
    return end + (x - threshold - knee) / ratio;
}
export const makeupDb = (threshold: number, knee: number, ratio: number) =>
    -0.6 * compressorCurve(0, threshold, knee, ratio);
