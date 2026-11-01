// Types de la couche feedback (runtime/Feedback.ts et runtime/feedback/*). Types seulement.
import type { Mesh, RingGeometry, MeshBasicMaterial, InstancedMesh, Color, Object3D } from 'three/webgpu';
import type { createBurstPool, createFlowRibbon } from '../../Particles.ts';
import type { vfxTier, FlowVisual } from '../../VfxRules.ts';
import type { buildStory } from '../../Story.ts';
import type { createStormFx } from '../StormFx.ts';
import type { TrackRoute } from '../State.ts';

export type RingMesh = Mesh<RingGeometry, MeshBasicMaterial>;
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
    trailBase: Color | null;
    warm: Color;
    lastLaunchT: number;
    landingPending: boolean;
    chasmClock: number;
    seed: number;
    lastX: number;
    color: { r: number; g: number; b: number };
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
