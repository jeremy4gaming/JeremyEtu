# Progress log

## 2026-09-24 — audit

Repository and Journey systems inspected; baseline documented in `architecture.md`. 19 OpenCode agent definitions (GameDirector + 18 specialists) prepared. First-cycle owners and conflict rules recorded in `backlog.md`. Implementation and verification status must be updated after actual commands; no browser or mobile performance claims before measurement.

## 2026-09-24 — first cycle integrated

GAME-002/003: removed automatic jump while charging; separated `cancelInput` from voluntary `release`; gated level Start on completed JS loading and made selection/retry/error states explicit in Razor. Existing tests 14/14 pass (`npm run test:journey`), JS passes `node --check Pages/Journey/Journey.razor.js`, and `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release` succeeds with 0 warnings/0 errors. Browser short run: hold/release, blur cancel, biome start, delayed loading, HTTP 503/error/retry, finish/record; regular run console had no warnings/errors, injected 503 produced expected logged error. No long-session, mobile or full GPU performance validation yet. Work executed by current GameDirector session using the specialist ownership plan; installed subagents have not run in this session (restart required).

GAME-011 first increment: researched four user-provided Three.js repositories at source-file level (links in `game-design-references.md`). `WorldSequence.js` now schedules each five-act phrase as a deterministic permutation of the five existing biome moods, with no repeated mood at phrase seams. Reuses existing terrain/skyway/pickup logic. Added tests to the existing terrain/act suite; 14/14 Journey tests pass and Release build passes with 0 warnings. Act difficulty/pickup accessibility and long-run visual QA remain pending.

Final short browser pass after GAME-011: hosted at local port 5191, canyon selection and Start matched `levelId=les-falaises-roses`; holding Space 300ms stayed grounded with charge .54, releasing produced vy 10.97 and airborne state; browser console 0 errors/0 warnings. This validates a short interaction, not long-session frame stability.

## 2026-09-24 — multi-agent polish iteration

Read-only GameplayAgent/WorldGenerationAgent/CameraAgent/PerformanceAgent audits identified mixed-input ownership, portrait camera clipping, early unreachable rewards and untrusted rendering diagnostics. Separate file owners integrated pickup heights + reachability tests, camera portrait lead/start snap, held-input ownership and a bounded world-act cache. GameDesignResearchAgent studied GAME-012; VfxAgent reused the existing landing pulse for ordinary/clean/difficult receptions and briefly protected scored-trick notices. QaAgent review exposed high-speed camera lag, focused-button keyboard conflict and skyway exit crossing; GameDirector corrected each. Added explicit pause/resume with Escape and a mobile button, reusing existing JS pause flag and Razor UI.

Validation after integration: `npm run test:journey` 16/16; `node --check Pages/Journey/Journey.razor.js` passes; `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release` 0 warnings/errors. TechnicalQaAgent ran Release `dotnet publish` and verified all five GLBs, 20 audio files, static/server JSON copies and import paths. Chromium browser checks: unrelated key release does not launch, matching release does; pause held distance 3→3 over 1s and resumed to 7; Escape pause/resume; desktop narrow-viewport sampled 60 FPS/15 calls per frame with 5-chunk cap across ~2 minutes; no console errors/warnings in normal runs. Screenshot review led to mobile HUD/notice spacing adjustments. Physical mobile GPU, high-speed portrait, long-run 15/30-minute QA and music transition on pause remain open. `git status` still blocked by Xcode license in terminal.

## 2026-09-24 — audio and goals, short verification

User requested focusing on improvements rather than lengthy testing. MusicAgent added `pause()`/`resume()` preserving the score's phrase and disconnecting synth nodes; GameDirector connected manual and visibility transitions to it. Camera follow now uses the elapsed simulated time on slow frames and exposes rider margin in debug snapshots. Chromium portrait short check: manual pause held distance 31→31; resume to 38, margin ~1.67 world units and 15 render calls; simulated tab hide held 93→93 and resumed to 97, manual pause survived hide/show. Added three optional per-run mastery goals (clean flip, skyway flip, two high-route pickups in an act), one-time score bonuses and result/HUD feedback. Later acts slightly vary reward spacing deterministically while keeping the introductory line intact. Final quick verification: `npm run test:journey` 20/20, Release build 0 warnings/errors, JS syntax check passes; browser showed mastery 0/3 and three result goals, console 0 errors/0 warnings. No 15/30-minute run was performed, in line with the request.

## 2026-09-24 — route callout and soundscape

AudioAgent and LevelDesignAgent audited existing systems before changes. GameDirector kept the one AudioContext/master and routed music, SFX and a new filtered procedural wind through independent child gains. Header settings expose master/music/SFX/ambient sliders with localStorage restoration; sound toggle remains global. Wind fades on pause/end and rises gently with speed. Fork HUD now previews the two-high-pickup challenge before the ramp and shows 0/2 → 1/2 → completed on the upper path. Quick verification: `npm run test:journey` 20/20, Release build 0 warnings/errors, JS syntax check passes; browser settings accessible on menu, sliders 25/80 saved and restored after reload, play starts normally, console 0 errors/0 warnings. Physical-device mix balance and auditory judgment remain pending.

## 2026-09-24 — cross-discipline opening polish

