# Performance baseline and budget

Existing: refresh-aware adaptive pixel ratio, fixed 120 Hz simulation, five 48-unit chunks around the player, pooled/shared geometry in assets and instanced pebbles. `/journey?debug` exposes `window.__JOURNEY_DIAGNOSTICS__.snapshot()` (FPS, refresh rate, ratio, chunks, draw calls, triangles, geometries, textures). UI is sent to Blazor about every 210 ms; rendering remains in JS.

Unmeasured: real desktop/mobile FPS, startup time, 1/5/15/30-minute memory and GPU behavior. Record device/browser/resolution/refresh, biome, duration, FPS distribution, draw calls, triangles, textures, heap/GPU where observable and loading bytes before optimization. Watch synchronous two-surface 4096² generation on wide stages, per-frame pickup/scenery updates, cloned mesh counts, particle load and CDN fallback. Do not present target numbers as measured results.

First-cycle browser sample (Playwright desktop Chromium, 1280×720, hosted debug build, short session): pixel ratio 1, 3 loaded chunks, 29 textures and 35–46 geometries across inspected biomes. Diagnostic `fps`/`refreshRate` remained 0 in the sampled snapshots; `render.calls` was ~4,000 then rose to ~54,000 while not playing. Treat this render counter as potentially cumulative; do not infer per-frame draw calls or device performance from it. GAME-017 should validate/reset instrumentation and profile real hardware before setting a budget.

Second-cycle sample (local Playwright Chromium, 390×844, active desert run): diagnostics now report frame deltas around `pipeline.render()`. After ~3 seconds: FPS 60, 15 calls/frame, 29 textures, 3 chunks. After ~1 and ~2 additional minutes: FPS 60, 15 calls/frame, 29 textures, 5 chunks, geometry counts observed 93→92→102 (chunk composition changes; not proof of a leak). This is browser automation on one desktop machine with a narrow viewport, **not physical mobile hardware**; no GPU memory measurement. `WorldSequence` bounded phrase cache Node microbenchmark: 600k local calls 32.2→10.9 ms, scattered 45.4→46.1 ms. Need real-device and repeated biome-switch baselines.

Third-cycle sample (GAME-025, local Playwright Chromium on macOS, 1280×720, pixel ratio 1, WebGPU backend, dev server, aube-des-dunes, active then paused run): `renderer.info.render` exposes `calls` (cumulative `render()` passes), `frameCalls` (15 passes/frame) and `drawCalls` (per-frame draw commands). The diagnostics `render.calls` value of 15 is **passes, not draws**; real draws were ≈79–95/frame while playing and 83 with the trail hidden on a paused frame. The per-mesh rider trail keeps 8–9 flecks alive at 120 Hz (≈17 Mesh creations and removals per second, ≈53 KiB/s JS heap churn in a Node bench using real three objects) and costs 7–8 draws. The pooled `createTrailPool` InstancedMesh cuts that to 1 draw with no measurable allocation (injected at runtime for the A/B; not wired in yet). Speed streaks: 12 shared-asset clones, ≤12 draws at full rush, no allocations. Still browser automation on one desktop, not physical mobile hardware; no GPU memory measurement.

## Cycle 5 measurement (2026-09-25)

Setup: Release publish (`dotnet publish … -c Release`), Production host on :5213 (InteractiveServer render mode, SignalR hub connected), `/journey?debug`, aube-des-dunes, playwright-cli **headless Chromium 154 on macOS 27 / Apple M3 Pro**, WebGPU backend, DPR 1, 60 Hz vsync-capped. Scripted play: charge-jump + held-air flip every ~2–2.6 s (flips, clean landings, wipeouts, pickups, ×2–×4 chains, music levels 0→2). Instrumentation injected at runtime only (Playwright route appends `window.__JOURNEY_STATE__ = state`; wrappers on `dotnet.invokeMethodAsync`, `BaseAudioContext.create*`, `WebSocket`, rAF, LoAF; CDP `HeapProfiler.collectGarbage` + `Runtime.getHeapUsage`). **This is not a physical mobile GPU**; 390×844 is viewport emulation on the same Mac.

