// The world on screen: environment, lights, rider, particles, and the chunks of 48 units that follow the rider. Owns all
// that clearScene() frees.
// Pebbles, piers, rails, thermals and obstacles are a few InstancedMeshes that live as long as the level: a chunk only
// brings its matrices, so that streaming never compiles a shader.
// In Voyage, a chunk across a boundary takes the level of each act; scenery and landmarks mix over the transition.
// updateEnvironment writes state.weather once per frame, for the sky, the lights and the particles.
// The parts are in ./world/.
export type { FeatureMeshes, ChunkInstances, ChunkPickup } from './world/types.ts';
export { createLevelScene } from './world/build.ts';
export { disposeObject, clearScene } from './world/dispose.ts';
export { createPipelineKeepers } from './world/keepers.ts';
export { updateChunks } from './world/chunks.ts';
export { animateWorld, updateEnvironment } from './world/frame.ts';