Read-only reviews across all 18 specialist areas found ramp-crossing and lower-fork intent defects, keyboard focus jump failure, indistinct route/rider/background and an overlarge/unused sky asset. PhysicsAgent fixed rendered ramp collision checks and wrote all-biome tests; GameDirector wired fixed-step previous position and retained lower-route jump intent after a short landing. MusicAgent resumed held chord/cello without replaying the downbeat; AssetAgent regenerated geometry-only `sky.glb` (416,536→1,404 B) and versioned URL. EnvironmentAgent cut repeating sandstone count by one/chunk. A decorative Horizon Fold prototype was built then **removed after actual screenshot review** because it looked like a clipped flat slab. Art/Environment instead improved existing ridge depth and procedural sky; AnimationAgent separated the coat/board from sand; UiAgent separated HUD and notice positioning. Oasis water plane removed after a screenshot revealed a floating striped rectangle. Portrait camera increased terrain coverage 15% and reduced empty sky. Landing and pickup feedback reuse existing bounded meshes; jump charging now bleeds less momentum.

Final quick gate: `npm run test:journey` 26/26, Release build 0 warnings/errors, TechnicalQaAgent publish and published asset/import validation passed, JS syntax checks passed. Browser checked focused keyboard jump hold/release, upper route collection and mastery completion, desktop captures for all 3 biomes, portrait oasis screenshot, 0 console warnings/errors. Latest portrait screenshot shows rider/route/notice readable and no water rectangle; no physical-device or long-run claim. ArtDirector explicitly rejected the failed Fold prototype; no claim that the game now equals market-leading visuals. `git status` remains blocked by unaccepted Xcode license.

## 2026-09-25 — cycle 5: game feel loop, audio identity, fourth biome

GameDirector re-audited docs vs code (baseline 26/26, build clean), then ran four serialized waves with disjoint file ownership. **A** (parallel): GameplayAgent combo chain + multiplier HUD and recoverable wipeout (`Combo.js`); AudioAgent procedural `Sfx.js` (14 events, variation, voice cap); MusicAgent adaptive intensity layers + stings; PerformanceAgent pooled InstancedMesh trail; TechnicalQaAgent server level discovery/schema + static manifest; GameDesignResearchAgent 4th-biome study (5 references). **B**: GameDirector wired Sfx (all `tone()` removed), music intensity, trail pool, manifest, `drawCalls` diagnostic. **C** reviews: QA found combo exploit (ISS-018/019), focus/pause and audio wiring issues; Perf found a pre-existing renderer leak (fixed: dispose event) and that "15 calls" were render passes, real draws ~80. **D**: GameplayAgent rebalance and fixes; WorldGeneration `biomeKind` + `arches-de-lune` data (floor-speed lap ≤4.01 s); AssetAgent `RuinsPier`/`RuinsMoonGate` (+38 KB, other GLBs byte-identical); MusicAgent A-minor theme + pause double-attack fix; ArtDirection ruins scenery/landmarks (existing biomes placement hash-identical); Environment stars, capped night, brass emissive, readable deck fascia.

Final gate: `npm run test:journey` 89/89 (6 files), Release build 0 warnings/errors, publish OK. QA ~11 min browser: no Blocker/Major; ISS-018/019/020 verified, ISS-021 partly; new Minor ISS-022 (slope penetration, pre-existing) and ISS-023 (portrait notice). Perf: leak fixed (uniform buffers flat vs +8/s), arches within draw budget (≤ falaises+6), level switches return to baseline; regression risk = shader compile per pier/pebble chunk (GAME-027). Not done: listening review, physical phones, 15/30-min sessions.

## 2026-09-25 — Horizons 2.0, R0–R2a

User chose a major evolution (not a rewrite), enriched 2.5D side view and five axes. R0: runtime split into 14 modules (behaviour-identical) + four design docs (mechanics, progression/story, living world, presentation) → `vision.md` with director decisions. R1: honest rising-slope landings, per-level instancing + shader warm-up, JS DOM HUD (Blazor Update removed) + safe zones + local touch input + settings store, pure meta modules, Combo `comboTrick`, Music `transitionTo`, continuous day/night + fog + single sky shader, content-hash module versions (`tools/journey-versions.mjs`). R2a: grind/grab/glide + Features placement + Zen rules + event emission, new SFX, rider hand-wing/grab pose, MetaBridge, title screen/mode select/missions/collection/results. User rule adopted: agents stop long testing; gate = 208 unit tests (~3 s) + Release build + version check. Nothing of R2a has been seen in a browser yet.

## 2026-09-25 — R2b: continuous Voyage

Sequence.js (96 u blended transitions, per-act content by level), finale level `aube-retrouvee`, environment look blending (`setTransition`/`adoptLevel`/`setTimeOverride`), music follows the sequence with `transitionTo` + finale theme + arrival resolve, Story.js (beats, 3 memories per chapter on risky lines, chapter:end, arrival), multi-chapter meta (chapter unlocks, best times, epilogue), Voyage UI (chapter select, premise, narration layer, ending/credits, first launch → premise → chapter I). GameDirector wired `startVoyage`, arrival → `endRun('arrival')`, story exports. Gate: 234 tests, Release 0 warnings. One-minute smoke: first launch shows premise, Voyage starts, chapter I plays at 60 FPS, 83 draws, 0 console errors (ISS-030 minor).

## 2026-09-25 — R3: living world, photo mode, cosmetics