| | 1280×720 (82 s) | 390×844 A (88 s) | 390×844 B, dispose patch (77 s) |
|---|---|---|---|
| FPS mean / frame p50·p95·p99 / max | 59.4 / 16.7·16.8·16.8 / 283 ms | 59.8 / 16.7·16.7·16.8 / 317 ms | 59.8 / 16.7·16.7·16.8 / 267 ms |
| frames > 33 ms | 6 | 1 | 1 |
| game rAF JS time p50·p95·p99·max | – | 1.4·1.9·2.5·8.9 ms | 1.2·1.6·2.0·8.4 ms |
| chunk-rebuild frame JS | – | 4.4–7.9 ms (n=18) | 4.7–8.4 ms (n=15) |
| drawCalls/frame (min·mean·max) | 74·82.5·90 | 55·63.4·72 | 55·62.9·69 |
| render passes (`calls`) | 15 | 15 | 15 |
| triangles | 33k·45.8k·52k | 25k·33k·48k | 25k·32.6k·48k |
| geometries / textures | 42→100 / 26 | 40→95 / 26 | 40→91 / 26 |
| `renderer.info.memory.total` (GPU est.) | 159–161 MiB (textures 158.3) | 44–46 MiB (textures 43.4) | same |
| programs | 43→64 (rising) | 39→61 (rising) | 41→45 (plateau 44) |
| uniformBuffers | 72→1519 (+8/s) | 82→687 (+7.6/s) | 142–186 (bounded) |
| `dispose` listeners on live materials | 1808→1973 in 21 s | 61→648 | 119–162 (bounded) |
| JS heap after forced GC start→end | 12.98→19.04 MB (+74 KB/s) | 12.65→18.58 MB (+68 KB/s) | 12.79→16.32 MB (+46 KB/s) |
| `Update` interop | 4.88/s (400) | 4.83/s (423) | 4.88/s |
| Blazor circuit WS frames up/down | 9.8/s (0.8 KB/s) / 9.5/s (2.5 KB/s) | 9.7 / 9.5 (2.4 KB/s) | – |
| SignalR hub (broadcast) | 7.5 msg/s, 2.7 KB/s | 7.5 msg/s | – |
| AudioNodes created | ~108/s | ~101/s; music L0 ≈ 93/s, L2 ≈ 117/s | L0 ≈ 90/s, L2 ≈ 122/s |
| SFX | 121 plays, max 3 voices, 0 dropped/stolen | 122 plays, max 2 voices, 0 dropped | – |

Load (goto → `levelReady`, cold in-memory profile, 44 resources, 6.8 MB transferred / 11.8 MB decoded): 1280 **2.65 s** with main-thread long tasks 183 + 220 + 61 ms (two 4096² surface maps; first request to a freshly started server, so it also includes server warm-up); 390 **0.53–0.55 s**, long tasks 53 + 52 ms (1024² maps).

Comparison with earlier baselines: the pooled trail is visible in the new `drawCalls` diagnostic. The cycle-3 1280 range while playing was 79–95 (per-mesh trail, measured externally); it is now 74–90. The 15 `calls` are passes, as documented in cycle 3. Textures dropped 29 → 26 and geometries sit in the same range as cycle 2 (93–102). FPS is still vsync-capped at 60. Cycle 5 adds no frame-time regression on this machine: combo, intensity and trail paths allocate nothing per frame. Measured costs are ~+25–30 AudioNodes/s at music level 2 and ~0.5 forced HUD calls/s.

