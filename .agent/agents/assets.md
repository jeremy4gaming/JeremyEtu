# AssetAgent

## R3: equipped cosmetics on the rider and trail (AssetAgent + ArtDirection hat)

**Task:** show the equipped scarf, board and outfit colours on the local rider, and the trail colour. Add `rider.userData.setCosmetics` and `runtime/Cosmetics.js` `applyCosmetics(state, equipped)`. Fix the space/underscore naming bug only if the default look stays the same.

**Changes**
- **`runtime/Cosmetics.js`** (new, pure, no three.js import):
  - `resolveCosmetics(equipped)`: catalog id → linear colour, or `null` for the default look. An unknown id, an id from another slot, or a non-string id falls back to `DEFAULT_EQUIPPED[slot]`, and `ids` reports what is actually shown.
  - `cosmeticColor(id, slot)`, `hexToLinear`, `luminance`, `clampLuminance`, `COSMETIC_LUMA`.
  - `applyCosmetics(state, equipped?)`: calls `state.rider.userData.setCosmetics({scarf, board, outfit})` if present, and sets `state.trailMaterial.color`. The T0 colour is the level accent, captured once per material in `userData.cosmeticDefault`.
  - It remembers the last equipped set per state (a WeakMap), so it is safe with no rider or trail yet, and `applyCosmetics(state)` re-applies it.
  - It never touches `state.remote`.
- **`Rider.js`:**
  - `setCosmetics({ scarf, board, outfit })`. Each value can be a linear `{r,g,b}`, a `THREE.Color`, a hex string or a number. `null`/`undefined` restores that slot's default. Values go through the same luminance clamp.
  - Scarf and deck reuse the clones that already existed. The outfit gets one owned `woven coat` clone on the first non-default outfit, shared by coat + hood, sleeves and trousers (the wing canopy is excluded). It is then reused.
  - Colour writes only (`setRGB`/`copy`), no allocation after the first outfit.
  - Remote riders never call it and so get no new material.
- **Naming bug:**
  - Lookups now go through `findNamed`, which accepts the authored `userData.name` or the sanitised name.
  - `'Sandboard'` was already found, so the deck stays × 0.78.
  - `'Sandboard upper deck'` never existed: the generator merges it into `Sandboard`.
  - `'Fitted travel coat'` × 0.78 never applied, because the loader names it `Fitted_travel_coat`. It is dropped so the coat keeps its current look. Applying it would darken the coat and hood by 22 % and needs a visual check first.
  - The default look is unchanged.
- **ArtDirection luminance bands** (linear luminance of the colour factor):
  - outfit 0.06–0.40, board 0.05–0.50, scarf 0.04–0.60, trail 0.12–1.
  - Clamped (hue kept): S1, S6, S8, B4, B5, B6, O4, O5. No trail colour is clamped.
  - Defaults sit inside the bands and are never clamped.
- **Test:** `tests/journey-cosmetics.test.mjs` (new, 6 tests): sRGB→linear conversion, every catalog colour within its band, the known clamps, defaults resolve to null, unknown and wrong-slot ids, and applier behaviour (safe before the rider, re-apply, trail default restored, remotes untouched, a rider without the hook).
- **No change:** the generator, the GLBs and `Assets.js` are unchanged (sizes checked, total 7,004,220 B). Inventory updated.

**Wiring for GameDirector** (`Pages/Journey.razor.js`, `package.json`):
- Add `import { applyCosmetics } from '../js/journey/runtime/Cosmetics.js?v=…'`, then run `node tools/journey-versions.mjs`.
- **Equipped data:** `state.metaBridge.snapshot().equipped`. This is `{outfit, board, scarf, trail}`, sanitised and owned (from `metaSnapshot` in `meta/Progression.js`).
- **After a level scene:** right after `createLevelScene(state, level)` (line ~124), call `applyCosmetics(state, state.metaBridge?.snapshot().equipped)`.
- **After equipping:** in `equipCosmetic(slot, id)`, do `const ok = state.metaBridge?.equip(slot, id) ?? false; if (ok) applyCosmetics(state, state.metaBridge.snapshot().equipped); return ok;`
- **Warm-up:** no new warm-up entries are needed. The outfit clone is the same program as `woven coat`. If you want it to exist before the warm-up anyway, apply before `Render` warms up.
- **Tests:** add `tests/journey-cosmetics.test.mjs` to `test:journey`.

