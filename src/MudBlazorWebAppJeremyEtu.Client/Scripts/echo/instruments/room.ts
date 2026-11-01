import { createRng } from './dsp.ts';
import { required } from '../../shared/required.ts';

// A deterministic stereo room: pre-delay, a few early reflections, then a noise tail that
// gets darker as it decays. L and R are decorrelated for width.
export function renderImpulse(
    sampleRate: number,
    seconds: number,
    channels: Float32Array[],
    { predelay = 0.012, seed = 7 }: { predelay?: number; seed?: number } = {}
) {
    const length = required(channels[0], 'channels[0]').length;
    const taps = [0.019, 0.027, 0.041, 0.057, 0.071, 0.089];
    channels.forEach((data, channel) => {
        const random = createRng(seed + channel * 977);
        let low = 0;
        for (let index = 0; index < length; index++) {
            const t = index / sampleRate - predelay;
            if (t < 0) {
                data[index] = 0;
                continue;
            }
            const coefficient = 0.1 + 0.75 * Math.exp(-t / (seconds * 0.22));
            low += coefficient * (random() * 2 - 1 - low);
            data[index] = low * Math.exp((-6.9078 * t) / seconds) * Math.min(1, t / 0.02);
        }
        taps.forEach((tap, index) => {
            const at = Math.floor((tap * (1 + channel * 0.11) + predelay) * sampleRate);
            if (at < length) data[at] = required(data[at], 'data[at]') + (index % 2 ? -1 : 1) * 0.5 * 0.8 ** index;
        });
        const fade = Math.floor(length * 0.06);
        for (let index = 0; index < fade; index++) {
            const at = length - 1 - index;
            data[at] = required(data[at], 'data[at]') * (index / fade);
        }
    });
    return channels;
}