**Leak found (pre-existing, not cycle 5): chunk RenderObjects are never released.** In three r186, `RenderObject` frees itself on object/material `dispose` (`renderers/common/RenderObject.js:358–360`), but geometry `dispose` only clears attributes. `disposeObject()` (`Journey.razor.js:587–594`) removes chunks without dispatching `dispose` on their objects. Chunk meshes use shared materials (`sand`/`rock`/asset materials) that are never disposed, so every removed mesh stays reachable through `material._listeners.dispose`, including its geometry's CPU arrays, bindings and object uniform buffer (~383 B GPU each). Result: about +7.5 RenderObjects/s while travelling. Separately, each per-chunk pebble `InstancedMesh` (`:629–641`, 36 instances, uniform-buffer path in `nodes/accessors/Instance.js`) compiles a new vertex shader, because the WGSL buffer is named per node (`NodeBuffer_<id>`), so programs grow with every chunk. A runtime A/B that adds `object.traverse(c => c.dispatchEvent({ type: 'dispose' }))` before `remove` bounds uniform buffers (142–186) and listeners (119–162), and plateaus programs at 44. It also cuts post-GC heap growth from ~68 to ~46 KB/s (the remainder may be warm-up; this was not judged in a short session).

**Other hitches:** single 250–320 ms frames at run start or on first effect use have LoAF `blockingDuration` 0, so they are GPU/pipeline compiles, not JS. Chunk rebuild frames are 3–6× the median JS frame (4.4–8.4 ms on M3 Pro); expect several times more on phones.

Not measured: real mobile GPU/thermal behavior, WebGL2 fallback, 5/15/30-min sessions, >60 Hz displays, GPU memory outside three's own accounting, and Blazor server CPU per circuit.

## Cycle 5 final gate (2026-09-25)

Setup: Release publish from the current tree (served files byte-identical to source; `Journey.razor.js` with `dispatchEvent({ type: 'dispose' })` in `disposeObject`/`clearScene`, WorldSequence `?v=9`, arches-de-lune). Production host on :5242. `/journey?debug`, 1280×720, DPR 1, **headless Chromium 154 on macOS 27 / Apple M3 Pro, WebGPU, 60 Hz vsync-capped**. Same scripted jump/flip play and runtime-only instrumentation as in the Cycle 5 measurement, plus a `backend.createProgram`/`createRenderPipeline` counter. **Desktop headless Chromium is not a phone GPU.** Validity note: the laptop went into clamshell sleep between 19:48 and 20:27, so runs overlapping that window were discarded. Kept runs are before 19:48 or inside `caffeinate`, with no Sleep entry in `pmset -g log`. A replicate pass on the same build at 19:24–19:31 is shown as "rep".

**1. Leak fix verification (les-falaises-roses, 86 s; same method as the pre-fix run)**

| | pre-fix (dunes, 82 s) | falaises post-fix | falaises extended to ~370 s | dunes post-fix (S3-D, 73 s) |
|---|---|---|---|---|
| uniformBuffers | 72→1519 (+8/s) | 73→173, range 101–203, slope after 20 s −0.22/s | 176 (x 1796) → 188 (x 3251) → 154 (x 4370) | 72→155, slope 0.00/s |
| `dispose` listeners on live materials | 1808→1973 in 21 s | 53→150, range 80–179, slope −0.21/s | 153→164→131 | 53→132 |
| programs (live) | 43→64 rising | 38→44, plateau 42–45 | 44–45 | 36→44 |
| JS heap after forced GC | +74 KB/s | 13.63→17.25 MB, +42 KB/s (rep +43.6) | 18.42→18.82→18.71 MB (flat after ~3 min) | +27 KB/s (warm page) |

Result: **PASS**. The fix holds. Uniform buffers and listeners are bounded and oscillate with chunk composition. Programs plateau. Heap growth is now warm-up that levels off at ~18.7 MB within this session. `info.memory.geometries` still rises (41→99) but is bounded. The accounting shows 92–136 initialised shared GLB geometries (never disposed; the library has 278) plus only 15–22 chunk-owned ones.

