# EnvironmentAgent

## Echo v2 — Bois des Sources : décor dense, collisions du décor (2026-11-20)

- Collisions : `Woodland.ts` (pur) sème la forêt et rend les boîtes `hidden` des troncs, rochers, blocs, souches, troncs couchés, pans de roche, panneau, lanternes, arche, vasque ; `PropShapes.ts` + `PropShapeTable.ts` (écrit par `tools/prop_shapes.py`) donnent la pièce Poly Haven et sa boîte, sans Three.js. Rien de solide sur le chemin, les montées, les patrouilles ni autour des plateformes (vivantes : marge 4). Test : `tests/echo2/forest-decor.test.ts`.
- Rendu (TSL) : `Trees.ts`, `Foliage.ts`, `Atlas.ts`, `Undergrowth.ts`, `Crafted.ts`, `Nature.ts`, `Props.ts`, `Wildlife.ts` ; `Terrain.ts` + `TerrainMass.ts` (coins arrondis fixes, flancs qui rentrent dans la boîte, pierres de gué et tronc PBR).
- Coût : qualité haute 116-120 i/s mesurés (Haut-Bois, clairière) ; souche (41 k triangles) et arbuste shrub_04 (27 k) écartés.

---
## R6 — Blender backdrop layers `jardins` + `galerie` (offline-rendered, 2026-10-02)

**Task:** brief-render.md. Blender as an offline renderer for the 7 backdrop layers per theme (no terrain pictures). No game JS touched.
- Files: `tools/blender/bd_common.py` (shared pipeline), `bd_jardins.py`, `bd_galerie.py`. Output `wwwroot/img/journey-next/<theme>/{backdrop.json, bd_sky|far|midfar|mid|near|light|fg.webp, _sheet.png, _mock1/2.png}`.
- JSON: period 48 m, height 30 m, ref camera y 2.2. Layers: sky (opaque), far, midfar, mid, near, light (additive), fg (parallax 1.3, hugs the top edge). Per-layer `pxPerMetre` (32 to 72) and `height` overrides are in the JSON.
- Seamless X: props are instanced at x−P, x, x+P, shadow-only copies sit to the left, the compositor runs on a 4 m wider render and the margins are cropped. Checked by eye (each layer shown tiled in a browser page) and numerically (seam error ≈ 1 neighbour-pixel).
- Engine: EEVEE Next (GI, soft shadows, SSS and translucent leaves, Kuwahara, bloom, grade); god rays and dust in jardins are a periodic numpy ray-march; the galerie floor is a glossy transparent plane (reflections only). Full pipeline 65 s (jardins) and about 2 min (galerie) at final size, deterministic.
- Size: 1.5 MB webp for jardins, 2.7 MB for galerie; decoded RGBA ≈ 100 MB per theme.
- Tests: `npm run test:journey`, `dotnet build -c Release` and `node tools/journey-versions.mjs` unchanged and green.

---
## R5 — Blender environment kits `jardins` + `galerie` (2026-10-02)

**Task:** model the terrain kit and backdrop props of two themes with scripted Blender (Journey Next "Échos", brief-blender.md). No game JS touched; the lead integrates.

### Deliverables (Client `wwwroot/models/journey-next/`, scripts in `tools/blender/`)
- `env_jardins.glb/.json` (`env_jardins.py`, 34 nodes, 38.8k tris, 1.4 MB) and `env_galerie.glb/.json` (`env_galerie.py`, 20 nodes, 27.4k tris, 1.0 MB). `env_galerie.py` imports the shared framework from `env_jardins.py` (`__main__` guard). Re-runnable, deterministic (same md5 twice), about 2 s per file.
- Both scripts end with `check_kit()`: exact node names, tile widths (1.0 / 0.6), tops flat, terrain ≤ 1.5k tris, props ≤ 5k, file ≤ 40k; it raises if violated.
- JSON per node: `width, height, depth, pivot, note, tris, min, max` (game axes) and for skinned nodes `clip`, `bones`.

### Terrain kit (identical names in both themes)
`GroundMid_A/B/C`, `GroundEndL/R` (0.6 m), `LedgeMid_A/B`, `LedgeEndL/R`.
- Origin: top centre of the BACK face. Spans game z 0..~2.1 (front lip ≈ +2.0), walking surface exactly y=0. Tufts/flowers (jardins only) rise ≤ 0.27 m above y=0.
- Mid pieces: exactly 1.0 m, same canonical cross-section and the same seam colours at x=±0.5 for all variants, so any A/B/C order tiles. Ends: 0.6 m rounded cap (whole width), joined to a Mid on the inner side.
- Ground body 6.5 m deep (+ roots/tassels to ~8 m); ledge 0.38 m slab + belly to ~0.9 m. Decor stays inside ±0.5 / ±0.3.
- Budgets: jardins 1.40–1.44k per ground piece, ledges 0.52–0.59k; galerie 1.43–1.48k, ledges 0.59–0.67k.

### Backdrop props
- jardins: `Trunk_A/B/C` (base centre, 26 m, flat-ish back), `Canopy_A/B/C` (origin top centre, mass hangs ≈ 6–8 m), `Vine_A/B` (skinned, 8 bones, top attachment), `Fern_A/B/C`, `Bush_A/B`, `Rock_A/B/C`, `Mushroom_A/B` (glow material), `Flower_A/B`, `GrassTuft`, `Lilypad` (tilted 29° toward the camera), `GodRay` (blend material, use AdditiveBlending), `Leaf_Fg_A/B`.
- galerie: `Column_A/B` (12 m), `Arch_A` (9.5 m wide, 8.8 m tall), `Lamp_A` (skinned, top attachment), `Drape_A` (skinned, top of cloth), `Chandelier_A`, `Pedestal_B`, `Bookshelf_A`, `Window_A` (emissive moonlit panes), `Plant_A`, plus `Halo` (alpha glow disc for lamps/windows).
- Animation: every skinned node has its own clip `Sway_<Node>` and the merged `Sway` (all nodes, 90 f, 30 fps, seamless loop). Instantiating one node with the merged clip logs "No target node" warnings; use `Sway_<Node>`.

### Measurements (no benchmark run, strict test budget)
- Textures: 0 (vertex colours only). Materials: jardins 4 (`Env_Jardins`, `Env_GlowWarm`, `Env_GlowCyan`, `Env_Ray`), galerie 7 (one solid, glow/glass, 3 moon panes, ray). Terrain pieces use one material each → instance them (9 geometries = 9 draw calls for the whole kit).
- Real renderer, 1440×810 at 45 px/m: jardins composite (22 terrain pieces + 3 trunks + 4 canopies + ~16 props) = 62 calls / 69k tris with nothing merged; galerie composite = 57 calls / 61k tris. Both are far richer than the extruded canvas ground it replaces (baseline rendered side by side).

### Tests
`npm run test:journey` 437/437, `dotnet build -c Release` OK, `node tools/journey-versions.mjs` up to date. Shots: `T/opencode/shots/envA-*.png`.

