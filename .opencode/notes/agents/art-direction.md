# ArtDirectionAgent

## Echo v2 : charte des matières, Brin et objets de jeu au niveau du décor numérisé (2026-11-21)

**Tâche :** unifier les matières (Brin, objets de jeu, créatures, objets fabriqués) avec le décor PBR Poly Haven.
**Audit :** Brin = une palette 8 × 4 (KayKit recoloré) : zones relevées par case UV ; Ronceur = textures d'Echo v1
(bleu, ORM) ; objets en primitives lisses « jouet » (Standard), lanternes en MeshStandardMaterial.
**Décisions :** charte `docs/echo/matieres.md` + `Materials.ts` (familles, `bumpNormal` procédural de Mikkelsen,
`footprint` anti-scintillement, `backlight`, `subsurface`, `rim`, verre simulé / transmission ultra).
**Fichiers :** `Materials.ts`, `BrinLook.ts`, `PlayLook.ts`, `PropLook.ts` (nouveaux) ; `Hero.ts`, `PlayKit.ts`,
`PlayView.ts`, `PickupView.ts`, `Ambience.ts`, `Terrain.ts`, `Crafted.ts`, `Nature.ts`/`NatureKit.ts` (bac
« planks »), `View.ts` (1 ligne).
**Mesures :** haute 104-108 → 109-111 i/s ; ultra 59-61 → 56 (transmission). Corrigé au passage : NaN de
`twinkle.pow(4)` (taches blanches dans le halo).

---

## Blender foes: Ronceur, Carapace, Tireur, Luciole, Gardien-racine, shots (2026-10-02)

**Task:** model and animate the five enemies and the two projectiles as real GLBs (`tools/blender/foes.py` -> `wwwroot/models/journey-next/*.glb`). Original designs only (script header documents them).

**Audit before changing:** the 2D `Art.js` foes carry the concepts (slate-blue shell + coral crest, domed studded shield, seed-pod trumpet, thorned amber orb, bark golem). Palettes kept: slate/coral/amber/cream-gold, warm = threat accents (eyes, crest, studs, nozzle), cool = bodies. Readability test at 45 px/m on forest green and night navy (`foes-45px.png`): all five read by silhouette.

**Decisions:** painted lit gradients + deterministic AO in vertex colours; 2-5 draw calls per creature; "popper" parts (spark star, charge orb, veins, dizzy sparkles) are authored at 1/60 and scaled by their bone only inside the clip that needs them. Telegraph/guard/stun states are unmistakable by shape change (inflated bulb + glowing orb, gold spark burst, drooping shield + orbiting sparkles, arms overhead + blazing eyes, slumped + closed eyes + sparkles), not by colour alone.

**Files:** `foes.py` (build), `foes_check.py` (pure-Python GLB sanity checks: clip names/lengths, closed loops, rotation jumps, budgets, box fit).
**Tests:** `python3 tools/blender/foes_check.py` OK; `npm run test:journey`, `dotnet build -c Release`, `node tools/journey-versions.mjs` run by this agent (see final report). Triangles: ronceur 2376, carapace 3494, tireur 3178, luciole 2058, gardien 9590, shots 1364.
**Caveats:** Raise/Slam arms exceed the 3.1 m box by design (telegraph pose); `Slam` fists reach x = +1.7; Wave/Seed origin = centre of their box.

---

## R4 polish: cohesion review of the 5 biomes, weather, wildlife and interactives (2026-09-25)

**Task:** review how the five biomes (dunes, canyon, oasis, ruins, aube-retrouvée), weather, wildlife, rails, thermals and memory bells read against the rider and route. The rule is **warm = interactive, cool = decor**. Fix what I own (`Scenery.js`, `Landmarks.js`, `Rider.js` colour/material only) and skip the ridge copies when `environment.parallaxMeshes` is set. For files I don't own, give concrete proposals.

