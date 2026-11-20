# PerformanceAgent
Task: GAME-005/GAME-017; eliminate repeated five-act phrase shuffle in `worldAct` while preserving deterministic visuals.
Changes: bounded 32-entry direct-mapped phrase cache per biome, storing the corrected five-slot order; hoisted static mood arrays. Misses recompute from phrase and preceding raw phrase only, independently of cache history. No Three.js or Blazor state changed.
Files modified: `src/MudBlazorWebAppJeremyEtu.Client/wwwroot/js/journey/WorldSequence.js`, `src/MudBlazorWebAppJeremyEtu.Client/tests/journey-core.test.mjs`, `.opencode/notes/agents/performance.md`.
Dependencies: none for this CPU change; real browser/device access needed to measure rendering.
Tests performed: `npm run test:journey` (16/16 pass). Node 26.5.0 macOS, 600k calls per run, two warmups then five timed runs, same input/checksum before and after: local five-act `worldAct` median 32.2 → 10.9 ms (2.95×); local `journeyRelief` 59.6 → 32.0 ms (1.86×); scattered 30,007-act `worldAct` 45.4 → 46.1 ms (slight regression on cache misses). Reference uncached shuffle test covers evictions, out-of-order calls, all three biomes, five distinct moods and phrase seams; existing terrain seams pass. These are CPU microbenchmarks, NOT device FPS or GPU measurements.
Potential regressions: colliding phrases can incur cache misses and small overhead; cache holds at most 96 phrase entries for module lifetime. Phrase identity is numeric, no generation-order-dependent RNG. No measured device visual changes.
Remaining work: establish real device `/journey?debug` FPS, draw calls (verify whether cumulative), GPU memory and load-time baselines before visual optimizations; inspect chunk disposal, procedural textures, GLB clones, particles, shaders and 210ms Blazor HUD updates as outlined in `../performance.md`. No actual device baseline was available for this isolated change.

## GAME-025 — pooled rider trail
Task: GAME-025; drop-in pooled trail reproducing the per-mesh trail flecks in `Journey.razor.js` `step()` (spawn every 0.055 s at (x−0.8, pathHeight+0.18, −0.5), life 0.5 s, rise 0.8 u/s, scale max(0.12, life×1.2), cap 55) with no per-step allocations or scene add/remove churn.
Changes: additive `TRAIL` constants and `createTrailPool(THREE, scene, geometry, material, capacity = 55)` → `{ mesh, update(delta, x, ground, active = true), clear(resetTimer = true), dispose(), count, timer, fleckAt(i, out) }` in `Particles.js`. One pre-added `InstancedMesh` reusing the caller's geometry/material; FIFO ring buffer in Float64Arrays; matrices written straight into `instanceMatrix.array` (no Object3D dummy); `count`/`visible` updated; spawn timer in a Float64Array (avoids closure HeapNumber boxing). `ground` may be a number or `pathHeight` (called only on spawn steps). Object anchored at the newest fleck so transparent depth-sorting stays next to the rider (an origin-anchored InstancedMesh would sort from world 0) and instance offsets stay small for float32. `frustumCulled = false` (cached instanced bounds would be stale). `dispose()` removes the mesh and dispatches its dispose (frees instance buffer); geometry/material stay caller-owned. `createParticles` unchanged. **Not wired in**: `Journey.razor.js` belongs to GameplayAgent/GameDirector this wave.
Files modified: `src/MudBlazorWebAppJeremyEtu.Client/wwwroot/js/journey/Particles.js`, new `src/MudBlazorWebAppJeremyEtu.Client/tests/journey-particles.test.mjs`, `.opencode/notes/agents/performance.md`, `.opencode/notes/performance.md`.
Dependencies: GameDirector must integrate into `Journey.razor.js` (init/step/resetPlayer/clearScene) and bump the import to `Particles.js?v=3`; `package.json` `test:journey` does not yet include the new test (not owned).
Tests performed: `node --test tests/journey-particles.test.mjs` 8/8 (THREE mock with constructor counters; `three/webgpu`/`three/tsl` stubbed via `module.registerHooks`): bit-exact x/y/life/scale vs a verbatim port of the original block over 6,000 fixed 120 Hz steps, variable deltas with frozen spans and `resetPlayer` clears, capacity 4 with over-interval deltas, spawn steps 7,14,…,119, ground callback only on spawns, zero constructor calls and 0 scene add/remove across 7,200 warm steps, clear/dispose idempotence and ownership. `npm run test:journey` 34/34. Real three@0.186.0 core in Node (temp install): InstancedMesh API/dispose event OK, world-position error ≤1.9e-7. Node CPU bench (real three objects, 72,000 steps = 10 simulated min, median of 5): original 16.5 ms, heap growth 52.8 KiB/s; pooled 6.2 ms, 2.0 KiB/s vs 1.9 KiB/s no-op control (≈0 attributable). Browser A/B (local Playwright Chromium on macOS, 1280×720, pixel ratio 1, **WebGPU backend**, dev server, aube-des-dunes, game paused on one frame, pool injected at runtime with the same scene/geometry/material): original 8 flecks → 90–91 draws/frame; pool with 9 instances → 83–84; no trail → 83. So the trail costs 7–8 draws → 1. Triangles unchanged (4/fleck). FPS 60 in both (vsync-capped automation, not a device result).
Instrumentation finding: `snapshot().render.calls` (from `renderer.info.render.calls`) counts `renderer.render()` passes (15/frame from the pipeline), **not draw calls**. The real per-frame draw count is `renderer.info.render.drawCalls` (≈80–91 in this scene). The earlier "15 calls/frame" baseline is therefore passes, not draws.
Potential regressions: instances draw oldest→newest in one object rather than being depth-sorted per mesh (flecks rarely overlap: ~0.47 u apart at 8 u/s); sort position relative to other transparents is the newest fleck rather than each fleck; no frustum culling of the trail (it is always on screen beside the rider); a trail material swapped to something instancing cannot handle would break (current `MeshBasicMaterial` is fine under WebGPU and the WebGL2 fallback). At 120 Hz at most 9 flecks live, so 55 capacity only costs 3.5 KB of instance data.
Remaining work: GameDirector integration + on-device before/after; add `drawCalls` (and `frameCalls`) to `/journey?debug` and re-baseline; `state.speedStreaks` (12 `WindStreak` clones, 1 mesh each, shared geometry/material, visible toggled, no allocations) costs up to 12 draws at full rush → same instancing pattern could save ≤11; still to do real-device FPS/GPU memory/load baselines, chunk disposal, procedural textures, GLB clones, shaders and 210 ms HUD.

