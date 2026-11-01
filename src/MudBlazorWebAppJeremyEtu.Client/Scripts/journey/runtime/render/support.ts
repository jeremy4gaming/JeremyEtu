// Accessors, guards and types shared by the render loop (Render.ts) and the
// pipeline warm-up (render/warmup.ts).
import type { JourneyLevel, JourneyState } from '../State.ts';

export type StagedQuality = JourneyState['performance'] & { stageWidth?: number };

export const warmupOf = (state: JourneyState) => state.pipelineWarmup;
export const qualityOf = (state: JourneyState): StagedQuality => state.performance;
export const wildlifeOf = (state: JourneyState) => state.wildlife;
export const weatherParticlesOf = (state: JourneyState) => state.weatherParticles;
export const stormWallOf = (state: JourneyState) => state.stormWall;
export const featureMeshesOf = (state: JourneyState) => state.featureMeshes;
export const chunkInstancesOf = (state: JourneyState) => state.chunkInstances;
export const sparkPoolOf = (state: JourneyState) => state.sparkPool;

// A runtime-state slot that must be set by the time the render loop runs.
export function required<T>(value: T | null | undefined, what: string): T {
    if (value === null || value === undefined) throw new TypeError(`Journey ${what} is not ready`);
    return value;
}

// Flow V2: start() swaps state.level for the run's seeded copy of the same
// authored level (Terrain.seededLevel: same scene, materials and assets), so
// the warm-up keys on the authored level and is not redone at every Start.
export function sameScene(a: JourneyLevel | null | undefined, b: JourneyLevel | null | undefined): boolean {
    return (a?.base ?? a) === (b?.base ?? b);
}