**Audit before changing**
- **Level JSONs:** the level palettes are coherent and distinct. dunes = warm day, canyon = rose, oasis = teal dusk, ruins = lavender night, aube-retrouvée = nacre. Every `skyBottom` is lighter than its `groundColor`, so the rider always has a light band behind them. I propose no JSON change.
- **GLB audit (`scenery.glb`):** one material, `Relic brass`, is shared by the relic pickup **and** 8 decor families: DesertBanner, CanyonStela, OasisLantern, OasisGarden, OasisFlower, DesertBalloon, OasisSanctuary and WindStreak.
  - The environment lights that material in ruins (`brass`) and in every storm (`beacon`).
  - So decor lanterns and flowers glowed exactly like relics, precisely when visibility is lowest. **This was the biggest readability bug.**
- **Sandstone landmarks** were identical in every biome. In the teal oasis and under the ruins moon, the orange rock was the most saturated warm mass on screen, louder than the relics (capture 03).
- **Route silhouette:** the camera is orthographic, so landmark and prop tops at z −8..−16 draw at the same screen height as the deck. Hoodoos and palms crossed the skyway ramps, and the upper route read as a line drawn over rock (captures 01 and 03).

**Changes (my files)**

`Scenery.js`
- **Ridge copies skipped** when `environment.parallaxMeshes` is set. That is 3 throwaway `Mesh` per chunk build fewer. `World.stripDistantRidges` becomes a no-op.
- **`prepareDecorBrass(assets.scenery)`** runs once per loaded asset and is idempotent.
  - Decor templates get one shared matte **verdigris "Decor bronze"**: linear (0.30, 0.36, 0.33), metalness .2, roughness .72, no emissive. It reads as old, dormant metal that belongs to the forgotten stone.
  - It is applied **on the templates**, so the clones share it, and the pipeline keepers (which traverse `assets.scenery`) prewarm it.
  - Colour is a uniform in three's material cache key, so it shares the brass pipeline.
  - These keep the living brass: `Relic`, `WindStreak`, and the fork markers `DesertBanner_00/06/09`, `OasisLantern_03` and `CanyonStela_04`, because they telegraph the route choice.
  - Because the environment only collects materials named `Relic brass`, decor is no longer lit by ruins or storms.
- **`RELIC_GLOW`:** the relic's brass gets a faint warm self-glow in every biome, colour (1, .7, .34) at intensity .28.
  - If the environment already captured `journeyBaseEmissive`, only that pristine value is redefined, so the ruins or storm lighting that is live is never overwritten.
  - At .28 the glow stays below ruins' own glow (accent × .45 at intensity 1) and below any bloom threshold.
- **Deck clearance for tall props (`DECK_CLEARANCE = 1`, `deckFloor`, `PROP_TOPS`, `PROP_MIN_FIT = .55`):**
  - Under a skyway, a large prop shrinks uniformly so its top stays at least 1 u below the lowest deck over its width (3 samples).
  - If it would have to shrink below 55 %, it is left out. This check runs before the clone, so there is no waste.

`Landmarks.js`
- **`LANDMARK_TINTS`:**
  - oasis ×(0.5, 0.74, 0.95), weathered blue-grey limestone;
  - ruins ×(0.6, 0.72, 1.12), moonlit lilac;
  - desert, canyon and aube keep their authored sandstone, which is their identity.
  - Tinted materials are one clone per (source material, biome) in a WeakMap, shared by every chunk and marked `sharedJourneyAsset`.
- **Deck clearance:** a formation under a skyway sinks behind the terrain until its top clears the deck by `DECK_CLEARANCE`. If less than `MIN_VISIBLE = .9` u would remain visible, it is left out.
  - At `MIN_VISIBLE = .5`, a sunk stub at a ramp foot read as a crate on the lane (capture 05). That value was rejected.
  - Placement outside skyways is unchanged.
- **Removed per 120 chunks:** dunes 840 → 766, canyon 840 → 762, oasis 480 → 450, ruins 600 → 549.

