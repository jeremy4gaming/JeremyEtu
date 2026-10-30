# WorldGenerationAgent

## Horizons 3.0 — wave V2 « Flow »: seeded procedural terrain, per-act forks, hazards, difficulty ramp — 2026-09-26

### Task
Players are bored. Every level was one authored ~200 u profile looping forever (`Terrain.js`) with a tiny per-act relief, the fork was always act-local 62–174 with the same arch, relics sat in fixed slots, there were no hazards, nothing new appeared after act 6, and the level `difficulty` field was barely used.

The work covers:
- **Seeded terrain.** Libre gets a fresh seed per run. Voyage uses a fixed seed per chapter, so the story stays stable. Zen gets a gentle variant.
- **A phrase library for the V1 pump**, where holding in the dips and releasing at crests is the skill.
- **Per-act forks**, sometimes none. The upper route is riskier (deck gaps); the lower route is safer.
- **Hazards.** Libre gets the full set (chasms, rocks, pillars). Voyage gets gentle ones. Zen gets none.
- **A difficulty ramp by distance.**
- **Relics, rails and thermals** that follow the generated terrain.
- **Pure hooks for later waves:** `hazardAt`, `phraseAt`, and a difficulty tier.

This extends the existing deterministic act and seed system; it is not a new terrain system. The biome still comes only from `biomeKind()`'s exact-id table. Horizons 3.0 is described in vision.md, and the pump design is in mechanics.md §3.4–3.6.

### Design (one height function, one layout per act)
- **Seeded level.** `Terrain.seededLevel(level, seed, mode)` (`Terrain.js:111`) returns a frozen copy of the authored level carrying `base`, `seed`, `mode` and `plan`.
  - `terrainHeight` duck-types `level.plan` (`Terrain.js:23`), just as it already does for a Sequence.
  - Plain JSON levels keep the historical looping path **bit for bit**, so every pre-V2 test and the title preview are unchanged.
  - **Act 0** is the authored profile. Its lap-seam blend was made C1 in `introHeight` (`:121`); it had a slope step of about 0.19 at local 188 in the dunes.
  - **Acts ≥ 1** are chains of cubic Hermite knots `(x, y, slope)`.
  - Height evaluation is `evalKnots` (`:134`): a binary search over the act's knots.
  - Everything derives from `(seed, act, biome, mode)` only. Acts are built lazily, cached in 64 direct-mapped slots, and do not depend on build order.
- **Seams.** Each act starts and ends on a knot at a seeded baseline with slope 0. Act 1 starts on the intro's own height and slope at x = 240. Seams are therefore C0 and C1 by construction, and chunk meshes bend to the same function.
- **Layout.** `WorldSequence.actLayout(source, act)` (`WorldSequence.js:124`) returns one frozen layout per act, in world x:
  `{ act, start, procedural, difficulty, tier, fork, gaps, rocks, relics, phrases }`
  - Plain levels get `legacyLayout` (`:150`): the historical fork, and nothing else.
  - Sequences shift their segment level's layout by the segment start, with ids and act indices made global. This happens once per act and is cached.
  - Everything else goes through the layout: `forkOfAct` / `forkAt` (`:181`), `gapAt` (`:191`), `hazardAt` (`:200`), `phraseAt` (`:210`; named that way because `Sequence.segmentAt` already means biome segment), and `difficultyAt` / `difficultyTier` (`:218`).
  - WorldSequence never imports Terrain: the plan is duck-typed through `level.plan`, so the import graph has no cycle.

**Phrase library** (`Terrain.js:322–505`; biome styles are `TERRAIN_STYLES` at `:98`, giving amplitude, max slope, wavelength and weights):

| phrase | shape | pump / role |
| --- | --- | --- |
| `roll` / `rhythm` | 1–4 hills; up-face is 40 % of the wavelength (short and steep), long down-face | hold down the face, release at the crest; crest relic; rocks 2–3 u past crests |
| `kicker` | dip → steep up-face to a lip (slope ≤ .95·max) → crest → 24–46 u landing face | big air onto a down-face (landing boost); arc relic |
| `descent` | 40–72 u, a mid knot keeps the grade (about 0.25) | builds speed; grounded relic line |
| `step` | terrace → drop (≤ .9·max slope) → run-out | canyon and ruins signature; ruins cairns mark generated edges |
| `table` | up-face → 8–18 u top → down-face | jump the top and land on the face; arc relic |
| `recover` | flat zone, always ≥ 3 % downhill | steering filler; never pins a slow rider |
| `chasm` (Libre) | dip → kick to a lip → sheer 7 u pit → far-lip crest → run-out | must be jumped; a thermal column is placed over it |
| `launch` | final dip plus one short steep climb that crests on the act seam | the next act starts downhill from a crest |

- **Steering.** Each act runs downhill from its baseline to a seeded low point by act-local 206. The low point is 4.5–8 u down in Libre and 5.5–6.5 u in Zen and Voyage. The launch then climbs back up.
  - A cone around that line keeps every phrase end reachable.
  - Heights stay bounded, about −16 to 10 u including pits. This matters because the shadow frustum and the parallax ridges assume y ≈ 0.
- **Why this shape.** A passive rider needs net descent to beat friction, and time at the speed floor accrues on long climbs. So climbs are short and steep, flats always descend, and each act descends. The result is that passive floor time is at or below the legacy levels.

