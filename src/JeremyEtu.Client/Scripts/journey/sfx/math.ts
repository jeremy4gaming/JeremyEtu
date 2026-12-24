import { PICKUP_LADDER } from './tables.ts';

export const SILENT = 0.0001;

export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Climbs the ladder, then goes back and forth between its two last notes rather than repeat a single one. */
export function pickupStep(chainIndex: number) {
    const top = PICKUP_LADDER.length - 1;
    if (chainIndex <= top) return chainIndex;
    return (chainIndex - top) % 2 === 0 ? top : top - 1;
}