Weather.js (per-act deterministic weather, storm front, visibility floors), weather visuals + parallax far layers (3 draws instead of 3/chunk), wildlife + rare events (instanced, weather-gated), gentle ground headwind (never Zen) + ISS-030 fix, weather ambience + score mood + rare-event cues, photo mode (pan/zoom, guides, 4 grades, PNG capture), visible cosmetics (rider + trail). GameDirector wired runSeed (Voyage per chapter, Libre per run), wildlife lifecycle, cosmetics apply, photo patches. Gate 260 tests, Release 0 warnings. One-minute smoke found and fixed a per-frame TypeError in weather colour mixing (ISS-031); afterwards 0 errors, 60 FPS, ~80 draws, photo mode opens.

## 2026-09-25 — R4: polish

UiAgent: ISS-033, five accessibility settings, portrait/landscape polish, French copy, graphics setting, hint separator. ArtDirection (10 screenshots): decor moved to matte « Decor bronze » so only relics/markers glow, cool rock tints in oasis/ruins, props kept clear of the upper route, scarf glow; proposals P1–P3/P6 applied by EnvironmentAgent (upper route has a face in every biome, warmer thermals, night beacon). Performance: reduced-effects tier, ISS-015 (GPU estimate 160→86 MiB, level select 200→~130 ms), ISS-032. Gameplay: grab spam and free rail chaining fixed, crest memories reachable 8–20 m/s with a charge, first-time onboarding hints. Audio: master limiter, level table and +12 dB ambience fix, gentle ducking, glide leak fix. Progression: mechanics enabled, impossible goals replaced (triple flip, 40 m grind), thresholds tuned, copy. Gate 296 tests, Release 0 warnings; one-minute smoke: 60 FPS, 85 draws, 0 errors/warnings.


## 2026-09-26 — Horizons 3.0 V1 « Flow »: pump / momentum / airtime (PhysicsAgent)

**Controls.** On the ground, hold = « plonger/pomper »:
- in descents it adds +9·|slope| u/s²;
- on climbs it costs 5·slope;
- on flat ground it costs nothing, and it never brakes.

Release = jump. The jump carries 0.6 × the up-face climb rate. A release in the crest window is « parfait » (+2.5 vy, +1.5 u/s) and sets `state.lastLaunch.perfect`.

**Momentum.**
- Floor/cap: Libre 5–40, Voyage 7.2–40, Zen 7.2–32 (before: 7.2–28).
- Grounded friction: 0.30 (Zen 0.22).
- Touchdown converts the fall along the slope: a down-face gives +0.5·vy·s (at most 6); an up-face costs up to 5, except in Zen.
- Air gravity is 20 up to 20 u/s, then floats to 10 at 40, so reachability at 7.2–20 m/s is unchanged.

**Fork.** Only an actual jump before the ramp keeps the lower line; diving onto the ramp takes the skyway.

**Hooks for later waves:** `state.speed`, `state.pumping`, `state.airTime`, `state.lastLaunch`, `state.lastLandingBoost`, `state.speedCapBonus` (the Flow-mode cap bonus) and `crestWindow(state)`.

**Camera.** The speed lean now reaches the 40 cap. Big airs are framed higher in the band. There is no zoom-out yet, because the sky plane matches the frustum.

**Copy.** The hints are in French. Two onboarding hints are new in act 0: « DESCENTE · MAINTENEZ POUR FILER » and « RELÂCHEZ AU SOMMET · ENVOLEZ-VOUS ».

| | Libre | Voyage | Zen | before |
| --- | --- | --- | --- | --- |
| floor / cap | 5 / 40 | 7.2 / 40 | 7.2 / 32 | 7.2 / 28 |
| friction | .30 | .30 | .22 | .22 |
| hold ↓ / flat / ↑ | +9·\|s\| / 0 / −5·s | same | +7·\|s\| / 0 / 0 | −0.6 everywhere |
| landing ↓ / ↑ | +.5·vy·s ≤ 6 / −.45· ≤ 5 | same | + / 0 | 0 |
| air gravity | 20 → 10 over 20–40 u/s | same | same | 20 |
| lift cap (flow bonus) | 18 | 18 | 18 | — |

Measured with a bot on aube-des-dunes (120 s, real `step()`):

| policy | average speed |
| --- | --- |
| passive | 8.9 u/s |
| always hold | 19.9 u/s |
| crest-rhythm | 26.4 u/s, peak 40 u/s, max air 3.7 s |

A perfect charged release at 40 u/s gives about 3.6 s of air, which fits a triple flip (2.71 s).

**Gate.**
- `node tools/journey-versions.mjs` and `npm run test:journey`: 309/309 pass.
- Release build: 0 warnings, 0 errors.
- No browser session.

**Known risks:**
- At the cap, big airs peak about 16 u above the ground while about 9 u is visible below the rider.
- Speed goals, `SPEED_PEAKS` and audio/HUD speed scales still assume 28.
- Runtime taps are stronger than Story's crest placement assumes (memories become easier, never unreachable).

Details are in `agents/physics.md`.

## 2026-09-26 — Horizons 3.0 V2 « Flow » terrain: seeded procedural world, per-act forks, hazards (WorldGenerationAgent)

**Terrain is procedural now.** The world no longer loops one authored profile.

- `Terrain.seededLevel(level, seed, mode)` takes an authored level and returns a seeded one.
  - Act 0 is the authored intro.
  - From act 1 on, the terrain is built from a phrase library tuned for the V1 pump. The phrases are:
    - pump hills with short, steep up-faces;
    - kickers;
    - long descents;
    - steps;
    - tabletops;
    - recover zones that always slope slightly downhill;
    - chasms (Libre only);
    - a closing launch climb that crests on the act seam.
  - The terrain is made of cubic Hermite knots. That makes it C1 by construction, deterministic from the seed and order-independent, and a height query costs about 30 ns.
