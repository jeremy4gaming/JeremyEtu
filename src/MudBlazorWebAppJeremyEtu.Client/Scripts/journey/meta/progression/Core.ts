import {
    CHAPTERS,
    LEVEL_CAP,
    MEMORY_TOTAL,
    XP_MAX,
    levelForXp,
    starsForXp,
    xpForLevel,
    xpToReachLevel,
} from '../Catalog.ts';
import type { Save } from '../Save.ts';
import type { Effect, Model } from './Types.ts';
import { required } from '../../../shared/required.ts';

export const MODES = Object.freeze(['libre', 'voyage', 'zen']);
export const EMPTY: readonly Effect[] = Object.freeze([]);

export function stamp(model: Model) {
    const value = typeof model.now === 'function' ? Number(model.now()) : Date.now();
    return Number.isFinite(value) ? value : 0;
}

export function addXp(model: Model, amount: number, bucket?: string) {
    const value = Math.max(0, Math.floor(amount) || 0);
    if (!value) return 0;
    const profile = model.save.profile;
    profile.xp = Math.min(XP_MAX, profile.xp + value);
    profile.level = levelForXp(profile.xp);
    profile.stars = starsForXp(profile.xp);
    if (model.run && bucket) model.run.xp[bucket] = required(model.run.xp[bucket], 'run.xp[bucket]') + value;
    model.dirty = true;
    return value;
}

export function levelProgress(xp: number) {
    const level = levelForXp(xp);
    const needed = xpForLevel(level);
    return {
        level,
        into: level >= LEVEL_CAP ? 0 : xp - xpToReachLevel(level),
        needed,
        stars: starsForXp(xp),
        capped: level >= LEVEL_CAP,
    };
}

export function countMemories(save: Save) {
    let count = 0;
    for (const chapter of CHAPTERS)
        for (const found of save.story.chapters[chapter.id]?.memories ?? []) if (found) count++;
    return count;
}

// Levels holding at least medal `tier` (Libre records).
export function medalCount(save: Save, tier: number) {
    let count = 0;
    for (const id of Object.keys(save.records ?? {})) if ((save.records[id]?.medal ?? 0) >= tier) count++;
    return count;
}

// Epilogue tableau: ending seen and all fifteen memories.
export function epilogueAvailable(model: Model) {
    return model.save.story.endingSeen && countMemories(model.save) >= MEMORY_TOTAL;
}
