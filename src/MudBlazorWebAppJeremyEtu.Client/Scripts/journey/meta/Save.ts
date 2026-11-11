// Horizons 2.0 persistence (H2-008): one versioned JSON document under
// `horizons-save`. Pure except for the injected `storage` (a Web Storage-like
// object: getItem/setItem/removeItem). Nothing here schedules writes; the
// runtime bridge (R2) debounces `writeSave` at discrete moments only.
//
// Load statuses: 'new' (no data) · 'migrated' (legacy `journey-best-<id>` keys
// or an older version upgraded) · 'loaded' · 'recovered' (corrupt document
// backed up to `horizons-save-backup`, fresh save started) · 'readonly' (save
// written by a newer version: used in memory, never overwritten) ·
// 'unavailable' (storage missing or throwing: in-memory session).
import { BIOMES, CHAPTERS, DEFAULT_EQUIPPED, ORIGINAL_LEVEL_IDS } from './Catalog.ts';
import type {
    ChapterProgress,
    Clock,
    LoadResult,
    MigrationTable,
    Save,
    SaveOptions,
    SaveRecord,
    SaveStorage,
    UnknownRecord,
} from './SaveTypes.ts';
import { DEFAULT_COSMETICS, sanitizeSaveInto } from './SaveSanitize.ts';
import { MAX_DISTANCE, emptyLifetime, emptyRecord, int, isObject, ownEntry, safeLevelId } from './SaveValues.ts';
import { required } from '../../shared/required.ts';

export type {
    ActiveMission,
    ChapterProgress,
    Clock,
    CumulProgress,
    LoadResult,
    Migration,
    MigrationTable,
    Save,
    SaveOptions,
    SaveRecord,
    SavedTrick,
    SaveStorage,
    Storage_,
    UnknownRecord,
} from './SaveTypes.ts';
export { emptyRecord, MAX_DISTANCE };

export const SAVE_KEY = 'horizons-save';
// v2 (Flow V4): `records` (per Libre level: best score, distance, survival time,
// combo multiplier / points, best trick, medal, record-run seed, ghost flag) and
// `lifetime` (tricks, back flips, flows, close calls, chasms, storm time…).
// MIGRATIONS[1] seeds records from v1 `libre.best` / `libre.bestCombo`; `libre.*`
// stays (legacy mirror, biome unlocks). A v1 client opens a v2 save read-only.
export const SAVE_VERSION = 2;
export const BACKUP_KEY = 'horizons-save-backup';
export const LEGACY_BEST_PREFIX = 'journey-best-';
const MAX_BACKUP_CHARS = 64 * 1024;

// Upgrades `save.v === key` to `key + 1`. Applied in order while v < SAVE_VERSION.
const MIGRATIONS: MigrationTable = Object.freeze({
    1: (raw) => {
        const libre: UnknownRecord = isObject(raw['libre']) ? raw['libre'] : {};
        const records: Record<string, SaveRecord> = {};
        const best: UnknownRecord = isObject(libre['best']) ? libre['best'] : {};
        const combo: UnknownRecord = isObject(libre['bestCombo']) ? libre['bestCombo'] : {};
        for (const id of new Set([...Object.keys(best), ...Object.keys(combo)])) {
            if (!safeLevelId(id)) continue;
            records[id] = {
                ...emptyRecord(),
                distance: int(ownEntry(best, id), 0, MAX_DISTANCE, 0),
                combo: int(ownEntry(combo, id), 0, 5, 0),
            };
        }
        return { ...raw, v: 2, records, lifetime: emptyLifetime() };
    },
});

// ---------------------------------------------------------------- helpers
export function resolveStorage() {
    try {
        return globalThis.localStorage ?? null;
    } catch {
        return null;
    }
}

function errorText(error: unknown) {
    const message = error !== null && typeof error === 'object' && 'message' in error ? error.message : undefined;
    return String(message ?? error);
}

