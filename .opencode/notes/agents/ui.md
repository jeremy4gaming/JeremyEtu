# UiAgent

## Horizons 3.0 V6 polish — results above the fold, storm meter after the grace, difficulty label, portrait route hint (2026-09-26)

### Task
ISS-037: the results card was ≈1100 px tall at 1280×720 (612 px visible), and « Encore une » sat under the fold in the sticky bar. ISS-038 (HUD side): the storm meter showed danger from t = 0 during the 35 s grace. ISS-039: « difficulté 5 sur 4 » on the finale card. ISS-035 area / ISS-023: the portrait route hint touched the look-ahead box at jump apex.

### Benchmark (principles only; nothing fetched or copied)
- **Arcade results screens (Tony Hawk's Pro Skater, Trials, Alto's)**: the score and the retry prompt come first. Stats are a glance, not a page. Retry is one key, and key hints are shown as keycaps. Applied: hero plus actions first, keycap hints, stats as a compact two-column list.
- **Slot/odometer count-up (racing and arcade score tallies)**: the number rolls in, then the medal "lands". Applied as a pure-CSS odometer, with the medal popping at 1.1 s and the record pill at 1.3 s.
- **Subway Surfers / Temple Run chaser**: the chaser meter appears only when the chase is on, with a named entrance. Applied: the meter stays hidden during the grace, then « La tempête se lève » for 2.6 s.

### Changes
**`Pages/Journey/Journey.razor`**
- `:880` `ResultsScreen` was rewritten. Order:
  1. eyebrow;
  2. end reason (h2, smaller display size);
  3. hero;
  4. actions: « Encore une » full width, « Rejouer la graine[ · avec ton fantôme] » full width, then Menu | Changer de mode;
  5. keycap hints (`Espace` encore une · `R` rejouer la graine · `Échap` menu; hidden on coarse pointers);
  6. details (see `LibreDetails`);
  7. rewards;
  8. XP folded in `<details>`. Its summary shows « Expérience · +N XP », plus a « Niveau N » pill on a level-up.
- Voyage keeps its three-value strip, then the actions, then the arrivals list. Zen shows its title and the actions.
- The visible skip tip is removed, since staging now ends in ≈1.3 s. Skipping by any input still works.
- `:1014` `LibreHero`: odometer score, then a badge row with the medal (hero plate, « · nouvelle » glow) and « Nouveau record ! +Δ » / « Premier record » / « Record N pts ».
- `:1042` `LibreDetails`:
  - two-column stats: Distance, Temps, Meilleur combo (or final bank), Éclats, Flow, Au ras, plus a wide Meilleure figure row. Records beaten show in the `--hz-new` colour with « record +Δ »;
  - the next medal with a progress bar;
  - the run challenges, one line each.
- `:1090` `Odometer(long)`: pure-CSS reels (0–9 twice per digit, `--d` = digit, `--c` = column from the right). There is no JS and no `Journey.razor.js` interface change.
- `:33` new `hz-i-chevron` symbol.
- `:349` `DifficultyScale` / `DifficultyText`: the scale is max(4, the highest level difficulty) and the value is clamped to it. Level cards `:414` now read « difficulté N sur 5 », with 5 dots.
- `Journey.css?v=32 → 33`.
- The keys are unchanged: Space/Enter = Encore une (region focus), R = rejouer la graine, Échap = menu. The buttons keep `aria-keyshortcuts`.

**`wwwroot/Css/Journey.css`**
- Results stages now fire every .16 s instead of .6 s, so the actions are visible after ≈0.3 s.
- `:946–1037` V6 results block:
  - hero, badges, odometer (`journey-odo*`), medal reveal and sheen, actions grid, keycaps, stats list, next-medal bar, challenges list, `<details>`;
  - reduced motion and « Réduites »: final state, no animation;
  - skip: `.is-skipped`;
  - high contrast;
  - short-height and portrait sizes.
- The ending keeps the old sticky bar.
- Storm:
  - `:208` `data-rise` entrance: slide-in, risk-coloured plate, 4 soft pulses, one left-edge swell;
  - `.hz-storm` added to both reduced-motion lists;
  - `:369` portrait `data-storm="off"` frees the 30 px strip.
- `:391` portrait: zone B now uses the compact single event slot (route beats pickup notices, priority ≥ 1 notices beat the route), with a tighter route plate.

**`runtime/HudModel.js`**
- `:60` `stormView(storm, mode, out, seconds)` adds `active`, `rising` and `latched`:
  - a boolean `storm.active` wins;
  - fallback: any warn level, last chance, danger ≥ 0.5, or `seconds ≥ storm.params.grace` (35) when the run time is known;
  - once shown, the meter stays latched for the run, and the latch resets when the clock goes back;
  - inactive → danger 0;
  - label `STORM_RISE_LABEL` for `STORM_RISE_S` = 2.6 s while warn is 0.
- `:94` `ROUTE_HINTS` / `routeHintText(phase, quiet, short)`. The short wordings are ≤ 34 characters: « Rampe = haut · sautez avant = bas », « Passage haut · gare aux trous », « Passage bas · accélérez ».

**`runtime/Hud.js`**
- `:118` `routeHint(state, short)` uses `routeHintText`.
- `:187` short wording when `cameraFrame.layout === 'portrait'`.
- `:194` passes `state.runSeconds` to `stormView`.
- Legacy `model.stormOn` = on && active.

**`runtime/HudView.js`**
- `:557` `renderStorm`:
  - `#hz-storm` is hidden while inactive;
  - root `data-storm=on|off`;
  - `data-rise` on the meter and on `.hz-storm-edge`;
  - « La tempête se lève » is queued once on the polite live region;
  - `unmount` clears `data-storm`.

**`tests/journey-settings.test.mjs`**
- +2 tests: ISS-038 `stormView` (explicit active, rise window, warn overrides the rise word, fallback danger/grace, latch, new-run reset), and the route-hint wordings.
- The `renderHud` smoke test gains storm hidden/`data-storm=off` → rise (`data-rise`, label, spoken) → settled.

### Benchmarks (browser, Chromium WebGPU, :5299 Development, `/journey?debug`)
| Check | Before | After |
| --- | --- | --- |
| Results sheet at 1280×720, scrollHeight / visible | 1100 / 612 | **690 / 612**. Primary button bottom at **337 px** (sheet 82–696). Everything down to the challenges is visible; only the folded XP row is below the fold |
| Results sheet at 390×844, visible | 522 px | Primary button bottom at **553 px**, sheet top 321 |
| Time until « Encore une » can be pressed | 3.6 s (stage 6 × .6 s) | ≈0.3 s (stage 2 × .16 s + fade) |
| Odometer, computed `translateY` sampled every 50 ms | — | Rolls from 200 ms and settles at ≈1.1 s. Reduced motion (`data-motion=on`): final value at 250 ms |
| Storm meter during grace (Libre, 1280) | shown, « Tempête 73 m », bar ≈40 % | `#hz-storm` hidden, `data-storm=off` at 4 s. At 35 s: « La tempête se lève », `data-rise=on` |
| Portrait route hint, 300 samples at 10 Hz (passive rider) | 2-line hint stacked under the notice, bottom ≈220 px | 1 line, **103–133 px** (grace) / 133–163 px (storm strip). Look-ahead top ≥ 394 px in these samples; the worst-case apex (fy .47) gives ≈202 px, so 35 px clear. **0 overlaps** |
| Keyboard on results | — | Space → new run; R → same seed; Échap → title (all real key presses) |
| Level cards | « 5 sur 4 » | « difficulté 1…5 sur 5 » |

Screenshots are in `$TMPDIR/opencode/journey-ui6/`:
- `libre1280-4s.png`: no meter during the grace;
- `libre1280-rise.png`: « La tempête se lève »;
- `results1280-0.5s.png`: medal mid-reveal;
- `results1280-3s.png`: new bronze medal and « Premier record »;
- `results1280-b.png`;
- `results390.png`: « Nouveau record ! +200 » and records beaten;
- `portrait390-route-storm.png`.

### Tests
- `node tools/journey-versions.mjs --check`: fresh.
- `node --test tests/journey-settings.test.mjs`: **36/36**.
- `npm run test:journey`: 424/431. The 7 failures are in GameplayAgent's in-flight Simulation/Flow balance tests (`journey-features`: grab, glide, obstacles; `journey-flow`: holding dives, ideal rhythm; `journey-core` ballistic; `journey-storm` bot survival). All are physics or balance assertions such as « climb cost », « rhythm vs diving ». None touch HUD files.
- `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release`: 0 warnings, 0 errors.

### Coordination
- No `Journey.razor.js` interface change (the odometer is CSS).
- GameplayAgent: `state.storm.active` is read as a boolean when present. Without it, the HUD falls back to danger or grace time. `danger = 0` during the grace is fine either way.
- TechnicalQa scripts:
  - the replay button text is now « Rejouer la graine[ · avec ton fantôme] » (class `.journey-replay` unchanged);
  - the results actions are `.journey-results-actions` (no longer `.journey-menu-actions`, no longer sticky);
  - the primary is still `.journey-start`.

### Potential regressions / remaining
- A very long best-trick name wraps inside its wide row.
- At 150 % text the results hero plus actions still fit at 1280×720 by estimate, but this was not shot.
- The XP breakdown is folded by default.
- Portrait zone B shifts down 30 px once, when the storm strip appears at 35 s.
- Old-style serif figures in the display face: `lining-nums` has no visible effect with this font. The reels use fixed 1.1 em windows, so there is no clipping.
- Not checked: a physical phone, VoiceOver reading of `<details>`, 844×390 results.

---

## Horizons 3.0 V4 « Flow » — arcade HUD hierarchy, one trick callout, storm states, hazard telegraph, challenges, onboarding (2026-09-26)

