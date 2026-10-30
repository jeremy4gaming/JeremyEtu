// @ts-check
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
import { ACHIEVEMENTS, BIOMES, CHAPTERS, COSMETICS, COSMETIC_SLOTS, DEFAULT_EQUIPPED, MISSIONS, MISSION_SLOTS,
    ORIGINAL_LEVEL_IDS, TRICK_KINDS, XP_MAX, levelForXp, starsForXp } from './Catalog.js';

export const SAVE_KEY = 'horizons-save';
// v2 (Flow V4): `records` (per Libre level: best score, distance, survival time,
// combo multiplier / points, best trick, medal, record-run seed, ghost flag) and
// `lifetime` (tricks, back flips, flows, close calls, chasms, storm time…).
// MIGRATIONS[1] seeds records from v1 `libre.best` / `libre.bestCombo`; `libre.*`
// stays (legacy mirror, biome unlocks). A v1 client opens a v2 save read-only.
export const SAVE_VERSION = 2;
export const BACKUP_KEY = 'horizons-save-backup';
export const LEGACY_BEST_PREFIX = 'journey-best-';
export const MAX_BACKUP_CHARS = 64 * 1024;
export const MAX_DISTANCE = 1e7;
/**
 * @typedef {Record<string, unknown>} UnknownRecord
 * @typedef {() => number} Clock
 * @typedef {{ name: string, points: number, turns: number }} SavedTrick
 * @typedef {{ score: number, distance: number, seconds: number, combo: number, comboPoints: number, trick: SavedTrick | null,
 *   medal: number, seed: number, ghost: boolean, ghostDistance: number, runs: number, at: number }} SaveRecord
 * @typedef {{ done: boolean, memories: boolean[], runs: number, bestSeconds: number }} ChapterProgress
 * @typedef {{ id: string, best: number, idleRuns: number, done: boolean, echo: boolean }} ActiveMission
 * @typedef {{ progress: number, set: Array<string | number> }} CumulProgress
 * @typedef {object} Save
 * @property {number} v
 * @property {number} seed
 * @property {string} createdAt
 * @property {string} updatedAt
 * @property {{ name: string, xp: number, level: number, stars: number }} profile
 * @property {{ biomes: string[], openAll: boolean }} unlocks
 * @property {{ chapters: Record<string, ChapterProgress>, endingSeen: boolean, epilogueSeen: boolean, claimed: string[] }} story
 * @property {{ best: Record<string, number>, bestCombo: Record<string, number>, masteryAll: Record<string, boolean> }} libre
 * @property {Record<string, SaveRecord>} records
 * @property {Record<string, number>} lifetime
 * @property {{ active: ActiveMission[], done: string[], draws: number, backOfQueue: string[], cumul: Record<string, CumulProgress> }} missions
 * @property {Record<string, number>} achievements
 * @property {{ owned: string[], equipped: Record<string, string>, unseen: string[] }} cosmetics
 * @property {{ runs: number, distance: number, playSeconds: number, zenSeconds: number, flips: number, wipeouts: number,
 *   bestComboMultiplier: number, memories: number, trickKinds: string[] }} stats
 * @property {{ showScoreInVoyage: boolean, quietNotices: boolean }} options
 * @typedef {{ now?: Clock | null, random?: Clock | null, seed?: number }} SaveOptions
 * @typedef {{ getItem: (key: string) => string | null, setItem: (key: string, value: string) => void }} SaveStorage
 * @typedef {SaveStorage & { removeItem?: (key: string) => void }} Storage_
 * @typedef {(raw: UnknownRecord) => UnknownRecord} Migration
 * @typedef {Readonly<Record<number, Migration>>} MigrationTable
 * @typedef {{ save: Save | null, status: string, readOnly: boolean, backupKey: string | null, legacy: Record<string, number>,
 *   error: string | null, version?: number }} LoadResult
 */

const LEVEL_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,47}$/;
const MAX_LEVEL_ENTRIES = 32;

