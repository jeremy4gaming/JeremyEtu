# WorldGenerationAgent — log

The full standard task reports live in `agents/world.md` (the newest entry is at the top). This file is the short log that later waves ask for.

## 2026-09-26 — Horizons 3.0 wave V2 « Flow »: seeded procedural terrain + hazards

**Terrain**
- `Terrain.seededLevel(level, seed, mode)` gives a seeded copy of an authored level.
  - Act 0 is the authored intro, with its lap seam made C1.
  - Acts ≥ 1 are cubic Hermite knot chains built from (seed, act, biome, mode). They are C1 by construction, order-independent, cached, and cost about 30 ns per height query.
- Phrase library: roll / rhythm, kicker, descent, step, table, recover, chasm (Libre only), launch.
- Every act runs downhill to a seeded low point, then climbs once through a short, steep launch that crests on the act seam. Heights stay bounded (about −16 to 10 u).
- Biome character comes from `TERRAIN_STYLES`: amplitude, max slope, wavelength and phrase weights.

**Where the terrain comes from, per mode**
- Libre: a fresh seed every run, set in `start()` in `Journey.razor.js`.
- Zen: a fresh seed and a gentle variant (no hazards).
- Voyage: fixed seeds per chapter (`seedFromString(chapter.id)` in `segmentsFromChapters`).

**Layout per act**
- `WorldSequence.actLayout(source, act)` returns: fork, gaps, rocks, relics, phrases, difficulty and tier.
- Query helpers: `forkOfAct`, `forkAt`, `gapAt`, `hazardAt`, `phraseAt`, `difficultyAt`, `difficultyTier`, `skywayProfileHeight`.
- Plain levels keep the historical fork (bit-identical). Sequences shift their segment layouts.

**Forks**
- Position and length vary per act. Voyage forks end at or before act-local 174.
- Libre skips a fork in about one act in five, never two in a row.
- Libre decks get gaps from difficulty 0.2 (a gap drops the rider to the lower line). The lower line stays gentle.

**Hazards (Libre)**
- Chasms are guaranteed clearable. A rider holding from the floor under a headwind and releasing 0.5 u before the lip clears by at least 0.35 u; the width is at most 75 % of that reach.
- Falling in is a wipeout, a respawn 2 u past the far lip, and speed × 0.45.
- Rocks and pillars cause a wipeout at speed × 0.6. Clearing one emits `obstacle:clear`.

**Hazards (Voyage and Zen)**
- Voyage: at most one small rock per act. Hitting it is a stumble at speed × 0.8; the combo chain is kept.
- Zen: no hazards.

**Difficulty**
- Libre is calm for the first 400 m, then ramps linearly to expert over 4.8 km and plateaus there.
- The level's `difficulty` sets the starting offset: (d − 1)·0.07, capped at 0.3.

**Content that follows the terrain**
- Relics sit on crests (take them riding), on kicker and table arcs, and mid-gap.
- Rails avoid hazards. Thermals go over chasms first.
- Piers, markers and cairns follow the forks and steps.
- Obstacles and lip stones are one `InstancedMesh`.

**Obstacles flag**
- `obstacles` is ON (`Catalog.js:33`), so missions M18 and M26 are revealed.
- `act:end` is skipped for acts without a fork (route streaks survive).

**Verification and benchmarks**
- Gate: `journey-versions`; `npm run test:journey` 325/325, including the new `tests/journey-terrain.test.mjs` (15 tests, about 2.2 s); Release build 0 warnings, 0 errors. No browser session.
- Libre passive riders spend about the same time at the floor as on the legacy terrain.
- Zen and Voyage passive riders are at or under the legacy floor time (≤ 4.2 s per act).
- An always-holding rider averages 24–32 u/s.
- Chunk strip bending takes 0.22 ms (legacy: 0.55 ms).

**Bug fixed:** the jump look-ahead read a chasm's far wall as a cliff (vy ≈ 93 at 40 u/s). A void now reads as level ground.

**Open items:** HUD hazard chevron (portrait), hazard SFX, a fade and camera snap on falls, GLB art for rocks and pillars, a seeded "ideal rhythm" bot, and a browser playtest.
