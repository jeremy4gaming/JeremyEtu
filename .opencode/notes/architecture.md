# Horizons / Journey — architecture audit (2026-09-24)

Scope: `/journey` in the existing .NET 10 Blazor server + WebAssembly client; `/immersive` is separate. Paths below are relative to `MudBlazorWebAppJeremyEtu/`.

| Layer | Existing implementation | Ownership / coupling |
| --- | --- | --- |
| UI | `MudBlazorWebAppJeremyEtu.Client/Pages/Journey/Journey.razor`, `wwwroot/Css/Journey.css` | Blazor overlays, HUD, level selection; JS interop start/select/press/release/update/dispose. |
| Runtime | Client `Pages/Journey/Journey.razor.js` | Stateful Three.js scene, 120 Hz fixed-step simulation, camera, chunks, VFX, pickups, audio and SignalR. Shared critical file: serialize edits. |
| Pure world/physics | Client `wwwroot/js/journey/Terrain.js`, `WorldSequence.js`, `RenderQuality.js` | Deterministic profile, 240-unit acts and upper route; independent Node tests. |
| Rendering | Client `wwwroot/js/journey/{Assets,Environment,SurfaceTextures,Scenery,Landmarks,Rider,Particles}.js` | Five generated GLBs, streamed 48-unit chunks, GPU shaders, adaptive pixel ratio; existing disposal and instancing. |
| Sound | Client `wwwroot/js/journey/{Music,InstrumentSamples}.js`, `wwwroot/audio/journey/` | Three original biome themes, Web Audio samples and event tones; attribution included. |
| Levels | Server `Contracts/JourneyLevel.cs`, `Endpoints/JourneyEndpoints.cs`, `App_Data/journey-levels/*.json`; client `wwwroot/journey-levels/*.json` | API listing/detail with static-client fallback; copies must remain identical. Three biomes: dunes, canyon, oasis. |
| Multiplayer | Server `Hubs/ImmersiveGameHub.cs`; client Journey SignalR integration | Presence only, not authoritative gameplay or scoring. |
| Tests | Client `tests/journey-core.test.mjs`, `tests/journey-music.test.mjs` | `npm run test:journey`; cover pure physics/seams/music/parity, not browser lifecycle. |

Already present: jump charge and air rotation, slopes/momentum, upper/lower route, pickups, trick scoring, milestones, per-level localStorage distance best, HUD, result overlay, environmental day/night, musical themes, procedural decoration and debug snapshot (`/journey?debug`). Avoid duplicate systems.

Initial audit gaps: release-to-jump instruction conflicted with automatic jump in fixed step; blur/cancel could launch; asynchronous selection could race Start and later selection errors were uncaught. GAME-002/003 addressed these in the first cycle (see `progress.md`). GAME-018 added explicit pause/resume. Remaining: no missions, unlocks or separate audio mixers; standalone discovery hard-codes IDs; level schema validation is minimal; shader loader exists but is not in active pipeline. No measurement yet proves physical mobile FPS or 15/30-minute memory stability. New content follows game-feel and measurement work.

Repository contains pre-existing modified/untracked Journey work: inspect before editing. Preserve URLs, copyright notices and the existing GLB/audio generation pipeline.

## H2-000 runtime modules (2026-09-25)

`Pages/Journey/Journey.razor.js` (imported by `Journey.razor` as `?v=75`) is now a thin orchestrator: it owns the single `state` (`createState()`), the public interop API (`initialize, selectLevel, start, endRun, togglePause, setSound, setVolume, setArtSetting, press, release, cancelInput, uiClick, dispose`), lifecycle ordering, the visibility handler and the release-to-jump guard (decision 2026-09-24). Systems live in client `wwwroot/js/journey/runtime/`. Pure refactor: behavior, scene child order, debug snapshot keys and render stats verified identical to v74.