**2. arches-de-lune vs les-falaises-roses (1280×720)**

| | falaises (86 s; rep 84 s) | arches (85 s; S3-A0 73 s; S3-A1 73 s; rep 84 s) |
|---|---|---|
| FPS mean | 59.8 (rep 59.6) | 59.8 / 60.0 / 60.0 (rep 59.8) |
| frame p50·p95·p99 | 16.7·16.7·16.8 | 16.7·16.7·16.8 (all runs) |
| worst frame / frames > 33 ms | 250 ms / 1 (rep 300 / 4) | 283 / 2; S3 runs 16.8 / 0; rep 283 / 3 |
| game rAF JS p50·p99·max | 1.8·2.7·9.6 ms (rep 1.5·3.1·9.1) | 1.6·2.7·8.4; 1.3·2.3·7.9; 2.0·2.9·10.0 |
| drawCalls/frame min·mean·max | 72·81.6·91 (rep 70·82.5·91) | 67·80.4·96; 66·79.8·93; 66·80.3·91 (rep 67·80·97) |
| draws, fresh start frame | 65 | 62 |
| triangles mean / max | 45.7k / 52.2k (rep 46.5k / 53.1k) | 45.4–45.7k / 51.5–52.2k |
| textures | 26 | 26 (stars are procedural in the shader, no texture) |
| three GPU estimate | 159.6–160.9 MiB (textures 158.3) | 159.6–161.1 MiB (textures 158.3) |
| programs live | 42–45 | 42–50 (plateau ~48) |
| chunk-build frame JS | 4.6–9.6 ms, median 7.6 (rep 4.5–6.9, median 5.5) | 3.1–7.3 (5.6); 4.2–7.1 (6.0); 3.2–9.7 (7.2) |
| shader programs compiled while travelling | dunes (S3-D): 19 over 15 chunks = 16 vertex (15 pebble) + 3 fragment; 18 pipelines | 32 over 14 chunks = 26 vertex (15 pebble + 9 pier) + 6 fragment; 27 pipelines (both S3 runs) |
| level select → ready | 316–323 ms, long task 212–228 ms | 282–329 ms, long task 184–219 ms |
| `Update` interop | 4.88/s | 4.82–4.87/s |

Budget: drawCalls ≤ falaises + 8 is a **PASS**. Mean draws are −1 to −2, max is +5/+6 (91 → 96/97), and the fresh frame is −3. FPS and frame time show no measurable difference on this machine, and the run-to-run spread in chunk-build time is larger than the biome difference. The ~250–300 ms worst frames occur in both biomes and not in every run; LoAF `blockingDuration` 0 means pipeline/GPU work, not JS.

**3. Level switch arches → dunes → arches (one page, ~73 s play each)**

| fresh select (x = 2, 3 chunks) | meshes | draws | tris | uniformBuffers | programs | mat listeners | geometries (info) | attributes | heap after GC |
|---|---|---|---|---|---|---|---|---|---|
| arches #1 (after page-load dunes) | 136 | 62 | 27,083 | 68 | 36 | 49 | 39 | 105 | 13.14 MB |
| dunes (page-load baseline: 72 / 36 / 53) | 151 | 66 | 26,943 | 72 | 36 | 53 | 97 | 268 | 17.02 MB |
| arches #2 | 136 | 62 | 27,083 | 68 | 36 | 49 | 133 | 368 | 19.03 MB |

After each run ended: arches #1 ub 180 / programs 48, dunes 160 / 44, arches #2 175 / 48. Result: **PASS**. Per-level renderer resources return exactly to baseline. The growth in geometries and attributes is the shared-GLB cache: 92 → 128 → 128 initialised asset geometries (plateaued), with 15–18 own geometries and 1 unexplained. The GPU total moves 159.1 → 159.5 MiB. Post-GC heap growth fell to 39 → 27 → 7 KB/s. Treat it as warm-up, not a leak, but it still needs confirming with a 15–30 min run.

