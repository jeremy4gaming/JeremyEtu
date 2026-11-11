// Nettoyage de la sauvegarde : chaque section lit `raw` et écrit dans `save` (forme par défaut).
// L'ordre des sections et des écritures suit l'ancien sanitizeSave : ne pas le réordonner.
import {
    ACHIEVEMENTS,
    BIOMES,
    CHAPTERS,
    COSMETICS,
    COSMETIC_SLOTS,
    DEFAULT_EQUIPPED,
    MISSIONS,
    MISSION_SLOTS,
    TRICK_KINDS,
    XP_MAX,
    levelForXp,
    starsForXp,
} from './Catalog.ts';
import type {
    ActiveMission,
    ChapterProgress,
    CumulProgress,
    Save,
    SaveRecord,
    SavedTrick,
    UnknownRecord,
} from './SaveTypes.ts';
import {
    LIFETIME_FLOAT,
    LIFETIME_KEYS,
    MAX_DISTANCE,
    MAX_LEVEL_ENTRIES,
    MAX_SCORE,
    arrayOr,
    bool,
    emptyRecord,
    int,
    isObject,
    num,
    objectOr,
    ownEntry,
    safeLevelId,
    uniqueKnown,
} from './SaveValues.ts';
import { required } from '../../shared/required.ts';

export const DEFAULT_COSMETICS = COSMETICS.filter((c) => c.source.type === 'default').map((c) => c.id);
const EQUIPPED_DEFAULTS: Readonly<Record<string, string>> = DEFAULT_EQUIPPED;
const MISSION_IDS = new Set(MISSIONS.map((m) => m.id));
const CUMUL_IDS = new Set(MISSIONS.filter((m) => m.scope === 'cumul').map((m) => m.id));
const ACHIEVEMENT_IDS = new Set(ACHIEVEMENTS.map((a) => a.id));
const COSMETIC_IDS = new Set(COSMETICS.map((c) => c.id));
const BIOME_IDS = new Set(BIOMES.map((b) => b.levelId));
const TRICK_IDS = new Set(TRICK_KINDS.map((t) => t.kind));
const CHAPTER_KEYS = new Set(
    CHAPTERS.flatMap((c) => [c.id, ...Array.from({ length: c.memories }, (_, i) => `${c.id}:m${i}`)])
);
const positiveOrUndefined = (value: number) => (value > 0 ? value : undefined);

export function sanitizeSaveInto(save: Save, raw: UnknownRecord) {
    sanitizeStamps(save, raw);
    sanitizeProfile(save, raw);
    sanitizeUnlocks(save, raw);
    sanitizeStory(save, raw);
    sanitizeLibre(save, raw);
    sanitizeRecords(save, raw);
    sanitizeLifetime(save, raw);
    sanitizeMissions(save, raw);
    sanitizeAchievements(save, raw);
    sanitizeCosmetics(save, raw);
    sanitizeStats(save, raw);
    sanitizeOptions(save, raw);
}

function sanitizeStamps(save: Save, raw: UnknownRecord) {
    if (typeof raw['createdAt'] === 'string' && raw['createdAt'].length <= 40) save.createdAt = raw['createdAt'];
    if (typeof raw['updatedAt'] === 'string' && raw['updatedAt'].length <= 40) save.updatedAt = raw['updatedAt'];
}

function sanitizeProfile(save: Save, raw: UnknownRecord) {
    const profile = objectOr(raw['profile']);
    const name = typeof profile['name'] === 'string' ? profile['name'].trim().slice(0, 24) : '';
    save.profile.name = name || 'Voyageur';
    save.profile.xp = int(profile['xp'], 0, XP_MAX, 0);
    save.profile.level = levelForXp(save.profile.xp);
    save.profile.stars = starsForXp(save.profile.xp);
}

function sanitizeUnlocks(save: Save, raw: UnknownRecord) {
    const unlocks = objectOr(raw['unlocks']);
    save.unlocks.biomes = uniqueKnown(
        [required(BIOMES[0], 'BIOMES[0]').levelId, ...arrayOr(unlocks['biomes'])],
        BIOME_IDS
    );
    save.unlocks.openAll = bool(unlocks['openAll']);
}

