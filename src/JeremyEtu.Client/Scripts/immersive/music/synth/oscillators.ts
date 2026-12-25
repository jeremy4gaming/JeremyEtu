// The raw waves of the instruments. Each function adds one wave to both sides of a note, in a loop that does nothing
// else: a song holds hundreds of millions of these samples.
import { rand } from '../../../shared/random.ts';
import { TURN } from '../../../shared/math.ts';

export interface Stereo {
    left: Float32Array<ArrayBuffer>;
    right: Float32Array<ArrayBuffer>;
}

export const stereo = (length: number): Stereo => ({
    left: new Float32Array(length),
    right: new Float32Array(length),
});

export interface Wave {
    /** Periods per sample, and what multiplies them during the first `glide` samples. */
    step: number;
    growth: number;
    glide: number;
    /** Where the wave starts, from 0 to 1. */
    phase: number;
    left: number;
    right: number;
}

/** Rounds off the jump of a saw: without it, the high notes ring out of tune (polyBLEP). */
function rounded(phase: number, step: number) {
    if (phase < step) {
        const t = phase / step;
        return t + t - t * t - 1;
    }
    if (phase > 1 - step) {
        const t = (phase - 1) / step;
        return t * t + t + t + 1;
    }
    return 0;
}

export function addSaw({ left, right }: Stereo, wave: Wave) {
    const { growth, glide, left: toLeft, right: toRight } = wave;
    let { phase, step } = wave;
    for (let index = 0; index < left.length; index += 1) {
        const value = 2 * phase - 1 - rounded(phase, step);
        left[index] = (left[index] ?? 0) + value * toLeft;
        right[index] = (right[index] ?? 0) + value * toRight;
        phase += step;
        if (phase >= 1) phase -= 1;
        if (index < glide) step *= growth;
    }
}

/**
 * One saw minus another. `duty` is the share of a period that the wave spends high: a half is hollow, an eighth is the
 * voice of the old consoles.
 */
export function addPulse({ left, right }: Stereo, wave: Wave, duty: number) {
    const { growth, glide, left: toLeft, right: toRight } = wave;
    let { phase, step } = wave;
    for (let index = 0; index < left.length; index += 1) {
        const other = phase + duty >= 1 ? phase + duty - 1 : phase + duty;
        const value = 2 * (phase - other) - rounded(phase, step) + rounded(other, step);
        left[index] = (left[index] ?? 0) + value * toLeft;
        right[index] = (right[index] ?? 0) + value * toRight;
        phase += step;
        if (phase >= 1) phase -= 1;
        if (index < glide) step *= growth;
    }
}

export function addTriangle({ left, right }: Stereo, wave: Wave) {
    const { growth, glide, left: toLeft, right: toRight } = wave;
    let { phase, step } = wave;
    for (let index = 0; index < left.length; index += 1) {
        const value = 4 * Math.abs(phase - 0.5) - 1;
        left[index] = (left[index] ?? 0) + value * toLeft;
        right[index] = (right[index] ?? 0) + value * toRight;
        phase += step;
        if (phase >= 1) phase -= 1;
        if (index < glide) step *= growth;
    }
}

/** What another sine does to the phase of this one: bells, and basses that growl. */
export interface Ring {
    /** Frequency of the other sine, compared to this one. */
    ratio: number;
    depth: number;
    /** Samples in which the depth falls to a third. */
    fall: number;
}

export function addSine({ left, right }: Stereo, wave: Wave, ring?: Ring) {
    const { growth, glide, left: toLeft, right: toRight } = wave;
    const { ratio, depth, fall } = ring ?? { ratio: 1, depth: 0, fall: 1 };
    const less = Math.exp(-1 / fall);
    let turn = wave.step * TURN;
    let angle = wave.phase * TURN;
    let strength = depth;
    for (let index = 0; index < left.length; index += 1) {
        const value = depth === 0 ? Math.sin(angle) : Math.sin(angle + strength * Math.sin(angle * ratio));
        left[index] = (left[index] ?? 0) + value * toLeft;
        right[index] = (right[index] ?? 0) + value * toRight;
        strength *= less;
        angle += turn;
        if (index < glide) turn *= growth;
    }
}

/** Not the same on both sides: a breath as wide as the room. */
export function addNoise({ left, right }: Stereo, wave: Wave, random: { seed: number }) {
    for (let index = 0; index < left.length; index += 1) {
        left[index] = (left[index] ?? 0) + (rand(random) * 2 - 1) * wave.left;
        right[index] = (right[index] ?? 0) + (rand(random) * 2 - 1) * wave.right;
    }
}