- Seeds per mode:
  - Libre and Zen get a fresh seed every run. The orchestrator's `start()` seeds the level before `resetPlayer`. Zen is a gentle variant with no hazards.
  - Voyage uses a fixed seed per chapter (`segmentsFromChapters`), so its story layout is stable.
- `WorldSequence.actLayout` gives one frozen layout per act. It holds:
  - the fork;
  - chasms;
  - rocks;
  - relics;
  - phrases;
  - difficulty and tier.
- Queries for later waves: `forkAt`, `gapAt`, `hazardAt`, `phraseAt` and `difficultyTier`, plus `state.difficultyTier`.

**Forks.**
- A fork's position and length vary per act.
- In Libre, about one act in five has no fork, never two in a row.
- The Libre upper deck has gaps: falling through one drops you to the lower line.
- The lower line stays gentle.
- Camera `forkLook(x, course)` and the HUD route hint follow the act's own fork.

**Hazards.**
- **Chasms (Libre).** Every chasm is proven clearable: a rider who holds from the speed floor and releases at the lip always makes it. Falling in means a wipeout, a respawn just past the gap and a heavy speed loss (× 0.45). There is no game over.
- **Rocks and pillars (Libre).** They sit on readable ground, never on a landing zone or near a chasm.
  - Hitting one is a wipeout at × 0.6 speed.
  - Clearing one emits `obstacle:clear`.
- **Voyage** gets at most one gentle rock per act. Hitting it is a stumble; the combo chain is kept.
- The `obstacles` flag is now ON. This reveals missions M18 and M26.

**Difficulty ramp.**
- Calm for the first 400 m.
- Then linear to "expert" over 4.8 km, and it stays there.
- The level's `difficulty` sets a starting offset.
- Measured density: chasms rise from about 0.2 to 0.75 per act, deck gaps from 0.26 to 0.7, and rocks from 0.7 to 1.4.

**Content follows the terrain.**
- Relics sit on crests, on the arcs of big jumps, and in the middle of gaps.
- Rails avoid hazards, and thermals go over chasms first.
- Piers, markers and cairns follow the forks and steps.
- Obstacles and lip stones share one `InstancedMesh` (+1 draw call when visible).

**Bug fixed:** the jump look-ahead treated a chasm's far wall as a cliff and launched at vy ≈ 93. The void now reads as level ground.

**Gate.**
- `node tools/journey-versions.mjs`, then `npm run test:journey`: **325/325**. This includes the new `tests/journey-terrain.test.mjs`: C1 at every knot, act and chunk seam over 20 km for every biome, mode and 3 seeds; every chasm re-simulated; real `step()` hazard runs; Voyage memories reachable; no tunnelling.
- `dotnet build -c Release`: 0 warnings, 0 errors.
- No browser session.

**Benchmarks.**
- Passive riders spend about the same time at the speed floor as on the authored levels: Libre up to 5.4–6.9 s per act, Zen and Voyage ≤ 4.2 s.
- An always-holding rider averages 24–32 u/s.
- Bending the chunk strips takes 0.22 ms, against 0.55 ms for the legacy terrain.

**Known risks.**
- Libre runs differ every time.
- Riders who never jump now hit rocks.
- A chasm fall teleports the rider about 12 u, with no fade.
- In portrait, the view shows little of the terrain ahead, so hazards are seen late.
- Obstacles use simple instanced meshes, not GLB art.

Details are in `agents/world.md`; the short log is `agents/world-generation.md`.

## 2026-09-26 — Horizons 3.0 V3 « Flow »: extended tricks, Flow mode, Libre storm (GameplayAgent)

- **Tricks (one button):** a spin started rising is the legacy front « Salto », one started after the apex is the back « Salto arrière » (Combo `reverse`, now wired); direction locked per air. Rotations escalate (250 / 650 / 1200 / 1900), a tap at the apex is a « Saisie tendue », flip + grab adds « … saisi ». Style links (perfect launch, landing boost, hazards and « AU RAS ! » near misses), named chains (« Enchaînement ×N », « Aller-retour », « Chant du ciel », « Palette complète »), gentler fatigue-based decay; exploit replays still bounded.
- **Flow** (`FlowMode.js`): gauge from tricks/style, FLOW at full or ×4 for 8 s (+ extensions ≤ 14 s): Libre ×2 points, cap +8 u/s, acceleration, relic magnet; Voyage speed only; Zen none. Events `flow:start` / `flow:end`.
- **Storm** (`Storm.js`, Libre only): grace 35 s, ramp to 26 u/s (+ late tiers), pushed back by tricks / perfect launches / Flow, surges on wipeouts, capped lead shrinking 220 → 120 u, warnings at 60 u and 24 u, a ≥ 3 s last chance, then `endRun('storm')` and « La tempête t'a rattrapée » on the results. Events `storm:warn` / `storm:caught`; also `gap:clear`.
- **Bot survival** (5 levels × 3 seeds, real `step()`): passive median 2.2 min (2.0–2.9), hold only 3.0 (2.4–3.8), crest rhythm 4.4 (3.0–7.6), single flips 10.8, expert multi-flips ∞ in most runs (> 8 min in 14/15). Full table in `agents/gameplay.md`.
- **HUD / summary:** `#hz-flow`, `#hz-storm`, `#hz-trick`; the Razor summary carries time survived, best trick, flows, max combo, end reason.
- Tests: **349/349** (`journey-flow`, `journey-storm` added); Release build 0 warnings. No browser session.

