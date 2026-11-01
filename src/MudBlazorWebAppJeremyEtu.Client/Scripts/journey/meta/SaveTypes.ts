// Types de la sauvegarde Horizons 2.0 (v2), partagés par Save.ts et ses modules frères.

export type UnknownRecord = Record<string, unknown>;
export type Clock = () => number;
export interface SavedTrick {
    name: string;
    points: number;
    turns: number;
}
export interface SaveRecord {
    score: number;
    distance: number;
    seconds: number;
    combo: number;
    comboPoints: number;
    trick: SavedTrick | null;
    medal: number;
    seed: number;
    ghost: boolean;
    ghostDistance: number;
    runs: number;
    at: number;
}
export interface ChapterProgress {
    done: boolean;
    memories: boolean[];
    runs: number;
    bestSeconds: number;
}
export interface ActiveMission {
    id: string;
    best: number;
    idleRuns: number;
    done: boolean;
    echo: boolean;
}
export interface CumulProgress {
    progress: number;
    set: Array<string | number>;
}
export interface Save {
    v: number;
    seed: number;
    createdAt: string;
    updatedAt: string;
    profile: { name: string; xp: number; level: number; stars: number };
    unlocks: { biomes: string[]; openAll: boolean };
    story: { chapters: Record<string, ChapterProgress>; endingSeen: boolean; epilogueSeen: boolean; claimed: string[] };
    libre: { best: Record<string, number>; bestCombo: Record<string, number>; masteryAll: Record<string, boolean> };
    records: Record<string, SaveRecord>;
    lifetime: Record<string, number>;
    missions: {
        active: ActiveMission[];
        done: string[];
        draws: number;
        backOfQueue: string[];
        cumul: Record<string, CumulProgress>;
    };
    achievements: Record<string, number>;
    cosmetics: { owned: string[]; equipped: Record<string, string>; unseen: string[] };
    stats: {
        runs: number;
        distance: number;
        playSeconds: number;
        zenSeconds: number;
        flips: number;
        wipeouts: number;
        bestComboMultiplier: number;
        memories: number;
        trickKinds: string[];
    };
    options: { showScoreInVoyage: boolean; quietNotices: boolean };
}
export interface SaveOptions {
    now?: Clock | null | undefined;
    random?: Clock | null | undefined;
    seed?: number | undefined;
}
export interface SaveStorage {
    getItem: (key: string) => string | null;
    setItem: (key: string, value: string) => void;
}
export type Storage_ = SaveStorage & { removeItem?: (key: string) => void };
export type Migration = (raw: UnknownRecord) => UnknownRecord;
export type MigrationTable = Readonly<Record<number, Migration>>;
export interface LoadResult {
    save: Save | null;
    status: string;
    readOnly: boolean;
    backupKey: string | null;
    legacy: Record<string, number>;
    error: string | null;
    version?: number;
}