### Difficulty curve (`Terrain.js:227`)
- **Libre:**
  - d = offset·0.5 while the act midpoint is before 400 m (calm).
  - Then d = offset + (1 − offset)·(mid − 400)/4800, reaching 1 at about 5.2 km and staying there as a plateau.
  - offset = (level `difficulty` − 1)·0.07, capped at 0.3.
  - Tiers are `DIFFICULTY_TIERS` = calme / éveil / élan / vertige / expert: tier 0 before 400 m, then 1 + ⌊4d⌋, with expert from about 4 km.
- **d drives:**
  - amplitude ×(0.8 + 0.45d) and max slope ×(0.85 + 0.25d), capped at 1.05;
  - kicker, table and step weights;
  - chasm chance 0.25 + 0.6d, with 1 chasm per act (2 from d = 0.45);
  - chasm width (3.5 + 9d)·(0.8–1.2), limited by the guarantee;
  - rocks: round(0.6 + 2.6d) per act;
  - deck gaps: 1 per fork from d = 0.2, 2 from d = 0.6;
  - fork squeeze: forks get earlier and shorter.
- **Voyage:** d = 0.12 + 0.06 per chapter-local act, capped at 0.4 (tiers 1–2).
- **Zen:** d = 0.1, tier 0.
- **Measured over 12 seeds** (per act, from 0.5 km → 2.4 km → 4.8 km+):

| per act | 0.5 km | 2.4 km | 4.8 km+ |
| --- | --- | --- | --- |
| chasms | about 0.2 | 0.45 | 0.7–0.8 |
| deck gaps | 0.26 | — | 0.7 |
| rocks | 0.7 | — | 1.4 |

  Average chasm width grows from about 6 u to 10–11 u.

### Forks (per act)
- **Placement** (`Terrain.js:285`):
  - start at act-local 56–92, length 84–136, end ≤ 184; in Voyage, end ≤ 174 (story crest memories come after the fork);
  - arch ×0.85–1.15 of the biome's value, with skew 0.78–1 (the crest comes early, so the long second half runs downhill: the fast line);
  - Libre forks move earlier and get shorter as d grows.
- **No fork.** In Libre, about one act in five has no fork, never before act 2 and never two in a row (`hasFork`, `:244`). Voyage and Zen always have one.
- **Upper route risk:** deck gaps 3.2–7.2 u, in Libre from d = 0.2.
  - `skywayHeight` returns null inside a gap (`WorldSequence.js:250`).
  - `skywayProfileHeight` (`:257`) is the unbroken profile, used for deck meshes, props and landing sweeps.
  - `landingRoute` reads the previous end on the unbroken profile, so there is no one-step tunnel at a gap's far edge.
  - Rolling into a gap drops the rider along the deck slope to the lower line. This is not a wipeout; the rider just loses the high line.
  - Every deck gap is ≤ 7.3 u, which a floor-speed full charge clears.
- **Lower route is safer:** only gentle rhythm, descent or recover phrases, no chasm, and at most one rock from d = 0.5.
- **Camera API kept:** `forkLook(x)` with one argument is unchanged. `forkLook(x, course)` uses the act's fork, and returns 0 in an act without a fork. `followRider` and `snapCameraToSpawn` pass `course(state)` (`Camera.js:103`).

### Hazard rules
- **Chasm guarantee** (`Terrain.js:427`).
  - The line is `holderRun` / `holderLaunch` / `flyArc` (`:156–190`): a rider pumping from the travel floor (5 in Libre) from the chasm phrase start, under the worst headwind (0.22), who releases 0.5 u before the lip with the charge built by holding. It uses the real V1 functions with no perfect bonus.
  - That line must clear the far lip by ≥ 0.35 u at 1.2 u past it.
  - Width = min(target, 0.75 × that reach, 14), with a minimum of 3.
  - Speed dynamics are monotone in the entry speed, so any real holder arriving faster does better.
  - The approach has no rocks from 40 u before to 30 u after, never sits under a fork, and never touches act seams (act-local 24–216).
  - Pale lip stones mark both edges, and a notice « RAVIN · SAUTEZ AU BORD » fires at max(24 u, 1.6 s·speed).
- **Chasm runtime** (`runtime/Simulation.js`, "Flow V2" blocks):
  - Rolling onto the void leaves the lip along its slope, with the coyote window kept (`:1005`).
  - Over the void there is no landing. Touching the pit, or crossing the far lip more than 0.6 u under it (`farWallHit`, `:1216`), is a fall.
  - A fall (`fallIntoChasm`, `:1223`) is a wipeout with cause `'chasm'`, a respawn 2 u past the far lip, speed × 0.45 (never under the floor), and the chain lost. There is no game over.
  - **Bug found and fixed:** `launchSlope` (`:493`) now treats the void as level. Before, at 40 u/s the look-ahead read the far pit wall as a cliff and gave vy ≈ 93.
- **Obstacles** (`Terrain.js:531` placement, `Simulation.js:1246` contact).
  - Rocks are 0.7–1.0 u high and 1.2–2 u wide. Pillars are 1.05–1.2 u high and 2.6–3.8 u wide, from d = 0.3. Voyage gets at most one small rock (≤ 0.6 u) per act.
  - Placement rules:
    - |slope| ≤ 0.45;
    - never on a kicker, table or step landing zone, never within 40 u before or 30 u after a chasm, never on the fork approach;
    - ≥ 36 u apart, act-local 24–216 (Voyage ≤ 180);
    - a rock is clearable by a tap at the floor, a pillar by a half charge.
  - The hitbox is 80 % of the visual. The rider clears if feet > top − 0.1. Rising within 0.3 u of the front face also passes.
  - A hit (`hitObstacle`, `:1274`):
    - Libre: a wipeout with speed × 0.6 and cause `rock` / `pillar`.
    - Voyage: a 0.35 s stumble at speed × 0.8, keeping the chain, with no wipeout event.
    - Both emit `obstacle:hit` after `wipeout` (STEP_ORDER).
  - Passing over emits `obstacle:clear {kind, method: 'jump' | 'glide'}`.
  - The first three rocks of a run get a notice (« ROCHER / COLONNE · SAUTEZ »).
  - Constants are in `HAZARD` (`:1200`).
