// @ts-check
// Keeps the simulation on the music in a musical level. The audio clock is the
// master: a small drift is absorbed by nudging the step accumulator, a large one
// (a stalled tab, a slow resume) moves the music to the simulation instead.
export const SYNC = Object.freeze({ tolerance: 0.012, maxNudge: 0.004, seekAbove: 0.12 });

/**
 * @param {number} drift
 * @returns {{ seek: boolean, nudge: number }}
 */
export function syncAdjust(drift) {
    if (!Number.isFinite(drift)) return { seek: false, nudge: 0 };
    if (Math.abs(drift) > SYNC.seekAbove) return { seek: true, nudge: 0 };
    if (Math.abs(drift) <= SYNC.tolerance) return { seek: false, nudge: 0 };
    return { seek: false, nudge: Math.max(-SYNC.maxNudge, Math.min(SYNC.maxNudge, drift)) };
}