// Upgrades `save.v === key` to `key + 1`. Applied in order while v < SAVE_VERSION.
/** @type {MigrationTable} */
export const MIGRATIONS = Object.freeze({
    1: raw => {
        /** @type {UnknownRecord} */
        const libre = isObject(raw.libre) ? raw.libre : {};
        /** @type {Record<string, SaveRecord>} */
        const records = {};
        /** @type {UnknownRecord} */
        const best = isObject(libre.best) ? libre.best : {};
        /** @type {UnknownRecord} */
        const combo = isObject(libre.bestCombo) ? libre.bestCombo : {};
        for (const id of new Set([...Object.keys(best), ...Object.keys(combo)])) {
            if (!safeLevelId(id)) continue;
            records[id] = { ...emptyRecord(), distance: int(best[id], 0, MAX_DISTANCE, 0), combo: int(combo[id], 0, 5, 0) };
        }
        return { ...raw, v: 2, records, lifetime: emptyLifetime() };
    }
});

// ---------------------------------------------------------------- v2 records
export const MAX_SCORE = 1e10;
export const LIFETIME_KEYS = Object.freeze(['tricks', 'backFlips', 'maxTurns', 'flows', 'flowSeconds', 'closeCalls', 'chasms',
    'hazards', 'perfects', 'stormRuns', 'stormCatches', 'stormSeconds', 'longestStorm', 'challenges', 'challengeSets',
    'libreRuns', 'bestScore']);
const LIFETIME_FLOAT = new Set(['flowSeconds', 'stormSeconds', 'longestStorm']);

/** @returns {SaveRecord} */
export function emptyRecord() {
    return { score: 0, distance: 0, seconds: 0, combo: 0, comboPoints: 0, trick: null, medal: 0, seed: 0,
        ghost: false, ghostDistance: 0, runs: 0, at: 0 };
}

/** @returns {Record<string, number>} */
export function emptyLifetime() {
    return Object.fromEntries(LIFETIME_KEYS.map(key => [key, 0]));
}

/** @param {unknown} raw @returns {SavedTrick | null} */
function sanitizeTrick(raw) {
    if (!isObject(raw) || typeof raw.name !== 'string') return null;
    const name = raw.name.trim().slice(0, 64);
    if (!name) return null;
    return { name, points: int(raw.points, 0, MAX_SCORE, 0), turns: int(raw.turns, 0, 99, 0) };
}

/** @param {unknown} raw @returns {SaveRecord} */
export function sanitizeRecord(raw) {
    const record = emptyRecord();
    if (!isObject(raw)) return record;
    record.score = int(raw.score, 0, MAX_SCORE, 0);
    record.distance = int(raw.distance, 0, MAX_DISTANCE, 0);
    record.seconds = Math.round(num(raw.seconds, 0, 1e7, 0) * 10) / 10;
    record.combo = int(raw.combo, 0, 5, 0);
    record.comboPoints = int(raw.comboPoints, 0, MAX_SCORE, 0);
    record.trick = sanitizeTrick(raw.trick);
    record.medal = int(raw.medal, 0, 4, 0);
    record.seed = int(raw.seed, 0, 0xffffffff, 0);
    record.ghost = bool(raw.ghost) && record.seed > 0;
    record.ghostDistance = int(raw.ghostDistance, 0, MAX_DISTANCE, 0);
    record.runs = int(raw.runs, 0, 1e9, 0);
    record.at = num(raw.at, 0, 1e15, 0);
    return record;
}

// ---------------------------------------------------------------- helpers
export function resolveStorage() {
    try { return globalThis.localStorage ?? null; } catch { return null; }
}

/** @param {unknown} error */
function errorText(error) {
    const message = error !== null && typeof error === 'object' && 'message' in error ? error.message : undefined;
    return String(message ?? error);
}

/** @param {Clock | null | undefined} random */
function randomSeed(random) {
    if (typeof random === 'function') return (Math.floor(random() * 0x100000000) >>> 0) || 1;
    try {
        const buffer = new Uint32Array(1);
        globalThis.crypto.getRandomValues(buffer);
        return buffer[0] || 1;
    } catch {
        return (Math.floor(Math.random() * 0x100000000) >>> 0) || 1;
    }
}

/** @param {Clock | null | undefined} now */
function iso(now) {
    const value = typeof now === 'function' ? now() : Date.now();
    try { return new Date(value).toISOString(); } catch { return new Date(0).toISOString(); }
}

