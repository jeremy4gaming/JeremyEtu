// The living world on screen: fauna and rare events. ../wildlife.ts decides when they come, this only draws them.
//
// Three InstancedMeshes live as long as the level: birds, motes (fireflies, moths, lanterns, arcs, spray) and figures
// (fennec, skinks, sand whales, caravan, rain flowers). A frame writes the active instances in place, without texture nor
// allocation, and a pool with nothing to show is not drawn. Silhouettes ignore the fog: the CPU tints them toward its
// colour, which also fades them.
// Nothing enters the band where the game is played (z from -3.6 to 1), nothing looks like a pickup, and nothing flashes:
// the shortest blink takes more than 2.5 s.
// createWildlife comes after the level scene, updateWildlife after updateEnvironment on each frame, disposeWildlife before
// clearScene. The parts are in ./wildlife/.
export type { WildlifeSystem } from './wildlife/types.ts';
export { createWildlife, disposeWildlife } from './wildlife/create.ts';
export { updateWildlife } from './wildlife/update.ts';
