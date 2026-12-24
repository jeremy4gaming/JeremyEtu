import type { Tier } from '../catalog.ts';
import type { Goal, GoalState } from '../goals.ts';
import type { CHALLENGE_FAMILIES } from './pool.ts';

export type ChallengeType = keyof typeof CHALLENGE_FAMILIES;

/** What a run is worth right now, asked for at every step: an event would tell it too late. */
export interface Gauges {
    /** Seconds since the start. */
    time: number;
    speed: number;
    score: number;
    /** Perfect launches. */
    perfects: number;
    /** Metres since the last fall. */
    clean: number;
}

export interface ChallengeDef {
    id: string;
    type: ChallengeType;
    tier: Tier;
    label: string;
    goal: Goal | { readonly eval: 'gauge'; readonly gauge: keyof Gauges; readonly target: number };
}

export interface Challenge {
    readonly def: ChallengeDef;
    readonly state: GoalState;
    /** Shown: a whole number, which stops at the target and never goes back. */
    progress: number;
    done: boolean;
}