`Rider.js` (colour/material only)
- **`SCARF_GLOW = .16`:** the scarf gets a self-glow in its own colour, and it follows cosmetics (`setCosmetics`).
- The scarf is Ysé's signature line. In captures 04 and 09 (ruins night and portrait) it now reads as a warm streak, and the daylight look barely changes.
- The coat is unchanged. It reads by value against the always-lighter lower sky. A tint change would break the outfit cosmetics bands.

**Benchmark:** `snapshot().render`, Development server on :5291, Chromium, 1280×720.
- Draw calls: oasis 83 @ x 57, canyon 79 @ 79, dunes 78 @ 76, ruins portrait 64 @ 79. These are within the GAME-026 table (±6, different frames).
- Materials added per session: 1 decor bronze plus ≤ 4 landmark tints. No per-frame work or allocation.
- Chunk build cost (Node stub harness, 120 chunks): 0.015–0.038 ms per chunk.
- Console: 0 errors and 0 warnings.

**Captures** are in `$TMPDIR/opencode/art-r4/`, 10 of 10 used:

| # | File | What it shows |
| --- | --- | --- |
| 01 | `01-dunes.png` | before |
| 02 | `02-canyon.png` | before |
| 03 | `03-oasis.png` | before |
| 04 | `04-ruins.png` | before, with the new decor bronze already applied |
| 05 | `05-oasis-after.png` | after |
| 06 | `06-canyon-after.png` | after |
| 07 | `07-oasis-night.png` | oasis with `setTimeOverride('nuit')` |
| 08 | `08-aube-retrouvee.png` | dunes with `adoptLevel(aube-retrouvee)` and the 'aube retrouvée' time |
| 09 | `09-ruins-portrait.png` | ruins, portrait 390×844 |
| 10 | `10-dunes-after.png` | after |

**Visual judgment** (honest)
- *Better:*
  - The canyon and dunes decks now arch clearly above the hoodoos (06 and 10).
  - Oasis landmarks recede in blue-grey, and the pink pillar that crossed the ramp is gone (05).
  - Relics read cream-gold in every biome.
  - Decor lanterns, banners and gardens no longer glow like relics.
  - The scarf carries the rider at night (09).
- *Still weak, and not in my files:*
  - The non-ruins skyway is a 1–2 px hairline (01, 02, 03, 06 and 10). This is the biggest remaining route-silhouette problem (P1).
  - The oasis night has no stars or moon, so it is a flat blue (07).
  - Relics at night are dim tan (07).
  - Dunes and canyon coats read grey-mauve in haze (01/02), which is where a rim light would help.
  - Canyon hoodoos under the arch still fill the space between the two lanes. It is tolerable because the deck is clear of them.
- *Rejected (clutter or identity):*
  - A warm glow on ruins decor lanterns ("Cour des lanternes" mood), because it breaks warm = interactive.
  - Recolouring the desert and canyon sandstone.
  - Any extra foreground silhouette near the lane.
  - Turning rider fog off. In clear weather the rider takes 13 % fog and at worst 32 % (vis .45). That keeps cohesion.

**Proposals for GameDirector to route** (file, constant, old → new, why)

**P1** · `Environment.js` `writeLook`
- **Change:** `look.fascia = ruins ? RUINS_LIGHT.deckFascia : 0` → `ruins ? RUINS_LIGHT.deckFascia : 0.3`.
- **Also required:** `runtime/World.js` `sequenceFascia` must stop returning 0 for non-ruins. Use `environment.skywayFasciaFor(level)`.
- **Why:** the ruins deck (fascia and warm lip, 04/09) is the only upper route that reads as a surface. Elsewhere the upper route is a hairline at 1280×720 and in portrait.
- **Performance:** no cost (same vertices).
- **Owners:** Performance / Environment.