### Weaknesses / notes
- Bushes and canopies are layered flat plates: read well at game scale, faceted when zoomed. Trunk bark is soft relief at 45 px/m; knots are painted discs.
- Terrain face is a single hue ramp per theme with 3 variants: a long run shows repeats of the same stone positions every 3 tiles.
- Lamp/drape sway is small by design (3–4°); sway axis is the camera axis (visible in X).

---
## Journey Next R5 — lit 3D terrain and layered scenery (2026-10-02)

**Task:** build `wwwroot/js/journey-next/game/Scenery3D.js` (Client project) for the lit-3D move. Exports `createScenery(level, { theme, palette, reduced })` → `{ root, layers: [{ object, parallax }], platformMesh(platform), update({ time, cameraX, cameraY, viewW, viewH, reduced }), dispose() }`. Also `buildPlatformGeometries` (pure) and a few seeded helpers. Test: `tests/scenery3d.test.mjs`.

### What changed
- **Terrain:** one merged, vertex-coloured mesh per platform, or per 24 m chunk for floors wider than 24 m.
  - Pivot is the top centre. The top is flat at y = 0 and the body is exactly `platform.w` wide; decoration is clamped to 0.1 m sideways and about 0.3 m up.
  - The front face sits at z ≈ 2, and there is a hidden back wall for shadows.
  - Normals come from the relief function, so chunks join without seams.
  - Ground: a ragged 6.5 m mass with strata, cracks and ambient-occlusion colours. The lip is grass, frost, sand or gold trim depending on theme, with a ragged drip line, blades, embedded stones, roots and flowers, shells or crystals.
  - Ledge: 0.38 m slab with a thicker organic underside and hanging roots. Plank: 0.6 m wood.
- **Layers:** sky, far, mid, near, foreground per theme, plus alpha mist veils and pollen/dust motes.
  - Each layer is built once for one period, as 3 shared-geometry copies that `update` snaps by `cameraX × parallax`, so it never runs out.
  - `update` also sets each layer's `object.position.y` (vertical parallax) and the foreground edge anchors. The lead only sets `object.position.x`.
- **Materials:** 14 shared, all disposed. Lit standard materials share one program with a small shader patch for sway/bob and per-vertex glow. Unlit ones are for far silhouettes, haze, additive glow, stars and sea.
- **Textures:** 4–5 procedural maps, about 3.5 MB with mip-maps: paint, leaf atlas, soft dot, shimmer, and a masonry paint for the gallery.

### Measured (headless Chrome, 1440×900, ortho, brief light rig + key shadow)
| scene | main-pass calls | tris | with shadow pass |
|---|---|---|---|
| jardins | 35 | 55–62 k | 39–47 / 76–87 k |
| marees | 32 | 46 k | 41–49 / 71–76 k |
| orage | 29 | 35 k | 35 / 53–59 k |
| galerie hub | 31 | 46 k | 38 / 70 k |

Build: layers 20–30 ms, all platforms of a level 40–60 ms.

### Tests
- `npm run test:journey`: 437/437. `npm run test:journey-next`: 69/69. `tests/scenery3d.test.mjs`: 4/4. Lint clean. `dotnet build -c Release` OK. `node tools/journey-versions.mjs`: up to date.
- Browser captures only (no benchmark sweep). Shots are in `…/opencode/shots/scenery3d-*.png`.

### Potential regressions / limits
- Nothing is wired into `WorldView.js` yet. `tests/scenery3d.test.mjs` is not in a `package.json` script.
- Mobile: terrain is about 10 k triangles per 30 m of ground, and the shadow pass redraws it. Disable `castShadow` on platform meshes on phones. No quality knob yet.
- The hub floor is 140 m: 6 chunks, 2–3 visible.

## R4 — ArtDirection proposals P1/P2/P3/P6 (2026-09-25)

**Task:** apply the GameDirector-approved subset of `art-direction.md` R4 (P1, P2, P3, P4 if safe, P6). No other changes.

### Changes
- **P1, skyway fascia** (`Environment.js`):
  - New `SKYWAY_FASCIA = 0.3` and `skywayFasciaFor(level)`: ruins give `RUINS_LIGHT.deckFascia` (0.55), every other biome gives 0.3.
  - `writeLook` sets `look.fascia` through this helper, and the helper is exposed on the environment.
  - In `runtime/World.js`, `sequenceFascia` uses the environment's `skywayFasciaFor`. Its fallback no longer returns 0 outside the ruins.
  - The deck has the same vertices, so no draw call or memory cost.
- **P2, `THERMAL_DUST`** (`World.js`): oasis `0xdff3f1` → `0xf4ecd8`; ruins `0xdcd8f4` → `0xefe4d6`.
- **P3, night beacon** (`Environment.js`):
  - New `setBeaconWeight(weatherBeacon, night)`. The weight is `max(weatherBeacon, round(night × .4 × 50) / 50)`.
  - It also runs when there is no weather input, so the night floor always applies.
  - The route-lip uniform `weatherLook.beacon` stays weather-only.
  - `writeBrass` runs only when the quantized value changes: at most about 20 times per night ramp, and never per frame.
- **P4, oasis stars: skipped.** `starLight` and `starTerm` are not night-gated. They are masked only by the band, the sun distance and the clouds, and never by `nightFactor`, because the ruins are always moonlit. An oasis `starAmount` of 0.6 would show stars in daylight. A night gate (`starAmount × nightFactor` for non-ruins) is needed first.
- **P6:** deleted `stripDistantRidges` and its call. `Scenery.js` already skips the ridges when `parallaxMeshes` exists. The comment in `Scenery.js` still names the deleted function (not my file this task).

### Tests
- `node tools/journey-versions.mjs`: rewrote the hash lines.
- `npm run test:journey`: 294/294 pass.
- No browser run and no benchmark (strict budget). The changes need no new geometry, texture or material.

### Potential regressions
- Non-ruins skyways now show a 0.3 u front face, tapered into the ramps. At night, relics, fork markers and wind streaks (shared 'Relic brass') glow up to .4 toward accent × .55.

---

## R3 — weather (LW-4) and parallax far layers (LW-2) (2026-09-25)

**Task:** follow `.opencode/notes/contracts-r3.md` and `research/living-world.md` §2/§5:
- a pure weather schedule writing `state.weather`;
- gentle weather visuals;
- a storm front on the horizon one act ahead;
- visibility floors, and relics/route readable in storms;
- parallax far layers replacing the per-chunk ridges.

Clear weather must look the same.

**Files:** new `Weather.js`, `Environment.js`, `TimeOfDay.js` (parallax math), `Particles.js`, `runtime/World.js`, new `tests/journey-weather.test.mjs`, and tests for environment and particles (the particles TSL stub gained the new names).

