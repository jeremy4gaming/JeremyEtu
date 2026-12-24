import type { TrackRoute } from '../run-mode.ts';
import type { Level as JourneyLevel } from '../terrain.ts';

export interface SequenceSource {
    segmentAt: unknown;
    terrainHeight: (x: number) => number;
    levelOfAct: (act: number) => JourneyLevel;
    localAct: (act: number) => number;
}
export type FeatureSource = JourneyLevel | SequenceSource;
export type Rail = Readonly<{
    id: number;
    act: number;
    kind: 'rail';
    route: TrackRoute;
    surface: string;
    x0: number;
    x1: number;
    y0: number;
    y1: number;
    slope: number;
    length: number;
    joints: number;
    phase: number;
    plinth: number;
    telegraph: number;
}>;
export type Thermal = Readonly<{
    id: number;
    act: number;
    kind: 'thermal';
    x0: number;
    x1: number;
    center: number;
    width: number;
    base: number;
    top: number;
    telegraph: number;
    gap?: boolean;
}>;
export type ActFeatures = Readonly<{ rails: readonly Rail[]; thermals: readonly Thermal[] }>;
export interface RailFit {
    x0: number;
    x1: number;
    y0: number;
    slope: number;
}
export interface FeatureGap {
    x0: number;
    x1: number;
    lipY0: number;
    lipY1: number;
}
export interface FeatureRock {
    x: number;
    x0: number;
    x1: number;
}
export interface FeatureFork {
    start: number;
    end: number;
    ramp: number;
}
export interface FeatureLayout {
    rocks: readonly FeatureRock[];
    gaps: readonly FeatureGap[];
    fork: FeatureFork | null;
}
