// What the save deserves: the achievements that reward a feat, the cosmetics, the landscapes.
import {
    ACHIEVEMENTS,
    BIOMES,
    COSMETICS,
    MEMORY_TOTAL,
    ORIGINAL_LEVEL_IDS,
    TRICK_KINDS,
    levelForXp,
    starsForXp,
    type Achievement,
    type Biome,
} from '../catalog.ts';
import type { Feat } from '../catalog/feats.ts';
import { chapterOf, countMemories, recordOf, type Save } from '../save/shape.ts';
import { earn, type Effect, type Model } from './model.ts';

export function achieved(save: Save, feat: Feat): boolean {
    switch (feat.kind) {
        case 'level':
            return levelForXp(save.profile.xp) >= feat.level;
        case 'stars':
            return starsForXp(save.profile.xp) >= feat.stars;
        case 'medal':
            return Object.values(save.records).filter((record) => record.medal >= feat.tier).length >= feat.count;
        case 'mission':
            return save.missions.done.includes(feat.id);
        case 'achievement':
            return save.achievements.includes(feat.id);
        case 'chapter':
            return chapterOf(save, feat.id).done;
        case 'memories':
            return countMemories(save) === MEMORY_TOTAL;
        case 'everywhere':
            return ORIGINAL_LEVEL_IDS.every((id) => recordOf(save, id).distance >= feat.meters);
        case 'mastered':
            return ORIGINAL_LEVEL_IDS.every((id) => recordOf(save, id).mastered);
        case 'trickKinds':
            return save.stats.trickKinds.length === TRICK_KINDS.length;
        case 'zen':
            return save.stats.zenSeconds >= feat.seconds;
        case 'lifetime':
            return save.lifetime[feat.key] >= feat.value;
    }
}

/** Gives all that the save deserves by now. One gift can bring another: an achievement a level, a level an outfit. */
export function settle(model: Model): Effect[] {
    const given: Effect[] = [];
    let last: Effect[];
    do {
        last = [...giveAchievements(model), ...giveCosmetics(model.save), ...openBiomes(model.save)];
        given.push(...last);
    } while (last.length > 0);
    return given;
}

export function unlock(model: Model, { id, name, xp }: Achievement): Effect {
    model.save.achievements.push(id);
    earn(model, 'achievements', xp);
    return { kind: 'achievement', name };
}

function giveAchievements(model: Model) {
    const { save } = model;
    return ACHIEVEMENTS.filter(
        (achievement) =>
            'feat' in achievement && !save.achievements.includes(achievement.id) && achieved(save, achievement.feat)
    ).map((achievement) => unlock(model, achievement));
}

function giveCosmetics(save: Save) {
    const { owned, unseen } = save.cosmetics;
    const earned = COSMETICS.filter(({ id, feat }) => feat && !owned.includes(id) && achieved(save, feat));
    const ids = earned.map(({ id }) => id);
    owned.push(...ids);
    unseen.push(...ids);
    return earned.map(({ name }): Effect => ({ kind: 'cosmetic', name }));
}

function openBiomes(save: Save) {
    const { biomes } = save.unlocks;
    const opened = BIOMES.filter((biome) => !biomes.includes(biome.levelId) && opens(save, biome));
    biomes.push(...opened.map(({ levelId }) => levelId));
    return opened.map(({ name }): Effect => ({ kind: 'biome', name }));
}

function opens(save: Save, biome: Biome) {
    const { chapter, distanceIn } = biome;
    return (
        (chapter !== undefined && chapterOf(save, chapter).done) ||
        (distanceIn !== undefined && recordOf(save, distanceIn.levelId).distance >= distanceIn.meters) ||
        riddenBefore(save, biome)
    );
}

// The landscapes were all open once: the ones that the player already rode stay so, with all those before them.
function riddenBefore(save: Save, biome: Biome) {
    const distances = BIOMES.slice(BIOMES.indexOf(biome)).filter(({ original }) => original);
    return biome.original && distances.some(({ levelId }) => recordOf(save, levelId).distance > 0);
}
