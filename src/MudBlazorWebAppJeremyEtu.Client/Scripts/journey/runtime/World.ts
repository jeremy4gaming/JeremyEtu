// World scene: environment, lights, rider mesh, particles/trail, streamed 48-unit
// chunks (terrain tiles, skyways, scenery, landmarks, pebbles, pickups) and their
// disposal. Owns everything clearScene() tears down.
// Pebbles and aqueduct piers of all live chunks share one level-lifetime
// InstancedMesh each (state.chunkInstances, H2-006): chunks only carry their
// matrices, so streaming never compiles a new shader.
// R2 features (state.featureMeshes, Features.js placement): every visible rail
// (stone body, joint-cut warm top edge, posts and lead-in plinth) is one
// InstancedMesh on the shared rock material; thermal columns (soft haze and
// rising motes) are one additive InstancedMesh. Both live for the level.
// Voyage (R2b, state.sequence): chunks straddling a boundary take each act's own
// level (skyway arch and fascia, rewards, rails), scenery and landmarks mix
// across the 96 u transition, and updateEnvironment drives the environment's
// transition, adoption and time override. With state.sequence = null every
// path below is the historical single-level one.
// R3 living world: updateEnvironment writes state.weather once per frame
// (Weather.js schedule of (state.runSeed, course, act)), hands it to the
// environment (fog/sky/lights/beacons) and the weather particles (rain / sand
// streaks, mist / dust banks: state.weatherParticles). The three distant ridges
// are the environment's camera-scrolled parallax layers (1 draw each), so
// chunks no longer carry their per-chunk ridge meshes.
// Horizons 3.0 Flow V2 (seeded terrain, WorldSequence.actLayout): forks move per
// act (skyway decks split at their gaps, reward lines follow the fork), relics
// of generated acts follow the terrain (layout.relics), and obstacles plus the
// chasm lip stones are one level-lifetime InstancedMesh on the shared rock
// material (state.featureMeshes.hazards: one draw call, rewritten with rails).
// V4 (VfxAgent): each chasm lip also gets a thin pale-warm edge slab on its
// crest (same InstancedMesh, capacity 48), so both edges of the void read at a
// glance in every biome; storm visuals live in Feedback/StormFx (state.vfx).
// The implementation is split into ./world/ (build, chunks, features, hazards,
// chunk instances, keepers, weather, frame, dispose); this file is the entry point.
export type {
    MeshLike,
    KeeperSource,
    MatrixArray,
    RailColors,
    FeatureMeshes,
    ChunkInstances,
    PipelineWarmup,
    ChunkPickup,
    AddPickup,
} from './world/types.ts';
export { createLevelScene, setArtSetting } from './world/build.ts';
export { disposeObject, clearScene } from './world/dispose.ts';
export { createPipelineKeepers } from './world/keepers.ts';
export { updateChunks } from './world/chunks.ts';
export { animateWorld, updateEnvironment } from './world/frame.ts';
