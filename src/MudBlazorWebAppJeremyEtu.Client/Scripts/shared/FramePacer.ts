// Frame pacing: requestAnimationFrame timestamps jitter by about +-1 ms around the real vsync
// interval. Fed raw into a fixed-step accumulator, that jitter turns into frames that run 0, 1
// or 2 simulation steps and the picture advances unevenly even at a perfect frame rate.
// The pacer learns the display interval from recent frames and snaps each delta to the nearest
// whole number of intervals when it is within tolerance. Real stalls (a dropped frame, a slow
// frame) are left untouched.

import { required } from './required.ts';

const WINDOW = 64;
const REFRESH_EVERY = 8;
const TOLERANCE = 0.22;
const MIN_INTERVAL = 1 / 500;
const MAX_INTERVAL = 1 / 24;
// Common display refresh rates: a measured interval within 2 % of one of them is that rate exactly.
const STANDARD_RATES = [24, 30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 180, 240, 360];

export interface FramePacer {
    samples: Float64Array;
    count: number;
    next: number;
    interval: number;
    sinceRefresh: number;
}

export function createFramePacer(): FramePacer {
    return { samples: new Float64Array(WINDOW), count: 0, next: 0, interval: 0, sinceRefresh: 0 };
}

function resetFramePacer(pacer: FramePacer) {
    pacer.count = 0;
    pacer.next = 0;
    pacer.interval = 0;
    pacer.sinceRefresh = 0;
}

// Returns the delta (seconds) to simulate with for a raw frame delta (seconds).
export function paceFrame(pacer: FramePacer, rawDelta: number): number {
    if (!(rawDelta > 0) || !Number.isFinite(rawDelta)) return 0;
    // A long gap is a tab switch or a pause, not a frame: forget what was learned.
    if (rawDelta > 0.25) {
        resetFramePacer(pacer);
        return rawDelta;
    }
    pacer.samples[pacer.next] = rawDelta;
    pacer.next = (pacer.next + 1) % WINDOW;
    pacer.count = Math.min(pacer.count + 1, WINDOW);
    if (++pacer.sinceRefresh >= REFRESH_EVERY && pacer.count >= 24) {
        pacer.sinceRefresh = 0;
        const estimate = estimateInterval(pacer);
        // An off-grid estimate (odd refresh rate, noisy window) only replaces the interval when none is known yet.
        if (estimate.standard || pacer.interval === 0) pacer.interval = estimate.interval;
    }
    const interval = pacer.interval;
    if (!(interval > 0)) return rawDelta;
    const frames = Math.round(rawDelta / interval);
    if (frames < 1 || Math.abs(rawDelta / interval - frames) > TOLERANCE) return rawDelta;
    return frames * interval;
}

// Median of the window, then the mean of the samples close to it (outliers such as a dropped frame are ignored).
function estimateInterval(pacer: FramePacer): { interval: number; standard: boolean } {
    const values = Array.from(pacer.samples.subarray(0, pacer.count)).sort((a, b) => a - b);
    const median = required(values[values.length >> 1], 'median sample');
    let sum = 0,
        used = 0;
    for (const value of values) {
        if (Math.abs(value - median) <= median * 0.15) {
            sum += value;
            used++;
        }
    }
    const measured = used > 0 ? sum / used : median;
    if (!(measured >= MIN_INTERVAL && measured <= MAX_INTERVAL)) return { interval: 0, standard: false };
    for (const rate of STANDARD_RATES) {
        if (Math.abs(measured * rate - 1) <= 0.025) return { interval: 1 / rate, standard: true };
    }
    return { interval: measured, standard: false };
}