### Changes
- **`Weather.js`** (pure). One cell per act.
  - **Picking the state:** a weighted pick from the per-biome table in §2.3, adjusted by clock modifiers.
    - The clock is the distance clock in Libre and the chapter's `time` preset in Voyage.
    - No sandstorm at night.
    - Act 0 is always clear or breeze.
    - A sandstorm is never picked right after a raw sandstorm pick.
    - Canyon storms are capped at intensity .6.
  - **Blend zone:** [B−48, B+48].
  - **Output:** `createWeatherSchedule(runSeed, level|sequence).sample(x, state.weather, fx)` writes exactly the contract fields:
    - `kind`/`next`/`blend`: the shown weather is `mix(kind, next, blend)`;
    - `headwind` +1 means head (slows), −1 tail;
    - `visibility` ≥ .45, eased to ≥ .75 over act-local [30, 90];
    - `gust` leads the push by 6 u;
    - `front` rises over act-local 48→180 of the act before a sandstorm or drizzle.
  - **Headwind:** gusts are eased out at the fork. Headwind is a steady .45·i in sandstorms, plus gusts in 24 u slots: 70 % head, 30 % tail.
  - **`fx`:** per-state strengths for the renderers only. `thin` scales the dense visuals where the fork floor lifts the visibility.
  - The schedule uses a direct-mapped cell cache and allocates nothing per frame.
- **`World.updateEnvironment`:**
  - updates `state.weather`; the schedule is rebuilt when `runSeed` or the course changes;
  - passes it to `environment.setWeather`;
  - sets fog density to `art.fogDensity × environment.fogScale`, where `fogScale = 1 + 1.2·(1−visibility)`;
  - updates the weather particles.
  - Works for Libre, Zen and Voyage. Ruins weather is limited to clear, breeze and mist.
- **Environment:** every weather term is exactly neutral at 0 (`mix(x, y, 0)`, `+ 0`, `× 1`).
  - **Sky:**
    - a horizon-weighted haze;
    - a sun veil, which never applies to the moon (`moonAmount`), so the ruins keep their moon;
    - a storm-front dust or rain wall rising from the right (ahead) and spreading left, behind a uniform `If` like the stars.
  - **Fog colour:** pulled toward the haze colour.
  - **Lights:** the sun is dimmed by overcast.
  - **Ridges:** haze and front veil, far layer first; a heat shimmer vertex wobble on the two far layers.
  - **Beacon:** as visibility drops, the shared `Relic brass` emissive lerps toward accent×.55 (quantized, writes only on change, composed with the ruins brass weight). The skyway lip also gets an emissive beacon.
  - No lightning or flashes; all ramps take several seconds.
- **Particles:** `createWeatherParticles(THREE, {streaks, banks})` builds two plain merged-quad meshes once per level.
  - Streaks: 220 desktop / 110 narrow. They are rain, sand drift, or wisps on breeze gusts in desert/canyon.
  - Banks: 5 / 3 soft ellipses, low and behind the playfield: mist, dust sheets or rain veils.
  - Positions are built in TSL from `seed`/`corner` attributes. The CPU writes float64-wrapped scroll phases per depth class; there is no matrix upload.
  - Hidden (0 draws) in clear weather. Colours come from `environment.weatherColors`, so they are fog- and night-aware. No texture.
- **Parallax:** one `InstancedMesh` per ridge layer (6 fixed tile instances), created by the environment when the landscape GLB is given.
  - Only `position.x` and `count` change per frame (`parallaxLayout` in `TimeOfDay.js`); the layers scroll at .2 / .4 / .65 of the camera motion.
  - The layout follows the camera's left/right/zoom, so photo zoom is covered.
  - Vertical stays world-locked as before.
  - Chunks drop Scenery's ridge clones before first render (`stripDistantRidges`). The pipeline keepers skip the old ridge proxies and now keep the two weather meshes warm.

### Integration (GameDirector)
- `package.json`: add `tests/journey-weather.test.mjs` to `test:journey`.
- `state.runSeed` in `start()`, as per the contract. Until it is set, the seed is 0, which is deterministic.
- **Warm-up:** nothing to wire.
  - The weather meshes are plain (non-instanced) meshes proxied by `createPipelineKeepers`.
  - The parallax meshes are always in the scene, so they compile with the level's first frame.
  - Optionally add `state.weatherParticles.meshes` to the transients.
- `journey-versions` rewrote the hash cascade: `Journey.razor(.js)`, `Render.js`, `Simulation.js` (strings only).
- ArtDirection (`Scenery.js` owner), optional: skip the ridge clones when `environment.parallaxMeshes` is set. `World.js` strips them meanwhile, which costs 3 throwaway `Mesh` objects per chunk build.

### Tests
- New `tests/journey-weather.test.mjs` (4 tests):
  - deterministic, order-independent and seed-dependent;
  - shape and bounds, biome tables, act 0, fork floor;
  - no back-to-back storms, the front announced one act ahead, continuity;
  - Voyage biome and chapter time.
- Environment: `parallaxLayout` coverage and scroll factor. Particles: scroll phase and counts.
- `npm run test:journey`: 246 pass, 0 fail. The weather file on its own: 4 pass.
- ESLint (no-undef, no-unused-vars): clean.
- `dotnet build -c Release`: 0 warnings, 0 errors.
- `node tools/journey-versions.mjs`: up to date.
- No browser, screenshots or benchmarks, per budget.

### Cost (by construction, not measured)
- **Draws:** the ridges go from 3 per visible chunk (2–3 chunks survive culling because of the large bounding spheres, so about 6–9) to **3**. Weather adds +1 (streaks) and +1 (banks) only while active.
- **Textures:** +0 textures, +0 B.
- **Programs:** +2 (streaks, banks). The ridges become instanced variants of the same 3 materials.
- **Geometry:** about 900 vertices of static quads. No per-chunk objects.
- **Fill** at worst (sandstorm): banks ≈ .6 screen, streaks negligible.
- **Shader:**
  - sky +≈8 ALU (haze, veil), with the front block behind a uniform branch;
  - ridges +1 mix, plus a vertex sin on 2 layers;
  - skyway +1 multiply-add.
- **CPU:** weather sample (a few hashes), 3 parallax layouts, about 20 in-place colour ops. 0 allocations per frame.

### Risks / remaining
- Clear-weather pixel identity was checked by construction, not captured.
- The parallax changes how fast the ridges scroll (the intended LW-2 look). ArtDirection should review it, and the storm wall height against the ridge tops on desktop and portrait.
- Mobile floor .5 (§2.1) is not applied (it would need the quality tier).
- There is no `reducedEffects` setting yet.
- Real-device profile still pending.

---

## R2b — biome transitions, level adoption, Voyage time override (2026-09-25)

**Task:** follow `.opencode/notes/contracts-r2b.md`. On the environment object, add:
- `setTransition(levelB | null, blend)`;
- `adoptLevel(level)`, with no visible pop, no rebuild of the surface textures, and the ruins features driven by uniforms;
- `setTimeOverride(time | null)`, eased.

Single-level play must stay unchanged. Files: `Environment.js`, `TimeOfDay.js`, `tests/journey-environment.test.mjs`, this report.

