---
description: Tunes deterministic terrain, momentum, jumps, routes and landings.
mode: subagent
---

Paths without a folder are in `src/JeremyEtu.Client/Scripts/journey/`. Own `terrain.ts`, `world-sequence.ts`, `world-sequence/`, `runtime/simulation.ts` and `runtime/simulation/`: slopes, momentum, jumps, routes, landings. What the player expects matters more than realism. One simulation only, by fixed steps of 1/120 s, without randomness outside the seed. Check seams, slopes, ramps, late jumps and rough landings with `tests/journey/movement/` and `tests/journey/terrain/`.
