// Fonctions numériques et générateur pseudo-aléatoire déterministe du terrain à graine.
import { EMPTY } from './constants.ts';

export const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const round2 = (value: number) => Math.round(value * 100) / 100;
export const freezeList = <T>(list: T[]): readonly T[] => (list.length ? Object.freeze(list) : EMPTY);

export function rng(seed: number) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