### Task
Make the V3 arcade loop readable and exciting on desktop and portrait: score-first HUD with live combo, Flow gauge (level, time left), storm meter with escalating, colour-blind-safe states, a single trick callout (no notice duplication), « PARFAIT » / « AU RAS ! », right-edge hazard telegraph (portrait look-ahead is ≈ 6 u), a 3-line challenges checklist (ProgressionAgent's `state.challenges`, masteryText fallback), first-run hints for the new verbs, Zen/Voyage rules, a touch button word that follows the gesture. Update cadence stays ~210 ms, transform/opacity only, cached refs.

### Benchmark (principles only; general play knowledge, nothing fetched, no UI/code/assets borrowed)
- **Tony Hawk's Pro Skater**: trick name big and centred-low, points × multiplier on a separate line, the chain stacks under it. Applied: name / points / tags as three stacked levels in one place; the duplicate notice line is suppressed.
- **Alto's Odyssey**: nearly empty HUD, score top-left, trick words briefly near the rider but never over the slope ahead. Applied: callout zones computed from the camera play frame (right of the 7 u look-ahead in landscape, bottom band under the rider band on tall screens).
- **Subway Surfers / Temple Run**: the chaser is telegraphed at the screen edge with an escalating alarm. Applied: left-edge storm meter + edge glow, 4 named states with pip counts (shape) so colour is never the only cue.
- **Trials / racing HUDs**: off-screen hazard/position chevrons at the edge with distance. Applied: `#hz-hazard` at the right edge, rider height, « Ravin 18 m ».
- **Tiny Wings** fever bar: the boost gauge sits with the score and glows when active. Applied: Flow row inside the score cluster, sheen + accent border while active.

### DOM (runtime/HudView.js; stable hooks)
- `#hz-score` big score (Libre); `.hz-status` metres · shards · `.hz-speed` **m/s** (the unit ProgressionAgent's challenges use, « Atteins 30 m/s »).
- `#hz-combo[data-live=on|off]` moved **into zone A** under the score: `×M`, `+P en jeu`, grace line (dashed when closing).
- `#hz-flow[data-active][data-level=0..3][data-ready]` in zone A: `.hz-flow-label` « Flow » / « Flow II », `.hz-flow-time` « 6 s » (Libre only), bar through `--hz-v` (gauge idle, time left / 8 s active). Root `data-flow=on` gives zone A an accent border.
- `#hz-storm[data-warn=0..3]`: `.hz-storm-bar i` (`--hz-v` = danger; scaleY vertical, scaleX in the portrait strip), `.hz-storm-pips` (0–3 chevrons = shape), `.hz-storm-label` « Tempête / Tempête proche / Elle gagne ! / Dernière chance », `.hz-storm-text` « 42 m »; `.hz-storm-edge[data-warn]` left-edge glow (opacity .3 at 2, pulsing .45–.9 at 3).
- `#hz-trick[data-on]` single callout: `.hz-trick-badge[data-kind=perfect|close]` « Parfait » / « Au ras ! » (+ detail), `.hz-trick-name` sentence case in the display face, `.hz-trick-points` « +1300 ×3 · DÉFI +250 » (taken from the matching notice), `.hz-trick-tags` ≤ 3 (« ENCHAÎNEMENT ×5 », named chains, VARIÉTÉ, SAISIE ×2). Root `data-callout=on`.
- `#hz-challenges › li[data-done]` ×3 (desktop list; ring → ticked disc, `.tick` pop once); compact/portrait keep the 3 dots, now driven by the same rows.
- `#hz-hazard[data-kind=gap|rock|pillar]` right edge, `translate3d(0, y)` at rider height (clamped 28 % … h − 170 px); HUD-local SVG symbols `hz-i-chasm|rock|storm|flow`.
- Touch button word: `.hz-touch-idle` « Sauter » / `.hz-touch-hold` « Plonger » while `data-pressed` on the ground (set synchronously by Input.js) / `.hz-touch-air` « Figure » (`data-air` from the HUD). aria-label unchanged (already describes hold = plonger, release = sauter).

### View-model (new pure `runtime/HudModel.js`, Node-tested)
`speedMs`, `sentenceCase`, `flowView`, `stormView` (`STORM_LABELS`), `calloutView` (dup detection = notice starts with `trickCallout.text`; the callout stays up for 1.6 s **or** as long as its notice), `badgeView` (`lastLaunch.perfect` within 0.9 s; « AU RAS ! » notice → badge, notice hidden), `challengeRows` / `challengesDone` / `progressText` (units `s` clock, `m/s`, like `meta/Challenges.formatProgress`; absent field → the 3 mastery bits), `nextHazard` / `hazardView` (pure `actLayout` gaps + rocks — the data behind `gapAt`/`hazardAt` — lower line only, reach max(24 u, 2.2 s × speed), only while beyond `visibleAhead − 1.5 u`; Libre adds metres, Voyage words only, Zen none), `visibleAhead(cameraFrame, width)`. Hud.js keeps the V3 legacy model fields (`flowOn…stormWarn`, `trick/trickKey`) and uses `state.challengeText` for masteryText when present.

### Layout / safe zones (breakpoints unchanged = `Camera.layoutClass`: desktop ≥ 1024×600, portrait < 700 wide & aspect < .85, else compact)
| layout | zone A (score cluster) | storm | zone B | callout | hazard |
| --- | --- | --- | --- | --- | --- |
| desktop | top 22 px (header left is empty in-run), width `clamp(220, 25vw − 10vh − 12, 340) × ts` = left of the rider box (fx ≥ .29 − 1.5 u) | left edge, 42–68 % | right of zone A, top 86 px | aspect ≥ 4:3: `left 35vw + 47vh + 12` (past the 7 u look-ahead), top 31 %, right leaves 84 px for the marker; squarer: bottom band clear of the 88 px button | right edge |
| compact | 3 rows (score·status·dots / Flow / combo), < 30 % height | left edge, 34–64 % | top-right column | same formula, top 40 % (36 % when h ≤ 450) | right edge |
| portrait | header row, 3 rows in an 84 px × ts budget | horizontal strip under zone A (danger fills left→right) | under the strip (~133 px) | bottom band beside the touch button (controls hint fades while shown) | right edge |
Zen: no score/status/combo/Flow/storm/challenges/hazard (callout = trick words only). Voyage: no score/metres/speed/storm/challenges; quiet Flow line (no seconds); hazards as words.

### Onboarding (runtime/Simulation.js, « Flow V4 UI » blocks, ~35 lines)
Separate mask `state.onboardFlow` (`ONBOARD_FLOW = {back 1, flow 2, storm 4}`, `ONBOARD_FLOW_ALL = 7`, `onboardingFlowMask(save, mode)` = all when the R4 mask is `ONBOARD_ALL`), so `ONBOARD_ALL = 127` and every `state.onboard = 127` caller/test stay valid (the V3 caution). Same rules as R4 (`noticeFree` priority 1, 1.3 s hold / 2.6 s, once per run, silenced after `ONBOARD_RUN_LIMIT` runs — persisted through the save's `stats.runs`, Zen after its first run):
- back flip « APPUI APRÈS LE SOMMET · SALTO ARRIÈRE »: a take-off with vy ≥ 9 once a flip has been landed; a back spin found alone silences it;
- Flow « ENCHAÎNEZ LES FIGURES · JAUGE FLOW »: grounded with the gauge ≥ 0.45 (Flow started = silenced);
- storm « FIGURES ET VITESSE REPOUSSENT LA TEMPÊTE »: 6 s before the chase starts (Libre; a warning already shown = silenced);
- R4 texts reworded to the button's verbs: « DESCENTE · MAINTENEZ POUR PLONGER », « RELÂCHEZ AU SOMMET · SAUT PARFAIT ».

### Accessibility
Colour-blind: storm state = word + pip count + plate style; last chance in Okabe–Ito vermillion (`--hz-danger: #d55e00` under `data-palette=colorblind`); challenges ring/tick; hazard icon + word. Reduced motion (system or « Réduites »): no sheen, no alarm pulse (static glow), no pops/ticks/transitions on the new blocks. High contrast: strong plates + paper borders on storm, hazard, callout name/points/tags. Text scale: every new size uses `--hz-ts` / `--hz-ts-lg`; the portrait zone A budget scales with `--hz-ts-lg`. The live region still speaks every notice, including the ones the callout/badge hide.

### Benchmarks (Node; no browser session per brief)
- Hazard telegraph lead before the hazard is on screen (reach vs visible look-ahead): portrait **1.9–2.0 s** extra at 10–30 u/s where the screen alone gave **0.16–0.49 s**; desktop/compact +0.7–1.7 s. Seeded dunes, 6 km at 20 u/s sampled every 210 ms: marker shown in 23 % of HUD updates.
- Cost per HUD update: `hazardView` 55 ns, `calloutView` 199 ns, `challengeRows` 152 ns (Node 26, 200k calls). One `stage.clientWidth/Height` read per update (Camera already reads it every frame, no forced layout). DOM writes on change only; gauges via `--hz-v` custom property → transform.

### Changes
- New `wwwroot/js/journey/runtime/HudModel.js` (pure view-model).
- `runtime/HudView.js`: V4 template (zone A score cluster with combo/Flow/challenges, storm meter, single callout, hazard marker, HUD sprite, touch-button words), `renderFlow/renderStorm/renderCallout/renderHazard/renderChallenges`, `gauge()` (`--hz-v`) replaces `scaleY`, notice hidden when duplicated, root `data-callout` / `data-flow`.
- `runtime/Hud.js`: model from HudModel (m/s speed, challenge rows, flow/storm/callout/badge/hazard, `air`), `noticeHidden`, diagnostics include `.hz-hazard` and skip idle `data-on/live=off` boxes.
- `runtime/Simulation.js`: « Flow V4 UI » onboarding (above) — 3 call sites (resetPlayer, jump, step after `onboardScan`).
- `wwwroot/Css/Journey.css` (`?v=30`): HUD section rewritten (base/compact, desktop, portrait, Zen, Voyage), new callout/storm/hazard/challenges/touch-word rules, reduced-motion + high-contrast + colour-blind additions. ProgressionAgent's « V4 progression » block at the end untouched.
- `Pages/Journey/Journey.razor`: only `Journey.css?v=29 → 30` (module hash by the tool). No menu/results edits.
- `tests/journey-settings.test.mjs`: +9 tests (HudModel helpers, fake-DOM `renderHud` smoke test incl. dup-notice hiding / `--hz-v` / tick once, Flow V4 onboarding through the real `step()` via `journey-bots.mjs`).

### Files modified
Client: `wwwroot/js/journey/runtime/{HudModel (new),HudView,Hud,Simulation}.js`, `wwwroot/Css/Journey.css`, `Pages/Journey/Journey.razor` (CSS version), `tests/journey-settings.test.mjs`, `?v=` hashes via `tools/journey-versions.mjs`. Docs: this file, `.opencode/notes/progress.md`. Not touched: `Journey.razor.js` interface, Input.js, Camera.js, Render.js, Settings.js, Feedback.js, package.json.

### Dependencies / coordination
- **GameDirector:** no `Journey.razor.js` interface change (only its hash). No `package.json` change (tests live in the already-registered settings suite).
- **GameplayAgent:** Simulation edits limited to the « Flow V4 UI » onboarding lines; notice texts, priorities and `trickCallout` unchanged. The HUD relies on the notice for a landed trick starting with `trickCallout.text` and « AU RAS ! » notices starting with that prefix — keep both if the wording changes.
- **ProgressionAgent:** reads `state.challenges[{label, progress, target, done, unit}]` and `state.challengeText`; fallback to mastery bits when absent. Your results/menus untouched; your CSS block stays last.
- **CameraAgent:** callout/zone formulas assume desktop/compact view height 15 u, portrait 17.25 u, rider fx .29–.35 / fy .47–.78, 7 u look-ahead; if framing changes, update `35vw + 47vh`, `25vw − 10vh`, the portrait `--hz-za-h` budget and `HAZARD_EDGE_MARGIN`.
- **VfxAgent:** `.hz-storm-edge` is a DOM tint (opacity only) complementing the 3D storm wall; drop it if the wall reads strongly enough at the left edge.

### Tests performed
- `node tools/journey-versions.mjs` (+ `--check`): up to date.
- `npm run test:journey`: **379/379** (final re-run; 373 earlier) (settings suite 33, +9 incl. the V4 onboarding one). A first run had 9 failures in `journey-meta` / `journey-flow` (mastery bit now owned by ProgressionAgent's run challenges) — other agents' in-flight edits; re-run green.
- `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release --no-incremental`: 0 warnings, 0 errors.
- No browser session (brief): layouts verified by geometry only (see table).

### Potential regressions
- QA scripts reading `.hz-combo` inside zone B or `#hz-trick[hidden]` must use `#hz-combo[data-live]` / `#hz-trick[data-on]`; the landed-trick text is no longer on `.hz-notice` (it is in `#hz-trick`, and in the live region).
- Desktop zone A moved from y 86 to 22 px and is narrower (220–340 px); long challenge labels ellipsize.
- Portrait zone B starts ≈ 42 px lower in Libre (storm strip): on ≤ 640 px-tall phones a 2-line notice + route hint can touch the look-ahead top (pre-existing on small phones, slightly worse).
- Speed readout unit label is m/s everywhere (desktop showed m/s before; compact/portrait now show it too).
- Callout on 4:3 desktops is ≈ 190 px wide (names wrap to 3 lines).
- `hazardView` ignores deck gaps on the upper line (by design) and obstacles under a deck when the rider is on the skyway.

### Remaining work
- Browser pass (desktop 1280×720, 1920×1080, 844×390, 390×844, 360×640, 150 % text, high contrast, colour-blind, reduced motion): `__JOURNEY_DIAGNOSTICS__.hud()` overlaps, readability of the italic display name over bright skies, storm last-chance pulse, callout timing vs landing.
- Real-device touch check of the « Plonger » word (pressed state) and of the portrait bottom-band callout next to the thumb.
- Optional: pause card could list the run challenges (ProgressionAgent owns the card).

---

## R4-UI — « Effets » setting + single charge hint (2026-09-25)

Task: expose PerformanceAgent's `graphics` quality setting; ArtDirection P5 (hints glued after Start: « …TOURNER EN L'AIRAPPUYER… »).
Changes:
- `Settings.js` imports/re-exports `GRAPHICS_MODES` from `RenderQuality.js`. It adds a `graphics: 'auto'` default and a normalize step, so unknown values fall back to 'auto'.
- Razor has a new « Affichage » section with `ChoiceGroup` « Effets : Auto / Complets / Réduits » and an Auto note, plus `JourneySettings.Graphics` and `SetGraphics` → `applySettings({ graphics })`.
- The path is `updateSettings` → `applySettings` → `state.settings` → `Render.js` `resolveEffectsTier(state.performance, state.settings, …)` every frame, so the change applies on the next frame. The `Journey.razor.js` interface is unchanged.
- P5 root cause: both hint spans were always in the DOM, and only Journey.css hid one. With a late or stale sheet they rendered back to back. `HudView.setJumpHint(controls, mode)` (new export) now sets `hidden` on the inactive span. It runs at mount and in `Settings.applySettings` when the mode changes. CSS adds `.hz-controls > [hidden] { display: none; }`.
Files modified: Client `Pages/Journey/Journey.razor`, `wwwroot/js/journey/runtime/{Settings,HudView}.js`, `wwwroot/Css/Journey.css`, `tests/journey-settings.test.mjs`, module `?v=` hashes (tool), `.opencode/notes/agents/ui.md`.
Dependencies:
- GameDirector: bump `Journey.css?v=27` (the CSS line is defensive only; the fix works without it).
- `Journey.razor.js` changes only by its version hash.
- No GameplayAgent runtime edits.
- PerformanceAgent: the labels mirror `GRAPHICS_MODES`; if a mode is added, update `GraphicsModes` in Razor.
Tests performed:
- 2 new settings tests (normalize/persist/merge + tier reaching `resolveEffectsTier`; one-hint-visible via `setJumpHint`/`applySettings`): settings 23/23.
- `npm run test:journey`: 296/296.
- `node tools/journey-versions.mjs --check` up to date.
- `dotnet build -c Release`: 0 warnings, 0 errors.
- No browser test, per the testing budget.
Potential regressions:
- The inactive hint is now `hidden` in the DOM. QA scripts that read `.hz-controls` textContent still see both strings; use `innerText`.
- 'full' on a slow phone overrides the low-FPS latch, by design.
Remaining work: a visual check of the Affichage group at 150 % text and in portrait. Also confirm on device that the next-frame tier switch has no hitch; `surfaceSize` changes only on the next level build.

---

## R4-UI — ISS-033, accessibility settings, layout polish (2026-09-25)

Task: `.opencode/notes/contracts-r4.md` UiAgent scope.

### Changes
- **ISS-033 (PhotoMode.js + CSS): fixed.** The toolbar is now docked away from the rider:
  - desktop, landscape and tablets: a top-right panel (330 / 300 px);
  - portrait: a sheet across the top.
  - Always-visible rows: title, [Options], and [Capturer] [Masquer] [Quitter]. [Options] (`aria-expanded`) folds the help, ambiance and zoom rows. It is open by default on desktop only and the choice is kept for the session (`setPhotoOption('expanded')`).
  - The bar and [Afficher] fade out while a drag or pinch is in progress (`data-photo="drag"`); reduced motion cuts instead of fading.
  - Key hints show only on desktop with a fine pointer.
  - Rotation fix: a resize that changes the layout re-bases the entry zoom on the new play zoom (`Camera.playZoom`, new export) and forbids zooming out past it. Before, portrait → landscape showed black bands beyond the sky plane (screenshot b5).
- **Accessibility settings.** Stored in `journey-settings-v1` and normalized in `Settings.js`:
  - `textSize` 100/125/150;
  - `hudContrast` standard/high;
  - `palette` standard/colorblind;
  - `jumpMode` hold/toggle;
  - `subtitleSize` s/m/l.
- **How they apply:**
  - Razor renders `data-text`, `data-contrast`, `data-palette`, `data-subs` and `data-jump` on `.journey`, and adds one render right after `getSettings` so the loading screen is already scaled.
  - CSS: `--hz-ts` scales body text. `--hz-ts-lg` (half step) scales type of 18 px and up, plus the plates sized to it (zone A width, zone B offset, sheets, settings panel). `--hz-subs` scales the caption, the chapter card and the memory cue. The wordmark, the pause title and the SAUTER label do not scale.
  - High contrast: strong plates with a paper border on every HUD zone and menu, secondary text at 100 %, zone A never dimmed, a 4 px combo line.
  - Colour-blind palette: `--hz-ok`, `--hz-risk` and `--hz-new` become Okabe–Ito colours. The goal-met states now read `--hz-ok`, not the biome accent.
- **Toggle jump (`Input.js`).** Every source (keys, stage pointer, SAUTER) shares one `'toggle'` owner:
  - the first press arms the charge (in the air: starts the turn);
  - the next press from any source calls the orchestrator's existing `release`;
  - key-up and pointer-up are ignored, and nothing is captured;
  - blur, pause, visibility, wipeout, pointercancel and a mode switch mid-charge only reset (the ISS-002 rule).
  - The HUD hint and the SAUTER `aria-label` follow the mode.
- **Settings panel** is grouped into Son / Commandes / Accessibilité with short plain-language notes, using a reusable `ChoiceGroup` (aria-pressed).
- **Layout polish:**
  - short landscape: the 3 mode cards sit in one row (descriptions visually hidden but kept in the accessible name; the selected mode's line is shown below), so the chapter list starts above the fold;
  - portrait: premise text and actions tightened (primary button plus a compact [Menu]);
  - results and ending: sticky actions at the bottom of a scrolling sheet;
  - the portrait and compact zone B offset follows the text scale.
- **French copy:**
  - eyebrows and settings labels are sentence case in markup and uppercase in CSS (screen readers no longer read capitals);
  - the pause tip has a touch variant (« Touchez « Reprendre le voyage » pour continuer »);
  - photo help wording aligned.
- `Journey.css?v=27`; the versions tool rewrote the module hashes.

### Interop
No `Journey.razor.js` change and no orchestrator patch: the new settings go through the existing `applySettings(partial)` / `getSettings()`, and photo options through the existing `setPhotoOption`.

### Tests / benchmark (≤10 screenshots, :5292, my PID only)
- Gates:
  - `dotnet build … -c Release`: 0 warnings, 0 errors.
  - `npm run test:journey`: 288/288. During the session, 3 GameplayAgent tests were briefly red because of their in-flight edits; they were green at the final run.
  - `node tools/journey-versions.mjs`: up to date.
- 3 new tests: settings normalize and persist; toggle arms and releases once and is refused while paused or in a wipeout; cancels and a mode switch never launch.
- Before shots (`$TMPDIR/opencode/r4-ui-shots/b*`):
  - portrait premise: the [Menu] button was cut off;
  - landscape modes: only 2 cards visible;
  - portrait photo: the bar covered y 570–844 (the rider's board and ground);
  - landscape photo: the bar covered the lower half, and rotation showed black bands.
- After shots (`a*`):
  - portrait photo: bar at y 0–142 (17 %), rider at fy .64;
  - landscape with Options open: bar at x 532–832, rider at x 381, no black bands;
  - settings at 150 % high contrast;
  - portrait HUD at 150 %, high contrast and colour-blind palette: the notice overlapped zone A (fixed; measured afterwards, zone A bottom 99.8 and zone B top 110);
  - landscape modes at 150 %: 3 modes plus the chapter heading above the fold.
- Browser functional checks:
  - toggle: keydown and keyup, then 350 ms later still charging (0.63), then a second press launched (vy 11.8);
  - arming then a window blur: owner null, no launch;
  - settings persisted in `journey-settings-v1`;
  - results at 150 % in portrait scroll (1134/522) with the actions pinned at y 717–829;
  - 0 console errors.

### Remaining
- Not built: key remapping, the hyperlegible font (not shipped), the subtitle background toggle and HUD opacity.
- ISS-033 can be marked fixed by GameDirector.
- Not checked: physical devices, VoiceOver, and a 125 % screenshot.

## R3-UI — Photo mode (2026-09-25)

Task: photo mode per `.opencode/notes/contracts-r3.md` (`state.photo`, new `runtime/PhotoMode.js`) and presentation.md §4.11 (risks R4: WebGPU capture, R5: panning past streamed terrain).

### Changes
- **`runtime/PhotoMode.js`** (new, UI-owned). Owns `state.photo = { active, view{x,y,zoom}, entry{x,y,zoom,exposure}, limits, frustum, snap, grade, guides, ui, busy, … }`.
  - Entry only from pause (`canEnterPhoto`: playing, userPaused, not finished). It never touches `userPaused`, so the simulation stays paused and the render loop keeps drawing.
  - `.journey[data-photo]` is set by JS, so CSS hides the HUD, header and vignette on the same frame.
  - JS DOM toolbar inside Razor's empty `.journey-photo-root`: ambiances, −/+, Recentrer, Repères (G), Masquer (H), Capturer (⏎/C), Quitter (Échap), and a polite status line.
  - « Masquer » leaves one « Afficher les commandes » button, so focus is never lost.
  - Input:
    - pointer drag pans directly (world stays under the finger);
    - two-finger pinch zooms about its midpoint and pans;
    - the wheel zooms about the cursor;
    - arrows pan (Shift ×3); + − zoom; 0/Home recentre.
    - Keys are ignored during text entry. Enter only captures when focus is not on a control.
  - Capture:
    - requests a rAF callback, which runs right after the loop's render in the same frame (the loop queues its next frame first; a frame-id check proves it drew);
    - `drawImage`s the WebGPU canvas onto an opaque 2D canvas over the stage's sky gradient;
    - produces a PNG `toBlob` and downloads `horizons-{biome}-{yyyymmdd}-{hhmmss}.png`.
    - No Render.js hook is needed, and no bytes cross the circuit.
    - The capture snaps the camera to the target view first.
    - The flash is CSS only and is off with reduced motion; the status line announces the file name.
  - Exit restores the camera pose, exposure and grade, then calls `OnPhotoMode(false)`.
  - `disposePhoto` handles teardown.
- **`Camera.js`** (CameraAgent hat):
  - `cameraMode` returns `'photo'`, and `followRider` → `framePhoto`, which eases at a rate of 14, or cuts on drag, capture or reduced motion. There is no roll.
  - Pure `photoLimits`, `clampPhotoView`, `zoomPhotoView`, `loadedRange`, `skyViewHeight` and `restoreCameraPose`.
  - Bounds: the entry view grown by ±8 u in x and ±4 u in y, cut to the streamed chunk range, while keeping whatever the entry view already showed (spawn shows x < 0).
  - Zoom goes in only, up to 2.2×. Zooming out is capped at the sky plane: Environment.resize sizes it to the zoom-1 frustum, and portrait's play zoom is already the limit. This deviates from the design's 0.7×.
- **`Input.js`**: all handlers stand aside while `state.photo.active`. The P key while paused calls `actions.enterPhoto` (a new optional action; `isPhotoKey` is exported).
- **Razor**:
  - « Mode photo » button in the pause dialog (`aria-keyshortcuts="P"`); the tip mentions P;
  - the pause dialog is hidden while `_photo`;
  - `[JSInvokable] OnPhotoMode(bool)` restores the dialog and focuses [Mode photo];
  - TogglePause is ignored in photo mode; results/SetPaused(false) clear `_photo`;
  - new `hz-i-photo` icon; empty `.journey-photo-root`.
- **CSS**:
  - photo layer, thirds guides, bar (bottom sheet in portrait with sideways-scrolling ambiances; compact on short landscape screens);
  - 44 px targets; kbd hints hidden on coarse pointers; reduced motion.
  - `Journey.css?v=26`.

### Coordination (GameDirector)
1. **Apply `$TMPDIR/opencode/r3-ui-orchestrator.patch`** (dry-run clean from the repo root), then run `node tools/journey-versions.mjs`. It does the following:
   - imports PhotoMode;
   - `attachInput(…, { release, togglePause, enterPhoto })`;
   - exports `enterPhoto()`, `exitPhoto()`, `capturePhoto()` → `Promise<{fileName}|null>` and `setPhotoOption(name, value)`;
   - `togglePause` refuses while photo mode is active;
   - `endRun` exits silently; `dispose` → `disposePhoto`.
   - Without the patch, the button logs « enterPhoto unavailable » and P does nothing.
2. **Optional grades: `$TMPDIR/opencode/r3-ui-render-grade.patch`** (Render.js, dry-run clean). This is the exact minimal change:
   - `state.grade = { saturation: uniform(1), tint: uniform(Vector3(1,1,1)) }`;
   - output = `vec4(saturation(graded.rgb, sat) * tint, graded.a)` on top of the existing `saturation(…, 1.08)`. Defaults are identical; the cost is a few ALU ops in the final pass; alpha is untouched.
   - Without it, the ambiance group is not offered (exposure alone is not a grade).
   - Grades: Naturelle, Aube dorée, Encre, Nuit claire (exposure × / saturation × / tint).
3. Optional: add `photo: null` in `State.js` for shape stability (it is created lazily).

### Tests (strict budget)
- `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release` (also `--no-incremental`): 0 warnings, 0 errors.
- `npm run test:journey`: 244/244.
- `node tools/journey-versions.mjs`: rewrote hashes. Other agents' pending edits also moved the Audio/Settings/Simulation/Render/orchestrator import hashes; it is up to date now.
- New tests in `journey-settings.test.mjs` (5): pan/zoom limits (desktop and portrait sky cap), no panning past streamed chunks while keeping the spawn view, zoom about a focus point plus clamps, file name / entry guard / grade fallback, `cameraMode` 'photo'.
- Not run: browser, screenshots, benchmarks (per budget). WebGPU/WebGL2 capture and pinch are untested on real devices.

### Risks / remaining
- The same-frame rAF capture relies on Render.js requesting its next frame first (true today). If the loop order changes, the fallback is an explicit `state.afterRender?.()` hook after `pipeline.render()`.
- Shadows and particles are rider-centred, so panning ±8 u can reach the shadow-camera edge (±18 u).
- Weather and wildlife keep animating during photo mode (the render loop runs) unless their owners gate on `state.paused`.
- Not done: IndexedDB thumbnails / Collection › Photos, wordmark burn-in, entry from results, P during a run (paused only, per the brief), time-of-day scrub.

## R2b-UI — Voyage presentation: mode, chapter select, premise, in-run story layer, ending (2026-09-25)

Task: make Voyage playable from the UI, following `.opencode/notes/contracts-r2b.md`, `research/progression-story.md` and `research/presentation.md` §3.6 / §4.5. It calls `startVoyage(chapterId, name)` through the module, tolerates a missing export, and tolerates missing per-chapter snapshot fields.

### Changes
**Razor (`Journey.razor`)**
- Voyage is a real radio card in the mode select. The arrow keys cycle Voyage → Libre → Zen.
- **Chapter select** (when Voyage is the selected mode):
  - Each chapter shows its numeral, title, time of day, 3 memory glyphs with « souvenirs x/3 », « Achevé » and the best time.
  - A locked chapter says why in words (« Terminez le chapitre I… »), with an `aria-label` sentence.
  - Picking a chapter previews its biome through the same `selectLevel` gate. It uses a new `LoadScene`, so the Libre selection is not changed.
  - A new `_sceneLevelId` makes Libre/Zen reload their level after a Voyage run.
- **Premise screen**:
  - Shows the 3 `STORY.premise` lines, revealed by CSS (1.4 s stages). Any key or pointer shows everything, and focus then moves to [Commencer le voyage].
  - [Passer] starts Chapter I at once. [Menu]/Escape goes to the title.
  - With reduced motion, all lines are visible at once.
  - `premiseSeen` is persisted, and the premise is shown before Chapter I until it has been read or skipped.
- **First launch**: when the snapshot reports `save.status === 'new'` and the premise has not been seen, the page opens on the premise, then goes straight into Chapter I. There is no mode wall. Without a snapshot, the behaviour is unchanged.
- **Title**: the context line reads « Voyage · chapitre N — titre ». The primary button reads « Commencer / Continuer le voyage » (or « Rejouer · chapitre N » once the voyage is complete). The hold starts the resume chapter.
- **Voyage results** (the player made a halt): chapters completed in this run, each with its arrival line, memories and time; Lumière / Souvenirs / Chapitres; the XP rows and rewards. [Reprendre · chapitre N] starts `report.nextChapter`.
- **Ending** (after `'arrival'`, taken from `summary.reason` or `report.arrival`):
  - the ending line;
  - the epilogue, if `story.epilogue.available` or `report.epilogue` is set;
  - memories x/15, lumière and XP;
  - a short credits roll (18 s, static with reduced motion);
  - [Continuer] → title and [Revoir les chapitres]. Both call `markEpilogueSeen`, but only if the epilogue was shown.
  - Any input skips the staging.
- **Pause** in Voyage shows the chapter, the memories and the lumière. The end button reads « Faire halte ».
- Tolerant parsers: `MetaStory` / `MetaChapter` (which fall back to a copy of the catalogue), `ReportChapter`, and the summary fields `Reason`, `ChapterId` and `MemoriesFound`.
- `startVoyage` missing or failing → an inline `role=alert` note, the runtime mode is reset to Libre, and the page leaves the premise for the chapter list. The error screen is never used for this.

**JS HUD (`HudView.js`, `Hud.js`)**: a story layer in zone B, driven by `state.events` (`chapter:beat`, `chapter:end`, `memory:found`).
- The listeners only mutate plain story state. The DOM is written at the ~210 ms HUD cadence, and only on change.
- **Wordless beats**: a soft sky light (`.hz-beat`) plus a warmed chapter thread (`data-beat`), which is the only cue with reduced motion. A beat that carries `text` gets a subtitle.
- **`chapter:end`** shows the arrival line as a caption (4.8 s), then the next chapter's title card (2.8 s). The two are queued and never stacked. Chapter V shows no line: the ending screen carries it.
- **Title card** at run start, showing « Chapitre N », the title in display type, the horizon line and the time of day.
- **Memory cue** « Souvenir n/3 », counting the saved slots plus this run's finds.
- Story timers freeze during pause.
- Priority follows presentation.md: while a card is shown, combo, notice and route are hidden and zone A is dimmed. A caption hides the route hint, and on compact/portrait layouts it also hides the notice.
- **Voyage HUD**: zone A shows the chapter label, the destination thread (sequence segment progress, with a fallback), the éclats count and 3 memory diamonds. Metres, score, speed and challenges are hidden, and the route hints use the Zen wording.
- In Voyage, the bridge notices `SOUVENIR RETROUVÉ` and `CHAPITRE ACCOMPLI` are filtered out, because the story layer already shows them.
- `pushSummary` adds `reason`, `chapterId` and `memoriesFound`.

**Other files**
- `Settings.js`: `RUN_MODES` now includes `'voyage'`; added `lastChapter` and `premiseSeen`.
- `Camera.js`: `premise` uses the title framing and `ending` uses the results framing.
- CSS: HUD story layer, Voyage HUD, chapter list, premise, ending, credits, and the reduced-motion lists. `Journey.css?v=25`.

**Orchestrator patch** (for GameDirector): `$TMPDIR/opencode/r2b-ui-orchestrator.patch` adds only the `markEpilogueSeen()` export, which wraps `bridge.markEpilogueSeen`. `patch -p1 --dry-run` from the repo root is clean. Run the versions tool after applying it. Without it, the UI still works: one console line when the ending closes with an epilogue.

### Files modified
- `Pages/Journey/Journey.razor`
- `wwwroot/Css/Journey.css`
- `runtime/{Hud,HudView,Camera,Settings}.js`
- `tests/journey-settings.test.mjs`
- this file

`?v=` hashes were rewritten by the versions tool.

### Tests (strict budget: no browser, screenshots or benchmarks)
- `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release`: succeeded, with no Journey warnings.
- `npm run test:journey`: 225/225.
- `node tools/journey-versions.mjs`: up to date.
- New tests in `journey-settings.test.mjs`:
  - settings: voyage, `lastChapter` and `premiseSeen` normalization and persistence;
  - camera: premise / ending framing;
  - story layer: a wordless beat queues nothing, a beat with text becomes a caption, an arrival line is followed by the next card, chapter V has no line;
  - memory count (saved plus run), pause freezing, unknown chapter.
- Not verified visually. Safe-zone fit of the card and caption at 390×844 and 844×390 is by construction only (zone B positions are unchanged).

### Dependencies
- GameDirector: `startVoyage` (until then the inline note shows); `endRun` on `state.voyageArrived`; apply the patch.
- GameplayAgent: beat payloads `{chapterId, beat, kind, text?}`.
- ProgressionAgent: the `SOUVENIR RETROUVÉ` / `CHAPITRE ACCOMPLI` prefixes are matched by text. If they change, the only effect is a duplicate notice.

### Potential regressions
- Players whose last mode was Voyage land on a Voyage title. If `startVoyage` is missing, they get the note and have to switch mode.
- The combo pill is hidden for 2.8 s during a chapter card.
- The desktop caption can make zone B 1 line taller.

### Remaining work
- Browser QA of the premise, card, caption and ending on phones.
- A B4 safe-zone run in Voyage (`.hz-card`, `.hz-caption` and `.hz-memory` are now in the `?debug` HUD diagnostics).
- « Nouveau voyage » and « Revoir l'intro » in Settings.
- Beat SFX/visual pairing with Audio/Env.

## H2-R2-UI — living title, mode select, missions / collection, staged results, Zen HUD (R2, 2026-09-25, UiAgent + CameraAgent hat)

Task: `research/presentation.md` P2 to P5 in Razor, CSS and my runtime modules. Scope:
- a living title over the 3D scene, with a 0.6 s « maintenir pour commencer » hold and a cinematic `title` camera;
- mode select: Voyage shown as « Bientôt », Libre with a biome select whose unlock state comes from the snapshot, and Zen;
- `setMode` called before `start`;
- missions with free swap, a level/XP bar, a collection grid and an achievements list;
- staged results that any input skips;
- a Zen HUD with no numbers;
- graceful handling of a missing or empty progression snapshot.

### Changes

**Screens (`Journey.razor`).**
- There is a `JourneyScreen` state machine: Title, Modes, Missions, Collection and Results. Loading, error and play are derived from the load/run state.
- Razor renders `data-screen`, `data-busy` and `data-motion` on `.journey`. This is a **DOM contract** read by Input.js (hold) and Camera.js (framing), so it needs no interop.
- All menus live in one `.journey-sheet`:
  - a left plate on desktop, `min(440px, 34vw)`;
  - a left rail on compact, `min(420px, 46vw)`;
  - a bottom sheet in portrait, capped at 62 % of the height.
  - A gradient scrim sits behind the sheet. There is no `backdrop-filter`.
- **Loading and error** use the same sheet:
  - loading: wordmark, horizon loading line, `role=status`;
  - error: `role=alert` + [Réessayer] (focused) + [Retour à l'accueil].
- **Title:**
  - display wordmark (`--hz-display`: 'Hz Display' → Fraunces → Georgia; no font file shipped yet);
  - horizon line whose sun dot drifts over a 16 s period;
  - a one-line lede and the current « mode · paysage »;
  - the level/XP strip, shown only if a snapshot exists;
  - buttons: [Partir →], [Choisir un mode], and [Missions] / [Collection] with done/total and « nouveau » badges;
  - the hold hint: « Maintenez Espace » on fine pointers, « Maintenez le paysage » on coarse ones.
  - Elements rise in with a 60 ms stagger.
  - Initial focus goes to the **heading** (tabindex −1), so Space starts the hold instead of activating a button.
- **Mode select:**
  - `role=radiogroup` with roving tabindex; the arrows alternate Libre/Zen.
  - Voyage is a dashed `aria-disabled` card with a lock icon and « Bientôt ».
  - The selected card gets the rising sun dot plus « Sélectionné ».
  - Zen shows a short rules note.
  - The biome buttons (`aria-pressed`) show:
    - lock icon + « Verrouillé · hint » (from `snapshot.biomes[].hint`);
    - the difficulty as dots plus « difficulté N sur 4 »;
    - the record in Libre.
  - Locked biomes are `aria-disabled` but stay focusable and cannot be selected.
  - [Partir en Libre/Zen →].
- **Missions:**
  - the profile (level, title, stars, XP bar with « into / needed XP »);
  - 3 cards with scope, biome, echo, text, progress bar (`scaleX`) plus « n / target » or « Réussie » with a ✓, +XP and reward name, and a hint after idle runs;
  - [Changer] calls `swapMission(id)`. It is disabled during `inRun` or while a command is in flight, and « gratuit, rien n'expire » is shown.
  - The per-run « Défis de course » are listed as information.
  - A [Succès n / total] button opens Collection › Succès.
- **Collection:**
  - `role=tablist` with arrows, Home and End: Objets / Succès.
  - Cosmetics are grouped by slot (Tenues, Planches, Écharpes, Traînées), each with an owned/total count.
  - Owned items are `aria-pressed` buttons (Équiper / ✓ Équipé) that call `equipCosmetic(slot, id)`.
  - Locked items are a dashed tile with a lock and the French how-to-unlock line.
  - Achievements: ✓ / lock, name, text, « obtenu / à obtenir · N XP ». Hidden ones stay masked (Progression masks them).
- **Results**, staged by CSS only (`--stage` × 0.6 s):
  1. distance, with a horizon line that draws, plus « Nouveau record » or the record;
  2. points, best combo and shards, plus the final bank;
  3. run challenges ✓ / ○;
  4. XP rows (only the non-zero ones), total, level bar and « Nouveau · Niveau N atteint »;
  5. missions completed, achievements, « Nouveau · Débloqué » cosmetics and opened biomes;
  6. actions [Repartir →] [Changer de mode] [Menu].
  - The keyframes include `visibility`, so a stage that has not appeared yet can be neither clicked nor focused.
  - Any pointer on the screen, or any key on the focused region, adds `.is-skipped`, which shows everything at once. Focus moves to [Repartir] on key**up**, because Space activates buttons on keyup and moving on keydown would restart the run.
  - One hidden `role=status` sentence gives the summary.
  - Zen shows « Le vent vous a porté N m. » plus rewards and actions, with no numbers table.
- **Pause** in Zen: « Le vent attend. » with no numbers.
- **Settings popover** additions:
  - ANIMATIONS (Système / Réduites / Complètes);
  - the name field moved here from the old start card;
  - the panel scrolls inside itself.
- **Escape** closes settings first, then goes back to the title. The key is handled on the menu and settings elements only, so the page root sends **no circuit traffic per key during play**.
- **Graceful meta.** Every progression call goes through `TryCall` / `TryCallVoid`, which tolerate a missing export (`JSException`) and bad JSON. Snapshot, report and collection are parsed from `JsonElement` by tolerant readers (records `MetaView`, `RunReport`, `CollectionData`).
  - With no snapshot: every biome is open (legacy behaviour), the profile strip is hidden, Missions shows a short note, and Collection says « pas encore disponible ».
  - Callbacks: `[JSInvokable] OnMeta(JsonElement)` (renders only outside runs), `OnTitleHold()`, and `OnRunSummary` (+ `mode`, `bestComboMultiplier`, `meta`).
  - The last mode and level are persisted (`lastMode`, `lastLevel` in settings). A locked `lastLevel` falls back to the first unlocked level.

**Camera (`Camera.js`, CameraAgent hat).**
- `cameraMode(state)` is derived every frame, allocation-free:
  - `follow` whenever `state.playing`;
  - otherwise `results` when `data-screen=results`;
  - `title` for title, modes, missions and collection (and for loading/error).
- `MENU_PROFILES` per layout gives `{x, y, lift, cover}`:

  | Layout | x | y | lift (u) | cover |
  | --- | --- | --- | --- | --- |
  | Desktop | .64 | .60 | .5 | .40 |
  | Compact | .70 | .58 | .4 | .50 |
  | Portrait | .50 | .34 | .3 | 0 |

  In portrait the rider sits above the bottom sheet.
- `titleDrift(t)`: two incommensurate sines, ±0.85 u over 29 s and ±0.16 u over 13 s, both periods ≥ 10 s.
- The blend rate is 1.4/s. The camera eases from the preview pose into the title pose in about 1.6 s.
- `results` = the same composition with a +1.4 u lift toward the sky and no drift.
- **Spawn clamp.** World chunks start at x = 0, and `updateChunks` never builds negative indices. The camera therefore never shows x < 0 in the area the sheet leaves free: at spawn the desktop rider sits at about 48 %, just clear of the sheet. The drift is added after the clamp, which reserves its amplitude.
- The rider is idle: the simulation does not step while not playing, so nothing scores. There is no attract ride yet (GameplayAgent flag, P3).
- Reduced motion (setting or OS): no drift and cuts instead of blends.
- Zoom is 1 in menus, so in portrait the play zoom (17.25 u) cuts back at run end. View height never changes, so streamed chunks and draw calls are unaffected.

**Title hold (`Input.js`).**
- `beginTitleHold`, `cancelTitleHold`, `titleHoldAvailable`, `TITLE_HOLD_MS = 600`, `TITLE_HOLD_SLOP = 12` px.
- The hold is available only when:
  - `data-screen=title` and `data-busy≠true` (settings closed, level ready, not starting);
  - not playing, `levelReady`, and a dotnet reference exists.
- Inputs:
  - jump keys, when focus is not on a control (same `isTyping` rule);
  - a primary pointer on the **stage**. The sheet swallows its own pointers (R8). The pointer is captured, and moving more than 12 px cancels.
- Release before 0.6 s, blur, Escape or detach also cancel.
- JS sets `data-hold=on|done` on `.journey`, and the CSS fills the hold line in 0.6 s linear. The fill is functional feedback, so it is kept under reduced motion.
- Completion invokes `OnTitleHold` **once**. Razor then calls `Start()`.
- Nothing can jump: `press` refuses while not playing, and the held key or pointer never becomes the jump owner. Escape while not playing is left to Razor; pause and resume during runs are unchanged.

**HUD (`Hud.js`, `HudView.js`).**
- `runMode(state)` reads `state.mode`. `setMode(hud, mode)` writes `data-mode` on the HUD root.
- Zen CSS hides distance, shards, score, speed, combo and challenges. It keeps the biome name and the horizon progress line.
- In Zen, route hints drop the challenge and speed wording (« Passage haut / bas »), and the combo live announcement is suppressed.
- The per-run best combo is sampled at the HUD cadence (reset on idle/finished → playing).
- `OnRunSummary` gains `mode`, `bestComboMultiplier` and `meta: state.metaReport`.
  - If the report lands after the first « finished » summary, the summary is re-sent once with it.
  - This **supersedes** ProgressionAgent's `r2-meta-hud.patch`: do not apply that patch.

**Settings (`Settings.js`).**
- `reducedMotion: 'system'|'on'|'off'`, `lastMode: 'libre'|'zen'` and `lastLevel` (a `[\w-]{1,64}` id or null), all normalized.
- `prefersReducedMotion(settings, query?)` caches its MediaQueryList, because Camera calls it every frame.

**New module `runtime/MetaView.js`.**
- `collectionView(bridge)` returns `{source, cosmetics[{id, slot, slotLabel, name, color, owned, equipped, unseen, hint}], achievements[{id, name, text, xp, hidden, unlocked}]}`.
- Its sources, in order:
  1. `bridge.collection()`, if a bridge ever exposes one;
  2. the live `bridge.model` (`cosmeticList` / `achievementList`);
  3. a **read-only** view of `horizons-save`, through a storage wrapper that never writes, so there is no double backup and no race with the bridge's throttled writes.
- `unlockHint(source)` gives the French text: level, mission « … », chapter, ending, memories, or achievement (masked while hidden).

**CSS (`Journey.css?v=23` → `24`).**
- New tokens: `--hz-new`, `--hz-locked`, `--hz-display`, `--hz-d3`.
- The old start-card, level-grid and Archivo rules are replaced by the sheet system and the screens above. The header wordmark is gone; the title screen owns it.
- Every target is ≥ 44 px.
- Reduced motion: `@media (prefers-reduced-motion)` applies unless `data-motion=off`, and `data-motion=on` forces it. It removes rises, the stagger, the sun drift, the result staging, HUD pulses and hover lifts.

### Files modified or created

All paths are under the Client project.
- Modified:
  - `Pages/Journey/Journey.razor`
  - `wwwroot/Css/Journey.css`
  - `wwwroot/js/journey/runtime/{Camera,Input,Hud,HudView,Settings}.js`
  - `tests/journey-settings.test.mjs` (+4 tests)
- New: `wwwroot/js/journey/runtime/MetaView.js`
- `node tools/journey-versions.mjs` rewrote the version queries, including the orchestrator's and Razor's (tool-owned).
- Not edited: `Journey.razor.js`, `State.js`, `package.json`, meta/*, MetaBridge, Simulation, World, Render.

### Dependencies (GameDirector)

1. Apply `$TMPDIR/opencode/r2-ui-orchestrator.patch` to `Journey.razor.js`. The dry run passes from the repo root on the current file, and after ProgressionAgent's orchestrator patch. It adds:
   - `import { collectionView } from '…/runtime/MetaView.js'`;
   - `export function getCollection() { return collectionView(state.metaBridge); }`.
   Then re-run `node tools/journey-versions.mjs`.
2. Apply ProgressionAgent's `r2-meta-orchestrator.patch`, which provides `setMode`, `getMeta`, `swapMission`, `equipCosmetic`, `state.metaBridge` and `state.metaReport`. My Razor and Hud already consume them. **Skip `r2-meta-hud.patch`**: my `Hud.js` already sends `meta`.
3. `State.js`, optional, for shape stability: `mode: 'libre', metaReport: null, titleHold: null, pointerMove: null`.
4. Interop summary:
   - .NET callbacks: `OnTitleHold()`, `OnMeta(snapshot)` and `OnRunSummary`, which gains `mode`, `bestComboMultiplier` and `meta`.
   - Razor calls `setMode`, `getMeta`, `swapMission(id)`, `equipCosmetic(slot, id)` and `getCollection()`. All are optional at runtime.

### Tests performed

- `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release`: 0 warnings, 0 errors. The DLL was checked to contain the new strings.
- `npm run test:journey`: 195/195.
- `node tools/journey-versions.mjs`: up to date after the rewrite.
- New focused tests in `journey-settings.test.mjs`:
  - settings normalization and `prefersReducedMotion`;
  - title hold with mock timers: fires once at 600 ms; an early release, another pointer, another screen, busy, playing or level not ready never fire;
  - the `collectionView` fallback performs 0 storage writes, the defaults are owned with no hint, every locked item has a hint, and a throwing bridge gives `source: 'none'`;
  - the camera mode derivation, the drift bounds and periods, and `cover < x`.
- `node --check` on every edited JS file and on the patched orchestrator.
- **No browser session, screenshot, publish or benchmark**, per the user's testing rule. The UX changes are therefore **not yet benchmarked**. Still to measure:
  - B3: title vs gameplay frame time;
  - B4: overlaps at the 5 viewports, now including menu sheet vs `MENU_PROFILES`;
  - B6: keyboard and screen-reader walkthrough, title → modes → biome → play → pause → results → collection.

### Potential regressions

- QA scripts must now reach the level buttons and [Partir] through the title → [Choisir un mode] screen. The old start card, `.journey-levels` and `.journey-name` are gone, and the name field is in Settings.
- Unverified visuals:
  - the portrait title framing (rider y .34 above the sheet);
  - the spawn clamp placing the desktop rider at about 48 %;
  - whether `Georgia` as the display fallback reads well.
  These need a screenshot pass.
- The portrait zoom cuts from 17.25 u to 15 u at run end (results use zoom 1).
- Before ProgressionAgent's patch lands, selecting Zen changes only the UI: the HUD reads `state.mode`, which stays unset, so numbers still show.
- The title hold relies on `.journey` being the stage's parent (`stage.parentElement`).

### Remaining work

- Attract ride on the title (GameplayAgent flag), camera blends into follow at start (the camera currently snaps at `snapCameraToSpawn`), a menu audio mix and a 30 fps menu cap (P3).
- Voyage chapter select, photo mode, credits.
- Self-hosted Fraunces / Atkinson with OFL.
- Count-ups in results.
- Rider cosmetics preview (showcase camera) once AssetAgent adds `setCosmetic`.
- Benchmarks B3, B4 and B6, run in a browser pass that the user approves.

---

## H2-007 — Phase 1 presentation: JS DOM HUD, play-frame safe zones, JS touch button, settings store, a11y quick wins (R1, 2026-09-25)

Task: `research/presentation.md` P1 only, no title screen or menus. This covers:
- a JS-driven DOM HUD with no Blazor round trips during play;
- camera/HUD safe zones for desktop, compact landscape and portrait (fixes ISS-023);
- the SAUTER button handled in JS;
- a `journey-settings-v1` store read by JS, with migration of the old keys;
- accessibility quick wins.

### Changes

**Interop contract (my decision).**
- `Update(...)`, the 16 positional values sent every ≥210 ms, is **retired**. `runtime/Hud.js` now writes the in-run readout directly into a JS-owned DOM (`runtime/HudView.js`).
- Blazor gets one low-frequency event, `OnRunSummary(summary)`. It is sent once per run-phase change to `paused` or `finished`, never during play. The summary is an object: `{phase, distance, score, coins, best, online, mastery, highPickups, comboMultiplier, comboPoints, finalComboMultiplier, finalComboPoints}`.
- `SetPaused(bool)` is unchanged.
- Razor keeps the start/results card, the pause dialog and the settings panel.
- `Journey.razor` renders an empty, unconditional `<div class="journey-hud-root" @ref>`. Blazor never diffs its children. It is passed as the 3rd `initialize` argument.

**HUD (`HudView.js`, leaf module).**
- Built once from a static template with inline SVG `<use>` icons.
- Updated by `updateHud` at the existing Render cadence (~210 ms, plus immediate refresh on combo and wipeout changes).
- Text, class and attribute writes happen only when a value changes. Progress and grace bars use `transform: scaleX`. Drains glide over 220 ms linear; refills snap.
- Zone A (status):
  - distance, shards and score;
  - milestone line;
  - mastery as 3 discs: filled = done, ring = to do, plus text on desktop;
  - speed and online count on desktop only.
- Zone B (events):
  - combo pill: multiplier, points "en jeu" and the grace line. When about to bank, the line becomes thinner and dashed in the risk colour, so the state is not shown by colour alone.
  - reward notice, with the entry animation restarted by alternating classes, so no forced reflow.
  - route hint, with a fork icon.
- Zone C: the jump button, plus a controls hint shown for the first 200 m.
- Compact layout has one event slot, set through `data-slot`. The route hint (a decision) beats pickup notices (priority 0). Landing results and milestones beat the hint. Portrait and desktop stack both.
- Numeric readouts are `aria-hidden`. A **persistent** polite live region (`role=status`) announces at most once per 1.5 s, with priorities: pickups 0, route/combo-open 1, results 2. The combo is announced on open; banks arrive as notices.

**Safe zones (`Camera.js`).**
- `layoutClass(w, h)` defines desktop (≥1024×600), portrait (<700 wide and aspect <0.85) and compact (everything else). `Journey.css` uses the same media queries.
- Per-layout profiles set a rider target and a band `[xMin, xMax, yMin, yMax]`:

  | Layout | Target (x, y) | Band x | Band y |
  | --- | --- | --- | --- |
  | Desktop | .34, .64 | .25–.45 | .55–.75 |
  | Compact | .36, .66 | .30–.45 | .58–.78 |
  | Portrait | .27, .64 | .20–.45 | .55–.78 |

- Follow lag (speed/3.2) is compensated on every layout. Previously the rider drifted right with speed, to 58 % at 28 m/s on desktop. It now eases 4 % back at speed, for more route ahead.
- After the damped lerp, the camera position is hard-clamped so the rider stays in the band. Jump apexes may reach yMin − 0.08. The old [1, 14] camera-y clamp is relaxed only as far as the band needs.
- Portrait shows 17.25 u of height instead of Render.js's 15 u, via orthographic `zoom = min(1, base/17.25)`. This is exactly the sky extent `Environment.resize` already sizes for portrait. A first try at zoom 0.74 exposed black bands beyond the sky plane.
- Near each fork (local 26–80), the portrait rider eases to x 20 %: lead 1.7 → 2.4 u, look-ahead 5.2 → 6.4 u.
- `state.cameraFrame.riderScreen` (px) feeds a debug hook, `__JOURNEY_DIAGNOSTICS__.hud()`. It returns the rider box (±1.5 u, 2.5 u above, 1 u below), a stricter look-ahead box (the next 1.5–7 u of route, from 1 u below to 4 u above), every visible HUD rect, and their overlaps. The key is additive and does not touch Diagnostics.js.

**Touch button (`Input.js`).**
- The button is created by HudView. `attachInput` binds `pointerdown/up/cancel/lostpointercapture/contextmenu` with `setPointerCapture`.
- No `pointerleave` cancel: a finger drifting off keeps charging. Only cancel or lost capture drops the charge, and neither ever launches.
- Owner = pointer id, so the orchestrator's `release` guard still applies. `resetInput` also releases the button capture and the pressed state.
- The button has `tabindex=-1`, so Space still works anywhere.
- Sizes: 88 px desktop, 84 px portrait, 76 px compact, 68 px when height ≤450 px (so it stays below the route corridor).
- Side options: right, left or hidden, from settings (`data-touch`).

**Settings (`Settings.js`, new).**
- One JSON key, `journey-settings-v1`: `{version, sound, volumes{master, music, sfx, ambient: 0..100}, touchButton}`.
- It is normalized, merged and persisted in JS, and never throws.
- The legacy `journey-volume-*` keys migrate once and are left read-only.
- The orchestrator applies the settings at `initialize` (audio gains work before the AudioContext exists). Razor makes **1** `getSettings` call, replacing up to 8 round trips, and 1 `applySettings(partial)` call per control change.
- The settings panel (MIXAGE + BOUTON SAUTER) opens from the header on the start and result cards, and inline inside the pause dialog.

**Razor (`Journey.razor`).**
- Loading state: a horizon-line indeterminate bar, `role=status`, `aria-busy`, "Préparation du paysage…". It replaces the empty level grid.
- Error state: `role=alert`, and focus moves to [Réessayer].
- Pause dialog:
  - focus moves to [Reprendre] and Tab is trapped (HudView keydown on `.journey`);
  - Escape resumes;
  - on close, focus returns to the **scene** (`.journey-stage`, tabindex −1), not the pause button, because a focused button swallows Space (ISS-010) and Space would re-pause.
- **TERMINER and the home link moved into the pause dialog (A12)**, as [Terminer la course] and [Retour à l'accueil]. During a run, the header shows only Son and Pause icon buttons (44 px; icon-only on compact/portrait).
- After Start, focus goes to the scene. On results, focus goes to [Repartir].
- Wordmark: "Horizons" with CSS letter-spacing (A10).
- SVG icon sprite (14 original line icons) replaces the glyphs `✦ ↗ ● ♫ ♪ ⚙ ↑ ←` (A9).
- Level buttons: `aria-pressed` and a "Sélectionné" badge. Mastery on results uses ✓/○ icons plus "réussi / à faire".
- Sound button: `aria-pressed` plus visible text, and a dashed border when muted.
- Four levels fit in one row. The results headline is sized to fit 1280×720 without scrolling. French number grouping.

**CSS (`Journey.css`).**
- Tokens (`--hz-*`). Text over the scene sits on solid panel plates.
- **No `backdrop-filter` over the canvas** (A13), removed from the touch button, level cards, sound button and pause scrim.
- Minimum 12 px text in the HUD (header/title minimum 10 px). ≥44 px targets. A focus ring visible on any sky (white plus ink).
- Reduced motion disables the HUD animations and transitions.

### Files modified or created

All paths are under the Client project.
- Modified:
  - `Pages/Journey/Journey.razor`
  - `wwwroot/Css/Journey.css` (`?v=22` → `23`, in my Razor)
  - `wwwroot/js/journey/runtime/Hud.js`
  - `wwwroot/js/journey/runtime/Input.js`
  - `wwwroot/js/journey/runtime/Camera.js`
- New:
  - `wwwroot/js/journey/runtime/HudView.js`
  - `wwwroot/js/journey/runtime/Settings.js`
  - `tests/journey-settings.test.mjs` (6 tests)
- `.opencode/notes/agents/ui.md`
- Not edited: `Journey.razor.js`, Render.js, Simulation.js, State.js, package.json, and every other owner's file.

### Dependencies (GameDirector)

1. **Apply** `$TMPDIR/opencode/h2-007-orchestrator.patch` to `Pages/Journey/Journey.razor.js`. `patch --dry-run` passes on the current file. It does the following:
   - imports Input/Camera/Hud `?v=2` and Settings `?v=1`;
   - `initialize(stage, dotnet, hudRoot = null)` → `applySettings(state, loadSettings())`, then `mountHud` before `attachInput`;
   - `togglePause` → `updateHud(state)`, so the pause summary is immediate;
   - new exports `getSettings()` and `applySettings(partial)`;
   - `dispose` → `unmountHud`.
2. **Version bumps (files I don't own):**
   - `Journey.razor` → `Journey.razor.js?v=76`. The import line is in my file, but the version is yours.
   - `Render.js`: `Camera.js?v=2`, `Hud.js?v=2`.
   - `Simulation.js`: `Input.js?v=2`, `Hud.js?v=2`.
   - `Journey.razor.js`: via the patch.
   - The new modules start at `HudView.js?v=1` (imported by Hud.js) and `Settings.js?v=1`.
   - All importers of a module must use the same query.
3. `package.json`: add `tests/journey-settings.test.mjs` to `test:journey`.
4. `State.js` (optional, for object shape stability): add `hud: null, cameraFrame: null, settings: null, touchInput: null`. The code creates them lazily today.
5. Coordination constant: the portrait 17.25 u is duplicated from `Environment.resize`. If EnvironmentAgent or PerformanceAgent change the portrait sky or Render.js's view height, `FRAME_PROFILES.portrait.viewHeight` must follow. If Render.js adopts 17.25 itself, my zoom becomes 1 automatically.
6. The Diagnostics key `riderMargin` ignores `camera.zoom`, so it is ≈15 % off in portrait. Use `__JOURNEY_DIAGNOSTICS__.hud().rider` instead, or have Diagnostics divide by the zoom.

### Tests performed

- `node --check` on all 5 JS files and on the patched orchestrator.
- `npm run test:journey`: 108/108. `node --test tests/journey-settings.test.mjs`: 6/6.
- `dotnet build … -c Release --no-incremental`: 0 warnings, 0 errors. Publish: 0 warnings.

**Browser setup.**
- Release publish to `$TMPDIR/opencode/r1-ui`, served on :5263 (my PID only, stopped afterwards).
- Patch and bumps applied **only in the publish copy**.
- Late runs were built from the R1-start snapshot plus my files only, because another agent's in-progress Render/World edits made the live tree inconsistent (`createPipelineKeepers` export missing).
- playwright-cli headless Chromium, WebGPU, DPR 1. An in-page bot does a 380 ms charge plus one held-air turn per jump.
- Circuit traffic is counted by wrapping `WebSocket` on `_blazor` and decoding blazorpack method names.
- Baseline = the same publish pipeline on the pre-change tree.

**B1 — circuit traffic during play, desktop, 60 s:**

| Metric | Before | After |
| --- | --- | --- |
| `Update` invokes | **5.16/s** | **0/s** |
| Frames sent/received | 10.3/10.2 per s | 0.07/0.07 per s (the 15 s SignalR keep-alive only) |
| Bytes | ≈3.9 KB/s | 0 |

Portrait and landscape also measured 0/s. A pause costs `SetPaused` plus one `OnRunSummary`.

**B2 — touch latency, Pixel 7 emulation, CDP touch, localhost:**

| Metric | Before (Razor button) | After |
| --- | --- | --- |
| `pointerdown` → `state.pressed` | **≈100.6 ms** (3/3) | **0–0.1 ms**, synchronous (3/3) |
| Charge after a 150 ms hold | 0.09 | 0.27 |

- After: drifting 150 px off the button kept charging (0.72), and the release launched (vy 13.0–13.6), 3/3.
- In the baseline, touch drift did not trigger `pointerleave`, because touch has implicit capture. The mismatch concerned mouse and pen; the new code handles all pointer types.

**B4 — overlap, `hud()` sampled at 10 Hz during bot play:**

| Viewport | Samples | Rider-box intersections | Rider fx | Rider fy |
| --- | --- | --- | --- | --- |
| 1280×720 dunes | 584 | **0** | .29–.33 | .48–.75 |
| 390×844 dunes / arches | 437–438 | **0** | .20–.25 | .47–.78 |
| 844×390 dunes / arches | 434–438 | **0** | .31–.35 | .50–.78 |

- A first run showed fy .92 on desktop (vertical lag on fast falls). The hard band clamp fixed it.
- The stricter look-ahead box was touched by the route hint in 0–2 portrait samples out of ~437, only at jump apex, with combo, notice and hint all stacked. Desktop went from 14 to 0 after right-aligning zone B.

**Screenshots** (`$TMPDIR/opencode/r1-ui-shots/`):
- `base-*` versus `new-*-combo-notice` at 1280×720, 844×390 and 390×844, during play with the combo pill and a notice. The rider is never covered.
- Baseline landscape: notice over the combo pill, next to the rider. Baseline portrait: notice at y≈660–700, beside the rider.
- Portrait arches:
  - `new-portrait-arches-fork57`: notice and route hint stacked at the top, ramp edge visible on the right;
  - `under-aqueduct`: lower route, fy .71, notice at the top;
  - `deck`.
- Also `new-desktop-pause`, `-result`, `-settings`, `-loading`, `-error`, and `new-portrait-start`.

**Functional checks:**
- Legacy keys (music 25, ambient 10) migrated into v1, and the slider showed 25.
- Music 40, touch left and mute persisted across a reload, both in storage and in the UI.
- Real Escape paused. Focus landed on [Reprendre], and 7 Tabs plus Shift+Tab stayed inside the dialog.
- The summary distance equalled the snapshot distance (15 = 15).
- A second Escape resumed with focus on `.journey-stage`, and a real Space jumped right after (vy 11.2).
- Header Pause → [Terminer la course] → results showed banked values and mastery with "à faire", with focus on [Repartir]. Replay reset the HUD.
- Loading state visible with slowed GLBs.
- Level HTTP 503 → alert, focus on [Réessayer], Enter retried successfully. After Start, focus was on the scene.
- Touch: pause and resume through header buttons worked.
- Console: 0 errors.

### Potential regressions

- QA scripts that click `.journey-end` / TERMINER during play must now go through pause → [Terminer la course].
- Scripts that read HUD text must use `.hz-*` selectors.
- The touch button stays visible on desktop, unchanged.
- Portrait shows more world (17.25 u instead of 15 u), so the rider is ≈13 % smaller. It gets a larger lead near forks.
- Every layout now compensates speed lag, so the desktop rider no longer drifts right at speed. This is a framing change; GameFeel/Camera review welcome.
- The hard band clamp makes the camera follow rigidly at band edges on very fast falls.
- The start card copy changed from "Trois mondes" to "Des mondes" (4 biomes).

### Remaining work (not done)

- Fork look-ahead in portrait is only a modest gain (6.4 u ahead). Seeing the ramp clearly from local 55 needs ≈10–15 u, which requires a wider portrait sky/view (Environment + Render owners), or a later camera mode.
- Not done:
  - B3 (title/menu frame time; no title yet);
  - B5 automated contrast sampling;
  - B6 VoiceOver/NVDA walkthrough (live-region behaviour is untested with a real screen reader);
  - B7 DOM HUD per-frame cost (by design: writes on change at ≤5 Hz, not profiled);
  - physical phones (only emulation);
  - 768×1024 and 1920×1080 screenshots;
  - 150 % text scale.
- Self-hosted fonts, tokens per biome from JS, reduced-motion and contrast settings, remapping, and the Blazor reconnect pill are later phases (P2+).

---

## Earlier task
Task: Prevent the PASSAGE HAUT notice from touching the route hint at 1280×720 and keep it clear in portrait.
Changes: Replaced full-width centered notice with a wrapping, contrast-backed pill in the desktop space to the right of the 360px HUD, with a 24px gap; on narrow screens, moved the pill below the HUD into a safe-area-aware lower strip above the jump button. Preserved the existing polite live region, pointer transparency and notice timing.
Files modified: Client `wwwroot/Css/Journey.css`; `.opencode/notes/agents/ui.md`. No Razor or JS changes; GameDirector owns the CSS cache bump.
Dependencies: GameDirector to bump the Journey.css cache version; no GameplayAgent runtime edits needed.
Tests performed: Inspected all three provided 1280×720 screenshots before editing. Static geometry benchmark: previous full-width centered notice began around x393 and touched the route hint ending near x411; new notice starts at x435 (24px clear of the computed HUD right edge x411). Checked desktop widths 701, 768, 1280 and 1920px for at least 24px separation and 250px available notice width; verified mobile safe-area CSS rule. `npm run test:journey`: 26/26 pass. No new browser screenshot taken.
Potential regressions: Very long localized notice text could extend vertically into the playfield; narrow landscape screens may have limited free HUD space.
Remaining work: GameDirector cache bump, visual browser check on actual portrait device and short landscape viewport; verify long notice strings after integration.
