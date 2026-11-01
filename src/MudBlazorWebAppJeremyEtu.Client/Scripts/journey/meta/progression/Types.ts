// Types partagés du réducteur de progression (façade : ../Progression.ts).
import type {
    achievementById,
    biomeById,
    chapterById,
    cosmeticById,
    missionById,
    resolveFeatures,
} from '../Catalog.ts';
import type { Save, SaveRecord } from '../Save.ts';
import type { nextMedal } from './Records.ts';
import type { missionCards } from './Missions.ts';

export type Mission = NonNullable<ReturnType<typeof missionById>>;
export type Biome = NonNullable<ReturnType<typeof biomeById>>;
export type Cosmetic = NonNullable<ReturnType<typeof cosmeticById>>;
export type Chapter = NonNullable<ReturnType<typeof chapterById>>;
export type Achievement = NonNullable<ReturnType<typeof achievementById>>;
export type Condition = string | number | boolean | null | unknown[] | { min?: number; max?: number };
export type Where = Record<string, Condition | undefined>;
export interface GoalStep {
    type: string;
    where?: Where;
}
export interface Goal {
    on?: string | string[];
    eval?: string;
    where?: Where;
    sum?: string;
    field?: string;
    target: number;
    faults?: GoalStep[];
    steps?: GoalStep[];
    within?: number;
}
export interface GoalState {
    progress: number;
    set: unknown[] | null;
    streak: number;
    cursor: number;
    t0: number;
    faultX: number;
}
export interface GoalContext {
    levelId?: string | null;
    startT?: number;
    startX?: number;
}
export interface Payload {
    t?: number;
    x?: number;
    kind?: string;
    direction?: string;
    turns?: number;
    seconds?: number;
    close?: boolean;
    multiplier?: number;
    points?: number;
    flag?: number;
    challengeId?: string;
    chapterId?: string;
    index?: number;
    memories?: boolean[];
    [key: string]: unknown;
}
export interface Effect {
    kind: string;
    [key: string]: unknown;
}
export interface CosmeticSource {
    type: string;
    id?: string;
    level?: number;
    stars?: number;
    tier?: number;
    count?: number;
}
export interface AchievementMeta {
    kind: string;
    meters?: number;
    id?: string;
    seconds?: number;
    level?: number;
    tier?: number;
    count?: number;
    key?: string;
    value?: number;
}
export type LevelRecord = SaveRecord;
export type RecordTrick = NonNullable<LevelRecord['trick']>;
export interface ChapterEntry {
    chapterId: string;
    seconds: number;
    bestSeconds: number;
    newBest: boolean;
    memoriesFound: number;
    memoriesTotal: number;
    xp: number;
    first: boolean;
}
export interface RunMission {
    slot: number;
    mission: Mission;
    st: GoalState;
    done: boolean;
    startProgress: number;
    shown: number;
}
export interface Run {
    mode: string;
    levelId: string | null;
    chapterId: string | null;
    inert: boolean;
    startX: number;
    startT: number;
    lastT: number;
    maxX: number;
    chapter: string | null;
    chapterT0: number;
    segment: { levelId: string | null; startX: number };
    levels: string[];
    visited: string[];
    chapters: ChapterEntry[];
    ending: boolean;
    epilogue: boolean;
    xpBefore: number;
    levelBefore: number;
    xp: Record<string, number>;
    bestMultiplier: number;
    bestBankPoints: number;
    mastery: number;
    flips: number;
    wipeouts: number;
    challengeIds: string[];
    missions: RunMission[];
    achievementState: Map<string, GoalState>;
    completed: string[];
    achievements: string[];
    memories: string[];
    unlocks: string[];
    biomes: string[];
}
export interface ProgressionIndex {
    achievementsByType: Map<string, Achievement[]>;
    trickKinds: string[];
}
export interface Model {
    save: Save;
    features: ReturnType<typeof resolveFeatures>;
    now: () => number;
    run: Run | null;
    dirty: boolean;
    index: ProgressionIndex;
}
export interface RecordLine {
    value: number;
    previous: number;
    delta: number;
    isNew: boolean;
    first: boolean;
}
export interface TrickLine {
    name: string | null;
    points: number;
    previousName: string | null;
    previous: number;
    delta: number;
    isNew: boolean;
    first: boolean;
}
export interface RecordLines {
    score: RecordLine;
    distance: RecordLine;
    seconds: RecordLine;
    combo: RecordLine;
    comboPoints: RecordLine;
    trick: TrickLine;
}
export interface MedalReport {
    tier: number;
    name: string | null;
    previous: number;
    previousName: string | null;
    best: number;
    isNew: boolean;
    next: ReturnType<typeof nextMedal>;
}
export interface ChallengeReport {
    id: string;
    label: string;
    type: string;
    tier: number;
    done: boolean;
    progress: number;
    target: number;
    xp: number;
}
export type MissionCard = ReturnType<typeof missionCards>[number];
export interface RunReport {
    mode: string;
    levelId: string | null;
    chapterId: string | null;
    reason: string;
    distance: number;
    seconds: number;
    score: number;
    coins: number;
    best: number;
    newBest: boolean;
    bestMultiplier: number;
    mastery: number;
    xp: Record<string, number>;
    xpBefore: number;
    xpAfter: number;
    levelBefore: number;
    levelAfter: number;
    levelUp: boolean;
    stars: number;
    missions: MissionCard[];
    completedMissions: string[];
    achievements: string[];
    memories: string[];
    unlocks: string[];
    biomes: string[];
    newMissions: string[];
    chapter: string | null;
    chapters: ChapterEntry[];
    nextChapter: string | null;
    arrival: boolean;
    ending: boolean;
    epilogue: boolean;
    records: RecordLines | null;
    medal: MedalReport | null;
    challenges: ChallengeReport[];
    seed: number;
    recordRun: boolean;
    anyRecord: boolean;
    ghost: boolean;
}
export interface ChallengeInfo {
    id?: string;
    done?: boolean;
    progress?: number;
}
export interface RunSummary {
    reason?: string;
    t?: number;
    x?: number;
    distance?: number;
    seconds?: number;
    score?: number;
    coins?: number;
    mastery?: number;
    seed?: number;
    perfects?: number;
    bestBank?: { multiplier?: number; points?: number };
    bestTrick?: { name?: unknown; points?: unknown; turns?: unknown } | null;
    challenges?: Array<ChallengeInfo | null | undefined> | null;
}
