import { voiceBuilder } from './voices.ts';
import type { KitContext, Voice } from './types.ts';

// Ambient beds from filtered noise (always to the ambient bus).
export function ambientBed(k: KitContext, type: string, { when, level = 1 }: { when: number; level?: number }): Voice {
    const { context, ambient, pinkA, pinkB } = k;
    const built = voiceBuilder();
    const out = context.createGain();
    out.gain.value = 0;
    out.gain.setValueAtTime(0, when);
    out.gain.setTargetAtTime(level, when, 1.4);
    out.connect(ambient);
    const loop = (reference: AudioBuffer, rate: number = 1) => {
        const source = context.createBufferSource();
        source.buffer = reference;
        source.loop = true;
        source.playbackRate.value = rate;
        return source;
    };
    const stop = when + 36000;
    const filter = (kind: BiquadFilterType, frequency: number, q: number = 0.7) => {
        const node = built.add(context.createBiquadFilter());
        node.type = kind;
        node.frequency.value = frequency;
        node.Q.value = q;
        return node;
    };
    const mod = (param: AudioParam, rate: number, depth: number) => {
        const oscillator = context.createOscillator();
        oscillator.frequency.value = rate;
        const amount = built.add(context.createGain());
        amount.gain.value = depth;
        oscillator.connect(amount);
        amount.connect(param);
        built.source(oscillator, when, stop);
    };
    const layer = (reference: AudioBuffer, filters: AudioNode[], base: number, rate: number = 1) => {
        const source = loop(reference, rate);
        let head: AudioNode = source;
        for (const node of filters) {
            head.connect(node);
            head = node;
        }
        const level2 = built.add(context.createGain());
        level2.gain.value = base;
        head.connect(level2);
        level2.connect(out);
        built.source(source, when, stop);
        return level2;
    };
    if (type === 'wind') {
        const band = filter('bandpass', 480, 0.6);
        const body = layer(pinkA, [band], 0.5);
        mod(body.gain, 0.063, 0.3);
        mod(body.gain, 0.17, 0.1);
        mod(band.frequency, 0.045, 130);
        const rustle = layer(pinkB, [filter('highpass', 2800, 0.7), filter('bandpass', 5200, 1.1)], 0.1);
        mod(rustle.gain, 0.21, 0.07);
        mod(rustle.gain, 0.53, 0.03);
    } else if (type === 'water') {
        const lap = layer(pinkA, [filter('lowpass', 650, 0.6)], 0.4);
        mod(lap.gain, 0.19, 0.28);
        mod(lap.gain, 0.31, 0.14);
        const sparkle = layer(pinkB, [filter('bandpass', 1900, 1.8)], 0.1, 1.1);
        mod(sparkle.gain, 0.83, 0.07);
        mod(sparkle.gain, 1.3, 0.04);
    } else if (type === 'night') {
        const air = layer(pinkA, [filter('lowpass', 220, 0.6)], 0.5);
        mod(air.gain, 0.037, 0.2);
        const hiss = layer(pinkB, [filter('highpass', 3500, 0.7), filter('lowpass', 9000, 0.7)], 0.035);
        mod(hiss.gain, 0.05, 0.02);
    } else {
        // hall
        const room = layer(pinkA, [filter('bandpass', 260, 0.5), filter('lowpass', 900, 0.7)], 0.35);
        mod(room.gain, 0.05, 0.1);
        layer(pinkB, [filter('highpass', 4500, 0.7)], 0.018);
    }
    return built.finish(out);
}