**Regression found (not a budget failure): the per-chunk pier InstancedMesh compiles a shader for each chunk.** `Scenery.js:61` (`new THREE.InstancedMesh(template.geometry, template.material, count)`, count 1–4) adds up to 1 draw per chunk. In three r186 its instance buffer is a uniquely named `NodeBuffer_<id>`: WGSL lengths are 3704/3711 (pebbles 3421/3428). A constant 7-character difference is consistent with the per-node buffer name, but the source was not diffed. So each pier mesh compiles a new vertex program and pipeline, on top of the existing one-per-chunk pebble compile (`Journey.razor.js:664`). Arches therefore compiles ~1.7 vertex programs and ~1.9 pipelines per chunk, versus ~1.1 and ~1.2 in dunes. This is invisible on the M3 Pro (0 frames > 33 ms in S3) but is chunk-seam hitch risk on phones. Fix: keep one level-lifetime pier InstancedMesh (capacity: piers in 5 chunks, i.e. 5 × 6 is enough), owned next to the pebbles. Rewrite its matrices and `count` in `updateChunks`, and dispose it in `clearScene`. Do the same for pebbles (one 180-instance mesh). Both then compile once per level. The step cairns (`Scenery.js:90`, one mesh each) and the moon gate are single meshes and cheap.

Not measured: physical iOS/Android GPUs (fill rate of the full-screen hashed star field, thermal), WebGL2 fallback, portrait/390 px for arches in this gate, sessions > 6 min, > 60 Hz displays, GPU memory outside three's own accounting.

## H2-006 / GAME-027 — instance pools + pipeline warm-up (2026-09-25)

Setup: two Release publishes of the same R1 base tree (the H2-000 snapshot), before = unchanged, after = only `Scenery.js`, `runtime/World.js` and `runtime/Render.js` replaced. Production host on :5262, `/journey?debug`, **headless Chromium 154 on macOS 27 / Apple M3 Pro, WebGPU, DPR 1, 60 Hz vsync cap**. Scripted charge-jump + flip play; runtime-only instrumentation (route-injected state, `backend.createProgram`/`createRenderPipeline` counters, rAF/LoAF, CDP profiler). A smoke run on the live integrated tree (other agents' R1 work) passes too: no errors and 0 programs compiled after 3 s of play. **Desktop headless ≠ phone**. At 390×844 the GPU stalls are more visible, but this is still the M3 Pro.

What changed: (1) one level-lifetime pebble `InstancedMesh` (180) and one pier `InstancedMesh` (30, ruins only), filled from per-chunk matrices whenever the chunk set or the visible chunk range changes. (2) An async per-level warm-up after `levelReady`: `compileAsync` of the transient effects plus ~13 "keepers", then one real frame per 4 items so their render objects exist in the frame's own context. Keepers are zero-area proxy meshes, one per material × vertex layout (incl. index) × receiveShadow that chunks can hold. They hold pipeline, programs and node state for the whole level (three r186 frees these when the last user goes away, e.g. in `resetPlayer`'s chunk rebuild at Start).