function sanitizeChapter(target: ChapterProgress, source: UnknownRecord) {
    target.done = bool(source['done']);
    target.runs = int(source['runs'], 0, 1e6, 0);
    target.bestSeconds = Math.round(num(source['bestSeconds'], 0, 1e6, 0) * 10) / 10; // 0 = no time yet (additive, v1)
    if (Array.isArray(source['memories'])) {
        for (let i = 0; i < target.memories.length; i++) target.memories[i] = source['memories'][i] === true;
    }
}

function sanitizeStory(save: Save, raw: UnknownRecord) {
    const story = objectOr(raw['story']);
    const chapters = objectOr(story['chapters']);
    for (const chapter of CHAPTERS) {
        sanitizeChapter(required(save.story.chapters[chapter.id], 'story.chapters'), objectOr(chapters[chapter.id]));
    }
    save.story.endingSeen = bool(story['endingSeen']);
    save.story.epilogueSeen = bool(story['epilogueSeen']);
    save.story.claimed = uniqueKnown(story['claimed'], CHAPTER_KEYS);
}

function sanitizeLibre(save: Save, raw: UnknownRecord) {
    const libre = objectOr(raw['libre']);
    save.libre.best = sanitizeLevelMap(libre['best'], (value) => positiveOrUndefined(int(value, 0, MAX_DISTANCE, 0)));
    save.libre.bestCombo = sanitizeLevelMap(libre['bestCombo'], (value) => positiveOrUndefined(int(value, 0, 5, 0)));
    save.libre.masteryAll = sanitizeLevelMap(libre['masteryAll'], (value) => (value === true ? true : undefined));
}

// v2 records: the distance best is never below the v1 / legacy one (rollback merges).
function sanitizeRecords(save: Save, raw: UnknownRecord) {
    save.records = sanitizeLevelMap(raw['records'], (value) => (isObject(value) ? sanitizeRecord(value) : undefined));
    for (const [id, meters] of Object.entries(save.libre.best)) {
        const record = ensureRecord(save.records, id);
        if (record && record.distance < meters) record.distance = meters;
    }
    for (const [id, combo] of Object.entries(save.libre.bestCombo)) {
        const record = ownEntry(save.records, id);
        if (record && record.combo < combo) record.combo = combo;
    }
}

function ensureRecord(records: Record<string, SaveRecord>, id: string): SaveRecord | null {
    return (
        ownEntry(records, id) ??
        (Object.keys(records).length < MAX_LEVEL_ENTRIES ? (records[id] = emptyRecord()) : null)
    );
}

function sanitizeLifetime(save: Save, raw: UnknownRecord) {
    const lifetime = objectOr(raw['lifetime']);
    for (const key of LIFETIME_KEYS) {
        save.lifetime[key] = LIFETIME_FLOAT.has(key)
            ? Math.round(num(lifetime[key], 0, 1e12, 0) * 10) / 10
            : int(lifetime[key], 0, MAX_SCORE, 0);
    }
}

function sanitizeMissions(save: Save, raw: UnknownRecord) {
    const missions = objectOr(raw['missions']);
    save.missions.active = sanitizeActiveMissions(missions['active']);
    save.missions.done = uniqueKnown(missions['done'], MISSION_IDS);
    save.missions.draws = int(missions['draws'], 0, 0x7fffffff, 0);
    save.missions.backOfQueue = uniqueKnown(missions['backOfQueue'], MISSION_IDS);
    sanitizeCumul(save.missions.cumul, missions['cumul']);
}

function sanitizeActiveMissions(list: unknown): ActiveMission[] {
    const active: ActiveMission[] = [];
    if (!Array.isArray(list)) return active;
    for (const entry of list) {
        if (active.length >= MISSION_SLOTS) break;
        const mission = sanitizeActiveMission(entry, active);
        if (mission) active.push(mission);
    }
    return active;
}

function sanitizeActiveMission(entry: unknown, active: ActiveMission[]): ActiveMission | null {
    if (!isObject(entry)) return null;
    const id = entry['id'];
    if (typeof id !== 'string' || !MISSION_IDS.has(id) || active.some((a) => a.id === id)) return null;
    return {
        id,
        best: num(entry['best'], 0, MAX_DISTANCE, 0),
        idleRuns: int(entry['idleRuns'], 0, 1e6, 0),
        done: bool(entry['done']),
        echo: bool(entry['echo']),
    };
}

function sanitizeCumul(target: Record<string, CumulProgress>, source: unknown) {
    const cumul = objectOr(source);
    for (const id of Object.keys(cumul)) {
        const entry = cumul[id];
        if (!CUMUL_IDS.has(id) || !isObject(entry)) continue;
        const set = sanitizeCumulSet(entry['set']);
        target[id] = { progress: num(entry['progress'], 0, MAX_DISTANCE, 0), set };
    }
}