**P2** · `runtime/World.js` `THERMAL_DUST`
- **Change:** oasis `0xdff3f1` → `0xf4ecd8`; ruins `0xdcd8f4` → `0xefe4d6`.
- **Why:** thermals are interactive. The mint oasis haze shares the firefly hue (`Wildlife.js` firefly `0x9ff5c8`), and the lavender ruins haze merges with the moonlit sky. A warm white stays additive-pale and far less saturated than relic gold.

**P3** · `Environment.js` weather beacon (line ≈749)
- **Change:** `beaconWeight = beacon` → `Math.max(beacon, quantize(nightFactor * 0.4))`.
- **Why:** relics lose separation at full night (07). The beacon now only lights relics, fork markers and wind streaks (see Decor bronze), so this is safe.

**P4** · `Environment.js` `writeLook`
- **Change:** `look.starAmount = ruins ? 1 : 0` → `ruins ? 1 : kind === 'oasis' ? 0.6 : 0`.
- **Condition:** EnvironmentAgent must first confirm that `starLight` is night-gated.
- **Why:** the "Palmeraie nocturne" and "Rives des lucioles" moods have no stars; the oasis night is a flat blue (07).
- **Cost:** ≈20 sky ALU in oasis only.

**P5** · `runtime/HudView.js` / hint band (UiAgent)
- **Problem:** in 2 of 5 fresh starts (03, 04), the hint read "…TOURNER EN L'AIRAPPUYER · APPUYER · EN L'AIR, APPUYER POUR TOURNER". Two hint variants were joined without a separator right after Start.
- **Why:** a copy/consistency bug.

**P6** · `runtime/World.js` `stripDistantRidges` and its call
- **Change:** delete them once this Scenery version ships (now a no-op).

**P7** · Rider rim light (living-world §3, AnimationAgent/Environment)
- **Proposal:** a fresnel × sun-colour rim on the coat at sunset and dawn.
- **Why:** it is the only clean fix for the grey-in-haze coat (01/02) without touching the cosmetic luminance bands. It cannot be done as a colour tweak.

**P8** · `runtime/Wildlife.js` caravan `lantern: 0xf2dcb0`
- **Status:** watch, no change.
- **Why:** it is warm, but it lives on the far layer. If QA ever sees the caravan inside the lane band, change it to `0xd9dcea`.

**Files modified:**
- `wwwroot/js/journey/Scenery.js`
- `wwwroot/js/journey/Landmarks.js`: now imports `Scenery.js` for `deckFloor`/`DECK_CLEARANCE`
- `wwwroot/js/journey/Rider.js`
- this report
- `node tools/journey-versions.mjs` rewrote the import hashes in `Journey.razor(.js)`, `Render`, `Simulation`, `World` and `Network` (hash lines only).

**Tests:**
- `node --check` passes on all three files.
- `node tools/journey-versions.mjs`: up to date.
- `npm run test:journey`: final run 294/294 pass. A mid-session run had 3 transient failures in combo, music and story, from other agents' work in flight; none of those suites imports my modules.
- A stub harness checked the decor-bronze swap (signal names keep brass; idempotent) and the ridge skip (9 → 6 children).

**Potential regressions:**
- Skyway spans in every biome have fewer or smaller background masses. This is intended.
- The random prop variant `OasisLantern_03` keeps brass, because it shares the fork-marker template.
- Wind streaks gain the faint relic glow, because they share the relic's material.
- The GAME-026 byte-identical placement hash no longer holds inside skyways. Outside skyways placement is unchanged.

---

## GAME-026: ruins scenery for « Les arches de lune » (2026-09-25)

**Task:** fix the crash when `arches-de-lune` is selected (`Scenery.js` had no `palettes.ruins` / `landmarks.ruins`). Then wire the spec's ruins scenery: the act-mood palette, the `RuinsMoonGate` hero, instanced aqueduct piers, step-edge cairns, the default fork marker, and 6 lower landmark slots. Existing biomes must render identically, and nothing may allocate per frame.

**Changes**