/** @param {unknown} value @returns {value is UnknownRecord} */
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
/** @param {unknown} value @param {boolean} [fallback] @returns {boolean} */
const bool = (value, fallback = false) => typeof value === 'boolean' ? value : fallback;
/** @param {unknown} value @param {number} min @param {number} max @param {number} [fallback] */
function int(value, min, max, fallback = min) {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(max, Math.max(min, Math.floor(number)));
}
/** @param {unknown} value @param {number} min @param {number} max @param {number} [fallback] */
function num(value, min, max, fallback = min) {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(max, Math.max(min, number));
}
/**
 * @template T
 * @param {unknown} list
 * @param {ReadonlySet<T>} known
 * @param {number} [limit]
 * @returns {T[]}
 */
function uniqueKnown(list, known, limit = 256) {
    /** @type {T[]} */
    const out = [];
    if (!Array.isArray(list)) return out;
    for (const value of list) {
        if (out.length >= limit) break;
        if (known.has(value) && !out.includes(value)) out.push(value);
    }
    return out;
}
/** @param {unknown} id */
function safeLevelId(id) {
    return typeof id === 'string' && LEVEL_ID_PATTERN.test(id);
}

/** @type {Readonly<Record<string, string>>} */
const EQUIPPED_DEFAULTS = DEFAULT_EQUIPPED;
const MISSION_IDS = new Set(MISSIONS.map(m => m.id));
const CUMUL_IDS = new Set(MISSIONS.filter(m => m.scope === 'cumul').map(m => m.id));
const ACHIEVEMENT_IDS = new Set(ACHIEVEMENTS.map(a => a.id));
const COSMETIC_IDS = new Set(COSMETICS.map(c => c.id));
const DEFAULT_COSMETICS = COSMETICS.filter(c => c.source.type === 'default').map(c => c.id);
const BIOME_IDS = new Set(BIOMES.map(b => b.levelId));
const TRICK_IDS = new Set(TRICK_KINDS.map(t => t.kind));
const CHAPTER_KEYS = new Set(CHAPTERS.flatMap(c => [c.id, ...Array.from({ length: c.memories }, (_, i) => `${c.id}:m${i}`)]));

// ---------------------------------------------------------------- shape
/** @param {SaveOptions} [options] @returns {Save} */
export function createDefaultSave({ now, random, seed } = {}) {
    const stamp = iso(now);
    /** @type {Record<string, ChapterProgress>} */
    const chapters = {};
    for (const chapter of CHAPTERS) {
        chapters[chapter.id] = { done: false, memories: new Array(chapter.memories).fill(false), runs: 0, bestSeconds: 0 };
    }
    return {
        v: SAVE_VERSION,
        seed: seed !== undefined && Number.isInteger(seed) && seed > 0 ? seed >>> 0 : randomSeed(random),
        createdAt: stamp,
        updatedAt: stamp,
        profile: { name: 'Voyageur', xp: 0, level: 1, stars: 0 },
        unlocks: { biomes: [BIOMES[0].levelId], openAll: false },
        story: { chapters, endingSeen: false, epilogueSeen: false, claimed: [] },
        libre: { best: {}, bestCombo: {}, masteryAll: {} },
        records: {},
        lifetime: emptyLifetime(),
        missions: { active: [], done: [], draws: 0, backOfQueue: [], cumul: {} },
        achievements: {},
        cosmetics: { owned: [...DEFAULT_COSMETICS], equipped: { ...DEFAULT_EQUIPPED }, unseen: [] },
        stats: { runs: 0, distance: 0, playSeconds: 0, zenSeconds: 0, flips: 0, wipeouts: 0,
            bestComboMultiplier: 0, memories: 0, trickKinds: [] },
        options: { showScoreInVoyage: false, quietNotices: false }
    };
}

/**
 * @template T
 * @param {unknown} source
 * @param {(value: unknown) => T | undefined} mapper
 * @returns {Record<string, T>}
 */
function sanitizeLevelMap(source, mapper) {
    /** @type {Record<string, T>} */
    const out = {};
    if (!isObject(source)) return out;
    let count = 0;
    for (const key of Object.keys(source)) {
        if (count >= MAX_LEVEL_ENTRIES) break;
        if (!safeLevelId(key)) continue;
        const value = mapper(source[key]);
        if (value === undefined) continue;
        out[key] = value;
        count++;
    }
    return out;
}