## Cycle 5 — integration review and measurement (2026-09-25)
Task: review cycle-5 paths (pooled trail, Sfx, Music intensity layers, combo + HUD payload, `drawCalls` diagnostic) for per-frame/per-step allocations and interop rate; measure a Release build at 1280×720 and 390×844 against earlier baselines. Review/measure only; no code edited.
Changes: none to product code. Findings and numbers appended to `../performance.md` ("Cycle 5 measurement").
Files modified: `.opencode/notes/agents/performance.md`, `.opencode/notes/performance.md`.
Dependencies: GameDirector/owner of `Journey.razor.js` for fixes 1–3; EnvironmentAgent for ISS-015 textures; AudioAgent for the music node budget.
Tests performed: `dotnet publish -c Release`, host on :5213 (own PID only, killed afterwards). playwright-cli headless Chromium 154, macOS 27, Apple M3 Pro, WebGPU, DPR 1, 60 Hz. Scripted jump/flip play with runtime-only instrumentation (route-injected `window.__JOURNEY_STATE__`, invoke/WebSocket/AudioContext/rAF wrappers, LoAF, CDP GC heap): 1280×720 for 82 s, 390×844 for 88 s, plus a 77 s 390×844 A/B with a runtime dispose patch. Results: FPS 59.4–59.8 (vsync cap), frame p99 16.8 ms, max 267–317 ms. Game JS per frame p50 1.2–1.4 ms, p99 2.0–2.5 ms; chunk-rebuild frames 4.4–8.4 ms. Draws 74–90 (1280) and 55–72 (390); passes 15; triangles 25–52k; textures 26. three GPU estimate 159–161 MiB (1280) and 44–46 MiB (390). `Update` 4.83–4.88/s. Heap after GC +68–74 KB/s shipped, +46 KB/s patched. **Headless Chromium on a desktop GPU is not a physical mobile device.**
Code review (cycle 5): per-frame paths are clean. `intensityLevel`/`setIntensity` (`Journey.razor.js:1177–1179`, `Music.js:62–65, 477–483`) are scalar with an early return. The combo helpers (`Combo.js`) allocate only on bank/lose. `trailPool.update` (`Particles.js:99–123`) passes the `pathHeight` reference and allocates nothing (it re-uploads 3.5 KB of instance matrices each frame; could use `updateRanges`, trivial). `drawCalls` delta (`:1191–1199`) matches external counts. Event-rate only: `Sfx.play` (`Sfx.js:343–388`) copies params, builds arrays in `audible()`/`admit()` (`:313–333`), and creates 9–25 nodes per event. At ~1.5 events/s that is ~15 nodes/s, max 3 voices, 0 dropped. Music (`Music.js:412–466`) allocates a `pending` object plus a `scoreAt` object per step (~5.5/s) and `chord.slice(2)` on beat 0. Its layers raise node creation from ~90–93/s (L0) to ~117–122/s (L2), about +30%. Pre-existing per-step allocations (not cycle 5): `worldAct()` object every step (`:971` → `WorldSequence.js:66`, 120/s); `landingRoute` options object every airborne step (`:843–845`); `broadcast()` object + ISO date string at 8.3/s (`:1291–1301`).
HUD interop: `Update` is throttled to the first frame > 210 ms, i.e. 216.7 ms at 60 Hz (4.62/s). Forced refreshes (`lastHud = 0` on link/wipeout change, `:981`) add ~0.5–0.6/s: 41–50 gaps < 200 ms per ~85 s. During a chain the rate is the same ~4.6–5/s (47% and 33% of calls happened mid-chain). Grace is quantized to 5% = 0.1 s, finer than the throttle, so it never raises the call rate, but it does change in most chain ticks (field 13 changed in 81–102 calls). The dedupe (`:1103`) almost never suppresses a call during play, because `distance` changes on 395/400 calls; the comment at `:1096–1097` is optimistic. Under InteractiveServer, each call is ~2 WS frames each way plus a server render: circuit 9.7 up / 9.5 down frames/s, ~0.8 / 2.5 KB/s. `getBest()` does a synchronous `localStorage` read on every HUD tick (`:1099` → `:1072–1075`).
Potential regressions: none attributable to cycle 5 at 60 Hz on this machine. Found a pre-existing leak and a pipeline-compile-per-chunk issue (below). In the A/B patch the rider trail, pickups, relics and scenery rendered normally over 752 m, but a 5–15 min run and the WebGL2 fallback were not checked.
Fix proposals (priority order):
1. **Leak, high:** in `disposeObject` (`Journey.razor.js:587–594`), add `object.traverse(child => child.dispatchEvent({ type: 'dispose' }))` before `object.parent?.remove(object)`. Apply the same to `clearScene` (`:697–704`) for shared-asset clones and speed streaks. For InstancedMesh, `child.dispose()` also releases the instance buffer. Verified at runtime: uniform buffers stay bounded (A: 82→687), listeners stay bounded (A: 61→648), programs plateau at 44 (A: 39→61), and heap growth falls 68 → 46 KB/s.
2. **Pebbles:** replace the per-chunk `new THREE.InstancedMesh(…, 36)` (`:629–641`) with one 180-instance pebble mesh, or a pool of 5 reused across chunks, rewritten in `updateChunks`. That gives one shader and one pipeline instead of a new `NodeBuffer_<id>` WGSL program per chunk, and −4 draws.
3. **First-use hitches:** after `selectLevel`, make the streaks, landing pulse, pickup ring and trail temporarily visible and `await renderer.compileAsync(scene, camera)`. This removes the 250–320 ms first-use frames (LoAF blocking 0 = pipeline/GPU). Optionally spread chunk construction across frames or idle time.
4. **Low:** cache `getBest()` per level (update in `saveBest`). Drive the combo grace bar by a CSS animation keyed to one "grace started" value, so a future lower HUD rate does not stutter it. Reuse a scratch object for `landingRoute` options and return the cached `worldAct` object.
Remaining work / top 3 risks for next cycle:
1. The leak above plus per-chunk shader compiles. At ~7.5 retained RenderObjects/s that is ~27k per hour of travel, holding chunk geometry arrays and bindings. Each new chunk also triggers a pipeline compile, which will hitch on mobile GPUs.
2. ISS-015 surface maps: 2×4096² RGBA canvases at ≥1200 px give 158 MiB of textures (versus 43 MiB at 1024²), plus ~400 ms of main-thread generation (183 + 220 ms long tasks) and retained CPU canvases. The data is grayscale, so R8/`DataTexture` (4× smaller), 2048², pre-baked/KTX2 or worker/`OffscreenCanvas` generation are all options. Release the canvas after upload.
3. Frame-time headroom on real phones: chunk-rebuild frames are 3–6× the median even on an M3 Pro. Music+SFX churn is ~120 AudioNodes/s at L2 (consider a node budget, or sharing the L1 shaker with the base shaker). HUD traffic is ~10 circuit frames/s each way plus 7.5 hub msg/s. The 12 `WindStreak` clones cost up to 8 draws (1280) and could be instanced (≤ −11 draws). Also still missing: real-device (iOS Safari / Android Chrome) FPS/thermal, the WebGL2 fallback, 5/15/30-min sessions and >60 Hz refresh.

