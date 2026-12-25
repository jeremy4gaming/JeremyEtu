import type { TrackRoute } from '../run-mode.ts';
export type BiomeKind = 'desert' | 'canyon' | 'oasis' | 'ruins';
export type DeckGap = { x0: number; x1: number };
export type Fork = {
    start: number;
    end: number;
    ramp: number;
    arch: number;
    skew: number;
    gaps: readonly DeckGap[];
};
export type Chasm = { id: number; x0: number; x1: number; lipY0: number; lipY1: number };
export type Obstacle = {
    id: number;
    kind: 'rock' | 'pillar';
    x: number;
    x0: number;
    x1: number;
    height: number;
    top: number;
    width: number;
};
export type Relic = { id: number; x: number; y: number; route: TrackRoute | null; points: number };
export type TerrainPhrase = {
    type: string;
    x0: number;
    lip?: number;
    edge?: number;
    land?: number;
};
export interface Layout {
    act: number;
    procedural: boolean;
    tier: number;
    fork: Fork | null;
    gaps: readonly Chasm[];
    rocks: readonly Obstacle[];
    relics: readonly Relic[] | null;
    phrases: readonly TerrainPhrase[];
}
/** A level: seeded, it has a plan. */
export interface LayoutLevel {
    id?: string;
    plan?: { actPlan: (act: number) => Layout };
}
/** A Sequence (sequence.ts): each act belongs to the level of a segment. */
export interface LayoutSequence {
    segmentOfAct: (act: number) => { level: LayoutLevel; startAct: number; start: number };
}
export type LayoutSource = LayoutLevel | LayoutSequence;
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