| 1280×720 | before | after |
|---|---|---|
| programs / pipelines compiled after Start, arches 60 s (~530 m, chunk 13) | 36 / 26 (3 runs, 21 programs after 3 s: 18 vertex = 11 pebble + 7 pier) | **0 / 0** (3 runs) |
| same, falaises 45 s / dunes 45 s | 25 / 18 · 24 / 17 | **0 / 0 · 0 / 0** |
| worst frame in first 3 s after Start | 150–167 ms (LoAF blocking 100–128) | 117–133 ms (blocking 85–92) |
| frames > 33 ms per run | 1–4 (one run: a 300 ms GPU frame at 5.3 s, first chunk-2 compile) | 1 (the Start frame) |
| draws/frame mean · max (arches / falaises / dunes) | 79.3 · 94 / 81.6 · 92 / 82.3 · 91 | 78.8 · 92 / 80.5 · 91 / 81.0 · 90 |
| draws, fresh select | 62 / 65 / 66 | 62 / 65 / 66 |
| triangles, fresh / mean (arches) | 27,083 / 44.5–44.8k | 27,083 / 44.9–45.0k |
| three GPU estimate | 159.1–159.2 MiB | 159.3 MiB |
| uniform buffers / live programs after a fresh select (8 switches) | 68–74 / 36 | 129–131 / 46–50, stable over 8 switches |
| click → `levelReady` (8 switches; the Start button enables at the same moment, MutationObserver −10…0 ms) | 260–326 ms, median 264 | 256–371 ms, median 257–274 (two sets) |
| JS selectLevel → ready (rAF-quantized) | 200 ms (first switch in a page 250) | 200 ms (first switch in a page 283–300) |
| Start latency when clicked the instant the button enables (worst case) | 33–34 ms | 43–46 ms (warm-up overlaps); first Start per session 152 vs 164 ms |
| warm-up (async, after ready) | – | 158–205 ms total, compile phase 56–82 ms; outliers 0.47–1.5 s (3 of 21 selects) when a GPU-bound 250–500 ms frame followed the select |

**390×844, arches, 40 s:** before, 7 frames > 33 ms. The worst were 250–283 ms at 0.3/0.6/0.9 s after Start and at 7.2 s (LoAF blocking 0 = GPU compile); 33 programs and 22 pipelines were compiled after Start; the select produced frames of 400 + 100 + 67 ms. After: 1 frame > 33 ms (the 133 ms Start frame); 0 programs and 0 pipelines after Start; select frames 50 + 33 ms; warm-up 749 ms async (629 ms of it compiling). Draws 62.4 vs 62.5 mean.

**Placement identity:** 43 per-chunk FNV-1a hashes of the drawn instance matrices (34 pebble chunks in 3 biomes, 9 pier chunks) are bit-identical before/after. Node tests compare against verbatim ports of the old code: pebbles in 7 chunks × 2 biomes, piers in 400 chunks, and 120 streamed positions including a `resetPlayer`-style rebuild. Preview screenshots are identical. The warm-up's forced transients sit off-screen (pulse, streaks: NDC −6.8, −11.6), at opacity 0 (pickup ring) or with 0 instances (trail, piers), so nothing flashes.

**Findings:**
- The first Start frame of a session (117–167 ms, both builds) is **not** a pipeline compile. CDP profile: `start` 144 ms total, of which `initAudio` is 125 ms (117 ms self, AudioContext creation) and `resetPlayer` 18 ms. Create or resume the AudioContext earlier (AudioAgent).
- The select long task is `createSurfaceTextures`: 170–207 ms self at 4096² (ISS-015). The new code adds ≤ 3 ms on the select path (`clearScene` 2.2 incl. keeper disposal 0.7, pool creation 0.3) plus 17 ms of warm-up setup in one frame after ready.
- The pools are culled per chunk against the camera's x range, so the triangle count matches the old per-chunk frustum culling. Without that culling, drawing all 180 pebbles cost +5.6–8.4k triangles/frame (measured, then fixed).
- Remaining risk: `Environment.applyBiomeMaterials` (R1 EnvironmentAgent) may change material cache keys at runtime. Pipelines for those keys are not kept warm; check after integration.

Not measured: physical iOS/Android, WebGL2 fallback, Safari (`scheduler.yield` missing: three yields one rAF per compiled item, so the ~30-item warm-up would take ~0.5 s), > 60 Hz displays, sessions > 1 min in this task.

## R4 — effects tier, ISS-015 surface maps, ISS-032 (2026-09-25)