// Returns a new, fully-shaped save. Clamps numbers, drops unknown ids,
// guarantees default cosmetics are owned/equipped, recomputes level from xp.
/** @param {unknown} raw @param {SaveOptions} [options] @returns {Save} */
export function sanitizeSave(raw, { now, random } = {}) {
    const base = createDefaultSave({ now, random, seed: isObject(raw) ? Number(raw.seed) : undefined });
    if (!isObject(raw)) return base;
    const save = base;
    if (typeof raw.createdAt === 'string' && raw.createdAt.length <= 40) save.createdAt = raw.createdAt;
    if (typeof raw.updatedAt === 'string' && raw.updatedAt.length <= 40) save.updatedAt = raw.updatedAt;

    /** @type {UnknownRecord} */
    const profile = isObject(raw.profile) ? raw.profile : {};
    const name = typeof profile.name === 'string' ? profile.name.trim().slice(0, 24) : '';
    save.profile.name = name || 'Voyageur';
    save.profile.xp = int(profile.xp, 0, XP_MAX, 0);
    save.profile.level = levelForXp(save.profile.xp);
    save.profile.stars = starsForXp(save.profile.xp);

    /** @type {UnknownRecord} */
    const unlocks = isObject(raw.unlocks) ? raw.unlocks : {};
    save.unlocks.biomes = uniqueKnown([BIOMES[0].levelId, ...(Array.isArray(unlocks.biomes) ? unlocks.biomes : [])], BIOME_IDS);
    save.unlocks.openAll = bool(unlocks.openAll);

    /** @type {UnknownRecord} */
    const story = isObject(raw.story) ? raw.story : {};
    /** @type {UnknownRecord} */
    const chapters = isObject(story.chapters) ? story.chapters : {};
    for (const chapter of CHAPTERS) {
        const entry = chapters[chapter.id];
        /** @type {UnknownRecord} */
        const source = isObject(entry) ? entry : {};
        const target = save.story.chapters[chapter.id];
        target.done = bool(source.done);
        target.runs = int(source.runs, 0, 1e6, 0);
        target.bestSeconds = Math.round(num(source.bestSeconds, 0, 1e6, 0) * 10) / 10;   // 0 = no time yet (additive, v1)
        if (Array.isArray(source.memories)) {
            for (let i = 0; i < target.memories.length; i++) target.memories[i] = source.memories[i] === true;
        }
    }
    save.story.endingSeen = bool(story.endingSeen);
    save.story.epilogueSeen = bool(story.epilogueSeen);
    save.story.claimed = uniqueKnown(story.claimed, CHAPTER_KEYS);

    /** @type {UnknownRecord} */
    const libre = isObject(raw.libre) ? raw.libre : {};
    save.libre.best = sanitizeLevelMap(libre.best, value => {
        const meters = int(value, 0, MAX_DISTANCE, 0);
        return meters > 0 ? meters : undefined;
    });
    save.libre.bestCombo = sanitizeLevelMap(libre.bestCombo, value => {
        const multiplier = int(value, 0, 5, 0);
        return multiplier > 0 ? multiplier : undefined;
    });
    save.libre.masteryAll = sanitizeLevelMap(libre.masteryAll, value => value === true ? true : undefined);
    // v2 records: the distance best is never below the v1 / legacy one (rollback merges).
    save.records = sanitizeLevelMap(raw.records, value => isObject(value) ? sanitizeRecord(value) : undefined);
    for (const id of Object.keys(save.libre.best)) {
        const record = save.records[id] ?? (Object.keys(save.records).length < MAX_LEVEL_ENTRIES ? (save.records[id] = emptyRecord()) : null);
        if (record && record.distance < save.libre.best[id]) record.distance = save.libre.best[id];
    }
    for (const id of Object.keys(save.libre.bestCombo)) {
        const record = save.records[id];
        if (record && record.combo < save.libre.bestCombo[id]) record.combo = save.libre.bestCombo[id];
    }
    /** @type {UnknownRecord} */
    const lifetime = isObject(raw.lifetime) ? raw.lifetime : {};
    for (const key of LIFETIME_KEYS) {
        save.lifetime[key] = LIFETIME_FLOAT.has(key) ? Math.round(num(lifetime[key], 0, 1e12, 0) * 10) / 10 : int(lifetime[key], 0, MAX_SCORE, 0);
    }

    /** @type {UnknownRecord} */
    const missions = isObject(raw.missions) ? raw.missions : {};
    /** @type {ActiveMission[]} */
    const active = [];
    if (Array.isArray(missions.active)) {
        for (const entry of missions.active) {
            if (active.length >= MISSION_SLOTS) break;
            const id = isObject(entry) ? entry.id : undefined;
            if (!isObject(entry) || typeof id !== 'string' || !MISSION_IDS.has(id) || active.some(a => a.id === id)) continue;
            active.push({ id, best: num(entry.best, 0, MAX_DISTANCE, 0), idleRuns: int(entry.idleRuns, 0, 1e6, 0),
                done: bool(entry.done), echo: bool(entry.echo) });
        }
    }
    save.missions.active = active;
    save.missions.done = uniqueKnown(missions.done, MISSION_IDS);
    save.missions.draws = int(missions.draws, 0, 0x7fffffff, 0);
    save.missions.backOfQueue = uniqueKnown(missions.backOfQueue, MISSION_IDS);
    /** @type {UnknownRecord} */
    const cumul = isObject(missions.cumul) ? missions.cumul : {};
    for (const id of Object.keys(cumul)) {
        const entry = cumul[id];
        if (!CUMUL_IDS.has(id) || !isObject(entry)) continue;
        /** @type {Array<string | number>} */
        const set = Array.isArray(entry.set)
            ? entry.set.filter((/** @type {unknown} */ v) => (typeof v === 'string' && v.length <= 48) || Number.isFinite(v)).slice(0, 16) : [];
        save.missions.cumul[id] = { progress: num(entry.progress, 0, MAX_DISTANCE, 0), set: [...new Set(set)] };
    }

    if (isObject(raw.achievements)) {
        for (const id of Object.keys(raw.achievements)) {
            if (!ACHIEVEMENT_IDS.has(id)) continue;
            const at = Number(raw.achievements[id]);
            save.achievements[id] = Number.isFinite(at) && at >= 0 ? at : 0;
        }
    }

    /** @type {UnknownRecord} */
    const cosmetics = isObject(raw.cosmetics) ? raw.cosmetics : {};
    save.cosmetics.owned = uniqueKnown([...DEFAULT_COSMETICS, ...(Array.isArray(cosmetics.owned) ? cosmetics.owned : [])], COSMETIC_IDS);
    /** @type {UnknownRecord} */
    const equipped = isObject(cosmetics.equipped) ? cosmetics.equipped : {};
    for (const slot of COSMETIC_SLOTS) {
        const id = equipped[slot];
        const item = COSMETICS.find(c => c.id === id);
        save.cosmetics.equipped[slot] = item && item.slot === slot && typeof id === 'string' && save.cosmetics.owned.includes(id) ? id : EQUIPPED_DEFAULTS[slot];
    }
    save.cosmetics.unseen = uniqueKnown(cosmetics.unseen, new Set(save.cosmetics.owned));

    /** @type {UnknownRecord} */
    const stats = isObject(raw.stats) ? raw.stats : {};
    for (const key of /** @type {const} */ (['runs', 'flips', 'wipeouts', 'memories'])) save.stats[key] = int(stats[key], 0, 1e9, 0);
    for (const key of /** @type {const} */ (['distance', 'playSeconds', 'zenSeconds'])) save.stats[key] = num(stats[key], 0, 1e12, 0);
    save.stats.bestComboMultiplier = int(stats.bestComboMultiplier, 0, 5, 0);
    save.stats.trickKinds = uniqueKnown(stats.trickKinds, TRICK_IDS);

    /** @type {UnknownRecord} */
    const options = isObject(raw.options) ? raw.options : {};
    save.options.showScoreInVoyage = bool(options.showScoreInVoyage);
    save.options.quietNotices = bool(options.quietNotices);
    return save;
}