**Tests performed (budget):**
- `node --check Rider.js`.
- Focused cosmetics test: 6/6 pass.
- `node tools/journey-versions.mjs` was run twice. It also rewrote hashes that other agents' pending edits needed: Journey.razor(.js), Audio, Camera, Render, Settings, Simulation, World, Network.
- `npm run test:journey`: 226/236 pass. All 10 failures are in `journey-music` and `journey-sfx`. They come from AudioAgent's concurrent `Sfx.js`/`Music.js`/`Audio.js` edits (`SFX_EVENTS` 23 ≠ 22; synth voice disconnect). They are unrelated to these changes.
- No browser, screenshot or benchmark (user rule).

**Remaining:** an in-game visual check of the clamped items (B5 Nacre, S6 Ivoire and B4 Obsidienne in ruins at night) and of the Atelier preview. Deciding whether the coat should be darkened needs a browser check.

## R2: hand wing and grab rig (AssetAgent + AnimationAgent hat)

**Task:** add an original folded hand wing and a readable grab pose to `rider.glb`, and expose the R2 contract hooks `userData.setWing(open, amount)` / `userData.setGrab(amount)` in `Rider.js`. Other GLBs stay byte-identical.

**Changes**

`tools/build_journey_assets.py`:
- New `--rider-only` flag (mutually exclusive with `--sky-only` / `--scenery-only`; no flag still builds all five).
- `LeftArm`/`RightArm` now carry a shoulder translation (∓0.35, 0.76, 0); sleeve and glove are authored relative to it, so the rest mesh is identical (max 1e-5, float32).
- New `tube()` helper and `hand_wing()`: `HandWing` (child of `RightArm`, pivot at the right glove, authored folded scale 0.14/0.5/0.6) with `HandWingFrame` (brass arch + 3 battens, 104 tris), `HandWingCanopy` (woven-coat cloth crescent, 32 tris), `HandWingGrip` (leather, 64 tris). Existing materials only.

`Rider.js`:
- Base pose from `animate()` is kept in scalars; grab/wing overlays are blended on top each call (no accumulation, call order with `animate` does not matter, no per-call allocation).
- Shoulders now follow the `Torso` transform (visible change: arms stay attached during charge lean and bob).
- `setGrab(amount)`: crouch, board tucked +0.08 and tilted ±0.35 rad toward the grabbing hand, grabbing glove aimed analytically at the board edge (stretch 0.8–1.2), free arm out for balance. The hand alternates on each rising edge from 0 (right/nose first, then left/tail).
- `setWing(open, amount = open ? 1 : 0)`: arms rise over the first 60 % of `amount`, wing unfolds (scale from the authored fold to open, 0.5 rad tilt to level) from 15 %, span aimed and scaled at the left glove, slight flutter; torso upright, legs/board trailing, scarf lifted. Hidden when `amount ≤ 0.001`. `open` is stored for callers; `amount` drives the visual.
- Both no-op safely without `HandWing` or on a rig without shoulder pivots (legacy pose only).
- Canopy gets one owned material clone per rider, tinted cream (never amber).

`Assets.js`: `rider.glb?v=4` → `?v=5` only.

**Footprint:** `rider.glb` 1,239,444 → 1,250,296 B (+10,852 B, +0.88%). Nodes 22 → 26, meshes 15 → 18, materials 7, images 3. Five-GLB total 7,004,220 B. Runtime: 0 extra draw calls folded; +3 draw calls / +200 tris per rider open.

