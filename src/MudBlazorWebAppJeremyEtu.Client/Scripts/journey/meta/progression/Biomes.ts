import { BIOMES, biomeById, featuresAllow } from '../Catalog.ts';
import type { Save } from '../Save.ts';
import { recordView } from './Records.ts';
import type { Biome, Model } from './Types.ts';

// A legacy best anywhere at or after this biome's order (grandfathering).
function legacyBestFrom(save: Save, order: number) {
    return BIOMES.some((other) => other.original && other.order >= order && (save.libre.best[other.levelId] ?? 0) > 0);
}

function biomeUnlocked(save: Save, biome: Biome) {
    if (biome.original && save.unlocks.openAll) return true;
    if (biome.chapter && save.story.chapters[biome.chapter]?.done) return true;
    if (biome.ending && save.story.endingSeen) return true;
    return !!biome.distanceIn && (save.libre.best[biome.distanceIn.levelId] ?? 0) >= biome.distanceIn.meters;
}

export function biomeMet(model: Model, biome: Biome) {
    if (biome.always) return true;
    if (!featuresAllow(biome.requires, model.features) && !biome.original) return false;
    return biomeUnlocked(model.save, biome) || (!!biome.original && legacyBestFrom(model.save, biome.order));
}

export function grantBiomes(model: Model) {
    const granted: string[] = [];
    const list = model.save.unlocks.biomes;
    for (const biome of BIOMES) {
        if (list.includes(biome.levelId) || !biomeMet(model, biome)) continue;
        list.push(biome.levelId);
        granted.push(biome.levelId);
    }
    if (granted.length) {
        list.sort((a, b) => (biomeById(a)?.order ?? 99) - (biomeById(b)?.order ?? 99));
        model.dirty = true;
        model.run?.biomes.push(...granted);
    }
    return granted;
}

export function biomeList(model: Model) {
    return BIOMES.filter(
        (b) => b.original || featuresAllow(b.requires, model.features) || model.save.unlocks.biomes.includes(b.levelId)
    ).map((biome) => {
        const unlocked = model.save.unlocks.biomes.includes(biome.levelId);
        return {
            levelId: biome.levelId,
            name: biome.name,
            order: biome.order,
            unlocked,
            best: model.save.libre.best[biome.levelId] ?? 0,
            hint: unlocked ? null : biome.hint,
            record: recordView(model.save.records?.[biome.levelId] ?? null),
        };
    });
}
