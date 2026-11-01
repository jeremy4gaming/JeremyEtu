import {
    ACHIEVEMENTS,
    MEDALS,
    biomeById,
    enabledTrickKinds,
    featuresAllow,
    missionById,
    resolveFeatures,
    starRewards,
    titleFor,
} from '../Catalog.ts';
import type { FeatureFlags } from '../Catalog.ts';
import { createDefaultSave, sanitizeSave } from '../Save.ts';
import type { ActiveMission } from '../Save.ts';
import { settle } from './Achievements.ts';
import { biomeList, biomeMet } from './Biomes.ts';
import { storySnapshot } from './Chapters.ts';
import { levelProgress } from './Core.ts';
import { goalTypes } from './Goals.ts';
import { drawMissions, missionCards } from './Missions.ts';
import type { Achievement, Biome, Effect, Model, ProgressionIndex } from './Types.ts';

const OPTION_KEYS = new Set(['showScoreInVoyage', 'quietNotices']);

function buildIndex(features: FeatureFlags): ProgressionIndex {
    const achievementsByType = new Map<string, Achievement[]>();
    for (const achievement of ACHIEVEMENTS) {
        if (!achievement.goal || !featuresAllow(achievement.requires, features)) continue;
        for (const type of goalTypes(achievement.goal)) {
            let list = achievementsByType.get(type);
            if (!list) achievementsByType.set(type, (list = []));
            list.push(achievement);
        }
    }
    return { achievementsByType, trickKinds: enabledTrickKinds(features) };
}

export function createModel(
    save?: unknown,
    {
        features,
        now = Date.now,
        random,
    }: {
        features?: Record<string, unknown> | null | undefined;
        now?: (() => number) | undefined;
        random?: (() => number) | undefined;
    } = {}
): Model {
    const resolved = resolveFeatures(features);
    const model: Model = {
        save: sanitizeSave(save ?? createDefaultSave({ now, random }), { now, random }),
        features: resolved,
        now,
        run: null,
        dirty: false,
        index: buildIndex(resolved),
    };
    reconcile(model);
    return model;
}

export function setFeatures(model: Model, features?: Record<string, unknown> | null) {
    if (model.run) return false;
    model.features = resolveFeatures(features);
    model.index = buildIndex(model.features);
    reconcile(model);
    return true;
}

function missionStillAvailable(model: Model, entry: ActiveMission) {
    const mission = missionById(entry.id);
    if (!mission) return false;
    if (entry.done) return true;
    if (!featuresAllow(mission.requires, model.features)) return false;
    return (
        !mission.biome ||
        model.save.unlocks.biomes.includes(mission.biome) ||
        biomeMet(model, biomeById(mission.biome) as Biome)
    );
}

// Retro achievements (A09 from legacy bests), unlocks, gated missions, draws.
export function reconcile(model: Model): Effect[] {
    const effects: Effect[] = [];
    const missions = model.save.missions;
    if (!model.run) {
        const before = missions.active.length;
        missions.active = missions.active.filter((entry) => missionStillAvailable(model, entry));
        if (missions.active.length !== before) model.dirty = true;
    }
    effects.push(...settle(model));
    if (!model.run) for (const id of drawMissions(model)) effects.push({ kind: 'mission', id });
    return effects;
}

export function setOption(model: Model, key: string, value: unknown) {
    if (model.run && key === 'openAll') return false;
    if (key === 'openAll') {
        if (value !== true) return false; // unlocks are never removed
        model.save.unlocks.openAll = true;
        model.dirty = true;
        reconcile(model);
        return true;
    }
    if (!OPTION_KEYS.has(key) || typeof value !== 'boolean') return false;
    model.save.options[key as 'showScoreInVoyage' | 'quietNotices'] = value;
    model.dirty = true;
    return true;
}

export function metaSnapshot(model: Model) {
    const save = model.save;
    const progress = levelProgress(save.profile.xp);
    return {
        profile: {
            name: save.profile.name,
            xp: save.profile.xp,
            level: progress.level,
            into: progress.into,
            needed: progress.needed,
            stars: progress.stars,
            capped: progress.capped,
            title: titleFor(progress.level, progress.stars),
        },
        missions: missionCards(model),
        biomes: biomeList(model),
        equipped: { ...save.cosmetics.equipped },
        unseen: save.cosmetics.unseen.length,
        story: storySnapshot(model),
        achievements: {
            unlocked: Object.keys(save.achievements).length,
            total: ACHIEVEMENTS.filter((a) => featuresAllow(a.requires, model.features)).length,
        },
        options: { ...save.options, openAll: save.unlocks.openAll },
        // Flow V4: medal thresholds, lifetime stats, star rewards (past level 20).
        medals: MEDALS.map((medal) => ({ tier: medal.tier, id: medal.id, name: medal.name, score: medal.score })),
        lifetime: { ...save.lifetime },
        starRewards: starRewards().map((entry) => ({ ...entry, reached: save.profile.stars >= entry.stars })),
        inRun: model.run !== null,
    };
}
