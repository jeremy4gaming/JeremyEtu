// Types of the feedback layer (runtime/feedback.ts and runtime/feedback/).
import type { Mesh, InstancedMesh, Color, Object3D } from 'three/webgpu';
import type { createBurstPool, createFlowRibbon } from '../../particles.ts';
import type { vfxTier, FlowVisual } from '../../vfx-rules.ts';
import type { buildStory } from '../../story.ts';
import type { createStormFx } from '../storm-fx.ts';
import type { TrackRoute } from '../../run-mode.ts';

export type SpeedStreaks = { mesh: InstancedMesh; relative: Float32Array };
// the last launch (state.lastLaunch)
export type LaunchInfo = { x: number; t: number; speed: number; perfect?: boolean; route?: TrackRoute };
// state.vfx
export type FeedbackVfx = {
    pool: ReturnType<typeof createBurstPool>;
    ribbon: ReturnType<typeof createFlowRibbon>;
    storm: ReturnType<typeof createStormFx>;
    streaks: SpeedStreaks | null;
    tier: ReturnType<typeof vfxTier>;
    motion: boolean;
    keeperMeshes: Mesh[];
    flow: number;
    flowLevel: number;
    visual: FlowVisual;
    trailWarm: number;
    warm: Color;
    lastLaunchT: number;
    landingPending: boolean;
    chasmClock: number;
    seed: number;
    color: { r: number; g: number; b: number };
    stopListening: () => void;
};
// state.memoryRelics
export type MemoryRelicPool = {
    bells: InstancedMesh;
    halos: InstancedMesh;
    story: ReturnType<typeof buildStory> | null;
    first: number;
    pop: Float64Array;
    seen: Uint8Array;
    dummy: Object3D;
};
