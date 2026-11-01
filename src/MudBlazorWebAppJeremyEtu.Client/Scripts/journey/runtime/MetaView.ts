// Presentation view of the progression layer for the Razor menus (UiAgent, R2).
// `metaSnapshot` (ProgressionAgent) carries counts only for cosmetics and
// achievements; the Collection screen needs every item with its state and a
// French « how to unlock » line. This module builds that list, low frequency
// (only when the Collection screen opens or after a run), never during play.
//
// Source order: the live bridge (`collection()` if it exposes one, else its
// `model`), then a read-only view of the saved document (`horizons-save`):
// the storage wrapper never writes, so a corrupt save is not backed up twice
// and nothing races the bridge's throttled writes.
import { achievementById, chapterById, missionById, MEDAL_NAMES, biomeById, starRewards } from '../meta/Catalog.ts';
import { achievementList, cosmeticList, createModel, levelRecord } from '../meta/Progression.ts';
import { loadSave } from '../meta/Save.ts';

export type MetaModel = ReturnType<typeof createModel>;
export interface ListedAchievement {
    id: string;
    hidden?: boolean;
    unlocked?: boolean;
}
export interface CosmeticSource {
    type?: string;
    level?: number;
    id?: string;
    stars?: number;
    tier?: number;
    count?: number;
}
export interface ListedCosmetic {
    id: string;
    slot: string;
    name: string;
    color?: string | null;
    owned?: boolean;
    equipped?: boolean;
    unseen?: boolean;
    source?: CosmeticSource;
}
export interface CollectionAchievement {
    id: string;
    name: string;
    text: string;
    xp?: unknown;
    hidden?: boolean;
    unlocked?: boolean;
}
export type RecordsView = ReturnType<typeof recordsView>;
export interface MetaBridgeLike {
    collection?: () => { cosmetics?: unknown; achievements?: unknown } | null | undefined;
    model?: MetaModel | null;
}
export type ReadOnlyStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

const SLOT_LABELS: Readonly<Record<string, string>> = Object.freeze({
    outfit: 'Tenues',
    board: 'Planches',
    scarf: 'Écharpes',
    trail: 'Traînées',
});

type UnlockHint = (source: CosmeticSource, achievementsById: Map<string, ListedAchievement> | null) => string;

const UNLOCK_HINTS = new Map<string, UnlockHint>([
    ['default', () => 'Disponible dès le départ.'],
    ['level', (source) => `Atteindre le niveau ${source.level}.`],
    [
        'mission',
        (source) => {
            const mission = missionById(source.id ?? '');
            return mission ? `Mission : « ${mission.text} »` : 'Réussir une mission.';
        },
    ],
    [
        'chapter',
        (source) => {
            const chapter = chapterById(source.id ?? '');
            return chapter
                ? `Terminer le chapitre ${chapter.numeral} — ${chapter.title}.`
                : 'Terminer un chapitre du Voyage.';
        },
    ],
    ['ending', () => 'Achever le Voyage.'],
    ['stars', (source) => `Gagner ${source.stars} étoiles (au-delà du niveau 20).`],
    [
        'medal',
        (source) => {
            const tier = source.tier ?? NaN;
            const medal = MEDAL_NAMES[tier] ?? 'une médaille';
            return (source.count ?? 1) > 1
                ? `Médaille ${medal} (ou mieux) sur ${source.count} horizons, en Libre.`
                : `Une médaille ${medal}${tier < 4 ? ' (ou mieux)' : ''} en Libre.`;
        },
    ],
    ['memories', () => 'Retrouver tous les souvenirs du Voyage.'],
    [
        'achievement',
        (source, achievementsById) => {
            const listed = achievementsById?.get(source.id ?? '');
            if (listed && listed.hidden && !listed.unlocked) return 'Obtenir un succès discret.';
            const achievement = achievementById(source.id ?? '');
            return achievement ? `Succès « ${achievement.name} ».` : 'Obtenir un succès.';
        },
    ],
]);

