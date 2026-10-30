# QaAgent
Task: GAME-005 first-cycle gameplay verification.
Changes: GameDirector conducted short browser regression checks; no gameplay-code edits attributed to QaAgent.
Files modified: `.opencode/notes/issues.md`, `.opencode/notes/progress.md` by GameDirector.
Dependencies: GAME-002 and GAME-003 integrated.
Tests performed: Chrome/Playwright short session covering start, two biome choices, held Space/release, blur cancel, finish/record and failed selection/retry. Other durations not tested.
Potential regressions: input across keyboard/pointer/touch, wrong biome start.
Remaining work: timed 1m/5m/15m/30m sessions, pointer/touch and route/landing QA.

---

# Cycle 5 review (2026-09-25)

Task: review-only QA of the cycle 5 integration: GAME-021 combo, GAME-022 wipeout, GAME-023 Sfx, GAME-024 music intensity/sting, GAME-025 trail pool, and GAME-016 manifest. Covers a code review of `Pages/Journey/Journey.razor.js` / `Journey.razor` / `Combo.js` / `Music.js` / `Sfx.js` / `Particles.js`, plus a Chromium play session on a published Release build.

Changes: no gameplay, UI or asset code edited. I only added findings: ISS-018 to ISS-021 in `.opencode/notes/issues.md` and this section.

Files modified: `.opencode/notes/issues.md`, `.opencode/notes/agents/qa.md`. Temporary QA scripts and screenshots are outside the repo, in `$TMPDIR/opencode/qa5/`. The published build is in `$TMPDIR/opencode/qa-pub`. playwright-cli appended its usual logs to the existing `.playwright-cli/` folder at the repo root.

Dependencies: read gameplay.md (GAME-021/022), audio.md (Sfx hooks, chainIndex), music.md (setIntensity/sting), performance.md, and technical-qa.md. The server ran on port 5211 only and I stopped its PID (6357) by number. The browser used a named session `qa5`, closed at the end. No pkill.

## Tests performed (honest durations)
- `dotnet publish … -c Release`: succeeded with no warnings/errors in the log. `npm run test:journey`: 67/67 pass. This covers journey-core, music, sfx, particles and levels; the levels test is now in the script.
- `curl`: `/journey` 200, `/api/journey/levels` returns 3 levels, `/journey-levels/index.json` lists all 3 ids. The standalone manifest branch (`loadLevels` fallback) was **not** run in the browser, because the server API was available.
- Browser time was about 13 min wall-clock, 17:18–17:31. That is more than the 1–3 min requested, because scripted wipeout timing needed retries. Nothing was run at 15 or 30 min.
  - **10 s** smoke per biome: start → playing, HUD, no pill.
  - **~5.5 min** continuous desert run (3738 m) with scripted scenarios and idle gaps.
  - About 1–2 min each on canyon and oasis.
  - About 3 min in portrait 390×844.
  - **61 s** automated soak at 1280×720 with seeded random input. Per frame it checked: pending/links never negative, multiplier ≤ 5, wipeout within [0, 0.8], score never decreasing, no input owner during a wipeout, speed within [7.2, 28], no NaN. Result: **0 violations** over 3632 frames. FPS was 60 min/avg with 0 frames over 50 ms, 6 wipeouts, max ×5, max pending 1700. Render: 15 calls / 82 drawCalls / 49k tris; 255 geometries, 26 textures after about 12 min.
- Console: 4 info messages, **0 errors, 0 warnings** for the whole session.

