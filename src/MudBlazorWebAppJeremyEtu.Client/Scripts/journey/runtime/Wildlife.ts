// Living world (R3): fauna and rare events on screen. Schedule: ../Wildlife.js
// (pure, deterministic from runSeed / act / biome / weather). This module only
// renders and animates it.
//
// Budget (living-world.md § 6.1): three session-lifetime InstancedMeshes created
// once per level (birds: 2-tri chevrons; motes: soft additive quads for
// fireflies, glass moths, lanterns, fogbow, moon veil, constellation, sand
// spray; figures: 8-tri octahedron parts for the fennec, skinks, sand whales,
// caravan walkers and rain flowers). 0 textures, 3 programs, 0-3 draws (a pool
// with nothing to show is invisible), <= 736 triangles at peak. Per frame: CPU
// writes of the active instance matrices/colours into the existing typed arrays
// (no allocation), <= 176 instances. Opaque silhouettes use fog: false and are
// hazed toward the environment's fog colour on the CPU, which also fades them.
//
// Readability: nothing enters the playfield band (z -3.6 .. +1): near fauna
// lives at z <= -4.9 (behind the cairns and markers), far fauna and events at
// z -30 .. -85 (the sky plane sits at about -98). No warm pickup colours; no
// flashes (the slowest blink period is > 2.5 s).
//
// Contract (contracts-r3.md): createWildlife(state) after the level scene,
// updateWildlife(state, delta) once per rendered frame after updateEnvironment,
// disposeWildlife(state) before clearScene. state.wildlife.meshes feeds the
// pipeline warm-up (each pool idles with count 1 on a zero-scale instance, so
// the forced-visible warm-up frame builds the real pipeline). state.weather is
// read only. Rare events call playSfx(state, 'rareEvent', { kind }).
// The implementation is split into ./wildlife/ (create, update, fauna, fennec,
// ground, motes, rare, rareSky, conditions, pool, ink, view); this file is the entry point.
export type { Ink, WildlifeFrame, WildlifePool, WildlifeSystem } from './wildlife/types.ts';
export { createWildlife, disposeWildlife } from './wildlife/create.ts';
export { updateWildlife } from './wildlife/update.ts';
