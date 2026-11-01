import { ACHIEVEMENTS, MEMORY_TOTAL, ORIGINAL_LEVEL_IDS, featuresAllow } from '../Catalog.ts';
import { addXp, countMemories, medalCount, stamp } from './Core.ts';
import { grantBiomes } from './Biomes.ts';
import { grantCosmetics } from './Cosmetics.ts';
import { stepGoal } from './Goals.ts';
import type { Achievement, AchievementMeta, Effect, Model, Payload, Run } from './Types.ts';

function metaMet(model: Model, loose: AchievementMeta) {
    const save = model.save;
    // The catalogue gives each meta kind the fields it reads.
    const meta = loose as {
        kind: string;
        meters: number;
        id: string;
        seconds: number;
        level: number;
        tier: number;
        count?: number;
        key: string;
        value: number;
    };
    switch (meta.kind) {
        case 'bestAll':
            return ORIGINAL_LEVEL_IDS.every((id) => (save.libre.best[id] ?? 0) >= meta.meters);
        case 'masteryAll':
            return ORIGINAL_LEVEL_IDS.every((id) => save.libre.masteryAll[id] === true);
        case 'chapter':
            return save.story.chapters[meta.id]?.done === true;
        case 'ending':
            return save.story.endingSeen;
        case 'memoriesAll':
            return countMemories(save) >= MEMORY_TOTAL;
        case 'zenSeconds':
            return save.stats.zenSeconds >= meta.seconds;
        case 'trickKinds':
            return model.index.trickKinds.every((kind) => save.stats.trickKinds.includes(kind));
        case 'level':
            return save.profile.level >= meta.level;
        case 'medal':
            return medalCount(save, meta.tier) >= (meta.count ?? 1);
        case 'lifetime':
            return (save.lifetime?.[meta.key] ?? 0) >= meta.value;
        default:
            return false;
    }
}

function unlockAchievement(model: Model, achievement: Achievement) {
    if (model.save.achievements[achievement.id] !== undefined) return null;
    model.save.achievements[achievement.id] = stamp(model);
    model.dirty = true;
    const xp = addXp(model, achievement.xp, 'achievements');
    model.run?.achievements.push(achievement.id);
    return { kind: 'achievement', id: achievement.id, name: achievement.name, xp, hidden: achievement.hidden === true };
}

export function checkMetaAchievements(model: Model) {
    const effects: Effect[] = [];
    for (const achievement of ACHIEVEMENTS) {
        if (!achievement.meta || model.save.achievements[achievement.id] !== undefined) continue;
        if (!featuresAllow(achievement.requires, model.features) || !metaMet(model, achievement.meta)) continue;
        const effect = unlockAchievement(model, achievement);
        if (effect) effects.push(effect);
    }
    return effects;
}

export function achievementList(model: Model) {
    return ACHIEVEMENTS.filter(
        (a) => featuresAllow(a.requires, model.features) || model.save.achievements[a.id] !== undefined
    ).map((a) => {
        const at = model.save.achievements[a.id];
        const unlocked = at !== undefined;
        const masked = a.hidden && !unlocked;
        return {
            id: a.id,
            name: masked ? '???' : a.name,
            text: masked ? 'Un succès discret.' : a.text,
            xp: a.xp,
            hidden: a.hidden === true,
            unlocked,
            at: unlocked ? at : null,
        };
    });
}

// Commits every persistent consequence (meta achievements → XP → cosmetics →
// biomes) until stable. Idempotent. Returns effects for the UI.
export function settle(model: Model): Effect[] {
    const effects: Effect[] = [];
    for (let pass = 0; pass < 4; pass++) {
        const achievements = checkMetaAchievements(model);
        const cosmetics = grantCosmetics(model);
        const biomes = grantBiomes(model);
        effects.push(...achievements);
        for (const id of cosmetics) effects.push({ kind: 'unlock', id });
        for (const id of biomes) effects.push({ kind: 'biome', levelId: id });
        if (!achievements.length && !cosmetics.length && !biomes.length) break;
    }
    return effects;
}

export function stepAchievementList(
    model: Model,
    run: Run,
    list: Achievement[] | undefined,
    event: { type: string; payload: Payload | null | undefined },
    effects: Effect[] | null
): Effect[] | null {
    if (!list) return effects;
    for (let i = 0; i < list.length; i++) {
        const achievement = list[i];
        const goal = achievement.goal;
        const st = run.achievementState.get(achievement.id);
        if (!goal || !st || st.progress >= goal.target) continue;
        if (achievement.mode && achievement.mode !== run.mode) continue;
        if (!stepGoal(goal, st, event.type, event.payload, run)) continue;
        if (st.progress >= goal.target) {
            const effect = unlockAchievement(model, achievement);
            if (effect) {
                (effects ??= []).push(effect);
                for (const item of grantCosmetics(model)) effects.push({ kind: 'unlock', id: item });
            }
        }
    }
    return effects;
}