function randomSeed(random: Clock | null | undefined) {
    if (typeof random === 'function') return Math.floor(random() * 0x100000000) >>> 0 || 1;
    try {
        const buffer = new Uint32Array(1);
        globalThis.crypto.getRandomValues(buffer);
        return buffer[0] || 1;
    } catch {
        return Math.floor(Math.random() * 0x100000000) >>> 0 || 1;
    }
}

function iso(now: Clock | null | undefined) {
    const value = typeof now === 'function' ? now() : Date.now();
    try {
        return new Date(value).toISOString();
    } catch {
        return new Date(0).toISOString();
    }
}

// ---------------------------------------------------------------- shape
export function createDefaultSave({ now, random, seed }: SaveOptions = {}): Save {
    const stamp = iso(now);
    const chapters: Record<string, ChapterProgress> = {};
    for (const chapter of CHAPTERS) {
        chapters[chapter.id] = {
            done: false,
            memories: Array.from({ length: chapter.memories }, () => false),
            runs: 0,
            bestSeconds: 0,
        };
    }
    return {
        v: SAVE_VERSION,
        seed: seed !== undefined && Number.isInteger(seed) && seed > 0 ? seed >>> 0 : randomSeed(random),
        createdAt: stamp,
        updatedAt: stamp,
        profile: { name: 'Voyageur', xp: 0, level: 1, stars: 0 },
        unlocks: { biomes: [required(BIOMES[0], 'BIOMES[0]').levelId], openAll: false },
        story: { chapters, endingSeen: false, epilogueSeen: false, claimed: [] },
        libre: { best: {}, bestCombo: {}, masteryAll: {} },
        records: {},
        lifetime: emptyLifetime(),
        missions: { active: [], done: [], draws: 0, backOfQueue: [], cumul: {} },
        achievements: {},
        cosmetics: { owned: [...DEFAULT_COSMETICS], equipped: { ...DEFAULT_EQUIPPED }, unseen: [] },
        stats: {
            runs: 0,
            distance: 0,
            playSeconds: 0,
            zenSeconds: 0,
            flips: 0,
            wipeouts: 0,
            bestComboMultiplier: 0,
            memories: 0,
            trickKinds: [],
        },
        options: { showScoreInVoyage: false, quietNotices: false },
    };
}

// Returns a new, fully-shaped save. Clamps numbers, drops unknown ids,
// guarantees default cosmetics are owned/equipped, recomputes level from xp.
export function sanitizeSave(raw: unknown, { now, random }: SaveOptions = {}): Save {
    const base = createDefaultSave({ now, random, seed: isObject(raw) ? Number(raw['seed']) : undefined });
    if (isObject(raw)) sanitizeSaveInto(base, raw);
    return base;
}

// Applies MIGRATIONS in order. Throws RangeError for a newer (unknown) version.
export function migrateSave(
    raw: unknown,
    migrations: MigrationTable = MIGRATIONS,
    targetVersion = SAVE_VERSION
): { save: UnknownRecord; steps: number } {
    const version = isObject(raw) ? raw['v'] : undefined;
    if (!isObject(raw) || typeof version !== 'number' || !Number.isInteger(version) || version < 1)
        throw new TypeError('invalid save shape');
    if (version > targetVersion) throw new RangeError(`save version ${version} is newer than ${targetVersion}`);
    let save = raw,
        current = version,
        steps = 0;
    while (current < targetVersion) {
        const migrate = migrations[current];
        if (typeof migrate !== 'function') throw new TypeError(`missing migration from v${current}`);
        const next = migrate(save);
        if (!isObject(next) || next['v'] !== current + 1) throw new TypeError(`migration from v${current} failed`);
        save = next;
        current++;
        steps++;
    }
    return { save, steps };
}

