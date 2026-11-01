import { RAIL_ENTRY_HEIGHT } from './FeatureTuning.ts';
import type { RailFit } from './FeatureTypes.ts';

const RAIL_ENTRY_SPAN = 6;
const RAIL_APPROACH_HEIGHT = 2;
const RAIL_APPROACH_SPAN = 8;

const SLOPE_OFFSETS = Object.freeze([0, -0.08, 0.08, -0.16, 0.16, -0.24, 0.24]);

// A sample past the end of the array (or a hole) is missing, like NaN.
function sampleAt(samples: ArrayLike<number>, index: number): number {
    const value = samples[index];
    return value === undefined ? Number.NaN : value;
}

interface FitSpec {
    from: number;
    to: number;
    maxStart: number;
    lengths: readonly number[];
    clearance: number;
    maxHeight: number;
    maxSlope: number;
}

interface Residuals {
    low: number;
    high: number;
    entryLow: number;
}

// Best straight line over `samples` (1 u apart, act-local): start in
// [from, maxStart], end <= to, the longest length that fits first. The line
// sits `clearance` above the highest surface point relative to its chord, never
// more than `maxHeight` above the surface (a beam may span a dip on posts) and
// at most RAIL_ENTRY_HEIGHT above it over its first RAIL_ENTRY_SPAN u, so the
// approach always reads as reachable.
// The approach (the RAIL_APPROACH_SPAN u before x0) must also sit within
// RAIL_APPROACH_HEIGHT of the rail's start, or a rising rail out of a hollow
// could not be reached by an uncharged jump at the travel floor.
export function fitRail(samples: ArrayLike<number>, spec: FitSpec): RailFit | null {
    for (const length of spec.lengths) {
        const best = bestFitOfLength(samples, spec, length);
        if (best) return best;
    }
    return null;
}

function bestFitOfLength(samples: ArrayLike<number>, spec: FitSpec, length: number): RailFit | null {
    let best: RailFit | null = null;
    let bestScore = Infinity;
    for (let start = spec.from; start <= spec.maxStart && start + length <= spec.to; start += 2) {
        const end = start + length;
        const y0 = sampleAt(samples, start);
        const y1 = sampleAt(samples, end);
        if (!Number.isFinite(y0) || !Number.isFinite(y1)) continue;
        const chord = (y1 - y0) / length;
        for (const offset of SLOPE_OFFSETS) {
            const slope = chord + offset;
            if (Math.abs(slope) > spec.maxSlope) continue;
            const residuals = residualsOf(samples, start, end, y0, slope);
            if (!residuals || !withinEnvelope(residuals, spec)) continue;
            const top = y0 + residuals.high + spec.clearance;
            if (!clearsApproach(samples, start, top)) continue;
            const score = residuals.high - residuals.low + Math.abs(slope) * 0.6 + Math.abs(offset);
            if (score < bestScore) {
                bestScore = score;
                best = { x0: start, x1: end, y0: top, slope };
            }
        }
    }
    return best;
}

// Residuals of the samples over [start, end] against the line (y0, slope);
// null as soon as one sample is missing (NaN = void or obstacle).
function residualsOf(
    samples: ArrayLike<number>,
    start: number,
    end: number,
    y0: number,
    slope: number
): Residuals | null {
    let low = Infinity;
    let high = -Infinity;
    let entryLow = Infinity;
    for (let i = start; i <= end; i++) {
        const value = sampleAt(samples, i);
        if (!Number.isFinite(value)) return null;
        const residual = value - (y0 + slope * (i - start));
        if (residual < low) low = residual;
        if (residual > high) high = residual;
        if (i <= start + RAIL_ENTRY_SPAN && residual < entryLow) entryLow = residual;
    }
    return { low, high, entryLow };
}

function withinEnvelope(residuals: Residuals, spec: FitSpec): boolean {
    return !(
        residuals.high - residuals.low + spec.clearance > spec.maxHeight ||
        residuals.high - residuals.entryLow + spec.clearance > RAIL_ENTRY_HEIGHT
    );
}

function clearsApproach(samples: ArrayLike<number>, start: number, top: number): boolean {
    for (let i = Math.max(0, start - RAIL_APPROACH_SPAN); i < start; i++) {
        const sample = sampleAt(samples, i);
        if (Number.isFinite(sample) && top - sample > RAIL_APPROACH_HEIGHT) return false;
    }
    return true;
}