// French unlock hint for a cosmetic source (Catalog `source` shapes).
export function unlockHint(
    source: CosmeticSource | null | undefined,
    achievementsById: Map<string, ListedAchievement> | null = null
): string {
    const hint = source ? UNLOCK_HINTS.get(source.type ?? '') : undefined;
    return hint && source ? hint(source, achievementsById) : 'À découvrir.';
}

function readOnlyStorage(storage: Partial<Storage> | null | undefined): ReadOnlyStorage | null {
    if (!storage || typeof storage.getItem !== 'function') return null;
    return {
        getItem: (key) => (storage as Storage).getItem(key),
        setItem() {
            /* read-only view */
        },
        removeItem() {
            /* read-only view */
        },
        key: (index) => (typeof storage.key === 'function' ? storage.key(index) : null),
        get length() {
            return storage.length ?? 0;
        },
    };
}

function defaultStorage(): Storage | null {
    try {
        return globalThis.localStorage ?? null;
    } catch {
        return null;
    }
}

// Flow V4 « Carnet de route »: lifetime stats and per-level Libre records.
export function recordsView(model: MetaModel | null | undefined) {
    if (!model?.save) return null;
    const save = model.save;
    const levels = Object.keys(save.records ?? {})
        .flatMap((levelId) => {
            const record = levelRecord(model, levelId);
            return record ? [{ levelId, name: biomeById(levelId)?.name ?? levelId, ...record }] : [];
        })
        .filter((entry) => entry.runs > 0 || entry.score > 0 || entry.distance > 0)
        .sort((a, b) => (biomeById(a.levelId)?.order ?? 99) - (biomeById(b.levelId)?.order ?? 99));
    return {
        lifetime: { ...save.lifetime },
        levels,
        stars: save.profile.stars,
        starRewards: starRewards().map((entry) => ({ ...entry, reached: save.profile.stars >= entry.stars })),
    };
}

// Plain JSON for Razor (`JourneyCollection`): no frozen catalog objects.
function shapeCollection(
    cosmetics: ListedCosmetic[],
    achievements: CollectionAchievement[],
    source: string,
    records: RecordsView = null
) {
    const achievementsById = new Map(achievements.map((item) => [item.id, item]));
    return {
        source,
        records,
        cosmetics: cosmetics.map((item) => ({
            id: item.id,
            slot: item.slot,
            slotLabel: SLOT_LABELS[item.slot] ?? item.slot,
            name: item.name,
            color: item.color ?? null,
            owned: item.owned === true,
            equipped: item.equipped === true,
            unseen: item.unseen === true,
            hint: item.owned ? null : unlockHint(item.source, achievementsById),
        })),
        achievements: achievements.map((item) => ({
            id: item.id,
            name: item.name,
            text: item.text,
            xp: Number(item.xp) || 0,
            hidden: item.hidden === true,
            unlocked: item.unlocked === true,
        })),
    };
}

// bridge: the orchestrator's MetaBridge instance, or null/undefined.
export function collectionView(
    bridge: MetaBridgeLike | null | undefined,
    {
        storage = defaultStorage(),
        features,
    }: { storage?: Storage | null; features?: Record<string, boolean | undefined> | undefined } = {}
) {
    try {
        if (typeof bridge?.collection === 'function') {
            const live = bridge.collection();
            if (live && Array.isArray(live.cosmetics) && Array.isArray(live.achievements)) {
                return shapeCollection(live.cosmetics, live.achievements, 'bridge');
            }
        }
        if (bridge?.model?.save) {
            return shapeCollection(
                cosmeticList(bridge.model),
                achievementList(bridge.model),
                'bridge',
                recordsView(bridge.model)
            );
        }
        const loaded = loadSave(readOnlyStorage(storage));
        const model = createModel(loaded.save, { features });
        return shapeCollection(
            cosmeticList(model),
            achievementList(model),
            loaded.status === 'unavailable' ? 'none' : 'save',
            recordsView(model)
        );
    } catch {
        return { source: 'none', cosmetics: [], achievements: [], records: null };
    }
}