## Cycle 5 final gate (2026-09-25)
Task: final measurement gate after GameDirector's integration of the dispose fix (`disposeObject`/`clearScene` dispatch `dispose`), WorldSequence `?v=9`, and the arches-de-lune biome. Three checks: (1) leak-fix verification vs pre-fix numbers, (2) arches vs falaises render cost against the draw-call budget, (3) arches→dunes→arches switch returns to baseline. Measure only.
Changes: none to product code. Results appended to `../performance.md` ("Cycle 5 final gate").
Files modified: `.opencode/notes/performance.md`, `.opencode/notes/agents/performance.md`.
Dependencies: GameDirector/Scenery owner for the pier/pebble pooling fix; a real iOS Safari / Android Chrome device for any mobile claim.
Tests performed: `dotnet publish -c Release -o …/perf-final` (served JS byte-identical to source), host on :5242 (own PID only, stopped afterwards). playwright-cli headless Chromium 154, macOS 27, Apple M3 Pro, WebGPU, 1280×720, DPR 1, 60 Hz. Scripted jump/flip play for 73–86 s per scenario, with runtime-only instrumentation (route-injected state, rAF/LoAF, CDP GC heap, `createProgram`/`createRenderPipeline` counters). Runs overlapping a laptop clamshell sleep (19:48–20:27, from `pmset -g log`) were discarded; later runs used `caffeinate`. Results: (1) **PASS**. In falaises, uniform buffers 73→173 (bounded 101–203, slope −0.22/s) vs 72→1519 pre-fix; listeners 53→150 vs 1808→1973; programs plateau at 44; post-GC heap +42 KB/s vs +74, flat at ~18.7 MB from ~3 min to ~6 min. (2) **PASS**. Arches draws mean 79.8–80.4 vs falaises 81.6–82.5; max 91–97 vs 91 (+6 at most, budget +8). FPS 59.8–60, p99 16.8 ms in both. Worst frame 250–300 ms in both biomes and not every run (LoAF blocking 0). Tris ~45.5k mean; textures 26; GPU estimate 159.6–161.1 MiB in both; programs plateau 48 vs 44; chunk-build frames 3.1–9.7 ms vs 4.5–9.6 ms. (3) **PASS**. Fresh-select counts for arches are identical before and after the dunes detour: 136 meshes, 62 draws, 27,083 tris, 68 uniform buffers, 36 programs, 49 listeners. Geometry/attribute growth is the bounded shared-GLB cache (initialised asset geometries 92→128→128 of 278; own ≤22). Heap growth fell 39→27→7 KB/s. **Headless desktop Chromium on an M3 Pro is not a phone GPU; no mobile numbers were produced.**
Potential regressions: `Scenery.js:61`. The per-chunk `Aqueduct_piers` InstancedMesh (1–4 instances) costs +1 draw per pier chunk and compiles a new vertex program and pipeline per chunk (uniquely named `NodeBuffer_<id>`). Arches compiles 26 vertex programs and 27 pipelines over 14 chunks, vs 16 and 18 over 15 chunks in dunes. There is no hitch on the M3 Pro, but it is a likely chunk-seam hitch on mobile GPUs. The pre-existing pebble mesh (`Journey.razor.js:664`) has the same issue in every biome.
Fix proposal: create one pier InstancedMesh (capacity 30) and one pebble InstancedMesh (180) per level. Rewrite their instance ranges and `count` in `updateChunks`, and dispose them in `clearScene`. This gives one compile per level, −1 to −5 draws, and no per-chunk instance buffers. Optionally prewarm with `renderer.compileAsync(scene, camera)` after `selectLevel` to remove first-use pipeline hitches.
Remaining work / top 3 risks:
1. Per-chunk shader and pipeline compiles (pebbles in all biomes, plus piers in arches): ~1.7–1.9 compiles per chunk at each chunk seam. This is the main mobile hitch risk; fix above.
2. ISS-015 4096² surface maps: 158.3 of ~160 MiB of three's GPU estimate in every biome, and a 184–228 ms main-thread long task on every level select at ≥1200 px. Use R8/2048²/pre-baked/worker generation.
3. Unverified device headroom. Chunk-build frames are 3–10 ms on an M3 Pro (3–6× the median frame). The full-screen hashed star field in the ruins sky has unknown fill-rate cost on phone GPUs. Occasional 250–300 ms first-use pipeline frames remain. Heap plateau has only been shown to ~6 min. Still needed: iOS Safari / Android Chrome FPS and thermal, the WebGL2 fallback, arches at 390×844, 15/30-min sessions and >60 Hz displays.