function sanitizeCumulSet(list: unknown): Array<string | number> {
    if (!Array.isArray(list)) return [];
    const kept: Array<string | number> = list
        .filter((v: unknown) => (typeof v === 'string' && v.length <= 48) || Number.isFinite(v))
        .slice(0, 16);
    return [...new Set(kept)];
}

function sanitizeAchievements(save: Save, raw: UnknownRecord) {
    const achievements = raw['achievements'];
    if (!isObject(achievements)) return;
    for (const id of Object.keys(achievements)) {
        if (!ACHIEVEMENT_IDS.has(id)) continue;
        const at = Number(achievements[id]);
        save.achievements[id] = Number.isFinite(at) && at >= 0 ? at : 0;
    }
}

function sanitizeCosmetics(save: Save, raw: UnknownRecord) {
    const cosmetics = objectOr(raw['cosmetics']);
    save.cosmetics.owned = uniqueKnown([...DEFAULT_COSMETICS, ...arrayOr(cosmetics['owned'])], COSMETIC_IDS);
    const equipped = objectOr(cosmetics['equipped']);
    for (const slot of COSMETIC_SLOTS) {
        save.cosmetics.equipped[slot] = equippedId(slot, equipped[slot], save.cosmetics.owned);
    }
    save.cosmetics.unseen = uniqueKnown(cosmetics['unseen'], new Set(save.cosmetics.owned));
}

function equippedId(slot: string, id: unknown, owned: string[]): string {
    const item = COSMETICS.find((c) => c.id === id);
    return item && item.slot === slot && typeof id === 'string' && owned.includes(id)
        ? id
        : required(EQUIPPED_DEFAULTS[slot], 'DEFAULT_EQUIPPED[slot]');
}

function sanitizeStats(save: Save, raw: UnknownRecord) {
    const stats = objectOr(raw['stats']);
    for (const key of ['runs', 'flips', 'wipeouts', 'memories'] as const) save.stats[key] = int(stats[key], 0, 1e9, 0);
    for (const key of ['distance', 'playSeconds', 'zenSeconds'] as const) save.stats[key] = num(stats[key], 0, 1e12, 0);
    save.stats.bestComboMultiplier = int(stats['bestComboMultiplier'], 0, 5, 0);
    save.stats.trickKinds = uniqueKnown(stats['trickKinds'], TRICK_IDS);
}

function sanitizeOptions(save: Save, raw: UnknownRecord) {
    const options = objectOr(raw['options']);
    save.options.showScoreInVoyage = bool(options['showScoreInVoyage']);
    save.options.quietNotices = bool(options['quietNotices']);
}

function sanitizeTrick(raw: unknown): SavedTrick | null {
    if (!isObject(raw) || typeof raw['name'] !== 'string') return null;
    const name = raw['name'].trim().slice(0, 64);
    if (!name) return null;
    return { name, points: int(raw['points'], 0, MAX_SCORE, 0), turns: int(raw['turns'], 0, 99, 0) };
}

function sanitizeRecord(raw: unknown): SaveRecord {
    const record = emptyRecord();
    if (!isObject(raw)) return record;
    record.score = int(raw['score'], 0, MAX_SCORE, 0);
    record.distance = int(raw['distance'], 0, MAX_DISTANCE, 0);
    record.seconds = Math.round(num(raw['seconds'], 0, 1e7, 0) * 10) / 10;
    record.combo = int(raw['combo'], 0, 5, 0);
    record.comboPoints = int(raw['comboPoints'], 0, MAX_SCORE, 0);
    record.trick = sanitizeTrick(raw['trick']);
    record.medal = int(raw['medal'], 0, 4, 0);
    record.seed = int(raw['seed'], 0, 0xffffffff, 0);
    record.ghost = bool(raw['ghost']) && record.seed > 0;
    record.ghostDistance = int(raw['ghostDistance'], 0, MAX_DISTANCE, 0);
    record.runs = int(raw['runs'], 0, 1e9, 0);
    record.at = num(raw['at'], 0, 1e15, 0);
    return record;
}

function sanitizeLevelMap<T>(source: unknown, mapper: (value: unknown) => T | undefined): Record<string, T> {
    const out: Record<string, T> = {};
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