- **Feature flag.** `DEFAULT_FEATURES.obstacles` is now `true` (`meta/Catalog.js:33`), and `MetaBridge.LIVE_FEATURES` gained `obstacles`. Missions **M18** (clear 6 obstacles) and **M26** (glide over an obstacle) are therefore revealed. M26 is reachable because chasm and zone-B thermals are followed by rocks at 30 u or more.
- **Wipeout payload.** `startWipeout(state, ground, keep, cause)` adds `payload.cause` when there is one. `Combo.js` is untouched.

### Content that follows the terrain
- **Relics** (`Terrain.js:569`):
  - crests of rhythm sections and grounded lines along descents, at ground + 1.05 (taken while riding);
  - on the guaranteed arc over kickers and tables (150), and mid-gap over chasms (200). These need a jump; riding misses them.
  - ≤ 8 per act, ≥ 5 u from rocks, route `'ground'` under a deck.
  - In `World.buildChunk`, authored lap relics stay in the intro act only (Libre and Voyage).
  - The fork's guide, high and low rows keep their ids and scale onto the act's fork (bit-identical on the historical fork). A high shard over a deck gap hangs at the profile + 1.9.
- **Rails and thermals** (`Features.js:200` `buildGeneratedAct`):
  - windows follow the fork: zone A before the approach, a lower rail under the deck, a parapet on the deck span, zone B after the fork;
  - rails are never over rocks (±3) or voids;
  - a thermal goes over each chasm first (`makeGapThermal`, `:279`: top = higher lip + 12), otherwise one in zone B;
  - demands stay ≥ 40 u apart. Plain levels keep the historical placement.
- **Scenery:**
  - fork markers follow each fork, and there are none without a fork;
  - ruins piers are fork-relative (86…146 on the historical fork, bit-identical) and skip deck gaps;
  - ruins cairns mark generated `step` edges;
  - `deckFloor` uses the unbroken deck.
- **World (render):**
  - deck meshes split at gaps (`addSkyways`, `World.js:166`);
  - obstacles and lip stones are **one** level-lifetime `InstancedMesh` (a dodecahedron on the shared rock material, 32 capacity, dark rocks and pale lips). It is rewritten only when the visible chunk range changes, together with the rails (`World.js:323/340`): +1 draw call when visible.

### Voyage and Sequence
- `segmentsFromChapters(chapters, start, { procedural = true })` gives each chapter `seed = seedFromString(chapter.id)` and mode `'voyage'`. `createSequence` seeds a segment's level whenever `entry.seed` is a number.
  - A chapter's land does not depend on the start chapter or on the run.
  - `{ procedural: false }`, or segments without a seed, keep the authored path.
- `Story.placeSkyway` places the deck memory 22 u before the act's fork end (act-local 152 on the historical fork) through an optional `world.fork(act)` adapter. `Simulation.resetStory` passes it.
- Sequence blends stay continuous: tests assert every seam and zone edge, a max slope ≤ 1.05, and that forks never enter a transition zone.