## H2-006 / GAME-027 — per-level instance pools + pipeline warm-up (2026-09-25)
Task: (1) one per-level pebble InstancedMesh (180) and one pier InstancedMesh (30), reused across streamed chunks, with placement identical; (2) warm up shaders/pipelines after level load so first-use stalls go away, without delaying Start; (3) optional `getBest()` cache. Skipped (3): it touches Hud.js (UiAgent).
Changes:
- `Scenery.js`: `pebbleMatrices`, `pierMatrices` (the old placement code, now writing matrices into a Float32Array), `createChunkInstancePool` and `fillChunkInstancePool(pool, chunks, first, last)`. Fills are sorted, capacity-clamped and allocation-free. `createSceneryChunk` stores `userData.pierMatrices` instead of adding its own InstancedMesh.
- `World.js`: `state.chunkInstances` pools are created before the first `updateChunks`. They are refilled on every chunk-set change, including after `resetPlayer`, which calls `updateChunks`. They are culled per frame against the camera's x range (`cullChunkInstances`; allocation-free, rewrites only when the range changes) and disposed in `clearScene`. `createPipelineKeepers` / `disposePipelineKeepers` provide one zero-area proxy mesh per material × vertex layout (incl. index) × receiveShadow × castShadow. Sources: live chunks, scenery/sandstone GLB props, env terrain/skyway/ridge materials.
- `Render.js`: `state.scenePass`. Once per level after `levelReady`, `startPipelineWarmup` runs `compileAsync` on the keepers and the transients (landing pulse, pickup ring, trail, pier pool, 12 streaks). The scene pass's render target stays set during the async compile, because node materials read `getRenderTarget()` while they build; the RAF loop swaps it out only around `pipeline.render()`. After that, 4 items per frame join a real frame, so their render objects exist in the frame's own context. Nothing visible is drawn. Aborts on level switch or dispose re-release renderer data. `state.pipelineWarmup` records compileMs, ms, programs and keepers.
Files modified: `src/MudBlazorWebAppJeremyEtu.Client/wwwroot/js/journey/Scenery.js`, `…/wwwroot/js/journey/runtime/World.js`, `…/wwwroot/js/journey/runtime/Render.js`, new `…/tests/journey-world.test.mjs`, `.opencode/notes/performance.md`, `.opencode/notes/agents/performance.md`.
Dependencies / bumps needed (not my files):
- `World.js?v=1→2` in `Render.js`, `runtime/Simulation.js` and `Pages/Journey/Journey.razor.js`. I left my own Render.js import at `?v=1` so all three importers change together; bump it with them.
- `Render.js?v=1→2` in `Pages/Journey/Journey.razor.js`, then `Journey.razor.js?v=75→76` in `Journey.razor`. `Scenery.js?v=20` is already bumped inside World.js (its only importer).
- When WorldSequence `?v=10` (PhysicsAgent) lands, change World.js and Scenery.js from `?v=9` to `?v=10`.
- Add `tests/journey-world.test.mjs` to `package.json` `test:journey`.
- `State.js`: declare `chunkInstances: null, pipelineWarmup: null, scenePass: null`. They are currently added dynamically.
- AudioAgent: create or resume the AudioContext before Start, because `initAudio` takes 125 ms of the first Start frame.
Tests performed: `node --check` on all 3 files. `node --test tests/journey-world.test.mjs` 7/7: bit-identical to verbatim ports of the old pebble/pier code, streaming with a resetPlayer rebuild, range culling, zero allocations over 1,000 refills, capacity clamp, shared-asset flags, no InstancedMesh left in scenery chunks. `npm run test:journey` 108/108. Release build 0 warnings / 0 errors on the live tree and on both A/B trees. Browser A/B: see `../performance.md` "H2-006". At 1280×720, programs/pipelines compiled after Start go from 24–36 / 17–26 to **0 / 0** in all 3 biomes, and frames > 33 ms from 1–4 to 1. At 390×844, the 250–283 ms GPU stalls (×4) disappear and the select worst frame drops from 400 to 50 ms. Draws are unchanged or lower (−0.5…−1.3 mean, max −1…−2), fresh-frame triangles are identical, and GPU memory is +0.1 MiB. Select→ready is unchanged (median 257–274 vs 264 ms). Start latency is +10 ms only when Start is clicked the instant the button enables. Placement: 43/43 chunk hashes identical. **Headless Chromium on an M3 Pro, not a phone.**
Potential regressions:
- Up to ~57 extra uniform buffers per level (keeper and warm-up render objects; bounded, stable over 8 switches) and +10–14 live programs per level (kept warm by design).
- The pools draw one instance range for all visible chunks. Transparent/opaque sort ties now break on the pool's id rather than per chunk (opaque only; no visible change).
- The warm-up's first frame costs ~17 ms of JS during the static preview.
- On Safari (no `scheduler.yield`), three's `compileAsync` yields one frame per item: ~30 items ≈ 0.5 s async.
- Pipelines for materials whose properties change at runtime (`applyBiomeMaterials`) are not kept warm.
Remaining work: verify on iOS Safari / Android Chrome, WebGL2 fallback. Re-measure after the R1 integration, especially Environment's biome material switching and the camera zoom. ISS-015 surface maps (170–207 ms of the select task). Instanced speed streaks (≤ −11 draws). Parallax refactor (−15 ridge draws, R3).