// Reads `journey-best-<id>` only for the given (manifest) ids: never scans all keys.
export function readLegacyBests(
    storage: Pick<SaveStorage, 'getItem'> | null | undefined,
    levelIds: readonly string[] | null = ORIGINAL_LEVEL_IDS
): Record<string, number> {
    const bests: Record<string, number> = {};
    if (!storage) return bests;
    for (const id of levelIds ?? []) {
        if (!safeLevelId(id)) continue;
        let raw;
        try {
            raw = storage.getItem(LEGACY_BEST_PREFIX + id);
        } catch {
            continue;
        }
        const meters = int(raw, 0, MAX_DISTANCE, 0);
        if (raw !== null && meters > 0) bests[id] = meters;
    }
    return bests;
}

function mergeBests(save: Save, bests: Record<string, number>) {
    let changed = false;
    for (const [id, meters] of Object.entries(bests)) {
        if ((ownEntry(save.libre.best, id) ?? 0) < meters) {
            save.libre.best[id] = meters;
            changed = true;
        }
        if (save.records) {
            const record = ownEntry(save.records, id) ?? (save.records[id] = emptyRecord());
            if (record.distance < meters) record.distance = meters;
        }
    }
    return changed;
}

function backupCorrupt(
    storage: Pick<SaveStorage, 'setItem'>,
    raw: unknown,
    reason: string,
    now: Clock | null | undefined
) {
    try {
        const text = typeof raw === 'string' ? raw.slice(0, MAX_BACKUP_CHARS) : String(raw);
        storage.setItem(
            BACKUP_KEY,
            JSON.stringify({ at: typeof now === 'function' ? now() : Date.now(), reason, raw: text })
        );
        return BACKUP_KEY;
    } catch {
        return null;
    }
}

function unavailableLoad(result: LoadResult, options: SaveOptions): LoadResult {
    result.save = createDefaultSave(options);
    result.status = 'unavailable';
    return result;
}

function missingLoad(result: LoadResult, options: SaveOptions): LoadResult {
    result.save = createDefaultSave(options);
    const migrated = mergeBests(result.save, result.legacy);
    result.status = migrated ? 'migrated' : 'new';
    return result;
}

// Downgrade: never overwrite a newer save. Best-effort in-memory view.
function newerLoad(result: LoadResult, parsed: UnknownRecord, options: SaveOptions): LoadResult {
    result.save = sanitizeSave(parsed, options);
    result.status = 'readonly';
    result.readOnly = true;
    result.version = Number(parsed['v']);
    return result;
}

function recoveredLoad(
    result: LoadResult,
    storage: Pick<SaveStorage, 'setItem'>,
    raw: string,
    error: string,
    options: SaveOptions
): LoadResult {
    result.error = error;
    result.backupKey = backupCorrupt(storage, raw, error, options.now);
    result.save = createDefaultSave(options);
    mergeBests(result.save, result.legacy);
    result.status = 'recovered';
    return result;
}

type StoredText = { parsed: unknown; error: string | null };
type Upgraded = { save: unknown; steps: number; error: string | null };

function parseStoredSave(text: string): StoredText {
    let parsed: unknown = null;
    try {
        parsed = JSON.parse(text);
    } catch (error) {
        return { parsed, error: `parse: ${errorText(error)}` };
    }
    if (!isObject(parsed) || !Number.isInteger(parsed['v']) || Number(parsed['v']) < 1) {
        return { parsed, error: 'invalid shape' };
    }
    return { parsed, error: null };
}

function upgradeStored(stored: StoredText): Upgraded {
    if (stored.error !== null) return { save: null, steps: 0, error: stored.error };
    try {
        const migrated = migrateSave(stored.parsed);
        return { save: migrated.save, steps: migrated.steps, error: null };
    } catch (error) {
        return { save: null, steps: 0, error: `migrate: ${errorText(error)}` };
    }
}

