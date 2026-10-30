# TechnicalQaAgent

## Horizons 3.0 V5 integration gate + first browser smoke (2026-09-26)
Task: V5 gate of the « Flow » overhaul: cross-agent integration fixes (route hint, storm end reason, State defaults / restart hygiene, ghost warm-up, storm wall during the catch hold, events / DOM / CSS parity), then the first browser session of V1–V4 (1280×720 and 390×844, Libre / Zen / Voyage).
Changes (small, targeted; owners named for their review):
- `runtime/Hud.js:118-133` (UiAgent): the Libre route hint no longer says « 2 éclats hauts = défi », and no longer shows « Passage haut · défi réussi / éclats n/2 ». Mastery bit 4 is challenge slot 3 in Libre since V4. New text: before the fork « Rampe = haut, rapide, à trous · sautez avant = bas, sûr ». On the deck « Passage haut · gare aux trous », lower line unchanged. Zen / Voyage wording unchanged.
- `Pages/Journey/Journey.razor.js:219-224` (GameDirector): `endRun` forces `reason = 'storm'` once `state.storm.caught`, so a quit, dispose or blur during the 0.8 s engulf reads as storm (runStats, MetaBridge, results). `:244-246`: `togglePause` returns false while caught, so Échap opens no pause menu over the engulf; checked in the browser.
- `runtime/State.js:51-67`: declared defaults for the V3/V4 fields that were created on first use:
  - `vfx`, `vfxOff`, `stormWall`, `stormHold: 0`, `trickPose` (VfxAgent);
  - `cameraFrame` (CameraAgent);
  - `hud`, `settings`, `grade` (UiAgent);
  - `challenges`, `challengeRun`, `challengeText`, `challengeVersion: -1`, `ghostView`, `ghostRecorder`, `ghostUpdate`, `ghostWarm` (ProgressionAgent);
  - `lastLaunch`, `pumping`, `speedCapBonus`, `lastLandingBoost` (PhysicsAgent).
  - Simulation-owned per-run fields were left alone: `resetPlayer` already sets them all, and `onboardFlow`'s `?? ALL` fallback must stay undefined.
- `runtime/Simulation.js:406-410` (`resetPlayer`): also clears `stormHold` and the `trickPose` weights.
  - Restart audit (read, then checked in the browser): flow `resetFlow`, storm `resetStorm`, challenges `resetChallenges`, ghost `setupGhost`, camera zoom / catch time `snapCameraToSpawn → resetDynamics`, VFX engulf veil (`run:start → resetVfx` plus StormFx `!caught → engulfT = -1`), audio storm layers (per-frame `stormAudio(state.storm)` / `score.setStorm`), HUD best combo (phase idle/finished → playing). Nothing leaks.