**Tests performed (user testing budget):**
- Pre-change baseline: generator reproduced the old `rider.glb` byte for byte.
- GLB inspector: node tree/names (`HandWing`, `HandWingFrame`, `HandWingCanopy`, `HandWingGrip`, arm translations), rest geometry of every existing mesh identical in rider space.
- SHA-256 of landscape, sandstone, scenery, sky unchanged on disk and in a full temp build; `--rider-only` output equals the temp build (deterministic).
- `node --check Rider.js`; `node tools/journey-versions.mjs` (rewrote import hashes, including other agents' pending changes: Journey.razor(.js), Hud, MetaView, Network, Render, Simulation, World); `npm run test:journey` 191/191 pass.
- Pose numbers checked by hand (grab reach ≈ 0.55/0.65 vs arm 0.61; wing grips 1.43 apart at 2.3 rad, arch apex ≈ 1.83 clears the hood at 1.5). **No browser render, screenshot or benchmark** (user rule).

**Coordination / caveats:**
- GameplayAgent (`RiderPose.js`/`Simulation.js`): call `state.rider.userData.setGrab?.(g)` / `setWing?.(open, amount)` every step (before or after `animate`); ease `amount` yourself (e.g. 0.2 s open). Set grab to 0 while the wing is open (wing wins anyway).
- Network remote riders never call the hooks, so the wing stays hidden.
- EnvironmentAgent / PerformanceAgent: no new material, texture or asset; canopy clone mirrors the scarf pattern.
- Finding, not changed: `shadeSurface('Fitted travel coat' …)` looks up names with spaces, but GLTFLoader sanitises spaces to underscores, so those shades are probably no-ops today. New nodes use space-free names. Needs a browser check before fixing (it would darken coat and board).
- Remaining: in-game visual check of both poses and the wing (desktop + portrait), camera Y clamp with the wing (CameraAgent, R4).

## GAME-026: RuinsPier and RuinsMoonGate (Les arches de lune)

**Task:** add two original nodes to `scenery.glb` using the existing shared materials: `RuinsPier` (an aqueduct pier) and `RuinsMoonGate` (the act hero). Do not change the other four GLBs.

**Changes**

`tools/build_journey_assets.py`:
- New stdlib helpers: `oriented` (winding checked against the intended outward direction), `polygon`, `box` (no bottom face), `faceted_lathe` (hard-edged octagonal lathe) and `voussoir` (smooth intrados and extrados, flat faces and joints, optional transform).
- Both nodes are appended last in `scenery()`.
- New `--scenery-only` flag; it cannot be combined with `--sky-only`. A run with no flag still builds all five GLBs.

Node details:
- **`RuinsPier`** (Object3D) → mesh `Aqueduct_pier`.
  - 86 tris, 168 verts, material `Sculpted stone`.
  - Octagonal, with flat faces toward ±X/±Z and a flared base: plinth 0–0.04, flare 0.04–0.10.
  - Shaft 0.10–0.90 (radius 0.29 → 0.26); capital 0.90–0.95 and abacus 0.95–1.
  - Unit height, pivot at the base centre (y = 0).
  - Footprint 0.74 across flats, 0.80 across corners.
- **`RuinsMoonGate`** (Object3D) → mesh `Moon_gate_masonry`.
  - 508 tris, 760 verts, material `Sculpted stone`.
  - Ring of 16 voussoirs: radius 1.62–2.18, centre y = 2.55, depth ±0.30. Stones are rusticated in alternation and the keystone stands out.
  - The 45° voussoir is missing. It lies fallen at the foot of the right plinth.
  - Two stepped plinths at x = ±1.78, top at 1.45.
  - Bounds: x −2.34→3.39, y −0.21→4.89, z −0.52→0.63. Pivot at ground centre. Front faces look toward +Z.

Other files:
- `Assets.js`: `scenery.glb?v=6` → `?v=7`. That is the only change.
- `.agent/asset-inventory.md` is updated.

**Files modified:**
- `MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.Client/tools/build_journey_assets.py`
- `.../wwwroot/models/journey/scenery.glb`
- `.../wwwroot/js/journey/Assets.js`
- `.agent/asset-inventory.md`
- `.agent/agents/assets.md`

**Dependencies and coordination:**
- The generator runs on stdlib Python 3.14 only. Nothing was installed.
- No materials, textures or images were added. Both nodes reuse material 0, and GLTFLoader gives them the same `Material` instance as the other stone props (checked in the browser). EnvironmentAgent's night tint and brass emissive therefore apply automatically; the gate has no brass, by design.
- PerformanceAgent's five-asset contract is preserved.
- `Scenery.js` and `Landmarks.js` were not touched: ArtDirection does the wiring (see below).
- `Journey.razor.js` still imports `Assets.js?v=11`. Browsers that cached the old module will keep requesting `scenery.glb?v=6` until GameDirector bumps that import. Flag this at integration.
- Audio attribution (`audio/journey/ATTRIBUTION.md`, CC BY 3.0 tonejs-instruments) is unchanged. The meshes are original.

**How ArtDirection should use them:**
- **Piers:**
  - Get the mesh with `const pier = assets.scenery.getObjectByName('RuinsPier').children[0]`, then build one `new THREE.InstancedMesh(pier.geometry, pier.material, count)`.
  - Per-instance matrix: position (x, ground(x) − sink, −3.1) and scale (1, skyway(x) − ground(x) + 0.6, 1). No rotation is needed, since the flats already face the camera.
  - Mark `geometry.userData.sharedJourneyAsset` so disposal skips the shared geometry and material, and dispose only the InstancedMesh's own instance buffer.
  - This gives 1 draw call for all piers.
- **Gate:**
  - `assets.scenery.getObjectByName('RuinsMoonGate').clone(true)` at x = 20. Scale about 1.3–1.5, which gives about 6.4–7.3 u of height, comparable to `CanyonArch_11` × 2.4.
  - Keep the Y rotation near 0 so the ring opening and the missing stone read.
  - The fallen stone extends to x +3.39 and z +0.63 in local units: keep the gate out of the playable corridor (z −10 as in the current landmarks is fine).
  - This gives 1 draw call.

**Footprint:**
- `scenery.glb`: 2,543,252 → 2,581,936 B (+38,684 B, +1.52%). BIN 2,301,952 → 2,338,776 B.
- Nodes 414 → 418, meshes 251 → 253, materials 4 → 4, images 3 → 3.
- Five-GLB total: 6,954,684 → 6,993,368 B.

**Tests performed:**
- `py_compile`.
- Checked that the unmodified generator already reproduced the old `scenery.glb` byte for byte (baseline). The new `--scenery-only` output matches a temp-dir build exactly.
- A full five-file build into a temp dir gives SHA-256 hashes identical to the committed rider, sandstone, landscape and sky files. The on-disk SHA-256 of those four files is unchanged before and after.
- A stdlib GLB inspector checked:
  - header, chunk and buffer bounds;
  - that the old BIN is a byte prefix of the new BIN;
  - that meshes, accessors, bufferViews, materials and images are unchanged prefixes;
  - that the diff of node paths and tri counts shows only 4 added lines;
  - that every triangle's winding agrees with its vertex normals, pier facets point outward, and normals are unit length.
- Browser smoke test (Playwright, GLTFLoader three@0.186.0):
  - all old names are preserved in order;
  - added names: `RuinsPier`, `Aqueduct_pier`, `RuinsMoonGate`, `Moon_gate_masonry`;
  - shared material confirmed;
  - load time in a local test: 30 ms before vs 19 ms after (noise level);
  - test scene with 6 instanced piers (Y scale 4.0–8.0), the gate and a deck: 4 draw calls, 1,038 tris;
  - screenshot reviewed: the ring, the gap, the fallen stone and the pier flare/capital all read correctly.
- `npm run test:journey`:
  - First run: failures in `tests/journey-music.test.mjs` (arches-de-lune theme). MusicAgent was editing concurrently, so these are unrelated to assets.
  - Next two runs: 83/83 pass.

**Potential regressions and caveats:**
- The captures come from a standalone WebGL test scene, not the WebGPU game build. The in-game benchmark belongs to ArtDirection/QA after wiring. Estimated budget: piers + gate = +2 draw calls, ≤ ~1.1k tris.
- Stone strata stretch slightly at Y scale 8.
- Mesh child names follow the existing convention: GLTFLoader turns spaces into underscores.

**Remaining work:**
- ArtDirection wiring in `Scenery.js`, then in-game captures (desktop and portrait, under the aqueduct) and FPS and draw-call measurements.
- `Assets.js?v` import bump in `Journey.razor.js` at integration.

## Previous: sky texture removal

Removed the unused embedded sky PNG maps: `sky.glb` 416,536 → 1,404 B. Added the `--sky-only` flag; `Sky_gradient` geometry is unchanged. The four other GLBs were hash-verified, and 20/20 tests passed at the time.