## 2026-09-26 — Horizons 3.0 V4 « Flow » audio (AudioAgent, SFX + adaptive music)

- **SFX** (`Sfx.js`, 35 events): new events, all original and synthesized:
  - `carve`: a managed loop following speed and pumping;
  - `perfect`: a singing whoosh plus a rotating chime;
  - `boost`;
  - `spin`: one whirr per turn, rising, with a hollow back-flip timbre;
  - `chain`: a climbing arpeggio;
  - `closeCall`: a panned whoosh-by;
  - `gapClear`: a ravine resonance;
  - `rockHit`;
  - `flowStart` / `flowEnd`;
  - `stormWarn` 1–3;
  - `stormCaught`: the engulf.

  Variants: `wipeout {cause}` gives distinct rock/pillar and chasm impacts, and `grab {stretch}`.
- **Music**:
  - The intensity thresholds are retuned to 21 / 17.5 u/s.
  - A beat-synced Flow layer in the theme's key: I kit, II pluck arpeggio, III string pad; gentle in Voyage, off in Zen.
  - A `flow` sting.
  - Storm pressure: a low-pass from danger .4, the lead dips, an ostinato at warn 2, and a heartbeat at the last chance.
- **Ambience**: the wind scales from 5 to 52 u/s. A Libre storm roar and rumble sit on the existing air loop: danger², a low-pass that opens as the storm approaches, and a pan that moves toward centre.
- **Wiring**: event-bus subscriptions in `Audio.js` (flow, storm, gap, obstacle) and 8 one-line `Flow V4 audio` hooks in `Simulation.js`. The storm catch and Flow start no longer reuse the wipeout sound or the combo sting.
- Mix: within ±6 dB of role medians, cap of 10 voices, and a simulated 10-minute Flow run with no leak or exact repeat. Table in `agents/audio.md`.
- Tests: **373/373**; Release build: 0 warnings. No browser session was run.

## 2026-09-26 — Horizons 3.0 V4 « Flow »: arcade HUD (UiAgent)