### Changes
- **`TimeOfDay.js`** (pure additions):
  - `LAYER_LEADS` and `layerBlend(b, lead) = 1 − (1 − b)^(1+lead)`. It is exactly 0 at b = 0 and exactly 1 at b = 1, and a larger lead is ahead everywhere in between. Order from fastest to slowest: sky/fog (1.4), far ridge (1), mid ridge (.65), lights (.5), near ridge (.3), ground (0). So the far layers change before the near ones.
  - `TIME_PRESETS`: clock factors applied before the biome caps.

    | Preset | sunset | night | dawn |
    | --- | --- | --- | --- |
    | `aube` | 0 | .12 | .9 |
    | `jour` | 0 | 0 | 0 |
    | `crépuscule` | 1 | .18 | 0 |
    | `nuit` | 0 | 1 | 0 |
    | `aube retrouvée` | .3 | 0 | 1 |

  - Easing functions: `timePreset`, `createTimeOverride`, `setTimeTarget`, `advanceTimeOverride`, `applyTimeOverride`.
    - The ease is a smoothstep over 3.5 s, starting from the value currently shown. It is C1, including when a new target arrives mid-way.
    - `null` fades the weight back to the distance clock.
    - The ruins caps still apply, so `nuit` in the ruins gives night .35.
- **`Environment.js`**:
  - **Looks.** A look holds every palette colour and feature weight of a level:
    - sky, sand dark/base/light, accent;
    - the three ridges, day and night;
    - hemisphere sky/ground/base, directional colour/scale;
    - caps, clouds, stars, moon;
    - `deckAmount`, `brass`, `fascia`, `rockTint`.

    Slots A and B are preallocated and rewritten in place only when the level changes. The `if (ruins)` creation-time branches are gone: the lights and the brass are built from look A.
  - **Skyway deck** is one graph for every biome: `mix(mix(routeTint, sand, deck), deckColour, deck·.8)`, and the emissive is multiplied by `deck`. At weight 0 this is arithmetically the old route tint (with a zero emissive); at weight 1 it is the old ruins deck.
  - **Rock:** `.mul(rockTint)`. The tint is exactly 1 for the creation level. Rail instance colours keep the creation palette, and the tint is the ratio of the current level's stone to the creation level's stone.
  - **Brass:** the emissive is lerped by the brass weight. Weight 0 restores the saved pristine values (the old reset path). Materials are collected lazily from the assets given to `applyBiomeMaterials`.
  - **`applyPalette()`** runs only when the blend or a look changed (`transition.dirty`). It writes, with no allocation:
    - the existing sand, ridge and sky uniforms;
    - the light colours;
    - the caps and light bases;
    - the deck and rock uniforms;
    - the brass.

    The sand, wall, skyway and ridge shader graphs are unchanged apart from the deck and rock terms, and the surface textures are created once per run. The fog follows the sky weight.
  - **`setTransition`** costs two compares when nothing changed.
    - `null` after the midpoint promotes B, or settles into it if the blend is below 1. `null` before the midpoint eases back to A.
    - A new target in the middle of a transition first *freezes* what is shown into A (`mixLooks` with the per-layer weights), so nothing pops.
  - **`adoptLevel`** is safe to call every frame:
    - the current level A is a no-op;
    - B at blend 1 becomes A (a copy, no visible change);
    - B in the middle of the zone is left to the driver to finish;
    - any other level is frozen and then settled over 1.2 s.
  - `env.skywayFascia`, `env.biome` and the new `env.levelId` follow the dominant look (ground weight ≥ .5).
  - **`setTimeOverride(time, { immediate })`**: the target changes in `update()`. It snaps before the first `update()` or when `immediate` is passed.
  - The legacy `setSkyLookB`/`setSkyBlend`/`swapSkyLooks` wrap the new API. The debug object exposes the new calls and snapshot fields.

### Integration notes
- **WorldGen (`World.updateEnvironment`):** call `setTransition(seg.next, seg.blend)` every frame (null outside a zone) and `adoptLevel(seg.level)`, both before `environment.update(...)`. The order between the two calls does not matter.
- **Director:** if the environment is updated during menus before the Voyage run starts, call `setTimeOverride(chapter.time, { immediate: true })` at run start. Otherwise the first chapter's time fades in over 3.5 s from daylight.
- Sky, lights and fog blend globally, with a per-layer lead on the scalar blend. They do not sweep per pixel across the screen; that would need the boundary x, which is not in the contract.
- Particle/trail colours still come from the creation level (not my files).

### Tests
- New tests in `tests/journey-environment.test.mjs` (10 in the file):
  - layer blend: endpoints, clamping, lead ordering, monotonic;
  - time override: presets and names, not instant, no per-frame jump above the smoothstep bound, retarget mid-way, caps, fade back to the unchanged clock, snap at run start.
- `npm run test:journey`: **220 pass, 0 fail**. One run briefly showed 1 failure in UiAgent's story test in `journey-settings.test.mjs` while that agent was editing; it passed on rerun.
- `node tools/journey-versions.mjs`: it rewrote the `?v=` cascade (Environment → World → Render/Journey); now "Module versions up to date".
- ESLint (no-undef, no-unused-vars): clean.
- `node --check`: OK.
- No browser, screenshots or benchmarks, per the testing budget.

### Cost
- Measured: nothing, since benchmarks were excluded.
- Draws, textures and geometry are the same by construction. No new material, texture or light, and the surface textures are never rebuilt.
- Shader:
  - skyway fragments: about +15 ALU in non-ruins biomes (the deck terms, now weighted);
  - rock: +1 multiply;
  - sky: unchanged.
- CPU:
  - single level: +2 compares per frame, plus a check of the time-override progress;
  - during a transition: `applyPalette` (about 30 in-place `Color` lerps and 6 `pow`), no allocation;
  - level change or freeze: `writeLook`/`mixLooks` allocate a few closures, which is event-only.

### Risks / remaining
- Pixel identity in single-level play was checked arithmetically, not captured.
- An ArtDirection review of a real transition is still needed, and of the preset look of `aube retrouvée` (a fuller, warmer dawn).
- Mobile profile still pending.

---

## H2-011 — continuous day/night, fog follows the light, unified sky, pattern precision (2026-09-25, R1, LW-0/LW-1 subset)

**Task:** four changes.
1. Continuous time of day. The old curve snapped from night to day every 3500 u. It must stay unchanged for the first ~3255 u, and the ruins caps must be kept.
2. The fog colour follows the time of day.
3. Start the single sky shader driven by uniforms (director decision), with no visual change at blend 0.
4. Fix the float32 precision risk of world-x `sin()` patterns at large x.

Ownership: `Environment.js`, the new pure `TimeOfDay.js`, the new `tests/journey-environment.test.mjs` and this report. No other file was edited.

### Changes
- **`wwwroot/js/journey/TimeOfDay.js` (new, pure, no three.js):**
  - `dayCycle(distance, sunsetCap, nightCap, out)` writes `{t, cycle, sunset, night, dawn}` into `out`, with no allocation.
    - `night = smoothstep(.62,.85,t) · (1 − smoothstep(.93,1,t))`.
    - `dawn` rises over t .93→.99, holds across the wrap and fades out by t .08 of the next cycle. It is 0 in cycle 0 for t < .5, so a run still opens in plain daylight.
    - Ruins: night ≤ .35, sunset ≤ .15, dawn shares the sunset cap.
    - For t < .93 every factor is **bit-identical** to the old curve (tested with `===`).
  - `horizonColor(out, bottom, sunset, dawn, night)` is the CPU copy of the sky at the horizon.
  - `patternOrigin` / `patternPhase` handle the precision re-basing (see below).
  - Shared constants `SUNSET_HUE`, `DAWN_HUE` (a cooler rose, `[.93,.5,.6]` linear), `NIGHT_HUE`, `HORIZON_TINT`, `NIGHT_TINT`.
