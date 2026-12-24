// What the progression works on: the save, and the run under way.
import { XP_MAX, type Achievement, type Mission } from '../catalog.ts';
import type { GoalState, Leg } from '../goals.ts';
import type { ActiveMission, Save } from '../save/shape.ts';
import type { RunMode } from '../../run-mode.ts';

/** Something that the player has just earned. */
export type Effect =
    | { kind: 'mission'; name: string; xp: number; echo: boolean }
    | { kind: 'achievement' | 'cosmetic' | 'biome'; name: string }
    | { kind: 'memory' | 'chapter' | 'epilogue' };

export const noXp = () => ({
    distance: 0,
    challenges: 0,
    combo: 0,
    medals: 0,
    records: 0,
    missions: 0,
    chapter: 0,
    memories: 0,
    achievements: 0,
});
/** Where the experience of a run comes from. */
export type XpBySource = ReturnType<typeof noXp>;

export interface RunMission {
    mission: Mission;
    /** Its place in the save. */
    entry: ActiveMission;
    state: GoalState;
    startProgress: number;
}

export interface FinishedChapter {
    id: string;
    seconds: number;
    /** An earlier time was beaten. */
    newBest: boolean;
    memoriesFound: number;
    memoriesTotal: number;
}

export interface Run {
    mode: RunMode;
    /** The landscape under the rider: the Voyage crosses several of them. */
    leg: Leg;
    crossed: string[];
    missions: RunMission[];
    /** Those with a goal that are still to be earned. */
    achievements: { achievement: Extract<Achievement, { goal: unknown }>; state: GoalState }[];
    chapters: FinishedChapter[];
    /** Found in this run, even if they already were in an earlier one. */
    memories: number;
    effects: Effect[];
    xp: XpBySource;
    startLevel: number;
}

export interface Model {
    readonly save: Save;
    run: Run | null;
}

/** Gives experience, and returns it. */
export function earn({ save, run }: Model, source: keyof XpBySource, xp: number) {
    save.profile.xp = Math.min(XP_MAX, save.profile.xp + xp);
    if (run) run.xp[source] += xp;
    return xp;
}
