# Journey asset inventory (audit, file sizes)

All paths below are relative to client `wwwroot/`. There are five generated GLBs under `models/journey/`:

| File | Size |
| --- | --- |
| `landscape.glb` | 1,834,888 B |
| `rider.glb` | 1,250,296 B (R2 hand wing + shoulder pivots: +10,852 B) |
| `sandstone.glb` | 1,335,696 B |
| `scenery.glb` | 2,581,936 B (GAME-026: +38,684 B) |
| `sky.glb` | 1,404 B |
| **Total** | **7,004,220 B** |

`js/journey/Assets.js` requests all five together. The cache queries are rider **v5**, sandstone v4, landscape v5, scenery **v7** and sky v2.

**Generator:** `../tools/build_journey_assets.py`. It uses the Python standard library only (no Blender, numpy or pygltflib) and is deterministic: rebuilding gives byte-identical files.
- Run with no flag to build all five GLBs.
- `--sky-only` builds only `sky.glb`.
- `--scenery-only` builds only `scenery.glb`.
- `--rider-only` builds only `rider.glb` (R2).
- The flags are mutually exclusive.

Terrain and sky are reused. Scenery holds the biome props, landmarks, relics and streaks. Shared mesh resources are marked, and chunks and scene objects have disposal logic.

**Scenery materials (shared, one GLTFLoader instance each):**
- `Sculpted stone` (index 0, textured)
- `Palm bark`
- `Palm fronds`
- `Relic brass`

## Journey Next terrain pictures (`img/journey-next/{jardins,galerie}/terrain.json` + WebP, Blender-rendered, 2026-10-02)

