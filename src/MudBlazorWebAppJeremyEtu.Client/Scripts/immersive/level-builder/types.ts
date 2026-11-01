export interface LevelObjectData {
    id: string;
    type: string;
    x: number;
    y: number;
    width: number;
    height: number;
    rotation?: number;
    color?: string;
    solid?: boolean;
    payload?: string;
    zIndex?: number;
}
export interface LevelData {
    metadata?: { id?: string; name?: string; difficulty?: number; length?: number };
    objects: LevelObjectData[];
}
export interface VisualProfile {
    kind: string;
    sky: string;
    horizon: string;
    accent: string;
    secondary: string;
    fog: number;
}
export interface LayoutEntry {
    object: LevelObjectData;
    hidden: boolean;
}
export interface LayoutContext {
    level: LevelData;
    levelId: string;
    visual: VisualProfile;
    accent: string;
    quality: string;
    collected: Set<string>;
    add: (object: LevelObjectData, hidden?: boolean) => number;
}
export interface Pit {
    x: number;
    width: number;
}
export interface ChallengeFrame {
    add: LayoutContext['add'];
    baseId: string;
    startX: number;
    width: number;
    difficulty: number;
    hazard: string;
    platformColor: string;
}
