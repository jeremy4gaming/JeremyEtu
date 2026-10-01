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

## Rider additions (R2, hand wing and grab rig)

Original, generator-authored (`rider()` / `hand_wing()` / `tube()`), existing materials only (7 materials, 3 images, unchanged). Other four GLBs byte-identical.

| Node | Parent | Transform | Meshes (tris, material) | Use |
| --- | --- | --- | --- | --- |
| `LeftArm` / `RightArm` | `Traveler` | translation (∓0.35, 0.76, 0) = shoulder pivot; sleeve/glove re-authored relative to it (rest silhouette identical to float32 precision) | unchanged | `Rider.js` swings them about the shoulder and moves the shoulder with `Torso` |
| `HandWing` | `RightArm` | translation (0.1225, −0.6, 0.08) = right glove (pivot at the hand); authored **folded** scale (0.14, 0.5, 0.6) | `HandWingFrame` 104 (`brass`), `HandWingCanopy` 32 (`woven coat`), `HandWingGrip` 64 (`weathered leather`) | Arched brass frame overhead between both gloves (left grip at local (−1.43, 0, 0)), cloth crescent above it (billows −Z), 3 battens, leather grips. Hidden until `setWing()` |

Runtime cost: 0 draw calls while folded (`visible = false`); +3 draw calls / +200 tris per rider while open. One owned canopy material clone per rider (cream tint, disposal via `ownedMaterial`). Not a wingsuit, not the scarf (identity guard in `.agent/research/mechanics.md`).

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