### Runtime wiring (localized, commented "Flow V2")
- **`Pages/Journey/Journey.razor.js`** (GameDirector's file, minimal edit):
  - `prepareScene` stores `state.baseLevel`.
  - `start()` now computes `runSeed` **before** `resetPlayer`, and in Libre and Zen sets `state.level = seededLevel(baseLevel, runSeed, mode)` and `state.terrainSeed`.
  - `resetPlayer` then rebuilds the chunks on the new terrain.
- **`Simulation.js`:**
  - fork-relative fork logic: `jump` skipSkywayRamp, `pastForkEntrance` (`:1337`), `routeEvents`, `emitTrick.inPassage`, and the onboarding scan;
  - hazards;
  - `state.difficulty` and `state.difficultyTier` (`updateDifficulty`, `:1329`, on reset and act change);
  - `act:end` is emitted only for acts that offered a fork (`:1096`). The stats carry into the next act, so route streaks (M23 and friends) survive a fork-less act.
- **`Track.pathHeight`** reads the skyway through `course(state)`.
- **`Hud.routeHint`** uses the act's fork.
- **`Render.js`:** the warm-up keys on the authored level (`sameScene`), so it is not redone at every Start, and it warms the hazard mesh.
- **`Diagnostics`** adds `terrainSeed`, `difficultyTier` and `hazards` (add-only).
- **`State.js`** adds `baseLevel`, `terrainSeed`, `difficulty` and `difficultyTier`.

### Files modified
Paths are relative to the Client:
- `wwwroot/js/journey/`:
  - `Terrain.js`
  - `WorldSequence.js`
  - `Features.js`
  - `Sequence.js`
  - `Story.js`
  - `Scenery.js`
- `wwwroot/js/journey/runtime/`:
  - `Simulation.js`
  - `World.js`
  - `Track.js`
  - `Camera.js`
  - `Hud.js`
  - `Render.js`
  - `State.js`
  - `Diagnostics.js`
  - `MetaBridge.js` (`LIVE_FEATURES`)
- `wwwroot/js/journey/meta/Catalog.js` (the flag and its comment)
- `Pages/Journey/Journey.razor.js`
- `package.json` (`test:journey` + `tests/journey-terrain.test.mjs`)
- Tests:
  - `tests/journey-terrain.test.mjs` (new)
  - `tests/journey-sequence.test.mjs`
  - `tests/journey-meta.test.mjs`
  - `tests/journey-world.test.mjs` (a new seeded scenery test)
- `?v=` hashes regenerated by `tools/journey-versions.mjs`. This also touched only the import lines of `Progression.js`, `Save.js` and others that import a changed module; there is no logic change there.

Not touched: `Combo.js`, `Music.js`, `meta/Progression.js` scoring, level JSON (client and server copies stay identical), and `Contracts/JourneyLevel.cs`.

### Tests performed
- `node tools/journey-versions.mjs`, then `npm run test:journey`: **325/325 pass** (309 before, plus 15 new terrain tests and 1 new world test). The run takes about 6.3 s.
- `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release`: **0 warnings, 0 errors**.
- No browser session.

The new `journey-terrain` file (about 2.2 s):
1. **Determinism:** order-independent builds, cache eviction and re-seeding. Act 0 equals the authored profile, with the historical fork and relics.
2. **C0 and C1** at every knot, act seam, intro seam and chunk seam over **20 km** × 5 levels × 3 modes × 3 seeds (> 50 k knots). Slope ≤ 1.15 outside voids, and no height jumps.
3. **Bounds and biome character:** the canyon is steeper than the oasis, and the ruins and canyon have more steps.
4. **Every chasm** over 20 km × 5 levels × 10 seeds (> 300 gaps) is cleared by an independent replay of the holder line. There is no pit contact, the approach is free, the edges are readable, and chasms are never under a fork.
5. **Runtime chasms** (real `step()`): the holder clears; a passive rider at the floor falls, gets the wipeout with cause `chasm`, respawns at far lip + 2 and takes the heavy speed loss.
6. **Obstacle placement:** no landing zones, chasms, fork approach or seams; slope; spacing; tap- or half-charge-clearable at the floor. Voyage is gentle, Zen has none, and the flag is on.
7. **Runtime obstacles:**
   - Libre wipeout (STEP_ORDER, cause, speed × 0.6);
   - `obstacle:clear` with method `jump`;
   - Voyage stumble with no wipeout.
8. **Difficulty:** monotonic; calm before 400 m; expert at 6 km; plateau; the level offset works; hazard density ×1.25 and chasms ×1.5 later; Voyage ≤ tier 2 and Zen tier 0.
9. **Forks:**
   - they vary (≥ 10 distinct starts and lengths);
   - acts without a fork are never consecutive and never before act 2;
   - deck ends, the entrance and gaps behave correctly (null inside, the profile spans them, landing on the far edge works);
   - Voyage forks always exist and end ≤ 174.
10. **Relics:** grounded ones are collectible while riding; arc and gap ones need a jump and are reachable on their line; none near rocks; route under the deck.
11. **Seeded features:** seams, rocks, voids, fork, clearance 0.7–3.3, thermals over chasms, demands 40 u apart.
12. **Voyage on fixed chapter seeds:** stable and independent of the start chapter; layouts shift correctly; all 15 memories are placed and reachable on their lines (deck hop, charged crest with the tap missing, cadence, wing line).
13. **No tunnelling:** > 3000 flights at 13–40 u/s over seeded acts; corrections within one step; launches sane.
14. **Runtime crest-rhythm bot, 4 km:** speed stays within [floor, cap], ≤ 2 falls, tier ≥ 3 reached, and `act:end` only for acts with a fork.
15. **`hazardAt` / `phraseAt` queries and a benchmark.**

### Benchmark (Node, this machine)
Speed and floor-time benchmark over 40 acts for the passive, always-hold and Zen riders (worst act at the floor):

| rider | seeded | legacy |
| --- | --- | --- |
| Libre passive | avg 7.6–8.6 u/s, worst act 5.4–6.9 s | 7.4–10.3 u/s, 6.5–8.9 s |
| always hold, no jumps | avg 24.5–32 u/s | 29–35 u/s (arches 9.4) |
| Zen passive, worst generated act | ≤ 3.1 s (the authored act 0 remains the worst at 3.8–4.0 s) | 3.7–4.2 s |

The Voyage full sequence (ch1–ch5): the passive rider is at the floor ≤ 4.17 s per act, and an always-pumping rider averages 22.5 u/s.

Real-`step()` naive rhythm bot over 180 s (seed 2026; the bot holds in dips, releases at crests, gap lips and before rocks):

| level | avg (u/s) | peak (u/s) | max air (s) | obstacle clears |
| --- | --- | --- | --- | --- |
| dunes | 21.9 | 36 | 3.4 | 14 |
| canyon | 25.9 | 40 | 5.4 | 11 |
| oasis | 28.4 | 38 | 3.4 | 24 |
| arches | 13.1 | 28 | 2.5 | 5 |

The arches result varies with the seed: 13–21 across 4 seeds.

The always-hold rider now hits rocks (2–8 per 180 s), which is the intent: hazards ask for a jump.

Hot path and build costs:

| operation | seeded | legacy |
| --- | --- | --- |
| `terrainHeight` | about 28–34 ns | about 73 ns (linear knot scan + relief) |
| `skywayHeight` | 35 ns | 25 ns |
| chunk strip bending (481 × 17 vertices) | 0.22 ms | 0.55 ms |
| act plan | 0.03 ms | — |
| act features | 0.03 ms | — |

There is no per-step allocation: layout lookups are cache hits, and an allocation happens only once per new act.

### Dependencies / coordination
- **GameDirector:**
  - owns the `Journey.razor.js` edits (seed before `resetPlayer`, seeded level in Libre and Zen, `state.baseLevel`) and the `package.json` line;
  - `startVoyage` needs no change: seeds come from `segmentsFromChapters`.
  - For the Render.js `sameScene` warm-up key and the extra warm-up transient, please confirm with PerformanceAgent.
- **EnvironmentAgent:**
  - the hazard mesh uses `environment.rockMaterial` with instance colours (square-root convention, as for rails): dark rocks and pale lip stones;
  - heights stay within about −16 to 10 u, pits included;
  - parallax ridges and the shadow camera (y ±16 around 0) still fit, but deep pits go under the fog and shadows. A later art pass could add a pit darkening or fog cue.
  - Oasis water and similar authored props are unchanged.
- **GameplayAgent (tricks, flow, storm; next wave):**
  - read `state.difficulty` and `state.difficultyTier`;
  - `hazardAt` / `gapAt` / `phraseAt` / `actLayout(course(state), act)`;
  - `HAZARD` constants; `state.chasmFalls`, `obstacleHits`, `obstacleClears`;
  - the `wipeout` payload's `cause`.
  - The storm can pace itself on tiers or hazards ahead. Keep the Flow V2 blocks together.
- **UiAgent / HUD:**
  - `routeHint` now follows the act's fork;
  - a portrait edge chevron for hazards ahead (`hazardAt` look-ahead) would help, because portrait shows only about 5 u ahead;
  - there are new notice strings (« RAVIN · SAUTEZ AU BORD », « ROCHER / COLONNE · SAUTEZ », « DANS LE RAVIN / OBSTACLE · ON SE RELÈVE », « TRÉBUCHÉ · ON REPART »).
- **ProgressionAgent:** M18 and M26 are revealed. `act:end` is skipped for acts without a fork (documented at `Simulation.js:1096`). Obstacle events follow the existing contract.
- **AudioAgent:** there are no hazard SFX yet. Hits reuse `wipeout` and `landDifficult`. Candidates are `obstacleClear`, `chasmFall` and a lip whistle.
- **CameraAgent:** `forkLook(x, course)`. After a chasm fall the camera pans about 12 u through its normal damping; a snap or fade would read better.

### Potential regressions
- **Libre runs now differ every time.** Per-level best distances are comparable in spirit but not in terrain. Remote riders (presence only) see their own seeds.
- **Hazards make a no-jump rider slower.** Rocks cause wipeouts. This is intended, but it is a big change from V1's "hold always works".
- **The ideal-rhythm bot test in `journey-features`** still runs on authored levels. On seeded terrain the naive bot's speed varies by biome and seed (arches is the slowest).
- **A chasm fall teleports the rider about 12 u.** The camera and trail catch up by damping; there is no fade yet.
- **Telegraph distance at 30–40 u/s is short in portrait.**
- **Deck gaps** can be missed by a rider on the deck at low speed; they then drop to the lower line (by design).
- **Obstacle and lip-stone meshes are simple instanced dodecahedra**, not GLB art.

### Remaining work
- Rescale the naive/ideal rhythm bot to seeded terrain. The GameplayAgent may want a seeded variant of the V1 "ideal rhythm" test.
- A HUD hazard chevron, hazard SFX, and a chasm fall fade and camera snap.
- ArtDirection: bespoke rock and ruin-pillar GLB nodes, and a pit shadow or darkening.
- **Browser playtest (not done):** chunk streaming over pits and deck gaps, the draw-call budget with the hazard mesh, 3 s airs over chasms, portrait readability.
- **Optional:** a daily or shared seed and ghosts (records wave) need `state.terrainSeed` persisted with the run.

---

## R2b — continuous biome sequences (Voyage) + finale `aube-retrouvee` — 2026-09-25

Task: pure `Sequence.js`, Track routing via `state.sequence`, act-local content by `levelAt` in World/Scenery/Landmarks/Features/WorldSequence, per-frame environment driving, `Levels.loadLevelsById`, finale level. Libre/Zen (`state.sequence = null`) bit-identical.

Changes:
- `Sequence.js` (new): `createSequence(segments, levelsById)` (Map or object) and `segmentsFromChapters(CHAPTERS, start)`. Segment i = the level's own Libre content shifted by `start` (segment-local laps/acts), so a chapter is identical whatever chapter the Voyage starts at. Terrain in [B−48, B+48] = smoothstep mix of both profiles (the incoming side is flat `terrain[0].y` before B; the outgoing side keeps its profile after B). `segmentAt(x)` (reused object): inside a zone `index/level` stay the outgoing segment's, `next` = incoming level (always the following level, blend 0 outside the zone, so far layers can lead), `blend` 0..1, plus `boundary`, `time`, `chapterId`. Index switches at B+48 ("fully entered"). `levelAt(x)` = level of the act holding x (= dominant, smoothstep is .5 at B). Extras: `blendAt(x, lead)`, `timeAt`, `levelOfAct`, `localAct`, `pickAt(x, key, lead)` (prop dither), `actAt(x, key?, lead?)` (worldAct shape, global index). Segments ≥ 1 act (zones never overlap); the last segment continues past its end.
- `Terrain.terrainHeight` and `WorldSequence.skywayHeight` duck-type a sequence (so `landingRoute`/`skywayEntrance`/`routeDecision` accept one too). `biomeKind('aube-retrouvee') = 'desert'`.
- `Features.js`: `actFeatures/railsInRange/thermalsInRange` accept a sequence: act level, segment-local act for rolls and gates (each chapter's act 0 is verb-free), blended ground, global ids/x. Separate cache per source.
- `Track.js`: `terrainHeight/terrainSlope/pathHeight` go through `state.sequence` when set; new `course(state)` and `levelAt(state, x)`.
- `Scenery.js` / `Landmarks.js`: optional last `sequence` argument. Props dither across the zone (lead 12 u; distant sandstone lead 32 u, per-chunk layout + per-slot style), fork markers and the act hero use `levelAt` (hero at B+20 = new biome's gate), piers only in ruins acts, step cairns on ruins-segment laps.
- `World.js`: chunks pass the sequence; relics per segment (ids `${segment}:${lap}:${n}`, only inside their segment), guides/high/low rewards use the act's level and chapter-local act; skyway fascia per act (`environment.skywayFasciaFor?.(level)` else env value for its own biome); pier pool if any segment is ruins; rail stone per level; thermal dust follows the adopted level. `updateEnvironment` → `setTransition?.(next, blend)` every frame, `adoptLevel?.(level)` on index change, `setTimeOverride?.(chapter.time)` on change (`null` once back to Libre), WeakMap per environment, no per-frame allocation.
- `Levels.loadLevelsById(state, ids)` → `Map<id, level>` (dedup, schema + id check).
- `aube-retrouvee.json` (client = server bytes, index.json last): « L'aube retrouvée », difficulty 5, length 200, dunes rhythm (19 points every 11–12 u, range −4.93..3.16, max slope .625 vs dunes .531), pearl-dawn palette (skyTop #4a5c9c, skyBottom #fbc8bd, distant #c3b2cc, mid #eab49b, ground #9d6a70, accent #fff0c4). Relics: 29/47 ground before the fork, 74/166 ground, 99/120/150/186 elevated.

Tests: new `tests/journey-sequence.test.mjs` (5 tests, ~130 ms): single-segment identity (terrain, slope, skyway, acts, features, landing, strict equality), lengths/bounds/levelAt/segmentAt semantics, continuity at seams and zone edges + skyway never in a zone + max slope 1.033 over the full ch1→ch5 Voyage (in-zone max .703) + lower-line floor time ≤ 4.5 s per act (worst 3.81 s), chapter independence (terrain, moods, rails vs a Voyage started at ch3), rail clearance on blended ground, props mix, finale palette. Finale added to `journey-core` level list (floor time, grounded rewards, airborne sweep pass; the climb 157→168 was steepened once so the sweep's legacy-rule guard still fails as it must). `npm run test:journey` 225/225; `dotnet build -c Release` 0 errors; `journey-versions` up to date. Ad-hoc (not committed): Scenery/Landmarks with a sequence over the whole Voyage with stubbed three (piers only in 24 ruins chunks, cairns only in ruins, mixed props at B−48..B+48, CanyonGate at B+20). Not benchmarked (budget); incidental: `sequence.terrainHeight` ≈ 106 ns/call in Node.

Handoff (files I do not own):
- GameDirector: add `tests/journey-sequence.test.mjs` to `package.json` `test:journey`; `State.js` `sequence: null`; set `state.sequence` **before** `createLevelScene` (chunks and the pier pool read it) and reset it to `null` in `selectLevel`/`start()` for Libre/Zen before the scene is built; `startVoyage`: `createSequence(segmentsFromChapters(CHAPTERS, i), await loadLevelsById(state, ids))`, `state.level = sequence.segments[0].level`. Diagnostics act name: `state.sequence?.actAt(x).name`.
- GameplayAgent (Simulation.js): pass `course(state)` (Track) instead of `state.level` to `landingRoute`, `skywayHeight`, `routeDecision`, `actFeatures`; act moods via `state.sequence ? state.sequence.actAt(x) : worldAct(...)`; chapter end at `segmentAt(x).end` (index lags until B+48 by design).
- EnvironmentAgent: `next` is non-null with blend 0 before a zone; `segmentAt(x).boundary` / `sequence.blendAt(x, lead)` allow far-layer leads; optional `skywayFasciaFor(level)`; time strings switch at B.
- UI/Progression: the server lists every App_Data level, so hide `aube-retrouvee` from Libre/Zen (story-exclusive). Particles/Feedback accent stays the first level's colour in a Voyage.

---

## GAME-026 — « Les arches de lune » (`arches-de-lune`, biome kind `ruins`), wave A — 2026-09-25

Task: Add the 4th biome's world data and deterministic sequencing: pure `biomeKind()`, `moods.ruins`, phrase cache, salt 157, relief amplitude .7. Author the level JSON from `game026-spec.md`. Resolve the spec's open point: floor-speed time per lap must be ≤ 4.5 s (the draft was about 5.3 s). Existing biomes must produce identical output.

Changes:
- `WorldSequence.js`:
  - Added `export function biomeKind(levelId)`. It uses a frozen exact-id table: `aube-des-dunes→desert`, `les-falaises-roses→canyon`, `jardins-du-ciel→oasis`, `arches-de-lune→ruins`. Any other id (including `undefined` and prototype keys) falls back to `'desert'`, as before. This replaces the three inline `includes('falaises'|'jardins')` chains in `rewardOffset`, `worldAct` and `skywayHeight`, so the kind is never guessed from fragments of the id.
  - Added the tables `BIOME_SALTS` {43, 71, 109, ruins 157} and `RELIEF_AMPLITUDES` {1, 1.25, .8, ruins .7}.
  - `moods.ruins` = Colonnade du silence, Terrasses d'argent, Aqueduc endormi, Cour des lanternes, Veille des étoiles.
  - `phraseCache` is now built from the keys of `moods`.
  - The skyway arch for ruins is 4, the same as desert and oasis.
  - The public API and all other exports are unchanged.
- New level (client and server copies are byte-identical): name, subtitle, biome, palette, difficulty 4 and length 232 come from the spec. The terrain is retuned and the pickups keep the spec's positions:
  - `terrain`: (0,0) (14,-0.3) (19,-2.3) (34,-2.7) (44,1.4) (68,0) (73,-1.9) (88,-2.3) (94,-4.4) (108,-4.8) (122,1.6) (152,-0.1) (157,-2.2) (174,-2.6) (179,-4.4) (196,-4.5) (208,1) (238,-0.8)
  - `pickups`: (28,1.6) (40,2) (85.5,4.6) (100,2) (136,2.2) (149.5,4.6) (171.5,4.6) (204,2)
- Why the terrain changed. Once speed hits the floor, the rider must win the lost speed back on climbs, so time at the floor is set by *where* that happens. The draft stalled on long flat tops (46–68, 132–152, 208–222) and on the 24-unit climb 108→132.
  - Upper terraces now drop about 0.06 per unit instead of being flat, so a rider no longer stops on them at the floor. The low landing terraces still drop only about 0.4 in total, so they read as flat.
  - The climbs are short and steep: 34→44 (10 u), 108→122 (14 u, was 108→132), 196→208 (12 u).
  - The flat point at 222 was removed. From 208 the terrain now eases down to the seam blend at 224.
  - Step-edge x values are unchanged (14, 68, 88, 152, 174). Each edge drops 1.84–1.99 over 5 units (with relief), is approached from a terrace (|slope| < .25), and is steeper than the terrace around it.
  - Height range is −5.37 to 1.95. Max slope is .739 (spec draft .66, canyon .91, oasis 1.02).
- Pickups:
  - The two early relics (28, 40) sit before the fork and need no jump.
  - Three relics are collected on the ground: 100 (low terrace), 136 (upper terrace) and 204 (final climb).
  - Three are elevated (y 4.6, placed ground + 2.33), each 2.5 units before a step edge: 85.5, 149.5, 171.5.
  - They stay clear of the code-generated guides (44/50/56) and lane relics (90, 106–111, 138–143, lap 0).
- `index.json`: added `arches-de-lune` last (difficulty 4, then id).

Files modified: `Client/wwwroot/js/journey/WorldSequence.js`; `Client/tests/journey-core.test.mjs`; `Client/wwwroot/journey-levels/index.json`; new `Client/wwwroot/journey-levels/arches-de-lune.json` and `Server/App_Data/journey-levels/arches-de-lune.json` (byte-identical); this report.

Dependencies / handoff:
- **Skyway x-range (per 240-unit act, act-local; world = 240·k + local).** The route exists for local ∈ [62, 174). The entry ramp is 62–86 and the exit ramp is 150–174 (`SKYWAY_RAMP` = 24). The full-height deck is [86, 150].
  - Pier positions in the spec: local 86, 98, 110, 122, 134, 146, all inside or on the edge of the deck.
  - Pier height: `skywayHeight(level, x, terrainHeight(x)) − terrainHeight(x) + 0.6`.
- **Step edges (lap-relative, world = 232·lap + x): 14, 68, 88, 152, 174.** Each drop happens between x and x+5.
  - Cairns at edge − 1: 13, 67, 87, 151, 173.
  - Cairns follow laps (232) and piers follow acts (240). They line up only on lap 0 and drift by 8 units per lap.
- **Act order for ruins:** 0 Veille des étoiles, 1 Cour des lanternes, 2 Aqueduc endormi, 3 Terrasses d'argent, 4 Colonnade du silence, 5 Veille…
  - Act 0 has variant 4, so `%4` gives the `DesertShrine` family, as the spec notes.
  - Ruins reward offsets are acts 1–3 (108/124/140) = `-2,1,1`, `0,1,0`, `1,0,0`.
- **BLOCKER for ArtDirection / GameDirector.** `Scenery.js` indexes `palettes[act.kind]` and `landmarks[kind]`. With kind `'ruins'` both are undefined, so `choice()` throws on `palette.length` the moment an arches chunk is built.
  - The server lists every file in `App_Data`, and `index.json` now lists the level, so the level is selectable now. Do not ship until `Scenery.js` has `palettes.ruins` and `landmarks.ruins`.
  - Everything else is safe: the fork marker already falls back to `OasisLantern_03`; `Landmarks.js` still uses `includes()` and gives the desert set; Music and Sfx fall back to the dunes theme and root.
- GameDirector should bump the import query `WorldSequence.js?v=8` in `Terrain.js`, `Scenery.js` and `Journey.razor.js`. I did not edit those files.
- EnvironmentAgent and AssetAgent: I did not edit any shared assets or runtime files.

Tests performed:
- `npm run test:journey`: 83/83 pass, 0 fail, about 400 ms. `node --test tests/journey-levels.test.mjs`: 17/17 (schema, byte parity, manifest order).
- `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release`: 0 warnings, 0 errors.
- Combo tests in `journey-core` still pass against the current `Combo.js`.
- Existing per-level tests now also cover arches: parity, 3-lap and 100-lap seam continuity, act seams, the phrase cache with salt 157, skyway continuity and landings, the short jump landing in [62, 66), rolling in, and reward offsets.
- New tests:
  1. `biomeKind` mapping and fallback, the ruins mood set, kind stable across 20 acts.
  2. A determinism snapshot captured from the pre-change module: act variants for acts 0–14, `rewardOffset` rows, `journeyRelief` and `skywayHeight` at fixed x for all three biomes (tolerance 1e-9); ruins relief is exactly .7 × desert.
  - Separately, a SHA-256 over about 49k outputs (700 acts × 4 ids, relief every 1.7 u over 60 acts, reward offsets, skyway) is identical before and after.
  3. Readable step edges (drop ≥ 1.6 over 5 u on laps 0, 1, 12, 57) and max slope < .8 over 30 laps.
  4. Floor-speed time on the lower line, every biome, 40 laps: must be ≤ 4.5 s per lap. The same test checks that the draft profile fails (lap 0 > 5 s), so the check can fail.
  5. An unjumped lower-line ride with the runtime pickup rule (|dx| ≤ .7, |dy| ≤ 1.25) collects exactly relics 0, 1, 3, 4, 7 on laps 0, 1, 12 and 13.
  6. Jump reachability of the elevated relics on laps 0, 1, 12 at speeds 7.2/10/13/16 and charges 0/.25/.5/.75/1, launched 0.25–12 u before the relic. The simulation uses the `jump()` impulse and the airborne `landingRoute`. Each charge needs ≥ 6 working launch points and each speed ≥ 60 combinations; observed minimums are 10 per charge and 105 per speed.

Floor-time results (ground line, 80 laps):

| Level | Lap 0 | Worst lap | Mean |
| --- | --- | --- | --- |
| **arches (final)** | 2.30 s | 4.01 s | 2.66 s |
| arches, spec draft at relief .7 | 5.22 s | 10.84 s | – |
| dunes | 3.15 s | 3.15 s | 2.68 s |
| falaises | 3.73 s | 3.73 s | 2.62 s |
| jardins | 4.01 s | 4.01 s | 2.95 s |

- Benchmark (Node 26, 2M calls, median of 2 runs, jardins): `terrainHeight` 81 → 68 ns, `worldAct` 32 → 20 ns, `skywayHeight` 24 → 22 ns. Arches: 74 / 24 / 28 ns. The lookup table is faster than the `includes()` chain.
- The new tests add about 280 ms to the suite; the jump sweep is about 175 ms of that.
- No assets were added. Draw calls, FPS and screenshots need the Scenery and Environment waves.

Potential regressions:
- Ids that are not in the table but contain `falaises` or `jardins` now map to desert instead of canyon or oasis. No such level exists.
- Skyway floor time (rolling into the aqueduct without jumping, 80 laps): arches lap 0 is 4.03 s, worst 5.5 s, mean 3.12 s. The other biomes are at worst 4.6–5.23 s, mean 2.2–2.5 s, and they also exceed 4.5 s on lap 0. The criterion was applied to the lower line, like the spec's simulation.
- The upper terraces now slope visibly (about 3°). They should still read as terraces, but this needs checking in screenshots.
- Until `Scenery.js` supports `ruins`, selecting the level crashes chunk building (see blocker).
- The simulations use the formulas from `Journey.razor.js` step() and jump(), not the live loop. Wipeout and charge braking are not modelled.

Remaining work:
- ArtDirection: `Scenery.js` palette, landmarks, piers and cairns, and `Landmarks.js` `biomeKind` (required before release).
- EnvironmentAgent: night caps, stars and brass emissive.
- GameDirector: import version bumps, registration and optional oasis subtitle.
- QA: screenshots at the fork, under the aqueduct and with the night cap; draw calls ≤ +8 against falaises at the same x.
- Optional: make floor time on the skyway line more uniform.

---

## Previous task
Task: Ground-reachable introductory rewards and mixed later rewards without changing deterministic terrain or runtime streaming.
Changes: Adjusted pickup y only in canyon and oasis. In each biome the first two rewards now lie within grounded collection range before the fork, one more mid-course reward and the final reward are ground-reachable, and four later rewards stay elevated. Desert data unchanged. Server and static copies kept identical.
Files modified: `MudBlazorWebAppJeremyEtu/App_Data/journey-levels/{les-falaises-roses,jardins-du-ciel}.json`, the matching client `wwwroot/journey-levels/` copies, client `tests/journey-core.test.mjs`, this report.
Dependencies: EnvironmentAgent and GameDirector own shared scenery, assets and runtime; none of those files were edited. Audited `Terrain.js`, `WorldSequence.js`, `Scenery.js`, both JSON sets and the chunk/pickup paths in `Journey.razor.js`.
Tests performed: `npm run test:journey`: 15/15 pass, 0 fail, 51.86 ms total. The new data test covers all three biomes on laps 0, 1 and 12 with the runtime placement and grounded collection formulas, and ran in 0.65 ms. Existing parity, act, terrain seam and skyway tests pass. No assets added.
Potential regressions: the ground-reach test checks vertical reach at the exact x, not the live rider trajectory or horizontal collision timing. Elevated rewards remain optional and may need jumps or a route choice. Runtime terrain and streaming untouched.
Remaining work: manual playthrough across laps for pickup visibility and flow; coordinate future runtime or scenery changes with EnvironmentAgent and GameDirector.