## R4 — reducedEffects tier, ISS-015 surface maps, ISS-032 (2026-09-25)
Task: build a quality tier `reducedEffects`. It turns on automatically for narrow screens, a coarse pointer or low measured FPS, and the `graphics` setting can override it. It lowers weather particles and banks, wildlife density, the visibility floor (0.5) and the surface textures. Also fix ISS-015 (2 × 4096² RGBA) and ISS-032 (zero-index draw). Take one ≤ 60 s sample.

Changes:
- `RenderQuality.js`:
  - `GRAPHICS_MODES` ('auto' | 'full' | 'reduced'), `EFFECT_TIERS` (full / reduced limits), `graphicsMode(settings)`, pure `effectsTier(mode, { width, coarsePointer, lowFps })`, `surfaceTextureSize(tier, width)`.
  - `resolveEffectsTier(quality, settings, width)`, which is cached on its inputs and allocates nothing. It writes `quality.tier` / `tierReason`.
  - `measureRenderQuality` now latches `quality.lowFps` after 3 slow measurements in a row (fps < 0.82 × refresh) at the 0.8 ratio floor. The latch is sticky per session.
  - Also added `applyVisibilityFloor(weather, fx, floor)` and the ISS-032 guard `hasDrawRange(object)`.
- `SurfaceTextures.js`:
  - New pure `surfaceHeights(kind, size, out, grainScale)`. `createSurfaceTextures` now returns an **R8 `DataTexture`** (linear mipmapped, anisotropy 8, same repeat, rows stored bottom-up like the flipped canvas).
  - The grain is scaled by size/4096 so the minified look matches the 4096² reference.
  - No canvas or ImageData is retained.