Setup: one 41 s sample. `dotnet build -c Release`, Development host on :5293 (own PID, stopped afterwards), `/journey?debug`, 1280×720, DPR 1, **headless Chromium on macOS / Apple M3 Pro, WebGPU, 60 Hz vsync cap**. Fresh profile, premise button DOM `click()` → Voyage chapter I (aube-des-dunes), 32 s of play with a Space tap every 2 s. Then `selectLevel` was called twice through the page's own module instance, followed by an in-page CPU A/B of the surface generator. Tier: `full` (auto). **Not a phone.**

| | before (H2-006 / cycle 5, same machine) | R4 |
|---|---|---|
| surface maps | 2 × 4096² RGBA canvas (≥ 128 MiB before mips; ~171 MiB with mips) | 2 × 2048² **R8** DataTexture, 10.7 MiB with mips (1024² R8 = 2.7 MiB on narrow screens / reduced tier) |
| three `memory.texturesSize` / `total` | 158.3 / 159–161 MiB (26 textures) | **83.6 / 84.8–86.5 MiB** (27 textures; the remainder is the shadow map, pass/bloom targets and 12 GLB PNGs) |
| surface generation (in page, pair) | 148.5 ms (legacy 4096² canvas + putImageData, upload not included) | **27.6 ms** (2048² R8), 7.2 ms (1024²) |
| JS `selectLevel` → resolved | 200 ms (first in a page 250–300), long task 184–228 ms | **157 ms** arches (long task 99 ms), **107 ms** dunes (57 ms) |
| premise click → playing (Voyage prepare + start) | – | 400 ms, long tasks 90 + 162 ms |
| FPS / frame p50·p95·p99 / max / > 33 ms | 59.8 / 16.7·16.7·16.8 / 117–167 ms Start frame | 58.5 / 16.7·16.8·16.8 / 416.7 ms / 3 (not attributed; LoAF not captured) |
| drawCalls/frame min·mean·max (dunes, playing) | 72·81–82·91 | 67·77.7·91; fresh select arches 62 (=), dunes 67 (+1) |
| triangles mean / max | 45.8k / 52k | 44.1k / 51.3k |
| live programs | 42–50 | 90 (R3 wildlife/weather/keepers + Voyage; not investigated) |
| « Draw with an index count of 0 » (ISS-032) | once per session (R3 smoke) | **0 warnings/errors** over the premise run and 2 selects (3 warm-ups) |

Look: tiles are always minified, even at photo zoom 2.2 on DPR 2 (≤ 128 texels per sampled footprint), so only mips coarser than 2048² are ever sampled. The grain is scaled by size/4096 so that box-filtered variance is preserved. Offline check (test): at 128 and 64 texels/unit, 2048² vs 4096² gives RMS height < 0.6/255 and bump-slope error < 7 %. The 1024² path (portrait) now uses the same normalisation, which gives slightly less grain than before (sub-level).

Tier `reducedEffects` (`RenderQuality.EFFECT_TIERS.reduced`): streaks 110 / banks 3 (full 220 / 5), wildlife density 0.5 (flock, perch, skinks, motes; rare events unchanged), visibility floor 0.5 (presentation only), surface maps 1024² R8. `auto` switches to reduced for width < 700, `(pointer: coarse)`, or after 3 slow measurements in a row (fps < 0.82 × refresh) at the 0.8 pixel-ratio floor. The low-FPS latch is sticky for the session. Everything applies live except the surface maps, which change at the next level scene. No per-frame allocation (the resolve is cached on its inputs). **Reduced tier not browser-measured** (single sample budget).

Not measured: reduced tier FPS/fill, physical phones, WebGL2 fallback (R8 + mipmaps should work there too, but this is unverified), and the cause of the 416 ms frame.

## V6 — ISS-040 ghost rider draw calls (2026-09-26, PerformanceAgent)