`Scenery.js` now imports `./WorldSequence.js?v=9` and adds `biomeKind` and `skywayHeight`.
- **Palette `ruins`:** `DesertShrine`, `CanyonColumn`, `CanyonArch`, `OasisLantern` (families 0–3, one per act mood; Veille des étoiles wraps to the shrine), then `DesertArch`, `DesertCairn`, `CanyonRib`, `OasisStone`.
  - Every name was checked in `scenery.glb`.
  - Lanterns sway through the existing `OasisLantern` rule.
  - `choice()` falls back to the desert palette for an unknown kind.
- **Hero:** the `landmarks` table now holds `[node, scale, fallback, fallbackScale]`.
  - Ruins uses `RuinsMoonGate` ×1.4 at act x = 20, z −10, rotation 0. If the node is missing it falls back to `CanyonArch_11` ×2.4; this fallback was tested with a stub.
  - Because of lap drift, the gate sits on `min(h(x−3), h(x), h(x+4)) − .35` so neither plinth floats on a step.
  - The other biomes keep their node at ×1.75 with the same y.
- **Aqueduct piers** (`addAqueductPiers`, ruins only):
  - One `InstancedMesh` per chunk that holds at least one pier. Act-local positions are 86, 98, 110, 122, 134 and 146. Since chunks are 48 u and acts 240 u, chunks line up with acts: 1, 4 and 1 piers.
  - Transform: x, `ground − .65`, z −3.1, scale (1.12, skyway − ground + .6, 1.12). The capital therefore tucks 0.05 under the deck's front lip and never pokes above the running surface.
  - Width is 1.12× the asset (≈0.83 u). At 1.0 the columns read as thin wires at 1280 px.
  - Geometry and material are the shared GLB instances, marked `userData.sharedJourneyAsset` (Assets.js already does this; the mark is repeated defensively). `disposeObject()` therefore skips them. It still dispatches `'dispose'` on the InstancedMesh, which frees its render-object and instance-buffer data, the same path the pebbles already use.
  - A module-level scratch `Object3D` is used, and `computeBoundingSphere()` runs once at build time.
- **Step-edge cairns** (`addStepCairns`, ruins only):
  - `DesertCairn` at lap·length + {13, 67, 87, 151, 173}, y = ground − .08, z −3.6, scale .45, with a small deterministic yaw.
  - Cairns follow laps (232 u), not acts.
- **Fork marker:** a `forkMarkers` table (desert → banners, canyon → `CanyonStela_04`). Any other kind, ruins included, gets the default `OasisLantern_03`. `worldAct` is now called once per marker instead of twice.
- **`animateScenery`:** removed the per-chunk `?? []` fallback allocation. The logic is unchanged.

`Landmarks.js` now uses `biomeKind` and a `layouts` table: desert/canyon 8 slots (skip 3), oasis 5 (skip 2), ruins 6 (skip 2, the slot the hero would crowd).
- Ruins formations lie on their side as **fallen pillars**: `rotation.z = π/2`, scale (.75, 1.1, 1)·s, y = ground − .25 + .45s. Their top is at most ≈1.5 u above the ground, against ≈3.5 u for desert hoodoos.
- **Rejected in screenshots:** an upright squash, first (1.55, .72, 1.2) then (1.4, .8, 1.2). Both read as a flat slab on a stem, a "mushroom table", which is exactly the clipped-slab look to avoid. The fallen version reads as boulder or column-drum rubble and leaves the sky open.

**Regression proof:** a Node harness stubs `three/webgpu` and runs the verbatim pre-change `Scenery.js`/`Landmarks.js` against the new files. For dunes, falaises and jardins over chunks 0–119 (6,216 transforms, names and animated counts), both give the same SHA-256 `e14ce6c8…`. The existing biomes' placement is byte-identical.

**Benchmark:** `snapshot().render.drawCalls`, Release publish, Chromium, fresh profile, same script, lower route taken by a tap at x = 58.