- **`Environment.js`:**
  - **Clock:** `update()` uses `dayCycle`. A new `shared.dawnFactor` uniform drives the sky's horizon glow (the sunset mask with the rose hue) and a lower sun (`sunHeight −.28·dawn`). The directional light is lowered and dimmed during dawn the same way as at sunset. The dawn factor is 0 before 3255 u, so nothing changes there.
  - **Fog:** each frame, `fogColor` = `horizonColor(bottom, sunset, dawn, night)`, copied into `scene.fog.color`.
    - The scene is found through `camera.parent`. `World.updateEnvironment` already passes `state.camera`, and the camera is added to the scene. An optional 4th argument `scene` takes precedence.
    - During the day the fog is exactly `level.skyBottom`, as before. At night it is the night horizon; at dusk and dawn it takes the glow.
    - **Density is not touched:** the debug slider (`setArtSetting('fogDensity')`) still owns it, and weather visibility (LW-4) will scale it later.
    - `env.fogColor` (linear) and `env.clock` are exposed.
  - **Unified sky graph (director decision "shader unique paramétré par uniforms"):** the `if (ruins)` sky branch is gone. One graph for every biome:
    - palette slots `topA/topB`, `bottomA/bottomB`, plus a `blend` uniform (0);
    - feature weights `cloudScale` (1, or .5 in ruins), `starAmount` (0/1) and `moonAmount` (0/1). They are CPU-blended A→B each frame, as are the night and sunset caps;
    - the stars sit behind a coherent uniform `If(starAmount > 0)`, so the other biomes skip the ~20 ALU;
    - the sun/moon is `mix(warm, moon, m)`, with corona ×`mix(1,.7,m)` and fade `mix(solarFade,1,m)`. At weight 0 or 1 this is arithmetically the old expression.
    - API for LW-3: `setSkyLookB(level)`, `setSkyBlend(w)`, `swapSkyLooks()`. None of it is wired yet.
    - Still slot-A only, chosen at creation: lights, ridges, sand palette, the ruins deck (`skywayMaterial` branch) and the brass. LW-3 must turn those into weights too.
    - Ordering constraint, commented in code: `skyColor` must stay the first operand of the final sum, so the shared temporaries (`sunDistance`, `sweep`, `cloudShadow`) are assigned before the star branch reads them.
  - **Precision:** a world-x `sin()` loses argument precision at large x, and some GPUs reduce large arguments poorly. The sand, wall, skyway and rock patterns now read `patternX = (positionWorld.x − origin)`, computed in the vertex stage as the varying `v_journeyPatternX`.
    - `origin` is a multiple of 2048 u, set from the rider x.
    - Each of the 12 x-frequencies gets a float64 phase `(f·origin) mod 2π` as a uniform. So `sin(f·x) = sin(f·p + φ)` with p < ~2300, and there is no seam when the origin steps. The uniforms are rewritten only on a step, about every 2048 u.
    - Origin 0 (the first 2048 u) evaluates exactly the old expressions.
    - No other journey file uses `positionWorld.x` in a `sin()`.
  - **Debug (`?debug` only):** `window.__JOURNEY_ENVIRONMENT__ = { setClockOffset(u), setSkyLookB, setSkyBlend, swapSkyLooks, snapshot() }`. The offset moves the clock only, not the world. It is removed in `dispose()`.
- **`tests/journey-environment.test.mjs` (new, 8 tests):**
  - identity with the old curve for d < 3255 in both cap sets;
  - clock and cycle count;
  - no factor jump over 4 cycles (max step < .0075 per u);
  - deep night → dawn at the wrap → full day, and the run start has no dawn;
  - ruins caps;
  - no allocation;
  - horizon colour (day = bottom exactly);
  - re-based `sin` equals direct `sin` at x up to 100k and across origin steps.

### Hooks / bumps for GameDirector
- **Required bump:** `runtime/World.js` `import { createEnvironment } from '../Environment.js?v=12'` → `?v=13`, then the usual cascade for `World.js` importers. `TimeOfDay.js?v=1` is new and imported only by Environment.
- **`package.json`:** add `tests/journey-environment.test.mjs` to `test:journey`. Today it runs only through `node --test tests/journey-environment.test.mjs`.
- **Fog hook:** none required, because Environment finds the scene through `camera.parent`. The optional explicit form, if the camera ever leaves the scene: in `World.updateEnvironment`, `state.environment.update(delta, state.x, state.camera, state.scene);`.
- Optional, for Particles/VFX: `environment.shared.dawnFactor` is available, for example to cool the dust colour at dawn.

### Tests performed
- `node --check` on Environment.js and TimeOfDay.js: OK.
- `npm run test:journey`: 108 pass, 0 fail. The new file: 8 pass.
- ESLint (the h2 config: no-undef, no-unused-vars): clean.
- `dotnet build -c Release --no-incremental`: 0 warnings, 0 errors.
- **Browser:** Release publish at `…/opencode/r1-env`, served on :5267 (my PID only, stopped afterwards), playwright-cli, 1280×720 plus 390×844.
  - Publish-folder-only preview patches, applied with a manifest-fixing script `r1-env-work/swap.py`:
    - `runtime/Simulation.js` reads `?startx=` to spawn at a real distance;
    - the old `Environment.js` was swapped in for the "before" captures.
  - **Console: 0 errors, 0 warnings in every run.**
  - Shots are in `…/opencode/r1-env-work/shots/`, before/after pairs for dunes and arches (ruins):
    - **start** (`*-start-*`): sky-region pixel diff meanAbs 0.000–0.006, max 1 LSB (cloud-drift timing). Whole frames differ only by camera and rider position. The stars are identical, so the uniform branch works.
    - **deep night** x 3080 (`*-night-*`): the sky is unchanged. Dunes: the fog now fades toward the night horizon (`#726574` instead of `#f6b68a`), so the backdrop and the ~14 % fog on the playfield are darker and cooler instead of warm-day-tinted. Ruins: nearly identical, because its palette is already violet.
    - **old snap point:** x 3470 → 3510 → 3700.
      - Before: blue night at 3470, then **full day at 3510**, the snap.
      - After: a rose dawn with the sun rising at 3470 and 3510, fading to day by 3700. Ruins: a capped dawn of .15, and the moon stays up.
      - Sky diff before/after at 3510/3700 is ≤ 6 LSB (both are day).
    - **debug clock** (`dunes-deepnight-offset`): `setClockOffset(3000)` forces night at x 60.
    - **blend API** (`blend-*`): the dunes sky went to 0.5 and then 1 of the arches look (stars and moon appear, fog `#c29497` then `#6d63a2`), then back to 0. No error. These shots were taken on the pause screen, which the script opened with Escape.
    - **portrait:** `dunes-dawn-portrait`, `arches-start-portrait`.
  - **Precision probe:** the grain term was amplified ×84 in publish-only copies (`grain-*-amp-*`).
    - At x 50k and 99k, stills look the same before and after. Stills cannot show temporal shimmer.
    - At **x 1 000 000**, the old shader loses the grain entirely (flat vertical banding), while the new one keeps the same clean waves as at x 2 (`grain-1000000-amp-{before,after}-crop.png`).

