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
import { achievementById, chapterById, missionById, MEDAL_NAMES, biomeById, starRewards } from '../meta/Catalog.js?v=8f4ff6b9';
import { achievementList, cosmeticList, createModel, levelRecord } from '../meta/Progression.js?v=e75669f6';
import { loadSave } from '../meta/Save.js?v=63848b65';

export const SLOT_LABELS = Object.freeze({ outfit: 'Tenues', board: 'Planches', scarf: 'Écharpes', trail: 'Traînées' });

// French unlock hint for a cosmetic source (Catalog `source` shapes).
export function unlockHint(source, achievementsById = null) {
    switch (source?.type) {
        case 'default': return 'Disponible dès le départ.';
        case 'level': return `Atteindre le niveau ${source.level}.`;
        case 'mission': {
            const mission = missionById(source.id);
            return mission ? `Mission : « ${mission.text} »` : 'Réussir une mission.';
        }
        case 'chapter': {
            const chapter = chapterById(source.id);
            return chapter ? `Terminer le chapitre ${chapter.numeral} — ${chapter.title}.` : 'Terminer un chapitre du Voyage.';
        }
        case 'ending': return 'Achever le Voyage.';
        case 'stars': return `Gagner ${source.stars} étoiles (au-delà du niveau 20).`;
        case 'medal': {
            const medal = MEDAL_NAMES[source.tier] ?? 'une médaille';
            return (source.count ?? 1) > 1 ? `Médaille ${medal} (ou mieux) sur ${source.count} horizons, en Libre.`
                : `Une médaille ${medal}${source.tier < 4 ? ' (ou mieux)' : ''} en Libre.`;
        }
        case 'memories': return 'Retrouver tous les souvenirs du Voyage.';
        case 'achievement': {
            const listed = achievementsById?.get(source.id);
            if (listed && listed.hidden && !listed.unlocked) return 'Obtenir un succès discret.';
            const achievement = achievementById(source.id);
            return achievement ? `Succès « ${achievement.name} ».` : 'Obtenir un succès.';
        }
        default: return 'À découvrir.';
    }
}

function readOnlyStorage(storage) {
    if (!storage || typeof storage.getItem !== 'function') return null;
    return {
        getItem: key => storage.getItem(key),
        setItem() { /* read-only view */ },
        removeItem() { /* read-only view */ },
        key: index => (typeof storage.key === 'function' ? storage.key(index) : null),
        get length() { return storage.length ?? 0; }
    };
}

function defaultStorage() {
    try { return globalThis.localStorage ?? null; } catch { return null; }
}

// Flow V4 « Carnet de route »: lifetime stats and per-level Libre records.
export function recordsView(model) {
    if (!model?.save) return null;
    const save = model.save;
    const levels = Object.keys(save.records ?? {}).map(levelId => ({ levelId, name: biomeById(levelId)?.name ?? levelId,
        ...levelRecord(model, levelId) })).filter(entry => entry.runs > 0 || entry.score > 0 || entry.distance > 0)
        .sort((a, b) => (biomeById(a.levelId)?.order ?? 99) - (biomeById(b.levelId)?.order ?? 99));
    return { lifetime: { ...save.lifetime }, levels, stars: save.profile.stars,
        starRewards: starRewards().map(entry => ({ ...entry, reached: save.profile.stars >= entry.stars })) };
}

// Plain JSON for Razor (`JourneyCollection`): no frozen catalog objects.
export function shapeCollection(cosmetics, achievements, source, records = null) {
    const achievementsById = new Map(achievements.map(item => [item.id, item]));
    return {
        source,
        records,
        cosmetics: cosmetics.map(item => ({
            id: item.id, slot: item.slot, slotLabel: SLOT_LABELS[item.slot] ?? item.slot, name: item.name,
            color: item.color ?? null, owned: item.owned === true, equipped: item.equipped === true,
            unseen: item.unseen === true, hint: item.owned ? null : unlockHint(item.source, achievementsById)
        })),
        achievements: achievements.map(item => ({
            id: item.id, name: item.name, text: item.text, xp: Number(item.xp) || 0,
            hidden: item.hidden === true, unlocked: item.unlocked === true
        }))
    };
}

// bridge: the orchestrator's MetaBridge instance, or null/undefined.
export function collectionView(bridge, { storage = defaultStorage(), features } = {}) {
    try {
        if (typeof bridge?.collection === 'function') {
            const live = bridge.collection();
            if (live && Array.isArray(live.cosmetics) && Array.isArray(live.achievements)) {
                return shapeCollection(live.cosmetics, live.achievements, 'bridge');
            }
        }
        if (bridge?.model?.save) {
            return shapeCollection(cosmeticList(bridge.model), achievementList(bridge.model), 'bridge', recordsView(bridge.model));
        }
        const loaded = loadSave(readOnlyStorage(storage));
        const model = createModel(loaded.save, { features });
        return shapeCollection(cosmeticList(model), achievementList(model), loaded.status === 'unavailable' ? 'none' : 'save',
            recordsView(model));
    } catch {
        return { source: 'none', cosmetics: [], achievements: [], records: null };
    }
}
