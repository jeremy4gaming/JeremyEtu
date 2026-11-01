// Primitives de validation de la sauvegarde et formes vides (sans dépendance vers Save.ts).
import type { SaveRecord, UnknownRecord } from './SaveTypes.ts';

const LEVEL_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,47}$/;
export const MAX_LEVEL_ENTRIES = 32;
export const MAX_SCORE = 1e10;
export const MAX_DISTANCE = 1e7;
export const LIFETIME_KEYS = Object.freeze([
    'tricks',
    'backFlips',
    'maxTurns',
    'flows',
    'flowSeconds',
    'closeCalls',
    'chasms',
    'hazards',
    'perfects',
    'stormRuns',
    'stormCatches',
    'stormSeconds',
    'longestStorm',
    'challenges',
    'challengeSets',
    'libreRuns',
    'bestScore',
]);
export const LIFETIME_FLOAT = new Set(['flowSeconds', 'stormSeconds', 'longestStorm']);

export const isObject = (value: unknown): value is UnknownRecord =>
    value !== null && typeof value === 'object' && !Array.isArray(value);
export const objectOr = (value: unknown): UnknownRecord => (isObject(value) ? value : {});
export const arrayOr = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
export const bool = (value: unknown, fallback = false): boolean => (typeof value === 'boolean' ? value : fallback);
export function int(value: unknown, min: number, max: number, fallback = min) {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(max, Math.max(min, Math.floor(number)));
}
export function num(value: unknown, min: number, max: number, fallback = min) {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(max, Math.max(min, number));
}
export function uniqueKnown<T>(list: unknown, known: ReadonlySet<T>, limit = 256): T[] {
    const out: T[] = [];
    if (!Array.isArray(list)) return out;
    for (const value of list) {
        if (out.length >= limit) break;
        if (known.has(value) && !out.includes(value)) out.push(value);
    }
    return out;
}
export function safeLevelId(id: unknown) {
    return typeof id === 'string' && LEVEL_ID_PATTERN.test(id);
}

// Lecture par identifiant : seules les clés propres comptent (`constructor` est un identifiant valide mais héritée).
export function ownEntry<T>(map: Record<string, T>, key: string): T | undefined {
    return Object.hasOwn(map, key) ? map[key] : undefined;
}

export function emptyRecord(): SaveRecord {
    return {
        score: 0,
        distance: 0,
        seconds: 0,
        combo: 0,
        comboPoints: 0,
        trick: null,
        medal: 0,
        seed: 0,
        ghost: false,
        ghostDistance: 0,
        runs: 0,
        at: 0,
    };
}

export function emptyLifetime(): Record<string, number> {
    return Object.fromEntries(LIFETIME_KEYS.map((key) => [key, 0]));
}