Generated offline by `tools/blender/tr_jardins.py` and `tr_galerie.py` (shared toolkit `tr_common.py`; Blender 4.5 Cycles + Kuwahara compositor, numpy-built relief meshes, deterministic, no external image or licence). Not referenced by game code yet (the lead's loader consumes `terrain.json`). Per theme: ground mid A/B/C (8 x 9.5 m), capL/capR (1.6 x 9.5 m, anchor 0.35); ledge mid A/B (4 x 2.5 m), caps (1.4 m, anchor 0.3); plank mid A/B (3.2 x 1.9 m), caps (1.2 m, anchor 0.25); 128 px/m, `top` 0.55 / 0.55 / 0.45 m.

| Theme | WebP total | Largest file |
| --- | --- | --- |
| `jardins` | 1,210,686 B (13 files) | `ground_mid_B.webp` 280,114 B |
| `galerie` | 770,714 B (13 files) | `ground_mid_B.webp` 194,740 B |

Decoded RGBA footprint per theme about 20 MB (3 x 1024x1216 + caps + ledges + planks). `_terrain_sheet.png` in each folder is a review sheet and is not shipped. Attribution: none needed (everything procedural).

## Scenery additions (GAME-026, "Ruins in the moonlight")

Both nodes are original and generator-authored. They are appended after every earlier node, mesh and buffer range: the previous BIN chunk is a byte prefix of the new one, and existing node paths and mesh indices are unchanged.

| Node (Object3D) | Mesh child | Tris | Material | Bounds (local) | Pivot | Intended use |
| --- | --- | --- | --- | --- | --- | --- |
| `RuinsPier` | `Aqueduct_pier` | 86 | `Sculpted stone` | x/z ±0.37 (0.74 across flats, 0.80 across corners), y 0→1 | base centre, y = 0 | `InstancedMesh(child.geometry, child.material, n)`, scaled on Y only by `skyway − ground + 0.6` |
| `RuinsMoonGate` | `Moon_gate_masonry` | 508 | `Sculpted stone` | x −2.34→3.39, y −0.21→4.89, z −0.52→0.63 | ground centre between the plinths | `clone(true)` once per act as the hero; about 1.3–1.5× to match `CanyonArch_11` × 2.4 |

**`RuinsPier` shape:** an octagonal prism with flat faces toward ±X and ±Z.
- Base: plinth from 0 to 0.04, then a flare from 0.04 to 0.10.
- Shaft: from 0.10 to 0.90, radius 0.29 → 0.26.
- Top: capital from 0.90 to 0.95, then an abacus from 0.95 to 1.
- The top is capped and the bottom is open.
- UV v = 4·y, so the stone strata are not over-stretched at Y scales of about 3–8.

**`RuinsMoonGate` shape:**
- A ring of 16 voussoirs, centred at (0, 2.55), inner radius 1.62, outer radius 2.18, depth ±0.30.
- Alternate stones stand out by 0.05, and the keystone by 0.16.
- One voussoir is missing at the upper right (45°). It lies half-buried at the foot of the right plinth, near (2.95, 0.17, 0.15).
- Two stepped plinths centred at x = ±1.78: footing, body and cap, top at y = 1.45.
- Front faces look toward +Z. One mesh and one material, so one draw call.

## Journey Next props v2 (`models/journey-next/props.glb` + `props.json`, Blender-built textured, 2026-10-02)

Audit before starting: the five legacy GLBs in `models/journey/` are byte-identical to the sizes above (7,004,220 B total), `Assets.js` still requests them at rider v5 / sandstone v4 / landscape v5 / scenery v7 / sky v2, and `audio/journey/ATTRIBUTION.md` (tonejs-instruments, CC BY 3.0) is intact. `tools/build_journey_assets.py` and `Assets.js` are **not touched** (so nothing to coordinate with EnvironmentAgent / PerformanceAgent on the generator). Nothing loads `props.glb` yet (`grep` of `wwwroot/js` finds no reference): the lead integrates it.

- **Source:** `tools/blender/props_try.py` (Sile-style pipeline: bmesh parts + bevel/weighted normals, smart-UV into TWO 2048^2 atlases, per-texel 3D raster + Cycles AO bake, numpy painters → baseColor/height→normal/ORM/emissive/alpha, glTF PBR WebP export with `extras.noOutline` on glow/shell; deterministic, ~2.5 min full build). `tools/blender/props.py` is the kept v1 reference (vertex-colour pipeline). Everything is generated: no downloaded model, texture or image, so no new licence or attribution. `/tmp/props2/p*.py` part files are stale: `props_try.py` is the single source.
- **Footprint:** `props.glb` 3,535,400 B, `props.json` 7.5 kB. 13 top-level nodes (root order is Blender order, not alphabetical: compare sorted), 45,493 triangles (budget 120k), 13 shared materials, 8 WebP images (2 atlases × baseColor/normal/ORM/emissive). Gzip size not measured (lead: check transfer).
- **Sharing:** one material per (atlas, kind): `PropsA_main/glow/ridge/cloth/clothlit/leaf`, `PropsB_main/glow/gem/ridge/leaf/shell`, `PortalCream`. Static props are 1-3 meshes (glow parts split: `Arch_Flame`, `Arch_Lanterns`, `Pedestal_Pod`, `PortalFrame_Glow`), so they instance/clone well. `Shard_Gem` is ONE mesh + ONE material for `InstancedMesh`.
- **Contract (names are an API):** nodes `Shard` (`Shard_Gem` only child), `MemoryOrb` (`MemoryOrb_Pulse`/`_Shell`/`_Core`/`_Tilt1-3`/`_Orbit1-3`/`_Mote1-3`), `Spring` (`Spring_Base`/`_Stem`/`_Cap`), `Checkpoint` (armature, `Checkpoint_Post`/Dim+Lit banners with emblems/`_LanternMesh`/`_FlameMesh`/`_GemMesh`, bones `Checkpoint_Root/_DimBanner1-5/_LitBanner1-5/_Lantern/_Flame/_Gem`), `Arch` (+ `Arch_Lanterns`, `Arch_Flame`), `ThornsA`, `ThornsB`, `ThornsC`, `Lantern`, `PortalFrame` (+ `PortalFrame_Glow`), `PortalPlane`, `Pedestal` (+ `Pedestal_Pod`), `PlankWood`. Clips (0-based, 30 fps): `Spin` 2 s (Shard), `Orbit` 3 s (MemoryOrb), `Idle` 2 s + `Squash` 0.333 s (Spring), `Dim` 3 s + `Lit` 2 s (Checkpoint). Use `gltf.scene.getObjectByName(name)` + `SkeletonUtils.clone` and a mixer rooted on that clone.
- **Test:** `tests/journey-props-asset.test.mjs` (9 tests rewritten for the v2 contract: sorted roots, 120k-tri / 6 MB / <=20-material / WebP-texture budgets, TEXCOORD_0, clip names/durations/owners/seams, Checkpoint bones, Shard single-mesh-material, Spring children + noOutline extras, PortalPlane UVs, manifest sizes). Run directly (`node --test`); not in `test:journey`.

| Node | Tris | Size w x h x d (m) | Pivot |
| --- | --- | --- | --- |
| `Shard` (`Shard_Gem`) | 1,496 | 0.23 x 0.49 x 0.23 | gem centre (glowing belt) |
| `MemoryOrb` | 3,476 | seed 0.47 x 0.66 x 0.49 (motes orbit to ~0.5 m) | seed centre |
| `Spring` | 8,890 | 1.64 x 0.87 x 1.64 (cap top 0.87 at rest) | ground centre |
| `Checkpoint` | 3,624 | 1.95 x 2.80 x 1.26 | foot of the post |
| `Arch` | 7,924 | 5.00 x 4.40 x 1.42, opening 3.0 x 3.6 | ground centre |
| `ThornsA/B/C` | 1,267 / 1,392 / 1,542 | 1.3 / 1.5 / 1.6 wide, 0.78 / 0.66 / 0.80 tall | ground centre, scale X |
| `Lantern` | 1,340 | 0.29 x 0.53 x 0.29 | top of the cord |
| `PortalFrame` | 10,000 | frame 5.46 x 6.17 (opening 4.5 x 4.65 + crest/cords/tassels) | opening centre |
| `PortalPlane` | 2 | 4.5 x 4.65, uv (0,0) bottom-left | opening centre |
| `Pedestal` | 2,704 | 0.92 x 1.69 x 0.95 | ground centre |
| `PlankWood` | 1,836 | 1.0 x 0.62 x 2.0, flat ends at x = +-0.5 | top centre |

## Rider additions (R2, hand wing and grab rig)

Original, generator-authored (`rider()` / `hand_wing()` / `tube()`), existing materials only (7 materials, 3 images, unchanged). Other four GLBs byte-identical.

| Node | Parent | Transform | Meshes (tris, material) | Use |
| --- | --- | --- | --- | --- |
| `LeftArm` / `RightArm` | `Traveler` | translation (∓0.35, 0.76, 0) = shoulder pivot; sleeve/glove re-authored relative to it (rest silhouette identical to float32 precision) | unchanged | `Rider.js` swings them about the shoulder and moves the shoulder with `Torso` |
| `HandWing` | `RightArm` | translation (0.1225, −0.6, 0.08) = right glove (pivot at the hand); authored **folded** scale (0.14, 0.5, 0.6) | `HandWingFrame` 104 (`brass`), `HandWingCanopy` 32 (`woven coat`), `HandWingGrip` 64 (`weathered leather`) | Arched brass frame overhead between both gloves (left grip at local (−1.43, 0, 0)), cloth crescent above it (billows −Z), 3 battens, leather grips. Hidden until `setWing()` |

Runtime cost: 0 draw calls while folded (`visible = false`); +3 draw calls / +200 tris per rider while open. One owned canopy material clone per rider (cream tint, disposal via `ownedMaterial`). Not a wingsuit, not the scarf (identity guard in `.opencode/notes/research/mechanics.md`).

## Rider cosmetics (R3, runtime only: no GLB change)

The five GLBs and `Assets.js` are unchanged (sizes checked on 2026-09-25, total 7,004,220 B). Cosmetics are tints on existing rider materials, done by `Rider.js` `userData.setCosmetics` and `runtime/Cosmetics.js` `applyCosmetics`.

| Slot | Surfaces (GLTFLoader names) | Material | Default look |
| --- | --- | --- | --- |
| `outfit` | `Fitted_travel_coat` (coat + hood), `Coat_sleeve` ×2, `Tailored_trouser` | `woven coat`; one owned clone per local rider, made on the first non-default outfit. The wing canopy is excluded. | authored (0.18, 0.26, 0.32) |
| `board` | `Sandboard` (the upper deck is merged into it) | the existing per-rider deck clone | authored × 0.78 |
| `scarf` | `Windblown_scarf` | the existing per-rider scarf clone | `embroidered hem` × level accent |
| `trail` | `JourneyTrail` InstancedMesh | `state.trailMaterial` (per level) | level accent |

- **Readability clamp:** the luminance of each linear colour factor is kept in a band (`COSMETIC_LUMA`): outfit 0.06–0.40, board 0.05–0.50, scarf 0.04–0.60, trail 0.12–1. Hue is kept.
- **Colours changed by the clamp:** S1, S6, S8 (scarves), B4, B5, B6 (boards) and O4, O5 (outfits). No trail colour changes.
- **Cost:** 0 new draw calls, textures or assets. Remote riders get 0 new materials. The local rider gets at most 1 new material (the outfit clone).
- **Naming:** GLTFLoader sanitises node names (spaces become `_`, duplicates get `_1`) and keeps the authored name in `userData.name`. `Rider.js` `findNamed` accepts either form.

## Journey Next level props (`Props3D.js`, code-only, 0 assets)

`wwwroot/js/journey-next/game/Props3D.js` builds the "Échos" level props in lit 3D from code: pickups, spring, checkpoint, goal arch, thorns, updraft, alert badge and hub painting frames. **No GLB, image, font or audio file is added or loaded.** The five GLBs, `Assets.js` and the generator are unchanged (sizes re-checked: total still 7,004,220 B). Attribution is unchanged: `audio/journey/ATTRIBUTION.md` (tonejs-instruments, CC BY 3.0) must stay with any distribution; every prop shape is original and generated.

- **Technique:** one merged non-indexed geometry per prop with vertex colours and a per-vertex `glow` weight, so lit surfaces and self-lit parts share one draw call. `MeshStandardMaterial` (shared) gets emissive = vertex colour × glow × `emissiveIntensity` through `onBeforeCompile` (WebGLRenderer only). Pickups use `InstancedMesh`.
- **Shared cache:** geometries, materials and canvas masks (soft dot, star, column, banner) are created lazily in one cache and freed by `disposePropsCache()`. Each prop's `dispose()` frees only what it owns (cloth, thorn and updraft geometry, shader materials, plaque texture).
- **Cost (measured alone in a real browser, WebGL, 1440×900):**

| Prop | Draw calls | Tris | Notes |
| --- | ---: | ---: | --- |
| `createPickups` (40 shards + 3 memories) | 5 | 6,040 | shards 48 tris each, seed orbs about 1,080 |
| `createSpring` | 2 | 2,548 | stem + cap (cap squashes) |
| `createCheckpoint` | 3 | 1,046 | post + lantern, cloth (CPU wave), halo |
| `createArch` | 6 | 4,812 | ring, 2 lanterns, halo, veil shader, sparkles |
| `createThorns` | 1 | 305 | per cluster, own geometry |
| `createUpdraft` | 3 | 362 | ribbon shader, leaf-mote shader, haze |
| `createAlertBadge` | 1 | 874 | |
| `createPortalFrame` | 4 | 4,394 | frame + pedestals, painting, halo, plaque |

- **Disposal:** after `dispose()` of each prop plus `disposePropsCache()`, `renderer.info.memory` geometries and textures return to the baseline (0 leaked).
- **Usage:** not yet imported by `WorldView.js` (lead integration pending). Tests: `tests/props3d.test.mjs` (pure helpers and geometry sanity, no WebGL).

## Audio and shaders

- **`audio/journey/`:** 20 MP3 instrumental samples (~3,950,700 B): cello, flute, French horn, harp, trumpet and violin. `InstrumentSamples.js` and `Music.js` use them.
- **Attribution:** the samples come from tonejs-instruments by Nicholaus P. Brosowsky, under CC BY 3.0. The notice is in `audio/journey/ATTRIBUTION.md`; keep it with any distribution. It is unchanged by GAME-026.
- **`shaders/journey/`:** eight GLSL files (~7,954 B). A `ShaderSources.js` loader exists, but no active import was found (the active renderer uses TSL). Confirm any deletion with a usage and dependency review first.

## Asset decisions

- Keep the current naming and pipeline. Do not reorganise files physically until all references, URLs and loading are migrated and tested.
- Before adding bulk assets, prefer purposeful variants, instancing and the existing shared materials. GAME-026 added no material, texture or image.

## Next

- Measure transfer sizes, GPU texture sizes and draw calls.
- Identify genuinely redundant meshes and unused shader resources with a build and runtime audit.