// -> { save, status, readOnly, backupKey, legacy, error }
export function loadSave(
    storage: Pick<SaveStorage, 'getItem' | 'setItem'> | null | undefined,
    {
        levelIds = ORIGINAL_LEVEL_IDS,
        now,
        random,
    }: SaveOptions & { levelIds?: readonly string[] | null | undefined } = {}
): LoadResult {
    const options: SaveOptions = { now, random };
    const result: LoadResult = { save: null, status: 'new', readOnly: false, backupKey: null, legacy: {}, error: null };
    if (!storage || typeof storage.getItem !== 'function') return unavailableLoad(result, options);
    let raw;
    try {
        raw = storage.getItem(SAVE_KEY);
    } catch (error) {
        result.error = errorText(error);
        return unavailableLoad(result, options);
    }
    result.legacy = readLegacyBests(storage, levelIds);
    if (raw === null || raw === undefined) return missingLoad(result, options);
    const stored = parseStoredSave(raw);
    if (stored.error === null && isObject(stored.parsed) && Number(stored.parsed['v']) > SAVE_VERSION) {
        return newerLoad(result, stored.parsed, options);
    }
    const upgraded = upgradeStored(stored);
    if (upgraded.error !== null) return recoveredLoad(result, storage, raw, upgraded.error, options);
    result.save = sanitizeSave(upgraded.save, options);
    // Rollback safety: an older client may have written a higher legacy best.
    mergeBests(result.save, result.legacy);
    result.status = upgraded.steps > 0 ? 'migrated' : 'loaded';
    return result;
}

function serializeSave(save: Save) {
    return JSON.stringify(save);
}

function storedIsNewer(storage: SaveStorage): boolean {
    try {
        const existing = storage.getItem(SAVE_KEY);
        if (!existing) return false;
        const match = /"v"\s*:\s*(\d+)/.exec(existing.slice(0, 64));
        return match !== null && Number(match[1]) > SAVE_VERSION;
    } catch {
        /* read failure: still try to write */
        return false;
    }
}

// Mirrors `libre.best` back to `journey-best-<id>` (rollback safety, two releases).
function mirrorLegacyBests(storage: SaveStorage, save: Save) {
    for (const [id, meters] of Object.entries(save.libre?.best ?? {})) {
        if (!safeLevelId(id)) continue;
        try {
            const key = LEGACY_BEST_PREFIX + id;
            const legacy = int(storage.getItem(key), 0, MAX_DISTANCE, 0);
            if (meters > legacy) storage.setItem(key, String(meters));
        } catch {
            /* mirror is best-effort */
        }
    }
}

// -> { ok, status: 'saved' | 'readonly' | 'unavailable' | 'newer' | 'error', bytes }
export function writeSave(
    storage: SaveStorage | null | undefined,
    save: Save,
    {
        now,
        readOnly = false,
        mirrorLegacy = true,
    }: { now?: Clock | null; readOnly?: boolean; mirrorLegacy?: boolean } = {}
): { ok: boolean; status: string; bytes: number; error?: string } {
    if (readOnly) return { ok: false, status: 'readonly', bytes: 0 };
    if (!storage || typeof storage.setItem !== 'function') return { ok: false, status: 'unavailable', bytes: 0 };
    if (storedIsNewer(storage)) return { ok: false, status: 'newer', bytes: 0 };
    save.v = SAVE_VERSION;
    save.updatedAt = iso(now);
    const text = serializeSave(save);
    try {
        storage.setItem(SAVE_KEY, text);
    } catch (error) {
        return { ok: false, status: 'error', bytes: 0, error: errorText(error) };
    }
    if (mirrorLegacy) mirrorLegacyBests(storage, save);
    return { ok: true, status: 'saved', bytes: text.length };
}

// In-memory Web Storage stand-in (tests, private mode fallback).
export function createMemoryStorage(initial: Record<string, unknown> = {}) {
    const map = new Map<string, string>(Object.entries(initial).map(([k, v]) => [k, String(v)]));
    return {
        getItem: (key: string) => (map.has(key) ? (map.get(key) ?? null) : null),
        setItem: (key: string, value: unknown) => {
            map.set(key, String(value));
        },
        removeItem: (key: string) => {
            map.delete(key);
        },
        clear: () => map.clear(),
        key: (index: number) => [...map.keys()][index] ?? null,
        get length() {
            return map.size;
        },
        dump: () => Object.fromEntries(map),
    };
}
