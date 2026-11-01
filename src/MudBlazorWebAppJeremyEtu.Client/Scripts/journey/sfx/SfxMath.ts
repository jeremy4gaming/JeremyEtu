import type { SfxInput } from './SfxTypes.ts';
import { PICKUP_LADDER } from './SfxTables.ts';

export const SILENT = 0.0001;

export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
export const finite = (value: unknown, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback;
// glideLoop accepts { lift } or a bare number; missing lift is a neutral 0.5.
export const liftOf = (params: SfxInput) =>
    clamp(finite(typeof params === 'number' ? params : params?.lift, 0.5), 0, 1);

// Ladder step for a chain position: rises through the scale, then gently
// alternates between the two top notes instead of repeating a single pitch.
export function pickupStep(chainIndex: unknown) {
    const index = Math.max(0, Math.floor(finite(chainIndex, 0)));
    const top = PICKUP_LADDER.length - 1;
    if (index <= top) return index;
    return (index - top) % 2 === 0 ? top : top - 1;
}