| x (desktop 1280×720) | ruins | falaises | dunes |
| --- | --- | --- | --- |
| 9 (start) | 67 | 70 | 71 |
| 53 (fork) | 82 | 86 | 84 |
| 97 (under deck) | 86 | 88 | 85 |
| 113 | 77 | 88 | 84 |
| 129 | 83 | 84 | 84 |

- Portrait 390×844, ruins vs falaises: 58/62, 69/69, 67/70, 57/61, 66/64.
- Worst delta is +2, within the ≤ +8 budget.
- FPS was 59–60 throughout on this machine. Triangles are within ±2k of falaises.
- **Streaming:** ruins renderer geometries 61 → 84 → 101 at x 100/340/580, against 66 → 82 → 90 for falaises. Textures stay at 26.
  - The growth comes from shared template variants rendered for the first time. Ruins mixes 4 numbered families drawn from 3 biomes, so it has more unique templates.
  - The pier and cairn code creates no geometry.

**Visual judgment** (honest):
- *Good:*
  - Piers read clearly as a colonnade carrying the deck, and the capitals sit under the lip.
  - The moon gate (ring with the missing voussoir, fallen stone) is original and strong at the start, below the moon disc and away from the lane.
  - The fallen-pillar rubble keeps the sky open.
  - Cairns are subtle, small step cues.
  - Nothing opaque sits in front of the rider: piers are at z −3.1, cairns at −3.6, fork markers at −3.8, props at −4.7 or deeper, and the rider at z 1.
- *Weak or not mine:*
  - The skyway deck still reads as a thin dark line against the night sky. It is `Journey.razor.js` geometry with the Environment material. A lighter or thicker lip would help the aqueduct read.
  - Brass emissive on the lanterns was not visibly warm in captures (EnvironmentAgent).
  - In portrait the gate is outside the frame at the start, because the camera is narrow; it scrolls in later.
  - The chunk-0 terrain's left edge is visible at the start in every biome (pre-existing).
  - The coat against the lavender sky is readable but modest.

**Files modified:**
- `MudBlazorWebAppJeremyEtu.Client/wwwroot/js/journey/Scenery.js`
- `MudBlazorWebAppJeremyEtu.Client/wwwroot/js/journey/Landmarks.js`
- this report

Environment, Journey.razor.js, WorldSequence, JSON, assets and package.json were not touched.

**Dependencies and coordination:**
- **GameDirector** must bump `Scenery.js?v=18 → 19` and `Landmarks.js?v=4 → 5` in `Journey.razor.js`. Otherwise cached clients keep the crashing module.
  - Both files import `WorldSequence.js?v=9`. Until Journey.razor.js/Terrain.js move to v=9 as well, two module instances load. That is harmless because the functions are pure.
- **EnvironmentAgent:** the night caps, stars and moon were live in the captures, and I judged only my parts. Deck contrast is a candidate for the Environment skyway material.
- **UiAgent:** no CSS touched. The HUD notice and hint band do not overlap any of the new props.

**Tests performed:**
- `node --check` on both files: OK.
- `npm run test:journey`: 83/83 pass.
- The regression hash above.
- Release publish served on :5231 (my PID only, now stopped), checked with playwright-cli on `/journey?debug`:
  - Console: 0 errors and 0 warnings across all runs.
  - Arches selects, starts and streams to x = 580 with no crash.

Screenshots are in `$TMPDIR/opencode/art-shots/`:
- `ruins-{desktop,portrait}-{start,fork,aqueduct-96,-112,-128}.png`
- `ruins-desktop-act1-340.png` (skyway line, Cour des lanternes)
- `falaises-*` and `dunes-*` for regression and comparison

**Potential regressions:**
- The 1.12 pier width deviates slightly from the spec's (1, h, 1).
- Stone strata stretch on tall piers (asset caveat, barely visible).
- Cairns and piers drift apart by 8 u per lap by design.
- Unknown level ids now use `biomeKind`'s exact table, so the desert layout applies. Previously `includes('jardins'|'falaises')` was used. No such level exists.