- `Environment.js`: import is now versioned (`SurfaceTextures.js?v=`; it was unversioned, so cache busting missed it). Exposes `surfaceSize`.
- `runtime/World.js`:
  - Surface size comes from the tier: 2048² from 1200 px wide on the full tier, otherwise 1024².
  - Weather particles are always built at full capacity, and `setLimits` from the tier is applied every frame.
  - The visibility floor is applied after `schedule.sample`.
- `Particles.js`: `createWeatherParticles().setLimits(streaks, banks)` and a `limits` getter. This is a live change with no rebuild.
- `runtime/Wildlife.js`: `wildlife.density` is read from `state.performance.tier.wildlife` every frame. It scales the flock target, perch count, skinks and mote cells (at least 1 when planned). Rare events are unchanged.
- `runtime/Render.js`:
  - The tier is resolved in `createRenderer`, in `resize` and every frame (cached stage width, no layout read).
  - **ISS-032 fix:** the warm-up no longer forces visible any mesh whose draw range is empty. The idle weather streaks and banks (drawRange 0) were being drawn with 0 indices on every level warm-up; their pipelines are already held by their keepers.
  - `/journey?debug` → `window.__JOURNEY_QUALITY__.snapshot()` gives tier, reason, lowFps, limits, surfaceSize, weather limits, wildlife density, visibility and three's `info.memory`.

Files modified: `wwwroot/js/journey/{RenderQuality,SurfaceTextures,Environment,Particles}.js`, `wwwroot/js/journey/runtime/{World,Render,Wildlife}.js`, `tests/journey-{environment,particles,weather,wildlife}.test.mjs`, version hashes rewritten by `tools/journey-versions.mjs`, `.opencode/notes/performance.md`, `.opencode/notes/agents/performance.md`.

Dependencies:
- **UiAgent: expose the settings key `graphics`: 'auto' | 'full' | 'reduced'** (default 'auto'; French labels e.g. « Effets : Auto / Complets / Réduits »). `Settings.normalizeSettings` currently drops unknown keys, so add `graphics` there (`GRAPHICS_MODES` can be imported from `RenderQuality.js`). No other wiring is needed: `applySettings` sets `state.settings` and the render loop picks up the change on the next frame. Surface maps follow at the next level load. Optional hint for a UI note: `__JOURNEY_QUALITY__.snapshot().reason` gives the auto reason.
- GameDirector: close ISS-032 and ISS-015 in `issues.md`.

