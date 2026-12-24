import type { TrackRoute } from '../run-mode.ts';
import type { ChasmGap } from '../terrain.ts';
export type BiomeKind = 'desert' | 'canyon' | 'oasis' | 'ruins';
export type DeckGap = { x0: number; x1: number };
export type Fork = {
    act: number;
    start: number;
    end: number;
    ramp: number;
    arch: number;
    skew: number;
    gaps: readonly DeckGap[];
};
export type Chasm = { id: number; x0: number; x1: number; lipY0: number; lipY1: number; depth: number };
export type Obstacle = {
    id: number;
    kind: 'rock' | 'pillar';
    x: number;
    x0: number;
    x1: number;
    height: number;
    top: number;
    width: number;
    ground: number;
};
export type Relic = { id: number; kind: string; x: number; y: number; route: TrackRoute | null; points: number };
export type TerrainPhrase = {
    type: string;
    x0: number;
    x1: number;
    lip?: number;
    edge?: number;
    land?: number;
    crest?: number;
    [key: string]: unknown;
};
export interface Layout {
    act: number;
    start: number;
    procedural: boolean;
    difficulty: number;
    tier: number;
    fork: Fork | null;
    gaps: readonly ChasmGap[];
    rocks: readonly Obstacle[];
    relics: readonly Relic[] | null;
    phrases: readonly TerrainPhrase[];
}
// A Level, a seeded level (`plan`) or a Sequence (`segmentAt`).
export interface LayoutSource {
    id?: string;
    segmentAt?: unknown;
    segmentOfAct?: (act: number) => { level: LayoutSource; startAct: number; start: number };
    plan?: { actPlan: (act: number) => Layout };
}
export interface TravelProfile {
    floor: number;
    cap: number;
    slopeGravity: number;
    friction: number;
    airDrag: number;
    pumpDown: number;
    pumpUp: number;
    capEase: number;
    landGain: number;
    landGainMax: number;
    landLoss: number;
    landLossMax: number;
}
