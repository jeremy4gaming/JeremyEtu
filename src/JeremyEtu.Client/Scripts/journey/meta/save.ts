// What the player keeps from one visit to the next: one JSON document in the storage of the browser.
//
// It is read back field by field (./save/read.ts): one that is missing, or is not what it should be, takes its first value.
// So an older save needs no conversion. One from a newer version of the game is read as well as it can be, never replaced.
import { randomSeed } from '../../shared/random-seed.ts';
import { readBestDistances, readSave } from './save/read.ts';
import { SAVE_VERSION, type Save } from './save/shape.ts';

export * from './save/shape.ts';
export { bestDistanceKey } from './save/read.ts';

export const SAVE_KEY = 'horizons-save';
/** What could not be read, for someone to look at it. */
export const BACKUP_KEY = 'horizons-save-backup';

export type SaveStorage = Pick<Storage, 'getItem' | 'setItem'>;

export interface SaveFile {
    save: Save;
    /** Where to write it back. Null when it cannot be, or must not be: it is from a newer version. */
    storage: SaveStorage | null;
    /** Nothing was kept yet. */
    firstVisit: boolean;
}

/** Null when the browser refuses it. */
export function browserStorage(): SaveStorage | null {
    try {
        return globalThis.localStorage;
    } catch {
        return null;
    }
}

export const createSave = (seed = randomSeed()) => readSave({}, seed);

export function loadSave(storage: SaveStorage | null, seed = randomSeed()): SaveFile {
    if (!storage) return { save: createSave(seed), storage: null, firstVisit: false };
    const text = storage.getItem(SAVE_KEY);
    const stored = parse(text);
    if (text !== null && !stored) write(storage, BACKUP_KEY, text);
    const save = readSave(stored ?? {}, seed);
    const played = readBestDistances(storage, save);
    return {
        save,
        storage: versionOf(stored) > SAVE_VERSION ? null : storage,
        firstVisit: text === null && !played,
    };
}

/** Another tab may have opened a newer version of the game since: its save is not replaced either. */
export function writeSave(storage: SaveStorage | null, text: string) {
    if (storage && versionOf(parse(storage.getItem(SAVE_KEY))) <= SAVE_VERSION) write(storage, SAVE_KEY, text);
}

function write(storage: SaveStorage, key: string, text: string) {
    try {
        storage.setItem(key, text);
    } catch {
        // The storage is full: the next save tries again.
    }
}

function parse(text: string | null) {
    try {
        const value: unknown = JSON.parse(text ?? 'null');
        return typeof value === 'object' && value !== null && 'v' in value ? value : null;
    } catch {
        return null;
    }
}

const versionOf = (stored: { v: unknown } | null) => (typeof stored?.v === 'number' ? stored.v : 0);