// Applies MIGRATIONS in order. Throws RangeError for a newer (unknown) version.
/**
 * @param {unknown} raw
 * @param {MigrationTable} [migrations]
 * @param {number} [targetVersion]
 * @returns {{ save: UnknownRecord, steps: number }}
 */
export function migrateSave(raw, migrations = MIGRATIONS, targetVersion = SAVE_VERSION) {
    const version = isObject(raw) ? raw.v : undefined;
    if (!isObject(raw) || typeof version !== 'number' || !Number.isInteger(version) || version < 1) throw new TypeError('invalid save shape');
    if (version > targetVersion) throw new RangeError(`save version ${version} is newer than ${targetVersion}`);
    let save = raw, current = version, steps = 0;
    while (current < targetVersion) {
        const migrate = migrations[current];
        if (typeof migrate !== 'function') throw new TypeError(`missing migration from v${current}`);
        const next = migrate(save);
        if (!isObject(next) || next.v !== current + 1) throw new TypeError(`migration from v${current} failed`);
        save = next;
        current++;
        steps++;
    }
    return { save, steps };
}

// Reads `journey-best-<id>` only for the given (manifest) ids: never scans all keys.
/** @param {Pick<SaveStorage, 'getItem'> | null | undefined} storage @param {readonly string[] | null} [levelIds] @returns {Record<string, number>} */
export function readLegacyBests(storage, levelIds = ORIGINAL_LEVEL_IDS) {
    /** @type {Record<string, number>} */
    const bests = {};
    if (!storage) return bests;
    for (const id of levelIds ?? []) {
        if (!safeLevelId(id)) continue;
        let raw;
        try { raw = storage.getItem(LEGACY_BEST_PREFIX + id); } catch { continue; }
        const meters = int(raw, 0, MAX_DISTANCE, 0);
        if (raw !== null && meters > 0) bests[id] = meters;
    }
    return bests;
}