Tests performed:
- Focused tests: environment 17/17, particles 10/10, weather 5/5, wildlife 5/5, world 7/7. The new tests cover:
  - R8 heights equal the historical canvas with flipped rows (≤ 1 LSB);
  - 2048² vs 4096² at 128 and 64 texels/unit: RMS height < 0.6/255, slope error < 7 %;
  - DataTexture format and filters;
  - tier rules and the low-FPS latch;
  - resolve caching;
  - `hasDrawRange`;
  - weather `setLimits` with no rebuild, and idle meshes never visible with an empty range;
  - the visibility floor touches presentation fields only, with `thin` consistent;
  - the reduced tier halves motes and at least halves fauna, with no new meshes.
- `npm run test:journey`: 286/287. The one failure is `journey-combo` « grab spam », which is Combo.js (GameplayAgent work in progress) and imports none of my files. Earlier runs also briefly showed music and story failures from in-flight edits by others.
- `node tools/journey-versions.mjs --check`: OK. `dotnet build -c Release`: 0 warnings / 0 errors.
- One 41 s browser sample: headless Chromium, M3 Pro, WebGPU, 1280×720 DPR 1. Full numbers are in `../performance.md` (R4). Summary:
  - FPS 58.5 mean, p50/p99 16.7/16.8 ms, max 416.7 ms (3 frames > 33 ms).
  - Draws 67·77.7·91; triangles 44.1k mean.
  - three texturesSize 158.3 → **83.6 MiB**, total 159–161 → **84.8–86.5 MiB**.
  - selectLevel 200 → **107–157 ms**; long task 184–228 → **57–99 ms**.
  - Surface pair generation 148.5 → 27.6 ms.
  - **0 console warnings** (ISS-032).
  - **Not a phone. The reduced tier was not browser-measured.**

Potential regressions:
- The 1024² path (portrait) now has grain × 0.25 (sub-level, matches the desktop reference).
- The reduced tier removes up to half of the fauna and lifts storm visibility to 0.5, so storms are lighter on mobile (living-world spec intent).
- Mote cells re-space when the tier flips mid-run (a one-time pop).
- WebGL2 fallback: R8 + generated mipmaps is expected to work but is unverified.
- The 416 ms frame during play is unattributed (not seen in the earlier Libre samples; this run is a Voyage start from the premise).
- Live programs are at 90 (vs 42–50 in H2-006), from R3/R4 content that was not investigated.

Remaining work:
- Measure the reduced tier on a physical phone (FPS, fill, thermals).
- Attribute the 416 ms frame (LoAF/GPU).
- Audit program count growth.
- Optionally cap the shadow map and pixel ratio on the reduced tier.
- WebGL2 check of the R8 maps.

## V6 polish — ISS-040 ghost rider draw calls (2026-09-26)
Task: bring the ghost rider (`runtime/Ghost.js`, V4) from ~30–40 draws to ≤ 3 while keeping the pose readable, the record flag at 1 draw, the TechnicalQa warm-up path (`prepareGhostWarmup` → `Render.js:214-215`) and correct disposal. If cheap, count the on-screen draws of Flow III + storm.
Changes (`src/MudBlazorWebAppJeremyEtu.Client/…`):
- `wwwroot/js/journey/runtime/Ghost.js`:
  - `:10-19` header.
  - `:31-37` constants: tint, skipped `HandWing`, baked light.
  - `:39-76` affine helpers and `visibleParts`.
  - `:78-141` new export `bakeGhostRider(template)`. It bakes every visible rider mesh relative to the template root into one position/colour/index set, parts sorted back to front, colour = tint × part lightness × baked lambert. It is baked once per template (`:146` WeakMap).
  - `:148-154` `ghostMaterial`: MeshBasicMaterial, transparent, FrontSide, `forceSinglePass`, depthWrite false.
  - `:156-180` `ghostRider`: one Mesh in a scaled Group. It owns its BufferGeometry and material; no shadows; renderOrder 2.
  - `:184-221` flag: pole + pennant in one indexed geometry, 1 draw (was 2 meshes).
  - `:249-262` `disposeGhost` dispatches `dispose` and frees each mesh's geometry and material.
  - `:289-312` `updateGhost` only sets x, y and angle. The limb `animate()` and the `lastX` speed estimate are removed.
  - The `Rider.js` import is dropped.
  - `prepareGhostWarmup`, `setupGhost` and the recorder are unchanged in behaviour.