## Passed
- Ordinary jump: a 60 ms hold gave vy ≈ 10.5 and no chain, on all 3 biomes.
- Clean flip: 450 ms charge plus an air hold to 6.1 rad gave `FIGURE RÉUSSIE · +250 ×1 · DÉFI +250` and the pill "250 EN JEU ×1". The multiplier grows (links 2→8, ×1→×3 seen live) and pill values match `snapshot().combo`. It banks 2 s after the last grounded action: the bank notice `COMBO ×5 · +13000` was seen, then the pill hides.
- Difficult landing: `RÉCEPTION DIFFICILE · COMBO PERDU`, links → 0, −3 m/s.
- Wipeout (alignment > 2.2): chain lost, speed ×0.55 (14.35 → 7.89; floor 7.2 seen), `CHUTE · ON SE RELÈVE`, tumble visible in the screenshot.
- Input refusal during recovery: key held through the recovery gave charge 0 and owner null, and releasing afterwards did not launch. A fresh Space, a stage pointer and the Razor SAUTER button were all refused during recovery. A fresh KeyW after recovery launched (vy 9.9).
- Pause during a live combo froze grace and distance (1.93 s stayed at 1.93 over 2.5 s). Resume continued, and the pill stayed under the pause overlay without leaking.
- Pause during a wipeout froze the timer (0.65 over 1.2 s). A press while paused was refused, and resume completed the recovery.
- Emulated hidden tab (overridden `document.hidden` plus `visibilitychange`): the game paused, combo was frozen, and 0 audio sources started while hidden. It resumed cleanly.
- Ending a run with a live chain banks it: 45500 + 250 → card 45750. Ending a run during recovery cleared the wipeout (oasis). Replay resets score, combo, wipeout, pill and HUD, and a first jump works on all 3 biomes.
- Switching levels (desert → canyon → oasis) gave the correct `levelId`, a fresh combo, and working music/Sfx biome switches (code: `selectLevel` 259-260). Razor blocks switching mid-run (`Journey.razor:241`), so combo state cannot leak across biomes.
- Mute (SON → MUET): 0 audio source starts during a flip and bank. After unmuting, the music resumed at about 17 starts/s.
- Portrait 390×844: the pill sits at [18,721–140,764], clear of the notice [50,661–340,699], the SAUTER button [283,728–367,812] and the control hint [18,779–…]. Screenshots: `portrait-combo.png`, `portrait-pause-overlay.png`.
- Code review:
  - The HUD payload has 14 values and matches `Update(...)` exactly (`Journey.razor.js:1099-1102` ↔ `Journey.razor:362`).
  - The trail pool is disposed before scene traversal, and its shared geometry/material are skipped and then disposed (`:688-720`). `clear(false)` runs on reset.
  - `Music.start()` resets intensity, so a replay does not inherit the combo layer.
  - `sting('wipeout')` forces an urgent fall.
  - Sfx voice cap (10), per-event gaps and a pickup queue bound overlaps. At most 9 source starts per 100 ms were seen, when comboBank + act + sting landed on the same step.
  - No infinite score loop: relic ids are one-shot per run, and links/pending only grow through finite pickups or skilled flips.

## Findings (severity ranked)
- **Blocker:** none found.
- **Major — ISS-018 (balance/exploit).** Relics and the rolling skyway entry refresh the full 2 s grace (`Journey.razor.js:903`, `:933-936`; `Combo.js:36-41`). One flip just before the fork then keeps the chain alive through the guide + skyway relic line with no further input. Observed banks: ×4 (+~4700) and ×5 +13000, against 250 for the flip.
  - The ground is risk-free, so the dominant play is "one flip per fork, then ride", and relics outweigh tricks.
  - In the 61 s soak, active random flipping banked nothing, because every chain was eventually lost. So the current tuning rewards passivity more than skill.
- **Minor — ISS-019.** A passive rolling skyway entry opens a 0-point "COMBO ×1" chain (`:897-906`). Relics taken during it are at stake, and it can bank "COMBO ×1 · +100" with comboBank SFX without any player action (`:956-961`).
- **Minor — ISS-020 (existed before cycle 5).** Escape and Backquote are ignored while `.journey-touch` has focus, i.e. after clicking SAUTER with a mouse (`:161`, `:166`, `:223-226`). Repro: focus the button, press Escape, `paused` stays false.
- **Minor — ISS-021 (audio wiring).** `playSfx('pickup')` passes no `chainIndex` (`:953`; audio.md:103). A clean landing that enters the skyway plays no `skyway` cue (`:858-871`), while an ordinary one does (`:883-885`).
- **Minor UX (not filed):**
  - The pause card shows `_score` without the pending chain (`Journey.razor:86`).
  - The end-of-run bank is silent: no notice, no SFX, and the result card does not mention it (`Journey.razor.js:389`, `Journey.razor:100`).
  - When a difficult landing is held through, it keeps charging and launches on release. This is consistent with the old behaviour and only a wipeout resets input; noted for feel review.

## Not tested
- 15 and 30 min sessions.
- Real mobile touch and devices.
- Physical listening: mix, overlap harshness, sting musicality.
- Landscape widths between 700 and 1200 px.
- The desktop pill/notice overlap screenshot (I have only one desktop wipeout screenshot).
- The standalone WASM manifest path in the browser, and a malformed-manifest error surface.
- A real tab switch (only emulated).
- Memory growth beyond the snapshot counters.

Potential regressions:
- The score scale is much higher than before cycle 5 (runs of 40k+ in about 5 min), which affects records and leaderboards.
- Wipeout thresholds make landings near upright but late in the turn (landing before a full turn completes) more punishing.
- Sfx/Music stacking on bank + act + milestone steps still needs a listening pass.

Remaining work:
- GameplayAgent/LevelDesignAgent: decide ISS-018/019 tuning (relic grace refresh, rolling-entry chain).
- GameplayAgent: fix ISS-020.
- AudioAgent/GameDirector: ISS-021.
- QA: longer (15/30 min) soak with memory sampling, real-device touch, standalone manifest path, desktop pill screenshot.