| File | Responsibility | Key functions |
| --- | --- | --- |
| `State.js` | Shared mutable state shape, `CHUNK_SIZE` | `createState` |
| `Track.js` | Lower/upper route height & slope (pure) | `terrainHeight, terrainSlope, pathHeight, pathSlope, bindTrack` (`state.track.*` = allocation-free 1-arg callbacks) |
| `Levels.js` | Level list (API or static manifest), level URL, schema check | `fetchJson, loadLevels, levelUrl, isCompleteLevel` |
| `Input.js` | Input ownership + DOM listeners (leaf: no gameplay imports) | `press, resetInput, cancelInput, attachInput(state, stage, {release, togglePause}), detachInput, isTyping, isTextEntry` |
| `World.js` | Environment/lights/rider/particles/trail creation, chunk streaming, skyways, pickups placement, disposal | `createLevelScene, updateChunks, disposeObject, clearScene, setArtSetting, animateWorld, updateEnvironment` |
| `Camera.js` | Camera creation, preview/spawn framing, damped follow | `createCamera, frameLevelPreview, snapCameraToSpawn, followRider, cameraLead, vistaLift` |
| `Simulation.js` | Run reset, jump, 120 Hz `step` (landing, route, pickups, combo tick, milestones, acts), wipeout, end-of-run bank | `resetPlayer, jump, step, bankLiveCombo` |
| `RiderPose.js` | Rider tilt/rotation/squash/tumble from sim state | `updateRider` |
| `Feedback.js` | Notices priority queue, landing/pickup rings, speed streaks | `createFeedback, announce, landingFeedback, pickupFeedback, updateFeedback` |
| `Hud.js` | Blazor `Update(...)` payload (16 values, order = `Journey.razor`), best distance | `updateHud, getBest, saveBest` |
| `Audio.js` | Web Audio graph, wind, SFX/music gating, volumes, dispose | `initAudio, updateAmbient, playSfx, musicSting, musicAccent, updateMusic, setAudioBiome, setSound, setVolume, disposeAudio` |
| `Network.js` | SignalR presence and remote riders | `connect, join, broadcast, clearRemotes, updateRemotes, disconnect` |
| `Diagnostics.js` | `/journey?debug` snapshot (key set is a contract: add, never rename) | `installDiagnostics, removeDiagnostics` |
| `Render.js` | Renderer + bloom pipeline, resize, adaptive pixel ratio, RAF loop (fixed step → camera → world → feedback → remotes → music → HUD → environment → render) | `createRenderer, resize, startRenderLoop, disposeRenderer` |

Import graph is acyclic: `State/Track/Input/Levels/Diagnostics` (leaves) ← `Audio, Feedback, Camera, RiderPose, Network` ← `Hud (Feedback)`, `World (State, Track)` ← `Simulation` ← `Render` ← `Journey.razor.js`. Keep it that way; pass callbacks (as `attachInput` does) instead of importing upward.

Rules for parallel work:
- Every function takes `state` first; no module-level mutable state, no classes. One owner per file per cycle; `Journey.razor.js` (lifecycle/API) and `State.js` (new fields) stay serialized through the architecture owner.
- Suggested ownership: gameplay/physics → `Simulation.js`, `Track.js`; game feel/VFX → `Feedback.js`, `RiderPose.js`, `Camera.js`; world/content → `World.js`, `Levels.js` (+ existing Scenery/Landmarks/Environment); audio → `Audio.js` (+ Sfx/Music); performance → `Render.js`, `Diagnostics.js`; UI/HUD → `Hud.js` + `Journey.razor` (payload order change = both files together); multiplayer → `Network.js`.
- Cache busting: bump `?v=N` on a changed runtime module **in every file that imports it** (one URL = one module instance; mismatched queries load a second copy with split state), then bump `Journey.razor.js?v=` in `Journey.razor`. Existing module versions must also match across all importers.
- Hot path (`step`, RAF loop, `update*`): no new closures/arrays per frame; use `state.track.*` for height callbacks.

## Module versions (2026-09-25, GameDirector)

Relative imports keep `?v=` cache busting, but values are now **content hashes** computed by `Client/tools/journey-versions.mjs` (own source without version queries + hashes of imported modules, recursively, up to the `Journey.razor` import). After editing any Journey JS module run `node tools/journey-versions.mjs` from the Client dir; `tests/journey-imports.test.mjs` fails if a version is stale. Agents no longer bump versions by hand. Asset URLs (GLB `?v=`) and `Journey.css?v=` remain manual.