/** @param {Save} save @param {Record<string, number>} bests */
function mergeBests(save, bests) {
    let changed = false;
    for (const id of Object.keys(bests)) {
        if ((save.libre.best[id] ?? 0) < bests[id]) {
            save.libre.best[id] = bests[id];
            changed = true;
        }
        if (save.records) {
            const record = save.records[id] ?? (save.records[id] = emptyRecord());
            if (record.distance < bests[id]) record.distance = bests[id];
        }
    }
    return changed;
}

/** @param {Pick<SaveStorage, 'setItem'>} storage @param {unknown} raw @param {string} reason @param {Clock | null | undefined} now */
function backupCorrupt(storage, raw, reason, now) {
    try {
        const text = typeof raw === 'string' ? raw.slice(0, MAX_BACKUP_CHARS) : String(raw);
        storage.setItem(BACKUP_KEY, JSON.stringify({ at: typeof now === 'function' ? now() : Date.now(), reason, raw: text }));
        return BACKUP_KEY;
    } catch {
        return null;
    }
}

// -> { save, status, readOnly, backupKey, legacy, error }
/**
 * @param {Pick<SaveStorage, 'getItem' | 'setItem'> | null | undefined} storage
 * @param {SaveOptions & { levelIds?: readonly string[] | null }} [options]
 * @returns {LoadResult}
 */