### Resource cost / benchmark
- Draw calls, textures and triangles are unchanged: dunes start 79 → 79; arches 74 → 73 (camera offset); textures 26 → 26; triangles within ±0.1 %. FPS 60 (vsync cap). Texture memory delta: 0 B.
- **Sky fragment ALU:**
  - Non-ruins biomes: about +12 ops (2 palette mixes, the dawn mix, the sun height term, 3 orb mixes) and one coherent uniform branch that skips the star block.
  - Ruins: the same +12 ops, and the star block cost is unchanged.
- **Sand/rock:** +12 scalar adds (phases), 1 extra varying float and 1 extra vertex subtract. No new programs per chunk: it is still one material each.
- **CPU:** `dayCycle` + `horizonColor` cost 67 ns per frame in a Node micro-benchmark. Zero allocations per frame. Pattern uniforms are rewritten about every 2048 u only.
- **Mobile:** not profiled on a device, and the headless 60 Hz cap cannot resolve the difference. PerformanceAgent should re-check the sky pass on a mid-range phone.

### Potential regressions / for review
- **ArtDirection:**
  - At night the fog now darkens the near playfield slightly: about 14 % fog at camera depth, toward a dark horizon instead of the day colour. The rider still reads clearly in the captures.
  - During sunset (t .32–.82) the fog takes the orange horizon glow.
  - In portrait at dawn, the low sun sits near the rider's height. This is the same placement as the existing sunset.
  - Please judge the dawn hue and its length (about 490 u).
- **Stale ETag risk:** only for preview patching. It does not affect the repo.
- At x ≥ ~1e6 the vertex geometry itself loses precision. That is outside Environment; a floating-origin rebase would be WorldGen/runtime work. Realistic runs stay under 100k.

### Remaining work
- GameDirector: the `?v=13` bump, and the `package.json` test entry.
- LW-3: per-slot weights for the deck, brass, lights, ridges and sand; a per-pixel sky blend with per-layer lead; Course wiring of `setSkyLookB`/`setSkyBlend`/`swapSkyLooks`.
- LW-4: fog density × visibility.
- A physical-phone profile.

---

## GAME-026 follow-up — ruins skyway deck readability + star lower edge (2026-09-25)

Task: fix two issues from ArtDirection's review. (1) In `arches-de-lune`, the aqueduct deck (the playable upper route) read as a thin dark line against the night sky. (2) Stars reached down to about 0.43 of screen height, close to the rider's head; raise the lower edge to about 0.5. Constraints: ruins only (the other three biomes unchanged), no new textures, no per-frame allocations. Code edits in `Environment.js` only; anything needing `Journey.razor.js` goes to GameDirector as an exact patch.

Changes (`wwwroot/js/journey/Environment.js` only):
- **Star band:** the lower edge moves from `smoothstep(0.42, 0.5)` to `smoothstep(0.5, 0.58)` (`RUINS_LIGHT.starBand`). In the captures, the lowest star sits at about 0.54 height on desktop and about 0.6 in portrait.
- **Ruins skyway material** (`if (ruins)` at creation; the other biomes keep the exact old node graph):
  - The colour runs front to back along `positionWorld.z`, which appears top to bottom on screen:
    - a pale moonlit stone `#c9c3e6` at the front;
    - a darker pier-family stone `#4f4566` on the face;
    - mixed at 0.8 over the sand colour, with the sand's own night tint reused so it dims with `nightFactor`.
  - `emissiveNode` has two terms:
    - a warm lantern lip, `accent × 0.5` over the front 0.16 u (warm = interactive);
    - `stone × 0.05` on the tread only.
  - Peak emissive is about 0.5 linear, below the bloom threshold of 1.15. No bloom was seen in the captures.
  - Contract: the gradient keys on the `buildSkywayGeometry` row z values, `-2.57 - row·.23`, stored as `RUINS_LIGHT.deckLipZ`. If those change, the gradient shifts but the tint stays.
- **New field** `environment.skywayFascia`: `0.55` in ruins, `0` elsewhere. It is a visual deck thickness for GameDirector's patch below. The field alone changes nothing.

**Integration needed (GameDirector, `Pages/Journey/Journey.razor.js`, `buildSkywayGeometry`):** the material alone is not enough, because the deck is only about 0.19 u (about 7 px on desktop) tall on screen. This patch drops the back row into a front face, tapered into the ramps so it never hangs below the ground. It adds no triangles or draws, and with `skywayFascia = 0` the floats are identical to today's, so the other biomes are unchanged. The file is at `/var/folders/kf/cqw7c6bs04n20twj9_xwlt6w0000gn/T/opencode/env2-skyway-fascia.patch`; a dry run against the current file succeeds and `node --check` passes.
```diff
     geometry.setIndex(indices);
+    // Environment-owned visual thickness (ruins only; 0 keeps the thin deck).
+    const fascia = state.environment?.skywayFascia ?? 0;
     for (let i = 0; i < position.count; i++) {
         const localX = position.getX(i) / 48;
         const x = from + localX * (to - from);
         const lip = i % rows;
-        position.setXYZ(i, x - from, pathHeight(x, 'skyway') - lip * .085,
+        const deck = pathHeight(x, 'skyway');
+        // The back row drops into a front face, tapered into the ramps.
+        const face = fascia && lip === 2
+            ? fascia * THREE.MathUtils.clamp((deck - terrainHeight(x)) / 1.5, 0, 1) : 0;
+        position.setXYZ(i, x - from, deck - lip * .085 - face,
             -2.57 - lip * .23);
```
Then bump `Environment.js?v=11 → 12` (the new material and field) and bump `Journey.razor.js` as usual. Collision is not affected: physics uses `pathHeight`, not the mesh.

Resource cost / benchmark (Release publish, Chromium via playwright-cli, `snapshot().render`):
- Draw calls: no change.
  - Ruins desktop, x 55/97/113/141: 84/84/78/82 on the upper route and 86/77/83 on the lower route. ArtDirection's pre-change numbers at x 97 were 86/88/85.
  - Portrait: 57–68.
- Triangles: identical by construction (same index buffer). 51 601–51 605 at x 97, patched or not.
- Textures: 26 → 26. Geometries: no change.
- FPS: 59–60 (vsync cap).
- Texture memory delta: 0 B.
- Shader: two `smoothstep`, two `mix` and one emissive multiply-add on deck fragments only, in ruins only. Mobile cost is negligible; the real-device profile of last pass is still pending.
- CPU: the patch calls `terrainHeight` about 49 times per skyway chunk build, in ruins only. Nothing per frame, no allocations.
- Four `uniform(Color)` values are created once per environment and freed with `skywayMaterial.dispose()`.