- `runtime/Ghost.js:70-96` (ProgressionAgent): new `prepareGhostWarmup(state)`. It builds a parked, hidden copy of the ghost rider and of the record flag at x = −10000 with children un-culled, stored in `state.ghostWarm`, called from `prepareScene` (`Journey.razor.js:142-143`) after `createFeedback`. `runtime/Render.js:214-215` adds it to the warm-up transients, and `World.clearScene` disposes it with the scene. The ghost's transparent clone materials and the flag material now compile with the level, not at the first record-seed Start.
- `wwwroot/Css/Journey.css:821-823` (UiAgent) plus `Pages/Journey/Journey.razor:7` `Journey.css?v=31→32`: the results / ending sticky action bar. Chrome sticks it inside the sheet's bottom padding, so stats and challenge rows scrolled under it stayed readable below and between the buttons (seen in both layouts). Fix: gradient .94→.985 and a `0 40px 0` box-shadow that fills the padding band. Re-shot at 390×844: clean.
- Module versions re-hashed (`tools/journey-versions.mjs`).
Checks with no change needed:
- (e) Storm wall during the catch hold. StormFx stays live on `finished && caught`, the front rolls on (ROLL_MAX 7 u) and settles to the 0.55 veil. Screenshots show it at 0 / 0.4 / 0.9 / 1.6 s and behind the results card.
- Event names: every `emit` in Simulation / MetaBridge is in `meta/Events.js` EVENT_CONTRACT, and every bus subscriber (Feedback, Audio, Hud, MetaBridge) listens to a declared name. The `storm:warn` payload carries `lastChance` (used by Audio).
- DOM ids `#hz-score/#hz-combo/#hz-flow/#hz-storm/#hz-trick/#hz-hazard/#hz-challenges` are owned by `HudView.js`; Razor only provides `.journey-hud-root`. They all exist at runtime.
- Hud `masteryText` → `state.challengeText` / `challengeRows(state.challenges)` in Libre. Voyage keeps the legacy rows (hidden there).
- No module is loaded twice with different `?v` (network list, unique paths).
Dependencies: Node v26.5.0, .NET 10 SDK, playwright-cli (Chromium; WebGPU backend: canvas `getContext('webgpu')` true, `webgl2` false), jsDelivr CDN.
Tests performed (exact commands):
1. PASS `node tools/journey-versions.mjs` (Client): updated after the edits, then « Module versions up to date. »
2. PASS `npm run test:journey` (Client): 417/417, 0 fail (bot line: passive median 2.2 min [2.0–2.9]).
3. PASS `node --check` on the 6 edited JS files.
4. PASS `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release` (repo root): Build succeeded, 0 Warning(s), 0 Error(s).
5. Browser: `dotnet run --project src/MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.csproj --launch-profile http` (:5191, restarted once to serve `Journey.css?v=32`), then `playwright-cli open "http://localhost:5191/journey?debug"`. Scripted with `run-code` (hold/release Space from `__JOURNEY_DIAGNOSTICS__.snapshot()`, `hud()` overlap sampling every 3 s). Screenshots are in `$TMPDIR/opencode/journey-qa/`.
   - Console: 0 errors, 0 warnings across the whole session (only 4–7 Blazor/SignalR info lines). Network: 0 × 4xx/5xx. Server logs: no exceptions.
   - 1280×720 Libre, first run: premise → Menu → Libre → « Partir en Libre ».
     - 75 s driven plus a passive tail: fps 60, 74–84 draws.
     - The storm starts after the 35 s grace (storm speed 3 → 9 u/s at t≈35).
     - Warn 1 at t≈70 s.
     - Caught at x 631 → « La tempête t'a rattrapée. », endReason `storm`, « Premier record », Bronze.
   - Space = « Encore une » starts a new seed, score 0 and new challenges; storm, flow and callout are reset (`restart-1280.png`).
   - Passive run on the new seed:
     - warn 1 at 92 s, warn 2 at 99 s, last chance at 101.5 s, caught at 104.9 s (x 996);
     - engulf at 0 / 0.4 s, then the camera hold;
     - « Nouveau record ! +2 640 ».
   - R = « Rejouer cette graine » replays the same seed (2536329516). The ghost rides translucent (`ghost1280-6s.png`). Draws are 101–115 while it is in frame, against 75 without it.
   - Pause → « Terminer la course » ends the run: endReason `quit`, title « Encore un horizon. ».
   - 390×844 Libre: portrait zoom 0.652, fps 60, 61–69 draws. Caught at x 670, results OK. Second portrait run: **Échap pressed during the engulf: `paused:false`**, results arrive, endReason `storm`. Space = new seed (1291018440 → 213555353). HUD overlaps: 1 sample `.hz-route∩ahead` out of ~24 (known portrait case, ui.md). 0 on desktop.
   - Zen: no score / combo / challenges / storm (`#hz-storm` hidden, diagnostics storm null). The camera zooms out to 0.61 at 30 u/s. 0 errors.
   - Voyage ch. I (via premise « Commencer le voyage »): no storm, no score or challenges, Flow gauge shown (by design). « Faire halte » → « Halte · chapitre I, Le départ ».
   - Disposal: /journey → / removes `__JOURNEY_DIAGNOSTICS__` and leaves 0 canvases. Back → 1 canvas, geometries 67, textures 27 (same as the first load).