export function loadSave(storage, { levelIds = ORIGINAL_LEVEL_IDS, now, random } = {}) {
    /** @type {LoadResult} */
    const result = { save: null, status: 'new', readOnly: false, backupKey: null, legacy: {}, error: null };
    if (!storage || typeof storage.getItem !== 'function') {
        result.save = createDefaultSave({ now, random });
        result.status = 'unavailable';
        return result;
    }
    let raw;
    try { raw = storage.getItem(SAVE_KEY); } catch (error) {
        result.save = createDefaultSave({ now, random });
        result.status = 'unavailable';
        result.error = errorText(error);
        return result;
    }
    result.legacy = readLegacyBests(storage, levelIds);
    if (raw === null || raw === undefined) {
        result.save = createDefaultSave({ now, random });
        const migrated = mergeBests(result.save, result.legacy);
        result.status = migrated ? 'migrated' : 'new';
        return result;
    }
    /** @type {unknown} */
    let parsed = null;
    try { parsed = JSON.parse(raw); } catch (error) { result.error = `parse: ${errorText(error)}`; }
    if (!result.error && (!isObject(parsed) || !Number.isInteger(parsed.v) || Number(parsed.v) < 1)) {
        result.error = 'invalid shape';
    }
    if (!result.error && isObject(parsed) && Number(parsed.v) > SAVE_VERSION) {
        // Downgrade: never overwrite a newer save. Best-effort in-memory view.
        result.save = sanitizeSave(parsed, { now, random });
        result.status = 'readonly';
        result.readOnly = true;
        result.version = Number(parsed.v);
        return result;
    }
    let steps = 0;
    if (!result.error) {
        try {
            const migrated = migrateSave(parsed);
            parsed = migrated.save;
            steps = migrated.steps;
        } catch (error) { result.error = `migrate: ${errorText(error)}`; }
    }
    if (result.error) {
        result.backupKey = backupCorrupt(storage, raw, result.error, now);
        result.save = createDefaultSave({ now, random });
        mergeBests(result.save, result.legacy);
        result.status = 'recovered';
        return result;
    }
    result.save = sanitizeSave(parsed, { now, random });
    // Rollback safety: an older client may have written a higher legacy best.
    mergeBests(result.save, result.legacy);
    result.status = steps > 0 ? 'migrated' : 'loaded';
    return result;
}

/** @param {Save} save */
export function serializeSave(save) {
    return JSON.stringify(save);
}

// -> { ok, status: 'saved' | 'readonly' | 'unavailable' | 'newer' | 'error', bytes }
// Mirrors `libre.best` back to `journey-best-<id>` (rollback safety, two releases).
/**
 * @param {SaveStorage | null | undefined} storage
 * @param {Save} save
 * @param {{ now?: Clock | null, readOnly?: boolean, mirrorLegacy?: boolean }} [options]
 * @returns {{ ok: boolean, status: string, bytes: number, error?: string }}
 */
export function writeSave(storage, save, { now, readOnly = false, mirrorLegacy = true } = {}) {
    if (readOnly) return { ok: false, status: 'readonly', bytes: 0 };
    if (!storage || typeof storage.setItem !== 'function') return { ok: false, status: 'unavailable', bytes: 0 };
    try {
        const existing = storage.getItem(SAVE_KEY);
        if (existing) {
            const match = /"v"\s*:\s*(\d+)/.exec(existing.slice(0, 64));
            if (match && Number(match[1]) > SAVE_VERSION) return { ok: false, status: 'newer', bytes: 0 };
        }
    } catch { /* read failure: still try to write */ }
    save.v = SAVE_VERSION;
    save.updatedAt = iso(now);
    const text = serializeSave(save);
    try {
        storage.setItem(SAVE_KEY, text);
    } catch (error) {
        return { ok: false, status: 'error', bytes: 0, error: errorText(error) };
    }
    if (mirrorLegacy) {
        for (const id of Object.keys(save.libre?.best ?? {})) {
            if (!safeLevelId(id)) continue;
            try {
                const key = LEGACY_BEST_PREFIX + id;
                const legacy = int(storage.getItem(key), 0, MAX_DISTANCE, 0);
                if (save.libre.best[id] > legacy) storage.setItem(key, String(save.libre.best[id]));
            } catch { /* mirror is best-effort */ }
        }
    }
    return { ok: true, status: 'saved', bytes: text.length };
}

// In-memory Web Storage stand-in (tests, private mode fallback).
/** @param {Record<string, unknown>} [initial] */
export function createMemoryStorage(initial = {}) {
    /** @type {Map<string, string>} */
    const map = new Map(Object.entries(initial).map(([k, v]) => [k, String(v)]));
    return {
        getItem: (/** @type {string} */ key) => map.has(key) ? map.get(key) ?? null : null,
        setItem: (/** @type {string} */ key, /** @type {unknown} */ value) => { map.set(key, String(value)); },
        removeItem: (/** @type {string} */ key) => { map.delete(key); },
        clear: () => map.clear(),
        key: (/** @type {number} */ index) => [...map.keys()][index] ?? null,
        get length() { return map.size; },
        dump: () => Object.fromEntries(map)
    };
}