**Remaining work:**
- GameDirector import bumps.
- QA capture with the night cap at its peak, and on real mobile or WebGL-fallback devices.
- Optionally strengthen the deck silhouette (director or Environment).
- Consider lighting the lantern brass once Environment's emissive lands.

---

## Previous: procedural sky depth (2026-09-24)

Replaced the faint cloud bands in the TSL sky with two slanted, drifting stroke scales. The shade comes from the palette's `skyTop` (up to 32%) and the edge from `skyBottom` (7.5%). The strokes are masked to the mid-sky, kept clear of the sun and faded at night. No new draws, textures or uniforms. `Environment.js` (sky nodes only) was modified. `node --check` passed and 26/26 tests passed at the time. Pending then: device screenshots for all biomes and times of day, and GPU profiling on mobile.

## Foes HD rebuild: tireur + luciole + shots + gardien v2 (2026-10-02)

Rebuilt the four remaining v1 (vertex-colour) enemies in the Sile-style textured pipeline
(`tools/blender/foes.py` + `foes_lib.py`: bmesh parts, packed 1024² atlas — 2048² gardien,
procedural baseColor/height→normal/ORM/emissive, Cycles AO with warm shadow tint, glTF PBR
WebP, `extras.noOutline` on eyes/glow/wings). Ronceur/carapace (previous session) untouched.
Every existing node/bone/clip name and length kept; only ADDED luciole antL/antR + gardien
toadstools/teeth/chin. Fixed the three known weaknesses: gardien got a protruding
muzzle + open mouth disc + upper/lower teeth + chin; tireur rosette is now 12 broad cupped
leaves in two tiers + sprouts; the Wave is a closed solid horn (slim blade + echo + hot
crest tube) that reads as a crescent face-on, edge-on and from behind.

**Files (all in `wwwroot/models/journey-next/`):** tireur.glb 641 KB / 12 046 tris
(bones root stem1 stem2 bulb nozzle eyeL eyeR browL browR leafA leafB glow flash veins;
Idle 36 / Telegraph 18 / Fire 1–11), luciole.glb 560 KB / 8 596 tris (+antL antR,
translucent veined wing membranes; Idle 12), shots.glb 210 KB / 4 076 tris (nodes
Seed/Wave; Spin 20 / Ripple 24), gardien.glb 1.82 MB / 32 126 tris (20 bones;
Walk 36 / Raise 24 / Slam 1–13 / Stun 30 / Idle 48). Budgets: ≤18k small, ≤45k gardien,
≤6k shots; ≤2.5 MB (gardien ≤4.5 MB). `foes_check.py` SPEC updated to v2 (budgets +
textured-PBR checks instead of COLOR_0); `foes_lib.py` gained static group joins +
node-level `obj_loop`/`export_static` for shots.

**Validated in the real renderer** (Models.js instantiate + Look.js toon/outline/rim,
port 5332, session foes2, sheets `foes2-{tireur,luciole,seed,wave,gardien}*.png`):
bulb ribs/freckles, trumpet + throat, inflation + orb-in-bell telegraph, starburst fire,
furry orb + flapping membranes + lantern, molten seed, crescent wave, bark/moss/seams/
crown/toadstools, burning slit eyes, fangs, slam/stun/sparkles all read. `foes_check.py`:
FOES CHECK OK (6/6). Game JS/CSS untouched — no GameDirector import bumps needed;
FoeActor clip names unchanged, shots.glb still unwired (GameDirector wires when ready).

**Honest weaknesses:** gardien bark is dark chocolate (lifted once; toon ramp crushes
shadows — rim light carries it); back-facing spines go navy under the blue rim (physically
consistent, slightly toy-like); luciole wings arc high in front view (correct from the
side/gameplay yaw); wave edge-on is a thin fin (unavoidable, still crescent-like).
