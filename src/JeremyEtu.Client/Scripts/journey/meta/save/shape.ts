// The shape of a save. What can be computed from it is not in it: the level, the stars, what is open in the Voyage.
import type { CosmeticSlot, TrickKind } from '../catalog.ts';
import { required } from '../../../shared/required.ts';

export const SAVE_VERSION = 3;

/** Counted from run to run, and shown in the logbook. */
export const LIFETIME_KEYS = [
    'libreRuns',
    'bestScore',
    'longestStorm',
    'stormSeconds',
    'tricks',
    'backFlips',
    'maxTurns',
    'flows',
    'flowSeconds',
    'chasms',
    'hazards',
    'closeCalls',
    'perfects',
    'challenges',
    'challengeSets',
] as const;
export type LifetimeKey = (typeof LIFETIME_KEYS)[number];

/** The best of Libre in one landscape. */
export interface LevelRecord {
    score: number;
    distance: number;
    seconds: number;
    /** Multiplier of the best chain put in the bank. */
    combo: number;
    trick: { name: string; points: number } | null;
    /** From 1 to 4, or 0 for none. */
    medal: number;
    /** The terrain of the run with the best score, and whether its ghost is stored too. */
    seed: number;
    ghost: boolean;
    /** The three challenges of one run were completed here. */
    mastered: boolean;
}

export interface ChapterProgress {
    done: boolean;
    memories: boolean[];
    /** 0 until the first time. */
    bestSeconds: number;
}

export interface ActiveMission {
    id: string;
    /** Runs in a row without any progress. */
    idleRuns: number;
    done: boolean;
    /** Completed once already: it comes back for half of its experience. */
    echo: boolean;
}

export interface Save {
    v: number;
    /** Of the missions that are drawn. */
    seed: number;
    profile: { xp: number };
    /** Landscapes open in Libre and in Zen. */
    unlocks: { biomes: string[] };
    /** Every chapter, even the ones still to come. */
    story: { chapters: Record<string, ChapterProgress> };
    /** Every landscape, empty until its first run. */
    records: Record<string, LevelRecord>;
    lifetime: Record<LifetimeKey, number>;
    missions: {
        active: ActiveMission[];
        done: string[];
        draws: number;
        /** The ones that the player changed: they come back last. */
        backOfQueue: string[];
        /** Where the missions that add up from run to run are. */
        cumul: Record<string, { progress: number; set: (string | number)[] }>;
    };
    achievements: string[];
    cosmetics: { owned: string[]; equipped: Record<CosmeticSlot, string>; unseen: string[] };
    stats: { runs: number; zenSeconds: number; trickKinds: TrickKind[] };
}

export const recordOf = (save: Save, levelId: string) => required(save.records[levelId], levelId);

export const chapterOf = (save: Save, id: string) => required(save.story.chapters[id], id);

/** Found so far, in all the chapters. */
export const countMemories = ({ story }: Save) =>
    Object.values(story.chapters)
        .flatMap(({ memories }) => memories)
        .filter(Boolean).length;
