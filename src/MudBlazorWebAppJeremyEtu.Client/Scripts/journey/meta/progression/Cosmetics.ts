import { COSMETICS, COSMETIC_SLOTS, MEMORY_TOTAL, cosmeticById, featuresAllow, missionById } from '../Catalog.ts';
import { countMemories, medalCount } from './Core.ts';
import type { CosmeticSource, Cosmetic, Model } from './Types.ts';

function activeSource(model: Model, item: Cosmetic): CosmeticSource {
    if (item.source.type === 'mission' && item.fallback) {
        const mission = missionById(item.source.id);
        if (mission && !featuresAllow(mission.requires, model.features)) return item.fallback;
    }
    return item.source;
}

function sourceMet(model: Model, loose: CosmeticSource) {
    const save = model.save;
    // The catalogue gives each source type the fields it reads.
    const source = loose as { type: string; id: string; level: number; stars: number; tier: number; count?: number };
    switch (source.type) {
        case 'default':
            return true;
        case 'level':
            return save.profile.level >= source.level;
        case 'mission':
            return save.missions.done.includes(source.id);
        case 'chapter':
            return save.story.chapters[source.id]?.done === true;
        case 'ending':
            return save.story.endingSeen;
        case 'memories':
            return countMemories(save) >= MEMORY_TOTAL;
        case 'achievement':
            return save.achievements[source.id] !== undefined;
        case 'stars':
            return save.profile.stars >= source.stars;
        case 'medal':
            return medalCount(save, source.tier) >= (source.count ?? 1);
        default:
            return false;
    }
}

function isCosmeticVisible(model: Model, item: Cosmetic) {
    if (!featuresAllow(item.requires, model.features)) return model.save.cosmetics.owned.includes(item.id);
    if (item.source.type === 'mission') {
        const mission = missionById(item.source.id as string);
        if (mission && !featuresAllow(mission.requires, model.features) && !item.fallback)
            return model.save.cosmetics.owned.includes(item.id);
    }
    return true;
}

export function grantCosmetics(model: Model) {
    const granted: string[] = [];
    const cosmetics = model.save.cosmetics;
    for (const item of COSMETICS) {
        if (cosmetics.owned.includes(item.id) || !isCosmeticVisible(model, item)) continue;
        // A completed primary source always counts, even if its flag is now off.
        if (!sourceMet(model, item.source) && !sourceMet(model, activeSource(model, item))) continue;
        cosmetics.owned.push(item.id);
        if (item.source.type !== 'default') cosmetics.unseen.push(item.id);
        granted.push(item.id);
    }
    if (granted.length) {
        model.dirty = true;
        model.run?.unlocks.push(...granted);
    }
    return granted;
}

export function equip(model: Model, slot: string, id: string) {
    const item = cosmeticById(id);
    if (!COSMETIC_SLOTS.includes(slot) || !item || item.slot !== slot || !model.save.cosmetics.owned.includes(id))
        return false;
    model.save.cosmetics.equipped[slot] = id;
    markSeen(model, [id]);
    model.dirty = true;
    return true;
}

function markSeen(model: Model, ids?: string[] | null) {
    const unseen = model.save.cosmetics.unseen;
    const before = unseen.length;
    model.save.cosmetics.unseen = ids ? unseen.filter((id) => !ids.includes(id)) : [];
    if (model.save.cosmetics.unseen.length !== before) model.dirty = true;
}

export function cosmeticList(model: Model) {
    const save = model.save;
    return COSMETICS.filter((item) => isCosmeticVisible(model, item)).map((item) => {
        const source = activeSource(model, item);
        return {
            id: item.id,
            slot: item.slot,
            name: item.name,
            color: item.color,
            owned: save.cosmetics.owned.includes(item.id),
            equipped: save.cosmetics.equipped[item.slot] === item.id,
            unseen: save.cosmetics.unseen.includes(item.id),
            source: { ...source },
        };
    });
}
