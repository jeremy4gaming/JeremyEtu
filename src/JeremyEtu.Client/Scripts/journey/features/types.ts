import type { TrackRoute } from '../run-mode.ts';
import type { HeightSequence, Level } from '../terrain.ts';
import type { LayoutSequence } from '../world-sequence.ts';

/** A Sequence (sequence.ts): the level of each act, and the number of the act in it. */
interface FeatureSequence extends HeightSequence, LayoutSequence {
    levelOfAct: (act: number) => Level;
    localAct: (act: number) => number;
}
export type FeatureSource = Level | FeatureSequence;
export type Rail = Readonly<{
    id: number;
    act: number;
    route: TrackRoute;
    x0: number;
    x1: number;
    y0: number;
    slope: number;
    length: number;
    joints: number;
    phase: number;
    plinth: number;
}>;
export type Thermal = Readonly<{
    id: number;
    x0: number;
    x1: number;
    center: number;
    width: number;
    base: number;
    top: number;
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
}