Setup: Development host on :5191 (the launch profile overrides `ASPNETCORE_URLS`; own PID, stopped afterwards), `/journey?debug`, 1280×720, DPR 1, **headless Chromium on macOS / Apple M3 Pro, WebGPU, 60 Hz vsync cap**. Libre, aube-des-dunes. Run 1: a passive run with no input, quit at 232 m / 1 500 pts, which becomes the first record and stores the ghost. Runs 2 and 3 replay the same seed passively. Run 2 used the new `Ghost.js`. Run 3 used the old V4 `Ghost.js`, served through `page.route` after a reload, and was checked in the page (it still contains `createRider`). Each run sampled `snapshot().render.drawCalls` every 250 ms for 18 s, and the samples were compared in 10 m distance bins. **Not a phone.**

| | draws / frame while the ghost is in frame | Δ vs run 1 (no ghost) |
|---|---|---|
| run 1, no ghost | 71·79.0·86 (min·mean·max), x 30–151 | – |
| run 3, **old** ghost (15 rider meshes; double-sided transparent materials = 2 passes each; limb animation) | 103.5–113 (x 30–49; the replay rode faster than the trace, so the ghost left the frame at x≈50) | **+24 … +31** |
| run 2, **new** ghost (1 baked mesh) | 72·80.2·87, ghost in frame the whole run | **+0.4 … +1.4, mean +1.0** (11 bins) |

- Budget: ghost + flag = **2 draw calls** (1 + 1; the flag was 2 meshes), against ≤ 3 requested. This holds by construction and is asserted in `tests/journey-ghost.test.mjs`. The pale flag was not on screen during the browser samples (flag at 232 m).
- Geometry: 15 parts. 2 355 − 172 wing vertices = 2 183 vertices (Uint16 index), 3 086 triangles (was 3 286 including the hidden wing). Attributes are position + colour, 12 B/vertex: ≈ 26 KB vertex data plus 18.5 KB of indices per ghost. The CPU arrays are baked once per rider template (WeakMap) and shared by the warm-up copy and the ghost. Each mesh owns its `BufferGeometry` and material, so disposal stays per mesh.
- The previous `animate()` per frame (limb pose, ~40 trig ops plus 15 matrix updates) is gone. Per frame the ghost does `ghostPoseAt` and one position/rotation set, with no allocation.
- Warm-up: `prepareGhostWarmup` builds the same one-mesh ghost and flag, parked and un-culled. `Render.js:214-215` is unchanged, because it spreads `state.ghostWarm`. Live programs stayed at 107 before and after the record-seed Start (`__JOURNEY_QUALITY__.snapshot().memory.programs`): no pipeline compiles at first ghost use.
- Look: an unlit pale-cyan silhouette (`#c6eff7` × part lightness × a lambert shade baked towards the camera side), opacity .34, FrontSide. Part-to-part overlaps blend back to front, because the parts are sorted by depth in the bake. It reads as a translucent rider behind the real one (`$TMPDIR/opencode/perf-v6/g1-crop.png`). The pose has no limb/trick animation, which the trace never carried anyway.

### Flow III + storm on-screen draw cost (source count, V6 tree)
- Storm (`StormFx.createStormFx`, CameraAgent/VfxAgent):
  - body: transparent **DoubleSide** without `forceSinglePass`, so **2 draws**;
  - streaks: 1 InstancedMesh, 1 draw;
  - overlay: 1 draw while the vignette / engulf shows;
  - total **3–4 draws**.
- Flow III (`Particles.createFlowRibbon` ribbon + aura): one mesh, but additive transparent **DoubleSide**, so **2 draws**. Its `streakBoost` only raises the instance count of the existing speed-streak InstancedMesh (+0). Trail warmth +0. Burst sparks: 1 instanced draw while active.
- So Flow III + storm cost about **+6–7 draws** over a calm frame. **Cheap follow-up (not my files):** set `material.forceSinglePass = true` on the storm body and the Flow ribbon, for −1 draw each. Both are unlit, depth-write-off and roughly planar, so there is no visible change. This was not browser-measured, because a scripted Flow III run is still not reliable (ISS-042).