Tests performed:
- `node --check Environment.js`: OK.
- `npm run test:journey`: 89 pass, 0 fail.
- Browser: publish at `…/opencode/env2-pub`, served on :5233 (my PID only, stopped afterwards). `Journey.razor.js` was patched in the publish folder only (recompressed `.br`/`.gz`) to preview GameDirector's patch.
  - Upper route: held Space from x 57.
  - Lower route: tapped Space at x 57.
  - Console: 0 errors and 0 warnings in every run.
- Screenshots are in `/var/folders/kf/cqw7c6bs04n20twj9_xwlt6w0000gn/T/opencode/env2-shots/`:
  - Ruins desktop 1280×720 and portrait 390×844 (patched):
    - `ruins-fork-*` (x 54);
    - `ruins-deck-{96,112,140}-*`, on the deck;
    - `ruins-under-{96,112,128}-*`, lower route under the aqueduct;
    - `ruins-fork60-portrait`, `ruins-ramp66-portrait`.
  - Material only (current repo state, no patch): `ruins-deck-{96,140}-desktop-nopatch.png`.
  - Canyon regression: `canyon-{fork,under-112}-{desktop,portrait}.png`. They are visually identical to ArtDirection's `falaises-desktop-aqueduct-112.png`, and the thin deck there is unchanged.
  - Zoomed crops: `z-before.png` (ArtDirection's shot) and `z-after.png`.

Readability judgment:
- **With the patch**, the deck reads clearly as a stone slab route: a warm lip line on top, a pale-to-dark stone face, and darker stone against the pale lower sky. It ties visually to the piers and is readable on the deck, from below, and as the ramp rises at the fork, on both desktop and portrait.
- **Material only** (the repo today), it is better than before but still a thin rail: a warm top edge over a dark hairline. The warm edge helps; the thickness does not change. I would not call the route "clearly readable" without the patch.
- Portrait before the fork: the deck is off-frame until about x 60 (camera framing, which is not mine). The warm lip is the first cue.

Potential regressions:
- The smooth vertex normals give the face a slightly rounded, tube-like gradient. A flat-shaded look would need a material-only `flatShading` test, which I did not try.
- One pier stub (Scenery) overlaps the face near x 140 and shows as a dark oval on the deck. Its capital z of −2.54 is in front of the lip at −2.57, so this is ArtDirection's call.
- The deck crosses the moon halo and the top HUD at x ≈ 110 on the lower route. It stays readable, and HUD text stays on its panels.

Remaining work:
- GameDirector: apply the patch and the `?v=12` bump.
- QA: a pass with the night cap at its peak; a real mobile profile.
- ArtDirection: judge the lip warmth, the face value and the pier stub overlap.

---

## Previous: GAME-026 — `arches-de-lune` (ruins) lighting, moon, stars, brass

Task: add the per-biome lighting/sky pass from `.opencode/notes/agents/game026-spec.md` § « Lumière, ciel, brouillard, particules ». Existing three biomes must stay the same, the stars must cost only ALU (0 draw calls, 0 textures), no per-frame allocations, and the shared GLB 'Relic brass' emissive must be restored when the level is left.

Changes (`wwwroot/js/journey/Environment.js` only):
- Imports `biomeKind` from `./WorldSequence.js?v=9`. `ruins = biomeKind(level.id) === 'ruins'`. All constants sit in one frozen `RUINS_LIGHT` table.
- **Day/night caps:** `nightFactor = min(0.35, …)` and `sunsetFactor = min(0.15, …)` in `update()`. The cap is 1 in other biomes, which leaves the numbers unchanged. Particles read the capped `shared.nightFactor`, as intended.
- **Sky node graph:** built conditionally at creation time. Non-ruins biomes get the exact original expression; nothing is added behind a uniform branch. Ruins changes:
  - `cloudEnvelope × 0.5` (clouds halved).
  - Moon: the existing disc and corona tinted `#e9ecff`, with no `solarFade`, so the moon stays up at night. The corona is scaled ×0.7 so it does not wash out HUD text on the dark sky (a deviation from a plain tint; revert if ArtDirection prefers).
  - Stars: screen-space cells, 96 per screen height and aspect-corrected. A `fract(sin(dot))` hash, threshold 0.985. Each lit cell holds one jittered soft point (radius about 0.17 cell). Twinkle `0.8 ± 0.2`, so it stays in 0.6–1.0. They show in the `0.42 → 0.5 … 0.88 → 0.95` height band and are masked by the moon halo and by `cloudShadow`. Colour `#dfe3ff` ×0.85. Cost is about 20 ALU ops per sky fragment, with no textures and no extra draws.
- **Lights:** the hemisphere light is `#b4acec / #6a4a2e` with base intensity 1.2 (night still subtracts `0.7·nightFactor`, so the minimum is 0.955). The directional light is `#cdd2ff` and its intensity is scaled ×0.65 (the multiplier is 1 elsewhere).
- **Relic brass:** `applyBiomeMaterials(assets)` walks the loaded GLB scenes once at level load. For each material named `Relic brass` (one shared instance, used by pickups, lanterns and stele bands), it saves the pristine `emissive`/`emissiveIntensity` once in `material.userData.journeyBaseEmissive` and sets `emissive = accent × 0.45` (linear), intensity 1. `resetBiomeMaterials()` restores those values, and `dispose()` calls it first. The one-time pristine snapshot makes overlapping or repeated applies safe. Non-ruins environments never touch the material. `createEnvironment` also accepts an optional 4th argument `assets` that triggers the apply.
- The returned object gains `applyBiomeMaterials`, `resetBiomeMaterials` and `biome` (`'ruins'` or `'default'`). No other API changes.

**Integration needed (GameDirector, `Pages/Journey/Journey.razor.js`):**
1. Replace line ~276 with `state.environment = createEnvironment(level, state.stage.clientWidth >= 1200 ? 4096 : 1024, state.assets.sky, state.assets);`. Until then brass is not lit; everything else works.
2. Bump the import to `Environment.js?v=11`.

Dispose/reset is already covered by the existing `clearScene()` → `state.environment.dispose()`.

Files modified: `Environment.js`, this report. `Scenery.js`, `Landmarks.js`, `Journey.razor.js`, `WorldSequence.js`, `Assets.js`, the JSONs and `package.json` were not edited.

Coordination: WorldGenerationAgent's `biomeKind()` is used read-only. AssetAgent: the GLB material name `Relic brass` is the contract, so renaming it breaks the glow silently. ArtDirectionAgent: `Scenery.js` did not crash for this level in this build (at the time of testing). Please judge the halo size and star density.

Resource cost / benchmark:
- Scene: Chromium via playwright-cli, 1440×900, publish build on :5232, same seconds after start, `__JOURNEY_DIAGNOSTICS__`, the original `Environment.js` swapped in only in the publish folder.
- Arches draw calls:

  | Build | Draw calls, x 46–75 |
  | --- | --- |
  | Original | 80, 80, 83, 81, 81, 82 |
  | New | 83, 80, 81, 80, 81, 82 |

  Triangles were equal within about 0.5 % (x offsets). Textures 26 → 26. FPS 60 → 60 (vsync cap).
- Canyon (non-ruins) draw calls, triangles and textures were identical, and the screenshots match visually.
- Texture memory delta 0 B. No new geometry, material or uniform per chunk. Two extra `Color` uniforms and one `Color` per environment. No per-frame allocation (the caps are `Math.min`).
- Mobile: the sky shader does about 20 more ALU ops per fragment on the full-screen sky plane in ruins only. A headless 60 Hz cap cannot resolve that, so a physical mid-range phone profile is still needed before release.

Tests performed:
- `node --check Environment.js`: OK.
- `npm run test:journey`: 83 pass, 0 fail.
- Browser `/journey?debug`, publish build. A temporary patch in the publish folder only passed `state.assets` and exposed `state` for inspection. Results:
  - Arches desktop, in play and with the night cap forced through a wrapped `update` offset (+2900 m): `nightFactor` 0.35, hemisphere 0.955, sun 1.04. The sky stays violet and blue, not black. The brass shards read warm against the cool decor.
  - Portrait 390×844 at the night cap.
  - Switching arches → dunes through the UI: brass emissive back to `000000`, intensity 1. Hemisphere `ffe1a0` ×1.35, sun `fff2d4` ×2. No stars.
  - Console: 0 errors, 0 warnings.
- Screenshots in `/var/folders/kf/cqw7c6bs04n20twj9_xwlt6w0000gn/T/opencode/env-shots/`:
  - Arches: `arches-desktop-play.png`, `arches-desktop-nightcap.png`, `arches-portrait-nightcap.png`, `arches-desktop-menu.png`.
  - Reset check: `dunes-after-arches-play.png`.
  - A/B pairs: `new-canyon.png` / `orig-canyon.png` and `new-arches.png` / `orig-arches.png`.

Potential regressions:
- The moon halo is large on a dark sky (existing sun geometry). The notice toast can sit inside it but stays readable on its dark panel.
- Stars reach about 0.43 of screen height, close to the rider's head on desktop. They are faint, but ArtDirection could raise the lower band edge to 0.5.
- The `sin`-hash in f32 is fine on WebGPU. On a WebGL2 fallback with mediump it could band; watch for this.
- The emissive is in linear space (sRGB `#b38956`). The bloom threshold is 1.15, so it does not bloom.
- The HUD overlay dims the menu; the stars show there too.

Remaining work:
- GameDirector: the one-line hook plus the `?v=11` bump.
- QA: the fork and aqueduct captures, and the spec's +8 draw-call budget versus the canyon at the same x.
- PerformanceAgent: a physical mobile frame-time check.
- Optional per-level fog density (lives in `Journey.razor.js`).

---

## Previous task — distant ridge depth separation

Task: add depth separation to the three existing distant GLB ridges without new geometry or textures and without per-chunk materials.

Changes: `Environment.js` now creates three palette-derived, fogged MeshBasicNodeMaterials, one per distant ridge layer. `Scenery.js` accepts an optional sixth `environment` argument. Ridge positions, GLB geometry and deterministic placement are unchanged. The three materials are flagged `sharedJourneyAsset`, and `Environment.dispose()` disposes them. **Integration needed:** pass `state.environment` as the sixth argument of `createSceneryChunk`.

Cost: 0 added draws, triangles or texture bytes, and three environment-scoped materials. Tests at the time: `node --check`, `npm run test:journey` (26 passed). No browser validation in that session.

## 2026-11-21 — Echo v2 : météo et ciel vivants

Changements : `Weather.ts` (cycle pur), `WeatherView.ts`, `Clouds.ts`, `RainMap.ts`, `Rain.ts`, `Wetness.ts`, `Impostors.ts` ; branchements dans `Dressing.ts`, `Pbr.ts`, `Terrain.ts`, `Nature.ts`, `WaterMaterials.ts`, `Props.ts`, `BrinLook.ts` ; option « Météo » (`Bindings.ts`, `MenuFields.ts`). Détail : `docs/echo/niveau-foret.md` (« Météo et ciel vivants »).

Coût : +1 rendu orthogonal de la scène (surcharge de matière) toutes les 2 à 6 images pendant la pluie ou tant que c'est mouillé, +2 calculs GPU par image sous la pluie, +2 appels de dessin (traits, éclaboussures), +1 dôme de nuages ; imposteurs : 2 appels au lieu des silhouettes croisées, atlas 4 × 1024² RGBA8 (16 Mo) ; carte de hauteur 512² demi-flottant + tampon 1 Mo. Limite des 16 textures par étape : la matière du terrain y était déjà, d'où le tampon des hauteurs (stockage) et les ombres de nuages calculées (sans texture).

Vérifié : typecheck, lint, test:echo2 (106/106), build ; captures pluie et beau temps. Reste : ombres des nuages peu visibles sur captures fixes ; mesures bruitées (machine partagée).

## 2026-11-22 — Habillage du Royaume des Sources (agent environnement)

Fait :
- Générateur pur `KingdomDress.ts` (+ `KingdomClear.ts` zones libres lues dans la salle, `KingdomAccents.ts`
  compositions, `Biomes.ts` frontières organiques et identité par quartier). Collisions `hidden` pour le solide.
  Branché par une ligne dans `Kingdom.ts` (`dressKingdom(room)` en fin de `buildKingdomPlan`).
- Densité décor (outil densité) : Gué 964, Gorge 793, Haut-Bois 1129, Lac 575, Ruines 824, Prés 1352, Pic 720,
  Grottes 1139 / 10 000 c² (R9 ≥ 400 tenu partout). Tests de jeu du royaume inchangés par l'habillage.
- Rendu : `Flora.ts` (instanciation en flux autour de la caméra, LOD feuillage éclairci, silhouettes au loin),
  `Species.ts` (8 essences), `KingdomShapes.ts`, `Monuments.ts`, `ReliefGrass.ts` (herbe GPU sur relief),
  `GroundMaps.ts` + `ReliefLayers.ts` (sol en couches par quartier, ≤ 16 échantillonneurs), peaux des boîtes `cliff`
  (`Biomes.solidSkin`, `Terrain.ts`). Feuillus numérisés `tree_small_02` / `island_tree_01` (type `oak`, `Props.ts`
  modèle entier, tronc en collision `PropShapes.scannedTrunk`).
- Bug bloquant corrigé : sol « miroir » = programmes du relief > 16 échantillonneurs (tuile non compilée → l'eau
  dessous). Budget lu au démarrage (`Warmup.ts`, limite des échantillonneurs). `Relief.ts` : `mean()` remplacé par
  des constantes.
- Ressources : 6 textures promues core (+286 Mo, dont 219 Mo de 4K), JPG de repli 1K régénérés.

Reste : arbres numérisés pour les autres essences (saule, cyprès, automne : payant, décision utilisateur) ; imposteurs
recuits depuis les arbres numérisés (`Impostors.ts`, agent rendu) ; herbe en cartes numérisées (attend grass_medium_*) ;
ruines/tours en pièces modulaires (`modular_fort_01`) ; étagères de l'arbre géant sculptées ; grottes (sol numérisé) ;
à-coups de compilation du relief à la première vue d'une combinaison (13 programmes) ; i/s à remesurer seul.