- New `tests/journey-ghost.test.mjs`: 8 tests with a three stub, and the shipped `rider.glb` parsed into the stub scene.
- `package.json`: the new test is added to `test:journey`.
- `?v=` hashes rewritten by `tools/journey-versions.mjs`. The run also rewrote hashes for other agents' in-flight edits.
- `Render.js`: no change needed. It already spreads `state.ghostWarm`, which is still `[ghostRoot, flagRoot]`.
Files modified: `runtime/Ghost.js`, `tests/journey-ghost.test.mjs` (new), `package.json`, version hashes, `.opencode/notes/{performance,issues,progress}.md`, `.opencode/notes/agents/performance.md`.
Dependencies: none blocking. Optional (not my files): `forceSinglePass = true` on the StormFx body (CameraAgent/VfxAgent) and on the Flow ribbon (`Particles.createFlowRibbon`) would save −1 draw each. `State.js` needs no new fields.
Tests performed:
- `node tools/journey-versions.mjs`: rewritten, then the check is clean.
- `npm run test:journey`: **425/425**, including 8 new ghost tests. A re-run after GameplayAgent's parallel `Simulation.js` edits (03:07) gave 424/431: 7 physics/flow/storm failures in `journey-features` and `journey-storm`, which do not import `Ghost.js`. `journey-ghost` still passes 8/8. The 8 ghost tests cover:
  - rider.glb bake: 15 parts, 2 183 vertices, 3 086 triangles, wing skipped;
  - node transforms, back-to-front order, lit vs back faces;
  - ghost + flag = 2 draws, with material flags (transparent, FrontSide, `forceSinglePass`, no depthWrite, no shadows);
  - flag geometry: 13 triangles, pennant facing +z;
  - pose follows the trace, and the ghost hides at the end of the trace or when not playing;
  - warm-up copies share the pipeline setup and the bake, but not geometry or material;
  - dispose frees the ghost and flag and leaves the warm-up copies;
  - missing template, Zen.
- `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release`: 0 warnings, 0 errors.
- Browser (headless Chromium, M3 Pro, WebGPU, 1280×720, :5191, stopped afterwards): same-seed passive replays compared in 10 m bins.
  - No ghost: 71·79.0·86.
  - Old ghost: +24…+31 while in frame (103–113).
  - New ghost: **+0.4…+1.4, mean +1.0**, in frame for the whole run.
  - FPS 60 in all runs (vsync cap).
  - Programs 107 → 107 across the record-seed Start, so the warm-up still works.
  - The ghost is visible as a translucent pale-cyan rider (`$TMPDIR/opencode/perf-v6/g1-crop.png`).
- **Not a phone.**
Potential regressions:
- The ghost is now an unlit rest-pose silhouette. There is no limb, crouch, arm or trick animation, and no texture detail. Its body keeps the board angle, and overlapping parts blend in baked depth order.
- FrontSide only: open surfaces that face away from the camera (tube end caps) do not draw. That is invisible at opacity .34. The scarf and the goggles face the camera.
- The rider scale is read at ghost creation, as before.
- WebGL2 fallback not checked (MeshBasicMaterial + vertex colours is standard).
Remaining work:
- `forceSinglePass` on the storm body and the Flow ribbon (−2 draws in storm + Flow).
- A browser measurement of Flow III + storm.
- Still missing: physical-device FPS/GPU baselines (iOS Safari / Android Chrome), the WebGL2 fallback, and long sessions.

## Echo v2 — moteur WebGPU (20/11/2026)
Task: Echo v2 engine foundations: shared Assets.ts (GLTF + meshopt + KTX2, refcount), compression tool, CSM shadows, tone mapping, zero-allocation frame loop, impact camera shake, water splash/ripples.
Changes: new `Scripts/echo2/{Assets,Shadows,Splash}.ts`, `tools/compress_assets.mjs`, `tests/echo2/engine.test.ts`; View/Camera/Pbr/Hero/Water/WaterMaterials/IK/FootLock/Poses/Leaf/Mirror/Effects/Ambience/Salle/Sky/Bindings/MenuFields edited; Neutral tone mapping; fixed sun behind-left (SUN_DIRECTION).
Tests performed: typecheck, lint, test:echo2 77/77, build, test:stack 30/30. Chrome WebGPU, MacBook, level start, 8 s: high 110-117 → 107 fps (1 % low 59 → 47-59), ultra 62 → 60 (32 → 28); draw calls 214 → 494 (high; ~235 from 3 cascades, decor grew in parallel); texture memory 515-554 → 491 MB with more textures. PBR textures GPU 96 → 24 MB, disk 45.4 → 31.8 MB.
Remaining work: Input.ts/Cape.ts still allocate a few small objects per frame (APIs pinned by tests); cascades could skip small casters; WebP textures (ronceur) not transcoded.