---

# Cycle 5 final gate (2026-09-25)

Task: final gate, review only, for the cycle 5 integration. Scope:
- Combo rebalance: only flips open or refresh a chain; support links capped at 2 per flip with +0.4 s each; bank requires a flip.
- Fixes: ISS-019/020/021, pause-card pending points, result-card banked chip, dispose-event leak fix.
- The new 4th biome `arches-de-lune`.
- Regressions in dunes.

Changes: no code edited. I added findings only: updated the ISS-018..021 status cells and added ISS-022 and ISS-023 in `.opencode/notes/issues.md`, and wrote this section.

Files modified: `.opencode/notes/issues.md`, `.opencode/notes/agents/qa.md`.
- The publish output is `$TMPDIR/opencode/qa-final`.
- Scripts and screenshots are in `$TMPDIR/opencode/qa-final-shots/`: `smoke.js`, `helpers.js`, `drive.js`, `arches-shots.js`, `switch.js`, `iss2.js`, `iss3.js`, `slopes.mjs`, `*.png`.
- playwright-cli wrote its usual logs to `.playwright-cli/`.

Dependencies:
- Read: gameplay/world/art-direction/environment/music/assets.md, `game026-spec.md`, `Combo.js`, `Journey.razor.js` (input, combo, landing, chunks, dispose), `Environment.js` (brass apply/reset), `WorldSequence.js`, `Terrain.js`.
- The server ran on port 5241 only. I killed its PID 14135 by number; 5241 was free afterwards. The browser session `qaf` is closed. No pkill.

## Tests performed (honest durations)
- **Build and unit tests:**
  - `dotnet publish -c Release` exit 0, with 0 warnings/errors in the log.
  - `npm run test:journey` 89/89 pass.
  - `/api/journey/levels` returns 4 levels, including `arches-de-lune`. The new oasis subtitle is present.
- **Browser time:** about 11 min of actual play, over the 5–8 min asked. The wall clock was longer because the host stalled between tool calls, and one 200 s script (`iss.js`) was lost to a stall: the game had advanced only ~40 s, so I discarded that run and redid it as the in-page `iss2.js`.
- **Coverage by duration:**
  - **10 s** smoke per biome (4 × 10 s).
  - **2 min** (120.9 s) scripted arches soak: 7255 frames.
  - About 2 × 70 s of directed arches screenshot runs (desktop and portrait).
  - About 40 s of biome switching (7 switches).
  - About 60 s of scripted combo checks in dunes.
  - About 40 s of pause, wipeout, end-run and replay checks.
  - **Nothing at 5, 15 or 30 min this cycle.**
- **Console:** 0 JS errors or warnings from the game.
  - At 19:48:50 and 19:50:14 both the Blazor circuit and the immersive hub dropped simultaneously with WebSocket 1006 and reconnected within ~30 ms. The server log is clean.
  - These drops coincide with the host stalls. I treat them as environmental and have not filed them.

## Passed
1. **Level list:** 4 cards in order: 01 Désert doré, 02 Canyon, 03 Oasis, 04 « Ruines au clair de lune · Les arches de lune ».
   - Each one selects, starts and plays for 10 s: correct `levelId` and HUD biome, 60 fps, no pill.
   - In the smoke script the `.active` card class lagged one render behind my immediate read. `levelId` and the HUD were correct, so this is a harness timing artefact, not a defect.