Visual assessment:
- Desktop: the storm wall reads well behind the rider at last chance (left third, layered, rider untouched until the catch). The engulf fills the screen, and the wall and veil stay behind the results card. Zone A stays legible over the wall. The storm meter changes to « Elle gagne ! » / « Dernière chance » in orange with pips, which is clear.
- Portrait: the rider sits at fx≈0.2, so the wall has ~40 px of screen before the catch. At last chance only an orange edge tint is seen, and the telegraph relies on the HUD strip and the vignette (ISS-036).
Potential regressions:
- The Libre route-hint wording changed: the live region reads the new text.
- A pause during the engulf is now refused (by design).
- One extra hidden rider clone plus a flag per level scene: a few KB of GPU buffers, 0 draws after the warm-up.
- The sticky results bar is darker at the sheet bottom.
Remaining work / not verified: audio (no listening); WebGL2 fallback (this Chromium has WebGPU); frame-time proof that the ghost warm-up removes the first record-seed hitch (no trace taken); Flow activation, multi-flips, chasms and deck gaps in the browser (the scripted bot landed 0 tricks); `dotnet publish` not re-run this wave. Issues ISS-035…ISS-042 in `.opencode/notes/issues.md`.

## Cycle 5 wave A — GAME-016 (2026-09-25)
Task: GAME-016 / ISS-005 — static + server level discovery and schema validation, no hard-coded level IDs.
Changes:
- Server `Contracts/JourneyLevel.cs`: records unchanged; added `JourneyLevelSchema` (`IsValidId`, `Validate(level, fileId)`). Rules: id is a lower-case slug `^[a-z0-9]+(-[a-z0-9]+)*$` ≤64 chars equal to the file name; `name`, `biome` non-blank; `skyTop/skyBottom/distantColor/midColor/groundColor/accentColor` are `#rrggbb`; `difficulty` integer ≥1; `length` finite >0; `terrain` ≥2 finite points with strictly increasing x; `pickups` array (may be empty), finite, x in [0,length]; `subtitle` optional (served as `""`).
- Server `Endpoints/JourneyEndpoints.cs`: `/api/journey/levels` enumerates `App_Data/journey-levels/*.json` (skips `index.json`, files >512 KiB), deserializes each file independently, validates, skips invalid/malformed ones with a single `Warning` per (path, mtime) — no crash, no log spam. Order: difficulty, then id (ordinal). `/api/journey/levels/{id}`: same URL, 400 for bad id, 404 when missing **or invalid** (invalid levels are not discoverable). Response shapes unchanged (list: id, name, subtitle, biome, difficulty, accentColor; detail: full level). Reads per request, so a dropped-in level appears without restart. Route regex anchored with `\z`.
- Client `wwwroot/journey-levels/index.json`: `{ "levels": [ids] }` in server order.
- Client `tests/journey-levels.test.mjs`: JS mirror of the schema; client/server file sets equal; every client and server level valid; client file byte-identical (and JSON-equal) to App_Data copy; manifest equals directory exactly, unique, ordered difficulty→id; ids unique; 19 malformed mutations rejected (schema not vacuous).
Files modified: `MudBlazorWebAppJeremyEtu/Contracts/JourneyLevel.cs`, `MudBlazorWebAppJeremyEtu/Endpoints/JourneyEndpoints.cs`; created Client `wwwroot/journey-levels/index.json`, Client `tests/journey-levels.test.mjs`; `.opencode/notes/issues.md` (ISS-005 row only), this file. Not touched: `Journey.razor(.js)`, `package.json`, level JSON content, `Data/JsonFileStore.cs` (list endpoint no longer uses `ReadFolderAsync`; `LevelRepository` unaffected).
Dependencies: GameDirector must (1) add `tests/journey-levels.test.mjs` to `test:journey` in `package.json`, (2) replace `standaloneLevels` in `Journey.razor.js` with the manifest fetch. GAME-026 (4th biome) must add the JSON to both folders **and** its id to `index.json` — the test fails otherwise.
Tests performed (all from repo paths under `MudBlazorWebAppJeremyEtu/`):
- `node --test tests/journey-levels.test.mjs` (Client, Node v26.5.0) → 14/14 pass.
- `npm run test:journey` (Client) → 34/34 pass (script does not yet include the new test).
- `node --test tests/journey-core.test.mjs tests/journey-music.test.mjs tests/journey-levels.test.mjs` → 48/48 pass.
- `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release` → Build succeeded, 0 Warning(s), 0 Error(s).
- Server run: `ASPNETCORE_ENVIRONMENT=Development ASPNETCORE_URLS=http://127.0.0.1:5199 dotnet run --no-build -c Release --no-launch-profile` (server project dir). `curl /api/journey/levels` → 200 JSON, 3 levels ordered aube(1), falaises(2), jardins(3), same shape as before; `/api/journey/levels/les-falaises-roses` → 200 full level; `nope` → 404, `Bad_ID` → 400, `index` → 404; static `/journey-levels/index.json` and `/journey-levels/aube-des-dunes.json` → 200 `application/json`.
- Negative run: same command with `GameStorage__RootPath=<tmp>` holding the 3 real levels + `index.json` + 6 malformed fixtures (broken JSON, id≠filename, `#fff` colour, non-increasing terrain, pickup x=999, missing name) + 1 valid extra (difficulty 2, no subtitle). List returned 4 levels (extra sorted before falaises by ordinal id, subtitle `""`); malformed detail → 404; exactly 6 warnings logged across 3 list calls; `index.json` not reported; no exceptions in logs. Server stopped, port 5199 freed, temp root deleted.
Potential regressions: a previously-accepted but malformed level file now disappears from the list/detail (by design; check server logs). Detail of an invalid file is now 404 instead of partial data. Case-sensitive camelCase keys required (same as before via `JsonFileStore`). Static-client standalone still uses the hard-coded list until wired.
Remaining work: GameDirector JS wiring + package.json script; client-side runtime validation still minimal (`selectLevel` checks only terrain/pickups/length) — could reuse the schema if extracted to a shared `wwwroot/js/journey/LevelSchema.js` (not in this wave's ownership); production `dotnet publish` not run; browser standalone-client start not re-verified.

## Earlier — GAME-005
Task: GAME-005 build, tests, asset/network check.
Changes: GameDirector performed first-cycle technical review; no code modified by specialist.
Files modified: `.opencode/notes/issues.md`, `.opencode/notes/progress.md` by GameDirector.
Dependencies: first-cycle integration and local toolchain.
Tests performed: `npm run test:journey` 14/14, `node --check Pages/Journey/Journey.razor.js`, `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release` 0 warnings/errors; browser console clean in normal run.
Potential regressions: JS module import, Blazor exceptions, CDN loading.
Remaining work: production publish, standalone-client browser start and unavailable `opencode agent list` validation.

## Cycle 5 verification (2026-09-25)
Task: Cycle 5 integrated build: technical verification only (Combo.js, Sfx.js, Particles.js?v=3 createTrailPool, Music.js?v=5 intensity/sting, Journey.razor.js?v=71 manifest discovery, Journey.css?v=21, server level discovery).
Changes: none. Review only; no code or other agents' files modified. Per GameDirector instruction, findings are written only here (`.opencode/notes/issues.md` not touched).
Files modified: this file only. Temp artefacts: `$TMPDIR/opencode/tqa-pub` (publish), `tqa-graph.mjs` (import-graph checker), `tqa-server.log`, `tqa-req*.txt`, `.playwright-cli/` (all under `/var/folders/kf/cqw7c6bs04n20twj9_xwlt6w0000gn/T/opencode`, none in the repo).
Dependencies: Node v26.5.0, .NET 10 SDK, playwright-cli (Chromium, Apple Metal-3 WebGPU adapter), jsDelivr CDN reachable.

Tests performed (commands exact):
1. PASS `npm run test:journey` (Client dir) → 67 tests, 67 pass, 0 fail, 136 ms (5 files: core, music, sfx, particles, levels).
2. PASS `node --check` on `Pages/Journey/Journey.razor.js` + all 15 `wwwroot/js/journey/*.js` → 16/16 OK. (`Pages/journey/{rendering,shaders}` are empty dirs, no JS.)
3. PASS `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release --no-incremental` (from `MudBlazorWebAppJeremyEtu/`) → Build succeeded, 0 Warning(s), 0 Error(s).
4. PASS `dotnet publish MudBlazorWebAppJeremyEtu/MudBlazorWebAppJeremyEtu.csproj -c Release -o …/tqa-pub` → succeeded. Every file under Client `wwwroot/` is present in `tqa-pub/wwwroot` (0 missing). Present with .br/.gz: `js/journey/{Combo,Sfx,Particles,Music,…}.js` (15), `Pages/Journey/Journey.razor.js`, `Css/Journey.css`, `journey-levels/{index,aube-des-dunes,les-falaises-roses,jardins-du-ciel}.json`, `models/journey/{rider,sandstone,landscape,scenery,sky}.glb`, 20 `audio/journey/*.mp3` + ATTRIBUTION.md. `App_Data/journey-levels/*.json` (3) published and byte-identical (`cmp`) to the static copies.
5. PASS static import graph (`node tqa-graph.mjs tqa-pub/wwwroot`, entry `/Pages/Journey/Journey.razor.js?v=71`): 16 module URLs, all resolve to published files; all bare specifiers (`three`, `three/webgpu`, `three/tsl`, BloomNode, GLTFLoader) exist in the import map; `index.html` and `App.razor` import maps are identical (three@0.186.0). Asset string refs (`/models/journey/*.glb?v=…`, `/journey-levels/index.json`, `/audio/journey/${…}.mp3`) resolve. One finding: see D1.
6. PASS published server `ASPNETCORE_URLS=http://127.0.0.1:5212 dotnet MudBlazorWebAppJeremyEtu.dll` (cwd tqa-pub, Production, PID 6338, stopped with `kill 6338`, port 5212 confirmed free). curl: `/api/journey/levels` 200 JSON, 3 levels ordered aube(1)/falaises(2)/jardins(3), shape id/name/subtitle/biome/difficulty/accentColor; `/api/journey/levels/jardins-du-ciel` 200 full level; `nope` 404; `Bad_ID` 400; `index` 404; `/journey-levels/index.json` 200 `application/json` (`{"levels":[aube,falaises,jardins]}`); `aube-des-dunes.json` 200; new JS modules/CSS 200 `text/javascript`/`text/css`; GLB 200; mp3 200 `audio/mpeg`; `/journey` 200. Server log: only the pre-existing `HttpsRedirectionMiddleware: Failed to determine the https port` warning (HTTP-only binding), no exceptions.
7. PASS browser, server mode (`playwright-cli open http://127.0.0.1:5212/journey?debug`): WebGPU backend confirmed (canvas `getContext('webgpu')` non-null, webgl2 null; adapter apple/metal-3). Selected "Les falaises roses", started, Space held/released every ~1.2 s for 20 s → `playing:true, distance 229, score 1400, fps 60, refreshRate 60, pixelRatio 1, 1280×720`, `render {calls:15, drawCalls:79, triangles:47551, geometries:79, textures:26}` (idle menu: drawCalls 66, tri 26 943, geo 34). `drawCalls` field present and per-frame (not cumulative). Console: 4 info messages, 0 errors, 0 warnings. Network (`requests --static`): 81 requests, all 200/304/101, 0 × 4xx/5xx; all 12 local journey modules fetched with expected `?v=`; SignalR `/hubs/immersive` connected.
8. PASS pause + disposal: Escape → `paused:true`; navigate to `/` → `__JOURNEY_DIAGNOSTICS__` removed, 0 canvases; back to `/journey` → 1 canvas, render stats back to baseline (geometries 34, textures 26, drawCalls 66) → no GPU resource leak across re-init; 0 console errors/warnings.
9. PASS standalone static fallback: `playwright-cli route "**/api/journey/**" --status=404`, reload → `/api/journey/levels` 404 → `/journey-levels/index.json` 200 → 3 level JSONs 200; UI lists the 3 levels, no `.journey-error`; no SignalR connection attempted (`usesServerApi=false`). Selected "Les jardins du ciel" (fetched `/journey-levels/jardins-du-ciel.json`), 12 s run → playing, distance 112, score 300, fps 60, drawCalls 78. Only console error = the intentionally blocked 404 probe.
10. PASS dead-code check: `Journey.razor.js` has no `standaloneLevels`, no `tone(`, no `state.trail` (only `state.trailPool/trailGeometry/trailMaterial`, all created at :271-273, cleared :350, disposed :688-689/:717-720). Remaining `state.trail`/`tone()` mentions are in `tests/journey-particles.test.mjs:63-172` (reference implementation for parity tests) and a comment in `tests/journey-sfx.test.mjs:336`, intended. All 45 imported symbols in `Journey.razor.js` are used; all 14 Sfx events are triggered (pause/resume via :405); Music `setIntensity` (:1179), `sting` (:1253), `setBiome` (:259/:1232), `dispose` (:1362) and Sfx `dispose` (:1364) wired.
11. PASS publish hygiene for agent artefacts: `.opencode/` and `.playwright-cli/` live at repo root, outside both project directories → not in publish output (verified by `find`); no `.py`, `.mjs`, `tests/`, `tools/` or `node_modules` in publish.

Defects / findings (none blocking; no Critical/High):
- D1 (Low, pre-existing, not Cycle 5): `WorldSequence.js` is loaded as two separate module instances: `Pages/Journey/Journey.razor.js:15` imports `?v=8`, but `wwwroot/js/journey/Terrain.js:3` and `wwwroot/js/journey/Scenery.js:2` import `?v=5`. Confirmed at runtime (requests #31 `?v=8` and #36 `?v=5`). The duplicate module-level `phraseCache` (`WorldSequence.js:32`) doubles memory. A browser that still caches an older `?v=5` body could run stale terrain/scenery logic next to the new sequence logic. Fix: use a single version query on all three imports.
- D2 (Low, pre-existing): `App_Data/scores/*.json` (20 local dev score files) and `App_Data/levels/*.json` are published by the Web SDK default Content glob. A folder-copy deploy can overwrite production scores. Also, the Client `package.json`/`package-lock.json` are copied to the publish root. Fix: `<Content Update="App_Data/scores/**" CopyToPublishDirectory="Never" />` and exclude the package files.
- D3 (Low, pre-existing dead code): `wwwroot/js/journey/ShaderSources.js` and the 8 files in `wwwroot/shaders/journey/*.glsl` are not referenced by the runtime (TSL migration). They are still published. `Pages/journey/rendering` and `Pages/journey/shaders` are empty directories.
- D4 (Info): in standalone mode, `loadLevels()` (`Journey.razor.js:114`) downloads every full level JSON to build the list, and `selectLevel` (:239-241) fetches the selected one again. This is harmless at 3 levels (~1-2 KB each, HTTP-cacheable) but grows linearly with the number of levels. The manifest could carry the list metadata instead. In standalone mode, the `/api/journey/levels` probe also logs one console 404 per load on a static host. This is by design, but it shows up in console-error audits.
- D5 (Info): `.gitignore` does not list `.opencode/` or `.playwright-cli/` (the latter holds ~40 snapshot yml/png files). Publish is unaffected, but these files could be committed.

Potential regressions: none observed. Watch GAME-026 (4th biome): the JSON must go into both folders, and its ID into `index.json`, plus `BIOME_ROOTS` in `Sfx.js:11` and a Music theme. Otherwise `setBiome` (`Sfx.js:391`) leaves the previous biome's root in place.
Remaining work: D1 version alignment (owner: World/Scenery agent), D2 publish exclusions (GameDirector/server owner), optional D3 cleanup. I did not test Firefox/Safari or a pure WebGL2 fallback: this Chromium has a WebGPU adapter.