- **Score cluster (zone A):** big score, metres · shards · m/s, the combo row (×M, +P en jeu, grace line) and the Flow gauge (Flow I–III, seconds left, sheen while active), challenges checklist (ProgressionAgent's `state.challenges`, mastery fallback) on desktop, dots elsewhere. Desktop zone A now stays left of the rider box.
- **Storm meter:** left edge (strip under zone A in portrait), 4 named states with pip counts, « Dernière chance » pulsing vermillion-orange plate + edge glow; reduced-motion static; colour-blind safe.
- **One trick callout** (`#hz-trick`): badge « Parfait » / « Au ras ! », big name, points, stacked chain tags; the duplicate notice is hidden (still spoken). Placed past the look-ahead in landscape, in the bottom band on tall screens.
- **Hazard telegraph** (`#hz-hazard`): right-edge marker with icon + « Ravin 18 m », from pure act layouts; portrait lead ≈ 2 s where the screen alone gave 0.16–0.49 s.
- **Onboarding:** back flip, Flow and storm hints (separate `state.onboardFlow` mask, `ONBOARD_ALL` unchanged); pump/crest hints use « plonger » / « saut parfait ». Touch button says Sauter / Plonger / Figure.
- New pure `runtime/HudModel.js`; `Journey.css?v=30`. Tests **379/379**, Release build 0 warnings. No browser session. Details in `agents/ui.md`.

## 2026-09-26 — Horizons 3.0 V4 « Flow »: records, medals, run challenges, ghost (ProgressionAgent)

- **Save v2** (versioned migration from v1, legacy bests merged): per-level Libre records (score, distance, survival time, combo ×/points, best trick, medal, record-run seed, ghost flag) and lifetime stats (tricks, back flips, Flows, close calls, chasms, storm time…).
- **Medals** Bronze 1 200 / Argent 8 000 / Or 50 000 / Horizon 300 000, tuned on the V3 bots (hold / crest / crest + tricks / expert); XP once per tier and level; 4 medal cosmetics + A28.
- **Run challenges** (new pure `meta/Challenges.js`, 51 in 15 types): 3 per Libre run from the run seed, weighted by player level and level difficulty, distinct types; in-run bonus + XP, set bonus; replace the fixed mastery goals (same bits / `mastery:complete {challengeId}` / HUD contract `state.challenges`, `state.challengeText`).
- **XP for skill** (challenges, medals, beaten record), stars past level 20 grant a cosmetic or a title every 5; `reverse` on (back flip mapped); M31–M41 and A21–A29 on the V3 verbs, all reached by the expert bot.
- **Ghost** of the best run on its seed (new `meta/GhostTrace.js` ≤ 60 KB + `runtime/Ghost.js`), record / best-distance flag; `start(name, seed?)`.
- **Results**: score, medal, « Nouveau record ! +Δ », challenges, best trick, time, end reason; « Encore une » on Space / Enter, « Rejouer cette graine » (R), Menu; « Défier mon record » and records / medals on the level cards; Collection › Records.
- Tests **400/400** (+21 `journey-progression`), Release build 0 warnings. No browser session. Details in `agents/progression.md`.


## 2026-09-26 — Horizons 3.0 V4 « Flow »: dynamic orthographic camera (CameraAgent)

- **Zoom** (`runtime/Camera.js`): the view height is the larger of two needs, plus the Flow and storm feel.
  - The look-ahead need shows 1.2 s of route. The big-air need fits the rider and the ground toward a ballistic landing prediction.
  - Bounds: desktop 18→26 u, portrait 17.25→23 u, compact ×1.4, with an 18 px/u readability floor.
  - The speed is low-pass filtered with a hysteresis band. The frame never zooms in during an air, and zooms back in slowly once grounded.
  - On the way down, the follow leads vertically so the landing never trails.
- **Look-ahead**: the speed lean reaches the band edge once the zoom is maxed. The `cameraFrame.hazard` cue is ≥ 1.2 s at 5–52 u/s.
  - Desktop now shows 0.85 s ahead in frame at 40 u/s (was about 0.55), and 1.2 s up to about 28 u/s. Portrait shows 8.4 u ahead (was about 5; ISS-023).
  - 1.2 s in frame at 52 u/s is geometrically impossible in an orthographic view (it needs 62 u ahead); the HUD telegraph (#hz-hazard) covers it.
- **Storm (Libre)**: danger backs the framing off so the wall shows at the left edge (100 % of last-chance frames on desktop).
  - Last chance adds a zoom punch and a subtle shake. The catch holds the camera 1.3 s for the engulf.
- **Other feel**: the chasm respawn eases over 0.5 s. Big airs get a landing kick, and Flow a +6 % pull-back.
  - Reduced motion: no shake, punch or kick; the respawn and menus cut.
- **Sky / shadow**: `Environment.js` refits the sky plane to the zoomed frustum every frame (`TimeOfDay.skyPlaneScale`), and centres and widens the shadow box. Parallax already follows the zoom. `Render.resize` frustum comes from `Camera.frustumViewHeight`.
- **Unchanged**: photo mode, menus, preview and `layoutClass`.
- **Tests**: new `tests/journey-camera.test.mjs` (15 tests, real `followRider` over the `Simulation.step()` bots) and +1 in journey-settings. `npm run test:journey` **417/417**, Release build 0 warnings. No browser session.
- **Handoffs**: VfxAgent should keep the storm wall visible during the catch hold and scale the speed streaks with the zoom. Details in `agents/camera.md`.

## 2026-09-26 — Horizons 3.0 V4 « Flow »: storm front, Flow VFX, trick feedback, pooled bursts (VfxAgent)
- **Storm (Libre).** The flat V3 plane in front of the rider is replaced by a 4-layer TSL sand front (`runtime/StormFx.js`, numbers in the pure `VfxRules.js`).
  - Layers: a far shelf leaning forward behind the dunes, the body, a ground band of lifted sand, and a veil in front of the dunes that ends 1.7 u behind the front.
  - Depth rule (tested): nothing in front of the rider reaches the front, so the rider is never covered before the catch.
  - Forward dust streaks show from danger > 0.5, all behind the rider. Sand lifts ahead of the front.
  - A left-edge vignette grows with danger; last chance pulses at 1.2 Hz.
  - On `storm:caught`, sand engulfs the screen over **0.8 s** before the results (`state.stormHold`, a one-line `Render.js` hook). The front then keeps rolling under CameraAgent's 1.3 s hold and settles to a veil behind the card.
  - The whole-screen weather sand now ramps in from danger 0.55.
- **Flow.** A warm ribbon and an aura behind the rider (1 draw), stronger per level I–III. Trail flecks warm up, speed streaks get denser, `flow:start` fires a burst ring, and everything eases out on `flow:end`.
- **Tricks and events.**
  - Poses: Salto = tuck, Salto arrière = open layout, Saisie tendue = stretched and tweaked grab, flip + grab = tucked grab (`Rider.setTrick`, `RiderPose.updateTrickPose`).
  - Perfect-launch spark + dust, down-face landing speed lines, « AU RAS ! » edge flash (chromatic in the full tier only), chasm dust off both lips, pale lip edge slabs (same hazard mesh), rock and wipeout debris.
- **Pooling and performance.**
  - Speed streaks: 12 clones (≤ 12 draws) → 1 InstancedMesh that scales with the zoom.
  - Grind sparks move into one burst pool (64 quads, 1 draw, 0 when idle).
  - Rider dust uses direct matrix writes: 2.56 → 0.86 µs/frame. The ribbon costs 0.30 µs and the pool 1.07 µs at 64 live.
  - The sampling profiler shows 0 B allocated per frame.
  - Worst-case VFX draws go from 15 to 6 (source count).
  - Reduced tier: counts halved, the far storm layer dropped, no chromatic flash. Reduced motion: half the streaks, plain fades, steady pulse.
- **Tests:** +7 in `journey-particles` (pools, ribbon, dust parity, tiers, storm depth ordering, engulf/pulse, pose targets, runtime smoke with the real bus). `npm run test:journey` **417/417**; Release build 0 warnings. No browser session.
- **Handoffs:**
  - GameDirector: `Render.js` line; optional `State.js` fields `vfx / vfxOff / stormHold / trickPose`.
  - AudioAgent: engulf cue ≥ 0.8 s.
  - UiAgent: storm pill pulse at 1.2 Hz; results over a 0.55 veil.
  - Details in `agents/vfx.md`.

## 2026-09-26 — Horizons 3.0 V5 integration gate + first browser smoke (TechnicalQaAgent)
- **Integration fixes:**
  - Libre route hint rewritten (`Hud.js`: upper = fast with gaps, lower = safe; no stale « 2 éclats hauts = défi »).
  - `endRun` reason becomes `storm` once caught, and pause is refused during the engulf (`Journey.razor.js`).
  - V3/V4 cross-module fields declared in `State.js`.
  - `resetPlayer` clears `stormHold` and the trick pose.
  - Ghost rider and record flag pre-warmed (`Ghost.prepareGhostWarmup` → Render warm-up).
  - The results sticky-bar bleed-through is fixed (`Journey.css?v=32`).
- **Browser (first time, Chromium WebGPU, :5191 `?debug`):** 0 console errors or warnings and 0 failed requests.
  - Libre at 1280×720 and 390×844: the storm starts after 35 s. The telegraph goes warn 1 → warn 2 → last chance, then the catch, the 0.8 s engulf, the wall kept through the 1.3 s hold, and « La tempête t'a rattrapée. ».
  - « Encore une » (Space) gives a new seed with a clean reset. « Rejouer cette graine » (R) gives the same seed with the ghost.
  - Zen: no score or storm. Voyage: no storm, halt results.
  - Disposal is clean.
  - Screenshots are in `$TMPDIR/opencode/journey-qa/`.
- **Gate:**
  - `node tools/journey-versions.mjs`: up to date.
  - `npm run test:journey`: **417/417**.
  - `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release`: 0 warnings, 0 errors.
- **New issues:**
  - ISS-036 (medium): the portrait storm wall is barely visible before the catch.
  - ISS-037 to ISS-042 (low / info): results below the fold, storm meter shown during the grace, « difficulté 5 sur 4 », ghost draw calls, balloon at the top edge, naive-input balance.
- Details are in `agents/technical-qa.md`.

## 2026-09-26 — Horizons 3.0 V6 polish: ISS-040 ghost draw calls (PerformanceAgent)
- `runtime/Ghost.js`:
  - The ghost rider is now one mesh. `bakeGhostRider` merges the visible parts of the rider GLB rest pose (the hand wing is skipped) into one geometry with position and baked-shade colour.
  - It is drawn with one unlit translucent material: FrontSide, `forceSinglePass`, depthWrite off, no shadows.
  - The record flag is one merged mesh.
  - Ghost + flag = 2 draws (was ~32).
  - The per-frame limb `animate()` is removed.
  - Disposal: `disposeGhost` frees its own geometry and material. The shared bake survives. Warm-up copies are still disposed by `clearScene`.
- Browser A/B, same seed, 1280×720 WebGPU: old ghost +24…+31 draws in frame, new ghost +1.0 mean. Programs 107 → 107 across the record-seed Start, so the warm-up still covers it.
- New `tests/journey-ghost.test.mjs` (8 tests, against the shipped rider.glb), added to `test:journey`. `npm run test:journey` passes **425/425**. A later re-run gave 424/431, with 7 failures from GameplayAgent's in-flight `Simulation.js` edits, outside my files. Release build: 0 warnings, 0 errors.
- Source count: Flow III + storm add about +6–7 draws. `forceSinglePass` on the storm body and the Flow ribbon would save −2 (owners: VfxAgent / CameraAgent).
- Details: `agents/performance.md`, `performance.md` (V6).

## 2026-09-26 — Horizons 3.0 V6 UI polish (UiAgent)
- **ISS-037 results.** Hero plus actions now come first: end reason, a CSS odometer score, then the medal and record pill, which pop at 1.1 / 1.3 s. « Encore une », the replay button and Menu | Changer de mode follow, with keycap hints (Espace / R / Échap).
  - Below that: compact two-column stats with records beaten, the next-medal bar and the challenges. XP is folded in `<details>`.
  - At 1280×720 the sheet is 690 px instead of 1100 px, and the primary button ends at 337 px. At 390×844 it ends at 553 px.
  - Staging is .16 s per stage instead of .6 s. Reduced motion shows the final state.
- **ISS-038 (HUD).** The storm meter is hidden while `storm.active` is false (with a danger/grace fallback), then shows a « La tempête se lève » entrance. The portrait strip is freed during the grace.
- **ISS-039.** Difficulty is shown on a dynamic scale (« 5 sur 5 »).
- **Portrait route hint.** One-line short wording and a single event slot: 0 look-ahead overlaps in 300 samples.
- **Gate:**
  - `journey-versions`: fresh;
  - `journey-settings`: 36/36;
  - `test:journey`: 424/431. The 7 failures are GameplayAgent's in-flight Simulation/Flow balance tests;
  - Release build: 0 warnings, 0 errors.
- Screenshots are in `$TMPDIR/opencode/journey-ui6/`. Details are in `agents/ui.md`.


## 2026-09-26 — Horizons 3.0 V6 polish: portrait storm readability and the dunes balloon (CameraAgent, storm VFX authority)
- **ISS-036 (fixed).** Changes:
  - Portrait storm framing (`Camera.js` `STORM_FRAME_PORTRAIT`):
    - rider x shift ≤ +.18, proportional to danger (.5 → .92);
    - pull-back ×1.10;
    - the framing holds through the engulf.
  - Screen-anchored left-edge sand plume. It adds two quads to the storm-body mesh, drawn with the same material: +0 draws and +0 pipelines (`VfxRules.stormPlume`, `StormFx.writePlume`).
  - From danger .6, dust overtakes the rider (behind it in depth; none under reduced motion).
  - The vignette now stops short of the rider.
  - `stormDanger()` reads the grace (`storm.active === false`) as danger 0.
  - `forceSinglePass` on the storm body: −1 pass.
  - Result on 390×844: storm on screen 0 → 54 px at danger .6 and 0 → 116 px at .9. The route ahead stays ≥ 7 u (V5 7.8 u). Nothing covers the rider (tested per vertex).
- **ISS-041 (fixed).** The dunes balloon is 1.4× at +4.6 u, with a per-frame soft sky-band clamp (`Scenery.skyBandLift`). The envelope top is always ≥ 10 % under the top edge at every zoom, aspect and camera height. `World.animateWorld` passes the camera, or null in photo mode: one line.
- **Tests:**
  - +3 camera tests and +1 particles test; the runtime smoke is extended.
  - `journey-particles` 18/18. `npm run test:journey` 433/436. The 3 failures are the ballistic-prediction and big-air landing camera suites plus a bot-survival suite. The two camera suites fail identically with V5 camera logic. All three come from GameplayAgent's in-flight Simulation / terrain edits.
  - Release build: 0 warnings, 0 errors.
- **Browser:** portrait and desktop passive Libre dunes runs, 0 console errors. Screenshots `v6cam390-*`, `v6cam1280-*` in `$TMPDIR/opencode/journey-qa/`.
- Details are in `agents/camera.md` (V6) and `agents/vfx.md` (V6).

## 2026-09-26 — Horizons 3.0 V6: a fast first minute (ISS-042) and a quiet storm grace (ISS-038) (GameplayAgent)
- **Root cause of ISS-042**, reproduced through the real input API: `Input.press` / `resetInput`, the `Journey.razor.js` release mirror, 60 Hz key frames and 0.18 s of reaction latency, on seeded Libre terrain. Every naive policy sat at 8–11 u/s for the first 30 s. Causes:
  - **`FLOW.pumpUp` 5 taxed the intended rhythm.** Release is the jump, so a rider who releases at the crest has held the whole climb. On symmetric hills the pump broke even. Zen has 0, hence its 30 u/s.
  - **The authored act 0 / act 1 climbs pin the rider at the 5 u/s floor.**
  - **Full-charge crest jumps overshoot onto up-faces.**
  - **Air presses crash the landing** when there is too little air left to finish a turn.
  - **Not causes:** input timing, the storm grace, the difficulty tier and early rocks (there are none before 480 u).
- **Physics and feel changes:**
  - Pump retuned: `pumpUp` 1, `pumpDown` 11, `landLoss` 0.2 / 2.
  - Libre starts at 12 u/s.
  - « Élan du calme »: in the first 480 u, a rider who holds is pushed toward 22 u/s.
  - « Plongée »: an air press made less than 0.75 s before touchdown is a dive (no spin, gravity × 1.5, then it pumps on touchdown).
  - Hazards are forgiving in the first 1000 u: a rock is a stumble at × 0.85 with no wipeout, and a chasm fall keeps 0.7 of the speed.
- **Storm:**
  - `storm.active` is false during the grace, with danger 0 (ISS-038).
  - Retuned for the faster riders: ramp 0.02, rampAccel 0.00018, maxSpeed 48, flowFactor 0.85, gapShrink 0.2, minGap 90.
- **Results:**
  - Average human through the input API, first 30 s: median 20.9–28.5 u/s on all 15 runs (5 levels × 3 seeds); it was 8–11.
  - Survival medians: passive 2.0, hold 2.9, human 3.4, crest 5.8, crest + singles 9.0, expert 14.2 min.
  - Speed ladder: 8.4 / 17.3 / 20.4 / 33.7 / 41.3 / 45.1 u/s.
- **Tests and build:**
  - `npm run test:journey`: 434/436 pass. The 2 failures are CameraAgent's camera tests (ISS-043), caused by the faster riders and reported to CameraAgent.
  - Release build: 0 warnings, 0 errors.
  - No browser session.
- **Hand-offs:** medal numbers for ProgressionAgent are in `agents/gameplay.md` « V6 » (Bronze is now 15/15 for the hold bot, Horizon 3/15 for the expert). Details are in the same section.

## 2026-09-26 — Horizons 3.0 V6b: camera landing prediction mirrors the runtime (CameraAgent, ISS-043)
- **Root cause 1.** `Camera.predictLanding` approximated the air physics:
  - 1/15 s steps, constant speed and gravity;
  - a stricter deck rule than the runtime's `landingRoute`;
  - a 5 s horizon, no Flow end, and no V6 « plongée » gravity.
- **Fix 1.** It now mirrors `Simulation.js`'s airborne fixed step: 1/120 s, `nextTravelSpeed`, `airGravity`, `DIVE_GRAVITY` past `GRAB_TAP`, and the runtime's own `landingRoute` for contact. It has a 7 s horizon, probes the track every 4 steps and allocates nothing; 10.5 µs per call.
- **Accuracy.** Crest-bot p90 error 8.8 % → 0.36 %; the test thresholds were tightened from 8 % / 3 % to 1 % / 0.2 %. A new held-dive test: 68 dives land exactly where predicted.
- **Root cause 2 (geometry).** V6 Flow-speed airs need a view of 32.7 u on desktop and 26.2 u on 844×390 to keep the rider and the landing inside the HUD-safe limits. The V4 caps were 29.9 u and 24.9 u.
- **Fix 2.** Only the big-air need may go past `max × 1.15`, up to `airViewCap` = min(max × 1.3, stage height / 14.5 px/u): 33.8 u on desktop, 26.9 u on 844×390, portrait unchanged. Nothing changes when the air need is below the old cap. The « big airs » thresholds are unchanged.
- **Gate:** `journey-versions` up to date; `npm run test:journey` **437/437**; Release build 0 warnings, 0 errors. No browser session (per brief).
- Details are in `agents/camera.md` (V6b).
