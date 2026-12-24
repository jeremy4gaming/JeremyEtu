// Types of the seeded terrain.
import type { RunMode } from '../run-mode.ts';
import type { TravelProfile, Fork, Layout, TerrainPhrase, Chasm, Obstacle } from '../world-sequence.ts';

export interface TerrainPoint {
    x: number;
    y: number;
}
// [x, y, slope] triples committed by a phrase.
export type Knots = number[][];
export type ChasmGap = Chasm & { width: number; reach: number; release: number; clearSpeed: number; start: number };
export type Rock = Obstacle;
export interface Crest {
    x: number;
    y: number;
    a: number;
}
export interface ActRecord {
    act: number;
    layout: Layout;
    knots: Float64Array | null;
    count: number;
}
export interface TerrainPlan {
    seed: number;
    mode: RunMode;
    kind: string;
    actPlan: (act: number) => Layout;
    height: (x: number) => number;
    difficulty: (act: number) => number;
    knots: (act: number) => Float64Array | null;
}
export interface Level {
    id: string;
    length: number;
    terrain: TerrainPoint[];
    difficulty?: number;
    base?: Level;
    seed?: number;
    mode?: RunMode;
    plan?: TerrainPlan;
    segmentAt?: unknown;
    terrainHeight?: (x: number) => number;
}
export interface TerrainStyle {
    amp: number;
    maxSlope: number;
    wave: readonly number[];
    drift: number;
    arch: number;
    w: Readonly<Record<string, number>>;
}
export type HeightFn = (x: number) => number;
export interface HeightSequence {
    segmentAt: unknown;
    terrainHeight: HeightFn;
}
export interface Launch {
    x: number;
    y: number;
    vx: number;
    vy: number;
}
export interface HolderRun {
    x: number;
    v: number;
    charge: number;
}
export interface RockSpot {
    kind: 'rock' | 'pillar';
    x: number;
}
export type RelicSpot =
    | { kind: 'crest' | 'ground'; x: number }
    | { kind: 'arc'; from: number; lip: number }
    | { kind: 'gap'; gap: ChasmGap; launch: Launch };

// Constant inputs of a plan: original level, seed, mode, and what is derived from them.
export interface PlanContext {
    base: Level;
    seed: number;
    mode: RunMode;
    kind: string;
    style: TerrainStyle;
    profile: TravelProfile;
    zen: boolean;
    libre: boolean;
    voyage: boolean;
    offset: number;
    phaseA: number;
    phaseB: number;
    introEnd: number;
    introSlope: number;
}

// State of an act while its phrases are committed.
export interface ActState {
    ctx: PlanContext;
    act: number;
    A: number;
    E: number;
    d: number;
    tier: number;
    random: () => number;
    amp: number;
    maxSlope: number;
    y0: number;
    yEnd: number;
    runEnd: number;
    line: (p: number) => number;
    knots: number[];
    x: number;
    y: number;
    phrases: TerrainPhrase[];
    gaps: ChasmGap[];
    lands: [number, number][];
    rockSpots: RockSpot[];
    relicSpots: RelicSpot[];
    fork: Fork | null;
    maxGaps: number;
    lastGapEnd: number;
}
