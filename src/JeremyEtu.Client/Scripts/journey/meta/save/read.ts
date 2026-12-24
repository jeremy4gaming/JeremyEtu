// Reads a save, whatever its version: each field on its own, within what the game can hold.
import { fields } from '../../../shared/fields.ts';
import {
    ACHIEVEMENTS,
    BIOMES,
    CHAPTERS,
    COSMETICS,
    COSMETIC_SLOTS,
    DEFAULT_EQUIPPED,
    MEDALS,
    MISSIONS,
    MISSION_SLOTS,
    TRICK_KINDS,
} from '../catalog.ts';
import {
    LIFETIME_KEYS,
    SAVE_VERSION,
    recordOf,
    type ActiveMission,
    type ChapterProgress,
    type LevelRecord,
    type LifetimeKey,
    type Save,
} from './shape.ts';

/** The page reads whole numbers of 32 bits. */
const MAX = 1e9;

type Fields = ReturnType<typeof fields>;
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const number = (value: unknown, max = MAX) => (typeof value === 'number' && value > 0 ? Math.min(value, max) : 0);
const whole = (value: unknown, max = MAX) => Math.floor(number(value, max));

/** What the list has of the known values, each one once. */
const known = <T>(value: unknown, values: readonly T[]) => {
    const found = new Set(list(value));
    return values.filter((each) => found.has(each));
};
/** The same, in the order of the list. */
const knownInOrder = (value: unknown, values: readonly string[]) =>
    [...new Set(list(value))].filter((each): each is string => values.includes(each as string));

const byKey = <K extends string, V>(keys: readonly K[], read: (key: K) => V) =>
    Object.fromEntries(keys.map((key) => [key, read(key)])) as Record<K, V>;

/** The rest of the logbook is counted in whole numbers. */
const IN_SECONDS: ReadonlySet<LifetimeKey> = new Set(['longestStorm', 'stormSeconds', 'flowSeconds']);

const LEVEL_IDS = BIOMES.map((biome) => biome.levelId);
const MISSION_IDS = MISSIONS.map((mission) => mission.id);
const FREE_COSMETICS = COSMETICS.filter((cosmetic) => !cosmetic.feat).map((cosmetic) => cosmetic.id);

export function readSave(stored: object, seed: number): Save {
    const raw = fields(stored);
    const cosmetics = fields(raw['cosmetics']);
    const stats = fields(raw['stats']);
    const lifetime = fields(raw['lifetime']);
    const owned = known(
        [...FREE_COSMETICS, ...list(cosmetics['owned'])],
        COSMETICS.map((cosmetic) => cosmetic.id)
    );
    return {
        v: SAVE_VERSION,
        seed: whole(raw['seed'], 0xffffffff) || seed,
        profile: { xp: whole(fields(raw['profile'])['xp']) },
        unlocks: { biomes: known([LEVEL_IDS[0], ...list(fields(raw['unlocks'])['biomes'])], LEVEL_IDS) },
        story: { chapters: readChapters(fields(fields(raw['story'])['chapters'])) },
        records: readRecords(raw),
        lifetime: byKey(LIFETIME_KEYS, (key) => (IN_SECONDS.has(key) ? number : whole)(lifetime[key])),
        missions: readMissions(fields(raw['missions'])),
        achievements: known(
            // Up to version 2, each one with its date.
            Array.isArray(raw['achievements']) ? raw['achievements'] : Object.keys(fields(raw['achievements'])),
            ACHIEVEMENTS.map((achievement) => achievement.id)
        ),
        cosmetics: {
            owned,
            equipped: readEquipped(fields(cosmetics['equipped']), owned),
            unseen: known(cosmetics['unseen'], owned),
        },
        stats: {
            runs: whole(stats['runs']),
            zenSeconds: number(stats['zenSeconds']),
            trickKinds: known(stats['trickKinds'], TRICK_KINDS),
        },
    };
}

function readChapters(raw: Fields) {
    const read = (id: string, memories: number): ChapterProgress => {
        const chapter = fields(raw[id]);
        const found = list(chapter['memories']);
        return {
            done: chapter['done'] === true,
            memories: Array.from({ length: memories }, (_, index) => found[index] === true),
            bestSeconds: number(chapter['bestSeconds']),
        };
    };
    return Object.fromEntries(CHAPTERS.map(({ id, memories }) => [id, read(id, memories)]));
}

// Up to version 2, the best distance, the best chain and the challenges were apart, under `libre`.
function readRecords(raw: Fields) {
    const libre = fields(raw['libre']);
    const best = fields(libre['best']);
    const combo = fields(libre['bestCombo']);
    const mastered = fields(libre['masteryAll']);
    return byKey(LEVEL_IDS, (id): LevelRecord => {
        const record = fields(fields(raw['records'])[id]);
        const trick = fields(record['trick']);
        const seed = whole(record['seed'], 0xffffffff);
        return {
            score: whole(record['score']),
            distance: Math.max(whole(record['distance']), whole(best[id])),
            seconds: number(record['seconds']),
            combo: Math.max(whole(record['combo']), whole(combo[id])),
            trick: typeof trick['name'] === 'string' ? { name: trick['name'], points: whole(trick['points']) } : null,
            medal: whole(record['medal'], MEDALS.length),
            seed,
            ghost: record['ghost'] === true && seed > 0,
            mastered: record['mastered'] === true || mastered[id] === true,
        };
    });
}

function readMissions(raw: Fields): Save['missions'] {
    const active = new Map<string, ActiveMission>();
    for (const entry of list(raw['active']).map(fields)) {
        const id = MISSION_IDS.find((each) => each === entry['id']);
        if (id === undefined || active.has(id) || active.size === MISSION_SLOTS) continue;
        active.set(id, {
            id,
            idleRuns: whole(entry['idleRuns']),
            done: entry['done'] === true,
            echo: entry['echo'] === true,
        });
    }
    const cumul = fields(raw['cumul']);
    const begun = MISSIONS.filter(({ id, scope }) => scope === 'cumul' && cumul[id] !== undefined);
    return {
        active: [...active.values()],
        done: known(raw['done'], MISSION_IDS),
        draws: whole(raw['draws']),
        backOfQueue: knownInOrder(raw['backOfQueue'], MISSION_IDS),
        cumul: Object.fromEntries(begun.map(({ id }) => [id, readCumul(fields(cumul[id]))])),
    };
}

const readCumul = (raw: Fields) => ({
    progress: number(raw['progress']),
    set: list(raw['set']).filter((value) => typeof value === 'string' || typeof value === 'number'),
});

const readEquipped = (raw: Fields, owned: readonly string[]) =>
    byKey(
        COSMETIC_SLOTS,
        (slot) =>
            COSMETICS.find(({ id, slot: its }) => its === slot && id === raw[slot] && owned.includes(id))?.id ??
            DEFAULT_EQUIPPED[slot]
    );

const BEST_DISTANCE = 'journey-best-';

/** Under this key, the best distance of a landscape while the run that beats it goes on (runtime/best.ts). */
export const bestDistanceKey = (levelId: string) => BEST_DISTANCE + levelId;

/** Takes them back, as the tab may have closed before the end of the run. Returns whether there were any. */
export function readBestDistances(storage: Pick<Storage, 'getItem'>, save: Save) {
    const distances = LEVEL_IDS.map((id) => [id, whole(Number(storage.getItem(bestDistanceKey(id))))] as const);
    for (const [id, meters] of distances) {
        const record = recordOf(save, id);
        record.distance = Math.max(record.distance, meters);
    }
    return distances.some(([, meters]) => meters > 0);
}