2. **Arches, 2 min soak** (flips, taps, step-edge jumps, even acts upper route / odd acts lower route):
   - Distance 2176 m, score 19450, all 5 moods seen (Colonnade du silence, Terrasses d'argent, Aqueduc endormi, Cour des lanternes, Veille des étoiles) with `NOUVEL HORIZON` notices.
   - 15 skyway landings, 40 ground landings, 10 jumps off descending step edges (|slope| up to 0.67).
   - The high relics on the deck were collected and `VOIE HAUTE MAÎTRISÉE` fired. Max ×5; banks ×2 to ×3.
   - 1 wipeout, recovered.
   - FPS min 59, 0 frames over 50 ms. riderMargin stayed within [12.2, 18.5], so the rider was always framed.
   - Per-frame checks found **0** OFF_DECK, NaN, score-decrease or negative-combo violations. BELOW_TERRAIN hits are covered by ISS-022.
   - Nothing fell through the deck, and no rider was left under the terrain once grounded.
3. **Arches visuals** (`desktop-arches-{start-gate,fork,deck,under-aqueduct}.png`, `portrait-arches-{fork,deck,under-aqueduct}.png`):
   - The moon gate stands behind the rider at the start.
   - Stars and the moon disc are visible; the night is capped (lavender, still readable).
   - Aqueduct piers stand under the deck, and every sampled frame shows piers and cairns behind the rider.
   - The deck has a visible fascia and a thin warm rim. It is readable from the fork and landable.
   - Brass relics read warm-pale against the cool stone.
4. **Biome switching** (arches→dunes→arches→dunes→oasis→arches→dunes):
   - Renderer geometries stayed at 153–154 and textures at 26 on every run, so there is no growth after the dispose-event fix. The early 59→116 climb was first-load warm-up.
   - After arches, dunes shows no stars and its relics match a fresh-page dunes screenshot (brass emissive reset).
   - The big crystal at the top-left of dunes also appears on a fresh page, so it is pre-existing and not a leak.
5. **ISS-018 re-verified:** one flip, then passive riding. Links peaked at 4 (×2, support 2) and the chain banked `COMBO ×2 · +1100` after 2.80 s grounded. Details in the issues row.
6. **ISS-019 re-verified:** a passive fork, rolling entry and high relics produced no chain, pill or bank; relics scored directly.
7. **ISS-020 re-verified with real keyboard input** after a mouse click on SAUTER: Escape pauses and resumes, and Backquote toggles the panel.
8. **ISS-021:** confirmed in code and by unit tests, partly in the browser. A flip from the skyway onto the skyway kept links at 2, with no extra skyway link, as expected.
9. **Pause card:** "2380 m parcourus · 19700 points (+250 en jeu ×1)". Grace stayed frozen at 1.958 over 1 s, and resume worked.
10. **End run with a live chain:** score +250. `finalCombo {×1, 250}` and the result chip "COMBO ×1 ENCAISSÉ · +250" appear (`desktop-result-chip.png`).
11. **Replay:** score 0, no combo, no wipeout, `finalCombo` null, no pill, no chip. The first jump has vy 10.5.
12. **Wipeout:** a half-turn landing gives "CHUTE · ON SE RELÈVE" and speed 8.74. A KeyW press during recovery was refused (owner null). A fresh KeyW after recovery jumped with vy 10.5.
13. **Dunes regression:** mastery reached 3/3, including « figure sur la voie haute » and « deux éclats hauts dans un acte ». Upper route with relics OK.

## Findings (severity ranked)
- **Blocker:** none.
- **Major:** none. ISS-018 is resolved.
- **Minor — ISS-022 (predates cycle 5; most visible on arches):** jumping into a steep up-slope lets the terrain overtake the rising rider. The rider ends up to ~0.6–1.1 m inside the slope and then snaps up on landing (+1.34 m in one frame).
  - Deterministic repro: arches, lower route in act 1, tap at x≈341.
  - Cause: `WorldSequence.js:124` returns no landing while vy ≥ 0, and the airborne branch has no surface clamp (`Journey.razor.js:867-880`).
  - An offline sweep shows it in every biome. The arches step layout (108→122 rise, 6.4 m) makes it frequent: 3 times in the 2 min soak.
- **Minor — ISS-023 (portrait, predates cycle 5):** at 390×844 the reward notice covers the rider's torso. The fork look-ahead is about 5 u because `cameraLead` is 1.7 u (`Journey.razor.js:782-786`), so the ramp is only a faint line when the rider reaches it.
- **Observations (not filed):**
  - On screen, the arches "terraces" read as smooth rolling moonlit hills rather than stepped stone. This is an art-direction call.
  - A clean flip from the ground onto the skyway is effectively unreachable. Launches at lap-local 30–66 set `skipSkywayRamp`, so the `enteredSkyway` clean branch (`:900`, `:907`) almost never runs. Worth a design note, not a bug.

## Not tested
- 5, 15 and 30 min sessions this cycle.
- Real touch devices.
- Physical listening: A-minor theme, arches Sfx root, pickup ladder by chainIndex, comboBank sting.
- A clean ground→skyway flip in the browser.
- The standalone manifest path.
- Landscape widths between 700 and 1200 px.
- Canyon and oasis beyond the 10 s smoke and one switch.
- Memory beyond the renderer counters.

Potential regressions:
- Score scale is lower with the capped combo (dunes ~22k at 2.6 km) than in the earlier cycle 5 build (40k+ in about 5 min). Records and leaderboards will not be comparable.
- Chunk disposal now dispatches `dispose` per object, and pooled or shared assets rely on the `sharedJourneyAsset` flags. The switch test shows no breakage.
- Brass emissive mutates shared GLB materials, and the reset relies on `Environment.dispose()` running before the next environment is created.

Remaining work:
- PhysicsAgent/GameplayAgent: ISS-022 (rising-surface clamp).
- CameraAgent/UiAgent: ISS-023 (portrait notice position and fork look-ahead).
- AudioAgent: listening pass on the arches theme and chainIndex ladder.
- QA: 15/30 min soak with memory sampling, real-device touch, and a clean ground→skyway flip check if design keeps that branch.
