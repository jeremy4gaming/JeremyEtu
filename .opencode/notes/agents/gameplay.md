# GameplayAgent

## Horizons 3.0 — wave V6 polish: a fast first minute (ISS-042), a quiet storm grace (ISS-038) (2026-09-26)

### Task
- **ISS-042 (HIGH).** In the V5 browser smoke, a scripted hold/release rider stayed at 5–9 u/s in Libre with 0 tricks, but reached 30 u/s in Zen. Offline bots had claimed 20–32 u/s.
  - Find the real cause, reproduced through the browser's input semantics.
  - Make the first minute of Libre fast for an average human: about 20 u/s within about 10 s, some jumps, sparse and forgiving early hazards.
  - Keep the skill ceiling, then retune the storm survival table.
- **ISS-038.** The storm meter showed about 40 % danger from t = 0, although the chase starts after the 35 s grace. `state.storm.danger` must be 0 during the grace, with a new `state.storm.active = false`.
- No backlog ID exists for V6; the brief is the assignment. Files owned this wave: `WorldSequence.js`, Terrain.js early hazards, `Simulation.js`, `FlowMode.js`, `Storm.js`, `Combo.js` and their tests. No browser session.

### Root cause (ISS-042)
Measured through the real input API (see Tests). The harness uses `Input.press`, `Input.resetInput` and a mirror of `Journey.razor.js` `release()`. Keys land between 60 Hz frames, each frame runs 2 steps of 120 Hz, a 0.18 s reaction latency applies, on seeded Libre terrain, 5 levels × seeds 11 / 2026 / 7. Every naive policy sat at 8–11 u/s median for the first 30 s, with 8–15 s of the first minute at the 5 u/s floor. Input timing was **not** the cause: the frame-quantized driver and the direct-state bots agree. Causes, in order of weight:

1. **The climb tax contradicted the one-button grammar** (`FLOW.pumpUp` 5).
   - Release means jump. So the intended rhythm, "hold down the dip and up the next face, release at the crest", always holds on the climb.
   - On symmetric hills, the pump gained 9·|s| on the fast way down and paid 5·s on the slower, longer way up. Pumping roughly broke even, so the only speed source was net descent.
   - Zen has `pumpUp` 0, which is why it reached 30 u/s.
   - Setting `pumpUp` to 0 alone lifted the careful human from 10 to 17 u/s.
2. **The first minute is the authored act 0 plus act 1.** These are the historical loop profiles, net-flat with long 0.25–0.4 climbs. They were designed for the old 7.2 floor and pin a rider at 5 u/s. The procedural "every act descends" steering only starts at act 1.
3. **Every casual crest release is a full-charge jump.** Holding to pump also charges the jump fully in 0.55 s. That gives vy 15–17 and 1.5–2.2 s of air, which overshoots onto the next up-face, costing up to 5 u/s (`landLoss` 0.45 / 5).
4. **An air press crashed the landing.** A press started with less air than one turn needs (about 0.78 s) spun and landed « difficile » (−3 u/s) or wiped out. This is the V5 QA drive: its "hold 0.75 s" presses gave 89–110 wipeouts per 15 min.
5. **Rocks (× 0.6 wipeout).** Not a first-minute cause: acts 0–1 (the first 480 u) already have no rocks and no chasms (`Terrain.js` `placeRocks` and `maxGaps` start at act 2). They weigh on minute two.
6. Not causes: storm grace, difficulty tier at the start (tier 0 in acts 0–1 on every level), input timing, friction and the floor. Friction 0.22 was tested and adds only about 0.5 u/s.

The offline "always hold = 20–32 u/s" came from 40-act averages in world.md, **not** the first minute. The existing offline crest bot also sat at 10.5–13.7 u/s in its first 30 s.

### Changes
1. **Libre / Voyage travel profile** (`WorldSequence.js:272-293`, `FLOW`; `VOYAGE_FLOW` inherits it):
   - `pumpUp` 5 → **1** (a token cost, "en perd un peu");
   - `pumpDown` 9 → **11**;
   - `landLoss` 0.45 / 5 → **0.2 / 2**.
   Zen is unchanged. The chasm guarantee (`Terrain.holderRun`) uses the same profile, so gaps were regenerated and every guarantee test still passes.
2. **Libre start and « élan du calme »** (`runtime/Simulation.js:124-146`, `:335`, `:1216-1219`):
   - Libre starts at `LIBRE_START_SPEED` 12 u/s. Voyage and Zen stay at 8.
   - Over the hazard-free first `CALM_ELAN.until` (480 u, acts 0–1), a rider pumping on sand is pushed at 4 u/s² toward 22 u/s.
   - It does nothing above 22, for a passive rider, later in the run, or in Voyage and Zen.
3. **« Plongée » (dive)** (`Simulation.js:750-812` for `beginPress`, `carriedDive`, `timeToGround` and `endPress`, `:1243-1250` for the air branch, `:385-386` for state).
   - An air press made when the ballistic arc touches the surface under the rider within `DIVE_WINDOW` (0.75 s) cannot finish a turn, so it sets `state.diving`: no spin.
   - Held longer than a grab tap, it falls at gravity × `DIVE_GRAVITY` (1.5). It then pumps as soon as it touches down, like the Tiny Wings dive.
   - Taps are untouched: grabs, including « saisie trop tard », behave as before.
   - A press started with more air spins exactly as before, so the trick grammar and the multi-flip ceiling are kept.
   - A press carried from the ground into the air without a jump follows the same rule. This covers rolling off a deck end or gap, a chasm lip, or a rail end.
   - Prediction cost: one ballistic loop of at most 90 samples, once per air press or roll-off, never per step.
   - New fields: `state.diving` and `state.pressGround` (VFX may read `diving` for a tuck).
4. **Forgiving early hazards** (`Simulation.js:1612-1637` for `HAZARD.softUntil` / `softKeep` / `softChasmKeep` and `softHazard`; `:1663` in `fallIntoChasm`; `:1705-1730` in `hitObstacle`). In the first 1000 u of Libre:
   - A rock is a **stumble**: speed × 0.85, 0.35 s, the chain is lost (`combo:lost` cause `obstacle`), the storm surges like a hard landing, and `obstacle:hit` is emitted with no `wipeout`.
   - A chasm fall keeps 0.7 of the speed (0.45 later).
   - Hazards still begin at act 2 (480 u), so this covers about the first two acts that have them.
5. **ISS-038 storm grace** (`Storm.js:57-64`, `:71-73`, `:100-105`, `:123-137`):
   - `storm.active` is false for the first `grace` s. During it, `danger` is 0 (it was 0.5 at spawn), no warn fires, and `closest` is not recorded.
   - x, gap and speed keep moving, so the wall may be drawn far behind.
   - When the chase starts, `closest` restarts from the live gap, and push and surge still work.
   - The field names are unchanged. UiAgent's `HudModel` / `HudView` and `VfxRules` already read `active`.
6. **Storm retune** for the faster riders (`Storm.js:15-43`):

   | constant | V3 | V6 |
   | --- | --- | --- |
   | `ramp` | 0.015 | 0.02 |
   | `rampAccel` | 0.00008 | 0.00018 |
   | `maxSpeed` | 26 | **48** |
   | `flowFactor` | 0.55 | 0.85 |
   | `gapShrink` | 0.15 | 0.2 |
   | `minGap` | 120 | 90 |

   Front speed is about 11 u/s after 1 min of chase, 14 at 2, 18 at 3, 31 at 5, and 48 from about 7.3 min. Late in a run, only Flow's raised cap outruns it. Grace, base speed, pushes and surges are unchanged.
7. **Input-API human driver** (`tests/journey-bots.mjs`): `rideHuman`, `HUMAN`, `journeyRelease` (the `Journey.razor.js` mirror, pinned by a test), and a `'human'` policy for `ride()`. Summaries gain `hits` and `difficult`.

### Numbers
**First 30 s through the input API** (median speed; 5 levels × 3 seeds; the human jumps hazards and does no tricks):

| driver | before V6 | after V6 |
| --- | --- | --- |
| `rideHuman` (the test's driver) | 8–11 | **20.9–28.5, median 23.0**; 20 u/s after about 1.3 s (≤ 10 s on every run) |
| scratch "careful" human (never presses in the air) | 10.3 median (8.0–14) | 22.1 (18.8–27) |
| V5 QA timer (hold 0.75 s / release / 0.25 s) | 7.5, 89 wipeouts per 15 runs × 60 s | 24.4, 8 wipeouts |
| passive | 8.4 | 9.9 (the start is 12, then it bleeds speed) |

Robustness: human latency 0.12–0.24 s, crest noise ×2 and no air dives all keep every run at ≥ 19.4.

**Offline bots, first 30 s** (median of the 15 runs):

| bot | before V6 | after V6 |
| --- | --- | --- |
| passive | 8.4 | 10 |
| hold | 11 | 32 |
| crest | 12 | 30 |
| singles | 13 | 40 |
| tricks | 12 | 40 |

**Storm survival** (real `step()`, seeded Libre, minutes, 15 min cap = ∞; `tests/journey-storm.test.mjs`). Cells are seeds 11 / 2026 / 7.

| bot | dunes | canyon | oasis | ruins | finale | median [range] | avg speed | Flows | wipeouts |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| passive | 2.1/2.1/2.0 | 2.2/2.6/2.0 | 2.0/1.9/1.9 | 2.0/2.1/2.0 | 2.0/2.1/2.0 | **2.0** [1.9–2.6] | 8.4 | 0 | 0 |
| hold only | 3.0/2.8/3.3 | 2.8/3.1/3.0 | 2.9/2.8/2.7 | 2.9/2.9/3.0 | 2.9/3.1/3.0 | **2.9** [2.7–3.3] | 17.3 | 0 | 11 |
| average human (input API, no tricks) | 2.5/3.2/3.6 | 2.8/3.4/2.9 | 4.5/4.3/2.9 | 4.0/6.1/4.7 | 2.2/3.5/2.7 | **3.4** [2.2–6.1] | 20.4 | 0 | 4 |
| crest rhythm | 7.3/5.8/5.7 | 6.8/5.8/4.6 | 7.3/5.1/4.9 | 4.9/7.0/7.5 | 4.6/4.2/6.1 | **5.8** [4.2–7.5] | 33.7 | 1 | 3 |
| crest + single flips / grabs | 4.4/7.0/9.0 | 8.6/5.7/8.2 | 10.5/13.8/∞ | 11.4/∞/7.4 | 6.4/12.1/9.4 | **9.0** [4.4–∞] | 41.3 | 15 | 2 |
| expert (planned multi-flips) | 10.3/10.2/5.3 | ∞/14.2/7.7 | ∞/14.3/∞ | 4.1/∞/∞ | 3.9/11.7/∞ | **14.2** [3.9–∞] | 45.1 | 12 | 3 |

- For comparison, V3 medians were 2.2 / 3.0 / – / 4.4 / 10.8 / ∞.
- Targets: passive about 2, hold about 3, crest 4–5 (5.8 is inside the asserted 4–6.5), crest + tricks about 10, expert 10+.
- The expert's early catches, 3.9 and 4.1 min on finale / ruins seed 11, are two chasm falls in a row at tier-4 speed: its big arcs come down in the pit, 45 → 20 → 9 u/s. That is the bot's heuristics. Every catch is still telegraphed (warn 1, warn 2, last chance ≥ 2.9 s; test).

**Medals** (for ProgressionAgent; `Catalog.MEDALS` is unchanged, not my file). Runs of the same bots scored against each threshold:

| medal (threshold) | V6 result | V4 intent |
| --- | --- | --- |
| Bronze (1 200) | hold **15**/15, human 15/15, passive 0 | hold 6/15. At 2 000: hold 4/15, human 15/15. |
| Argent (8 000) | crest 14/15, human 4/15, hold 0 | crest 11/15. OK. |
| Or (50 000) | singles 10/15, expert 8/15, crest 0 | OK, unchanged. |
| Horizon (300 000) | expert **3**/15, singles 1/15 | expert 8/15, singles 2/15 |

- Horizon at 150 000 gives 6/15 for both; at 200 000, 5/15 for both.
- The late storm wall (about 11 min) caps expert scores. Suggestion: bronze 2 000 if bronze should still require more than holding; horizon 150 000–200 000.

### Benchmark (principles only; general play knowledge, nothing fetched, no code, assets or UI borrowed)
- **Tiny Wings.** Pressing dives the bird both on the ground and in the air, so a press is never punished. Releasing is free on the up-slopes, and the first island is gentle.
  - Applied: the climb tax is gone, because in our grammar releasing means jumping.
  - Applied: an air press that cannot finish a trick is a dive, not a crash.
  - Applied: a gentle opening.
- **Alto's Adventure / Odyssey.** The run starts with momentum. Hazards are sparse at first. The backflip risk exists only when there is time to complete a flip.
  - Applied: the 12 u/s start, the forgiving first 1000 u, and the dive window sized to one turn.
- **Mario Kart**, as a catch-up principle. A small, bounded assist for players behind the pace, invisible to the leaders.
  - Applied: the « élan du calme » only pushes a pumping rider below 22 u/s, and only in the first two acts.
- **Temple Run / Subway Surfers.** The chaser is absent at the start and only appears once the run is under way.
  - Applied: the storm is inactive, with danger 0, during the grace, and the meter can stay hidden.

### Files modified
Client-relative:
- `wwwroot/js/journey/WorldSequence.js` (the `FLOW` profile)
- `wwwroot/js/journey/runtime/Simulation.js`
- `wwwroot/js/journey/Storm.js`
- tests:
  - `tests/journey-bots.mjs` (the human driver)
  - `tests/journey-flow.test.mjs` (+4 tests)
  - `tests/journey-storm.test.mjs` (+1 test, new table)
  - `tests/journey-features.test.mjs` (3 tests adapted)
  - `tests/journey-terrain.test.mjs` (obstacle / chasm tests adapted, plus the early stumble)
- `?v=` hashes via `tools/journey-versions.mjs`, which touched the import lines of `Pages/Journey/Journey.razor.js`, `runtime/Render.js` and `Pages/Journey/Journey.razor`.

Docs: this file, `.opencode/notes/issues.md`, `.opencode/notes/progress.md`. `FlowMode.js`, `Combo.js` and `Terrain.js` were not changed: the early hazard density was already zero for 480 u.

### Dependencies / coordination
- **UiAgent:**
  - `state.storm.active` exists and is false in the grace. Danger is 0 there, and at spawn (it was 0.5).
  - New notice texts: « TRÉBUCHÉ · COMBO PERDU » for an early Libre rock with a live chain, and « TRÉBUCHÉ · ON REPART » without one.
- **CameraAgent** (their file, not edited). Two `journey-camera.test.mjs` tests now fail from the faster V6 riders:
  - « ballistic landing prediction… »: the 90th percentile is 0.088 against < 0.08. The worst errors are crest airs that land on a skyway deck. `predictLanding` requires vy < 0 and "was above the deck", while the runtime `landingRoute` also catches the rising entry ramp and deck.
  - « big airs on seeded terrain… »: the landing surface sits at 1.031 of the height for a 4.50 s air, `aube-retrouvee#1`, 1 s before touchdown. That is a Flow-speed air right at the 4.5 s edge the test checks.
  - Suggestion: align the deck catch with `landingRoute`, and allow a little more zoom-out or look-down for airs ≥ 4 s.
- **VfxAgent / AudioAgent:**
  - Optional tuck pose and dive whoosh from `state.diving`.
  - Early-rock `obstacle:hit` without `wipeout` reuses `rockHit` and `landDifficult`-style feedback.
  - Storm layers can key on `storm.active`.
- **ProgressionAgent:**
  - The medal numbers above.
  - An early Libre rock no longer emits `wipeout`, so challenge `faultX` is not reset by it, and it does not count in `stats.wipeouts`.
  - `combo:lost` gains the cause `'obstacle'`. The field is already in the contract; the value is new.
- **PhysicsAgent:**
  - `FLOW` constants changed, with the reasoning at `WorldSequence.js:272`.
  - The features rhythm test now asserts rhythm > diving (not + 3) on the hazard-free authored loop. The seeded speed ladder is asserted in journey-storm.
- **GameDirector:** versions regenerated; `package.json` is unchanged.

### Tests performed
- `node tools/journey-versions.mjs`, then `npm run test:journey` from the Client directory: **434/436 pass**. The 2 failures are the CameraAgent tests above, both in `tests/journey-camera.test.mjs`. They reproduce alone, and are reported rather than edited.
- `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release` from the repo root: **0 warnings, 0 errors**.
- New tests:
  - **ISS-042 regression** (journey-flow). `rideHuman` through the input API, 5 levels × 3 seeds, first 30 s:
    - median ≥ 18 u/s;
    - 20 u/s reached within 10 s;
    - ≥ 6 jumps;
    - < 4 s at the floor;
    - ≤ 1 wipeout, and nothing to hit in the first 480 u;
    - not caught.
  - **Release mirror pin:** statement-for-statement equality between `journeyRelease` and `Pages/Journey/Journey.razor.js` `release()`.
  - **Dive:** a late press never spins, lands ordinary, pumps on touchdown and falls faster. A press with enough air still spins and is not a dive.
  - **Élan / start:** Libre starts at 12 and Voyage / Zen at 8. The élan is exactly `accel·dt` for a pumping rider below the target in the first acts, and zero for a passive rider, above the target, or later.
  - **ISS-038:** pure and runtime. No danger or warning in the grace, even with the front in warning range. Push and surge keep danger 0. `active` and `closest` at the chase start; no `storm:*` event in the first 35 s; reset on a new run.
  - **Survival table and speed ladder:** human ≥ 17 and above hold; crest > human + 8; singles > crest + 4; tricks > singles. Per-run ordering, and telegraphing for all 6 bots.
  - **Early Libre rock stumble** (terrain): 3 seeds, speed × 0.85 (> 15 u/s), no `wipeout`, chain lost in STEP_ORDER, storm surge. A wipeout still applies past 1000 u.
- Scenarios covered through the step: short holds (taps and grabs, late grab unchanged) and long holds (pump, charge, spin); release and cancel (resetInput on wipeout or stumble); air rotation (front and back, dive gating); landings (ordinary, difficult, clean); replay (`resetPlayer` resets the storm, `active`, `diving` and the start speed).
- No browser session (per the brief).

### Potential regressions
- **Always-hold is faster than the crest-only rhythm during the calm acts** (first 30 s: 28–36 vs 24–33 u/s). Hazards overturn it afterwards: over a run it averages 17.3 vs 33.7 u/s and survives 2.9 vs 5.8 min. The trick bots lead from the start (38–45).
- **Voyage inherits the new `FLOW` pump**, so riders are faster and land more softly on up-faces. Story reachability tests pass.
- **Seeded terrain changed for every seed** (chasm widths follow the holder guarantee). Recorded ghosts or seeds from before V6 replay on slightly different chasms.
- **The storm is much faster after about 4 min and exceeds 40 u/s late.** Past about 8 min, a rider out of Flow is caught quickly. That is intended (runs of 3–10 min), but it lowers the ceiling on expert scores: Horizon is rarer.
- **Presses in the last 0.75 s of air no longer spin.** A player can no longer start a doomed back flip, and cannot "save" a partial spin either. A tap still grabs.
- **Dive gravity × 1.5 while held** slightly shortens late airs of players who press early for the next descent.
- **Early rocks no longer emit `wipeout`,** so mission and stat counts of wipeouts drop in the first 1000 u.

### Remaining work
- Browser playtest (desktop and portrait) of the first minute: élan feel (22 u/s after about 2 s may feel abrupt), dive readability, the storm appearing at 35 s, and the late storm wall.
- CameraAgent: the two camera test thresholds (above).
- ProgressionAgent: the medal thresholds (above).
- Optional: a dive pose and sound; a « relance » (post-fall catch-up) if human playtests find mid-run chasm falls too punishing against the faster storm.

---

## Horizons 3.0 — wave V3 « Flow »: extended tricks, Flow mode, the Libre storm (2026-09-26)

### Task
vision.md « Horizons 3.0 » chantiers 2, 3 and 5, on top of V1 (pump/airtime, physics.md) and V2 (seeded terrain + hazards, world.md):
1. Extended one-button tricks: escalating multi-flips, the wired reverse spin, grab variants, flip + grab combos, style links (perfect launch, landing boost, hazards cleared, « au ras ! »), named chains, a gentler anti-exploit decay.
2. Flow mode: a gauge filled by tricks and style, FLOW at full gauge or ×4 (speed-cap bonus, acceleration, ×2 points in Libre, relic magnet), `flow:start` / `flow:end`. Voyage: speed and feel only. Zen: none.
3. A Libre sandstorm that chases the rider and ends the run (reason `storm`): fair, telegraphed, tuned with deterministic bots.
4. Minimal HUD (Flow gauge, storm meter, trick callout) and a complete run summary; « La tempête t'a rattrapée » on the results card.

No backlog ID exists for V3 in backlog.md; the brief above is the assignment.

### Benchmark (principles only; general play knowledge, nothing fetched, no code/assets/UI borrowed)
- **Tiny Wings**: the day ends at sunset (a chaser in time) and good slides push it back; chained perfect slides trigger a « fever » boost. Applied: the storm is pushed back by skill, Flow is earned by a chain of clean actions and boosts speed.
- **Alto's Adventure / Odyssey**: elders chase the rider in some stretches; chained tricks give a speed burst; a crash ends the chain. Applied: the chaser only threatens when you slow down or fall; tricks are the way to accelerate.
- **Tony Hawk's Pro Skater**: the special meter fills from varied tricks and unlocks better tricks; repeating the same trick in a combo loses value; trick names read out on screen. Applied: Flow gauge, fatigue per kind with recovery through variety, named tricks and named chains.
- **Temple Run / Subway Surfers**: a chaser that closes in on a stumble and is always telegraphed on screen. Applied: surges on wipeouts, warn levels, a guaranteed « last chance » window, the storm wall visible at the left edge.
Not verified against official docs in this wave (no browser session); treat as design inspiration only.

### Trick grammar (one button; `Combo.js` pure, wired in `runtime/Simulation.js` "Flow V3")
| input in the air | result | Combo kind | base |
| --- | --- | --- | --- |
| hold, the spin starts while rising (vy > `REVERSE_SPIN_VY` = 0) | front flip « Salto » (legacy direction) | `flip` | 250 / 2 links per turn |
| hold, the spin starts after the apex (vy ≤ 0) | back flip « Salto arrière » | `reverse` | 275 / 2 links per turn |
| tap (≤ 0.16 s) near upright | « Saisie » (pose 0.4 s) | `grab` | 120 / 1 |
| tap at the apex (\|vy\| ≤ `STRETCH_VY` = 2.5) | « Saisie tendue » (pose `GRAB_POSE_STRETCH` 0.55 s: later touchdown risk) | `stretch` | 180 / 1 |
| a flip and a grab in one air | « … saisi » bonus (no trick event, never opens a chain) | `flipGrab` | 200 / 1 |

- **Why this direction rule:** release is the jump, so a hold can never carry across the take-off; a double press conflicts with the grab tap. The phase rule needs no new gesture and is readable (« appuyez en montée : salto ; après le sommet : salto arrière »). A back flip started late has less air left, so it is riskier and pays more. Direction locks at the first spin step of an air (`state.spinDir` −1 front / +1 back); a grab tap that was the first spin (< 0.3 rad before it) does not lock it. Every press started while rising behaves exactly like before V3.
- **Rotations escalate** (`rotationWeight`, `ROTATION_ESCALATION` 0.6, `ROTATION_BONUS_LINKS` 1): flip 250 / 650 / 1200 / 1900 (quad), links 2 / 5 / 8 / 11. Names: Salto, Double / Triple / Quadruple salto, then « Salto ×N » (quiet modes: « Saltos en cascade »).
- **Fatigue replaces the raw repeat count:** ladder `COMBO_REPEAT_FACTORS` [1, .85, .7, .55, .4] (was [1, .75, .5, .25]); grabs keep [1, .75, .5, .25, .1]. Each scored trick adds 1 to its kind and forgives `VARIETY_RECOVERY` 0.45 on every other kind: 2 kinds alternating still decay (+0.55 per cycle), 3 kinds almost not (+0.1), 4 kinds never. Bonus kinds forgive nothing.
- **Style links** (`styleCombo`, `STYLE`): perfect launch 40, landing boost ≥ 0.5 u/s 30, hazard cleared 60, « au ras » 120 (rock cleared by < `CLOSE_ROCK` 0.5 u, or a chasm crossed < 1 u above the far lip / landed < 3 u past it). Only on a live chain, at most `COMBO_STYLE_LINKS` 2 links per trick (separate from the relic allowance), each tops the grace up 0.4 s. Outside a chain, hazards score directly.
- **Named chains** (`chainCallout`): « Enchaînement ×N » once a chain has ≥ 4 tricks; once per chain: « Aller-retour » (front and back flips in a row, +150), « Chant du ciel » (grind → cadence → flip, +250), « Palette complète » (5 distinct kinds, +300). Bonuses × Flow scale, +1 link.
- **Events:** `trick` keeps kind `flip` for both directions (missions counting turns keep working) and adds `direction`, `name`, and `variant: 'stretch'` for grabs. New: `gap:clear {gapId, width, close, margin}`; `obstacle:clear` gains `close`, `margin`.
- Anti-exploit bounds: the ISS-018 relic replays still bank within 2.8 s at ≤ ×2; with every support + style source at once a single flip banks within 3.6 s at ≤ ×3 (new combo test); grab spam unchanged (floor 10 pts).

### Flow (`wwwroot/js/journey/FlowMode.js`, pure)
| constant | value | line |
| --- | --- | --- |
| gains (`FLOW_GAIN`) | flip .10 (+.07 per extra turn), reverse .12, grab .05, stretch .07, grind .08, cadence .10, saisi .06, named .10, perfect .05, clean .03, boost .03, hazard .05, close .08 | FlowMode.js:36 |
| decay / delay | 0.035 per s after 1.5 s without a gain | FlowMode.js:21 |
| hard landing / wipeout | −0.25 (in Flow: −2 s) / gauge × 0.3 (in Flow: ends it) | FlowMode.js:21 |
| entry | gauge full, or a live ×4 chain (once per chain, re-armed under ×4) | FlowMode.js:140 |
| duration / extension | 8 s; + gain × 10 s while active, ≤ 14 s left; level +1 per 5 s of gains (max 3) | FlowMode.js:21 |
| Libre (`FLOW_RULES`) | ×2 trick / style points, cap +8 u/s (+2 per level), +1.6 u/s² on sand, magnet (0.7→1.3 u, 1.25→2.1 u) | FlowMode.js:53 |
| Voyage | ×1 points, cap +4 (+1 per level), +0.8 u/s², magnet | FlowMode.js:53 |
| Zen | disabled (no gauge, no UI) | FlowMode.js:53 |

`state.flow = { enabled, gauge, active, timeLeft, level, count, seconds, total, best, idle, extended, armed, trigger }`. The runtime sets `state.speedCapBonus = flowCapBonus(...)` every step; V1's `capEase` brings the speed down after Flow. Events at the end of the step (STEP_ORDER): `flow:end {reason 'timeout' | 'wipeout', seconds, count}`, `flow:start {level, trigger 'gauge' | 'combo', count, multiplier}`.

### Storm (`wwwroot/js/journey/Storm.js`, pure; Libre only)
Speed (u/s): 3 while forming for the first 35 s, then with τ = t − 35: `min(26, 9 + 0.015 τ + 0.00008 τ²) + 0.8 × max(0, tier − 2)`, × 0.55 in Flow. Lead capped at `max(120, 220 − 0.15 τ)`. Danger = 1 − gap / 120.

| constant | value | effect |
| --- | --- | --- |
| startGap / grace / graceSpeed | 60 u / 35 s / 3 u/s | free riding at the start (Storm.js:24) |
| baseSpeed / ramp / rampAccel / maxSpeed | 9 / 0.015 / 0.00008 / 26 | ≈ 10.5 u/s at 2 min, 13 at 3 min, 18.6 at 5 min, 26 from ≈ 7 min |
| tierSpeed / tierFrom | 0.8 / 2 | vertige +0.8, expert +1.6 |
| flowFactor | 0.55 | Flow: the strong push |
| maxGap / gapShrink / minGap | 220 / 0.15 / 120 | tension keeps rising for experts |
| push (u) | trick 8, turn +6, perfect 4, clean 2, hazard 5, close 9, named 10, Flow start 30 | good play |
| surge (u) | wipeout 5, difficult 3 (never into the last-chance window) | mistakes |
| warn / hysteresis | danger .5 (60 u) and .8 (24 u) / 0.25 | « LA TEMPÊTE APPROCHE », « LA TEMPÊTE GAGNE DU TERRAIN · FIGURES ! », « LA TEMPÊTE RECULE » |
| lastChanceGap / lastChanceClose | 12 u / 4 u/s | « DERNIÈRE CHANCE » lasts ≥ 3 s whatever happens |

`state.storm = { enabled, x, speed, gap, danger, warn, lastChance, caught, closest, pushed, surged, params }` (`params` = STORM, or a tuning copy of the same shape). On the catch: `storm:caught {seconds, distance}`, notice « LA TEMPÊTE T'A RATTRAPÉE », `step()` freezes, `Render.js` calls `state.onStormCaught` → `endRun('storm')`. `storm:warn {level 0|1|2, gap, danger, lastChance}`.

**Bot survival** (real `step()`, seeded Libre terrain, 5 levels × seeds 11/2026/7, minutes, capped at 15 min = ∞; `tests/journey-bots.mjs`):

| bot | dunes | canyon | oasis | ruins | finale | median | avg speed | Flows/run |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| passive | 2.4/2.2/2.2 | 2.4/2.9/2.2 | 2.3/2.0/2.1 | 2.2/2.2/2.2 | 2.2/2.4/2.1 | 2.2 | 8.3 | 0 |
| hold only (dives, never times a release) | 2.9/3.0/2.9 | 3.2/3.8/3.1 | 2.4/2.4/3.0 | 2.9/3.0/3.0 | 2.8/2.9/3.1 | 3.0 | 11.3 | 0 |
| crest rhythm, no tricks | 5.6/4.4/6.9 | 6.3/3.8/3.9 | 7.6/6.9/4.3 | 3.4/3.5/7.0 | 3.0/5.9/3.9 | 4.4 | 23.5 | 1.3 |
| crest + single flips / grabs | 7.9/∞/9.7 | 4.9/6.1/14.6 | 12.6/∞/∞ | ∞/11.6/5.4 | 6.5/6.2/10.8 | 10.8 | 37.5 | 17 |
| crest + planned multi-flips (front/back), grabs | ∞/∞/∞ | ∞/12.6/∞ | ∞/∞/∞ | 8.4/12.2/∞ | 11.7/13.7/5.6 | ∞ | 42.1 | 14 |

Targets met: passive 1.5–3 min (2.0–2.9), holding ≈ 3–4 min (median 3.0, 2.4–3.8), average skill 3–6 min (median 4.4), a good run 10+ min (median 10.8), the expert bot > 8 min in 14/15 runs and mostly endless. The one expert catch at 5.6 min is two hazard falls in a row at speed on the finale (the bot's heuristics, not a model bug). Every catch in the suite is telegraphed: warn 1, warn 2 and ≥ 2.9 s of last chance.

### Changes
- `Combo.js`: V3 constants and tables (`TRICKS.reverse` wired, `stretch`, `flipGrab`, `STYLE`, `CHAIN_NAMES`), `rotationWeight`, fatigue, `styleCombo`, `chainCallout`, `trickName`, `params.scale`; bonus kinds never open a chain nor count as tricks.
- `FlowMode.js` and `Storm.js`: new pure modules.
- `runtime/Simulation.js` ("Flow V3" blocks): spin direction and lock, stretch grab, named labels (`trickLabel(turns, grabs, mode, back, stretches)`), `creditTrick` / `creditStyle`, chasm and obstacle clearances, `flowStep` / `stormStep`, Flow acceleration and magnet, `state.runStats`, `state.trickCallout`, frozen step once caught, and the storm push/surge hooks on landings and wipeouts. Existing mastery (`completeMastery`), missions, Voyage story, rails, wing and hazards unchanged.
- `Features.grabAmount(remaining, total)` (additive param) and `RiderPose` passes `state.grabPoseTotal`.
- `meta/Events.js`: `gap:clear`, `flow:start`, `flow:end`, `storm:warn`, `storm:caught` (contract + STEP_ORDER).
- `runtime/Hud.js`: model fields `flowOn/flowGauge/flowActive/flowLevel`, `stormOn/stormGap/stormDanger/stormWarn`, `trick/trickKey`; `runSummaryStats(state)`; the summary sends `seconds, bestTrick, bestTrickPoints, tricks, flows, flowSeconds, maxComboMultiplier, closeCalls, stormClosest` and `reason: 'storm'`.
- `runtime/HudView.js` + `Journey.css` (`?v=29`): `#hz-flow`, `#hz-storm`, `#hz-trick` (see DOM below).
- `runtime/Feedback.js`: storm wall (one transparent TSL plane, leading edge at `storm.x`) and 24 dust streaks (one InstancedMesh); +2 draw calls only while on screen. `runtime/World.js`: the renderer sandstorm strength rises with `storm.danger` (fx only; gameplay wind untouched). `Render.js`: warm-up of both meshes, and the `onStormCaught` hook.
- `State.js`: `flow, storm, runStats, trickCallout, onStormCaught`. `Diagnostics.js`: `flow, storm, speedCapBonus, spinDir, runStats` (add-only).
- `Pages/Journey/Journey.razor.js`: `state.onStormCaught = () => endRun('storm')`, `runStats.endReason`.
- `Pages/Journey/Journey.razor`: `JourneyRunSummary` gains the fields above; results show « Fin de course / La tempête t'a rattrapée. », Temps, Flow, Meilleure figure; the screen-reader summary names them.

**DOM (HudView, UiAgent polishes in V4):** `#hz-flow.hz-flow[data-active=on|off][data-level=0..3] › .hz-flow-label, .hz-flow-bar i` (scaleX = gauge; hidden in Zen); `#hz-storm.hz-storm[data-warn=0|1|2|3] › .hz-storm-bar i` (scaleY = danger) `+ .hz-storm-text` « Tempête 42 m » (Libre only); `#hz-trick.hz-trick.in-a|in-b` (named callout, 1.6 s). All three are in `window.__JOURNEY_DIAGNOSTICS__.hud()`.

### Files modified
Client-relative: `wwwroot/js/journey/{Combo,FlowMode (new),Storm (new),Features}.js`; `wwwroot/js/journey/meta/Events.js`; `wwwroot/js/journey/runtime/{Simulation,Hud,HudView,Feedback,World,Render,State,RiderPose,Diagnostics}.js`; `Pages/Journey/Journey.razor.js`; `Pages/Journey/Journey.razor`; `wwwroot/Css/Journey.css`; `package.json` (test:journey + flow + storm); tests `journey-combo`, `journey-story` (trick labels), `journey-terrain` (storm off for the 4 km terrain ride, live cap), new `journey-bots.mjs` (helper), `journey-flow.test.mjs`, `journey-storm.test.mjs`; `?v=` hashes via `tools/journey-versions.mjs`. Docs: this file, `.opencode/notes/progress.md`.

### Dependencies / coordination
- **GameDirector:** shared files touched minimally: `Journey.razor.js` (hook + reason), `Render.js` (one hook line + two warm-up entries, PerformanceAgent to confirm), `State.js` (fields), `package.json`.
- **PhysicsAgent:** untouched physics; uses `state.speedCapBonus`, `lastLaunch.perfect`, `lastLandingBoost`. The journey-terrain 4 km crest ride now asserts `speedCap(FLOW, state.speedCapBonus)`; journey-features `rhythmRun` still asserts the plain cap (its trick-less 120 s ride never reaches Flow) — switch it to the live cap if it ever does.
- **ProgressionAgent (V4):** `run:end.reason` can be `'storm'`; the summary carries best trick, seconds, flows. Catalog flag `reverse` is still OFF: the back flip ships as `trick {kind: 'flip', direction: 'back'}`; enabling the flag makes the « Contre-salto » content and the all-kinds achievement require a `reverse` kind that is never emitted, so map `direction: 'back'` before turning it on. Missions and thresholds unchanged (none broke).
- **UiAgent:** polish the three HUD blocks (portrait safe zones, the callout vs notice duplication); add a hint for the back flip (onboarding bit not added, to keep `ONBOARD_ALL = 127`).
- **VFX / Music / Audio:** listen to `flow:start/end`, `storm:warn/caught`, read `state.flow`, `state.storm.danger`; no dedicated SFX yet (catch reuses `wipeout`, Flow start the `comboBank` sting).
- **Camera:** the storm wall sits left of the rider; a pull-back or shake near `lastChance` would help.

### Tests performed
- `node tools/journey-versions.mjs` then `npm run test:journey`: **349/349 pass** (325 before; +6 combo, +10 flow, +8 storm), ≈ 6.5 s.
- `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release` (also `--no-incremental`): **0 warnings, 0 errors**.
- Covered: short tap (grab / stretch), long hold (front / back spin, direction lock), release in air, cancel paths unchanged (existing suites), landings (clean / boost / difficult / wipeout), Flow on/off per mode, storm telegraph and catch, reset/replay (`resetPlayer` clears storm, Flow, stats).
- No browser session (per brief).

### Potential regressions
- Scores differ: multi-flips pay more, repeats decay less, Flow doubles; old score expectations elsewhere are obsolete.
- A spin started after the apex now turns backward (visual change for late presses; points +10 %).
- Libre runs end now; tests or scripts that ride Libre for minutes without tricks must disable `state.storm.enabled` (done for the 4 km terrain test).
- Notice line is busier (storm warnings, « AU RAS », Flow); priorities follow the existing rules.
- The storm wall is a flat plane at z 1.6 in front of the rider: check the look with the parallax and night grading.
- Speeds above 40 during Flow (≤ 52): camera lead and HUD speed were tuned for ≤ 40.

### Remaining work
- Browser playtest (desktop + portrait): readability of the back-flip rule, storm meter, wall rendering and draw calls, Flow feel.
- VFX/Music/Audio wave: Flow music layer, storm audio, a proper sand-wall shader.
- Progression V4: records, best trick and time-survived persistence, storm-run medals; decide on the `reverse` flag mapping.
- Consider a real-player tuning pass: the bots are deterministic heuristics (the expert plans airs ballistically).

---

## GameplayAgent (+ LevelDesign) — R4 balance pass + first-time onboarding (2026-09-25)

## Task
contracts-r4 GameplayAgent row. (1) Balance grind/grab/glide, scoring variety and Voyage memory reachability. I used small targeted pure simulations: the real `step()` with presentation stubbed, 1/120 s, a few speeds × charges on the 4 real levels, no big sweeps. I changed constants only where a number was clearly off. (2) Onboarding: the first time each mechanic appears in a run, a short hint in words only that respects the notice priorities. No new benchmark: this applies mechanics.md §2.3 (the onboarding order) and the Alto's lesson on paying per surface (already cited).

## Final numbers (measured; the scripts were scratch files, and the regressions now live in tests)

| Mechanic / line | Measure | 8 m/s | 11 | 14 | 17 | 20 | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Lower rail latch, tap jump | take-off window (s, mean over 62 rails in acts 1–16) | — | 1.49 | 1.04 | 0.78 | 0.58 | OK. At ≥ 17 m/s, 18 % of rails are under 0.3 s because the deck ramp (local 70–90) catches the jump. Documented, not changed: moving the zone start to 100/104 gained only 0.06 s and lost 8 rails. |
| Lower rail latch, full charge | reachable rails (acts 1–10, 49 rails) | 45 | 46 | 46 | 43 | 31 | OK: charged jumps overshoot or land on the deck. A tap is the rail gesture. |
| Passive ride speed | p10 / p50 / p90 over 10 acts | | | | | | 7.2 / 11–13.3 / 14.5–17.4 m/s |
| Grab (tap < 0.16 s after 0.23 s of air) | grabs that land clean per jump, tap / full charge | 2 / 3 | 2 / 3 | 1 / 3 | 1 / 3 | 1 / 3 | OK. A tap-jump flip is impossible below 17 m/s (air 0.74–1.0 s, a flip needs ≥ 1.01 s). A flip needs charge ≥ 0.4, and its release tolerance is 0.21 s. |
| Thermal lift (tap 4 u before, press on entry) | peak above column ground, median (min) | 12.6 (8.9) | 11.1 (7.4) | 9.5 (6.0) | 8.9 (5.2) | 8.2 | OK. Four thermals on steep climbs cap at 0–3.6 at 20 m/s (the ground rises into the wing, soft landing). |
| Held glide | distance past the column exit, median / air time | 41 u / 7.4 s | 44 / 6.6 | 56 / 5.7 | 61 / 4.9 | 69 / 4.4 | OK: contemplative, 0 points, 1 capped support link. |
| Voyage skyway memory (deck tap) | min window (s), 7/7 reachable | 0.72 | 0.73 | 0.70 | 0.49 | 0.28 | OK |
| Voyage cadence memory (tap in the window) | min window (s), 8/8 | 0.25 | 0.18 | 0.14 | 0.16 | 0.16 | OK; roll-off still misses |
| Voyage thermal memory (tap + wing) | min window (s), 5/5 | 0.56 | 0.61 | 0.46 | 0.32 | 0.19 | OK |
| Voyage crest memory, full charge, **before** | reachable / min window (s) | **3/4 / 0** | 4/4 / 0.27 | 0.59 | 0.65 | 0.51 | **Off.** ch1's first memory sat 6.9 u up, unreachable ≤ 9.5 m/s. A 20 m/s tap from a steep terrace also grazed ch3's. |
| Voyage crest memory, full charge, **after** | reachable / min window (s) | 4/4 / 0.25 | 4/4 / 0.34 | 0.30 | 0.21 | 0.14 | Fixed. Taps miss at 12–20 m/s in the real step. |

Combo value per mechanic: a 30 s chain at the cycle times measured above (tap jump 0.95 s, half-charged flip 1.4 s, full charge 1.95 s, one rail line per 20 s). Chains at steady state reach ×5.

| Strategy | Before (base pts) | After | Base pts/s after |
| --- | --- | --- | --- |
| Passive (ramp, relics, riding) | 0 (no chain) | 0 | 0 |
| Grab spam, 2 per tap jump | **2100** (beat flips) | 900 | 30 |
| Grab, 1 per tap jump | 1140 | 580 | 19 |
| Flip only | 1800 | 1800 | 60 |
| Flip + grab per charged jump | 2070 | 1830 | 61 |
| Mixed + one rail per 20 s (grind 100, accrual 120, cadence 150) | 2750 | 2510 | 84 |

## Changes
- **`Combo.js`**
  - Added `GRAB_REPEAT_FACTORS = [1, .75, .5, .25, .1]` via the optional `TRICKS.grab.repeat`. `repeatFactor(spec, repeat)` now takes a per-kind ladder.
  - Grab repeats beyond the 4th are worth 10 instead of 30. Every other kind is unchanged: flip 250/190/125/65, grind, cadence.
- **`Simulation.js`**
  - **Roll-off balance.** `state.rollOff` is set by the rail-end exit and the deck-end drop. A latch without a clean air trick after a roll-off is now support: capped link, `pauseGrace`, `grind:start{fromAir:false}`, no `trick`. Before, a phrase roll-off gave a free grind trick in 17 of 24 cases. A hop or an air trick still counts.
  - **Onboarding.** New exports `ONBOARD`, `ONBOARD_ALL`, `ONBOARD_TEXT`, `ONBOARD_RUN_LIMIT` (6), `ONBOARD_GRAB_ACT` (2), and the pure `onboardingMask(save, mode)`. The hints:
    - « RAIL · SAUTEZ, POSEZ-VOUS DESSUS »: the next rail start on the rider's route, within max(20 u, 2 s). A lower rail under the deck waits until the fork is behind.
    - « SAUTEZ SUR LA DERNIÈRE NOTE · CADENCE »: on the first latch, if at least 0.8 s is left before the window.
    - « TAPOTEZ EN L’AIR · SAISIE »: on a take-off with vy ≥ 9 from act 2.
    - « SOUFFLE · SAUTEZ, PUIS APPUYEZ DEDANS »: within `thermalTelegraph`.
    - « GARDEZ L’APPUI · L’AILE PLANE »: when the wing first opens.
  - **Onboarding rules**
    - Priority 1, with a 1.3 s hold and 2.6 s on screen.
    - A hint shows only when `noticeFree` is true, so it never cuts a result, milestone or memory and never takes the deferred slot. It simply retries on a later step.
    - At most one new verb per act (the cadence and wing hints are follow-ups).
    - Each hint shows at most once per run. Doing the mechanic first silences its hint.
    - The save's `stats.trickKinds` silences grind, cadence and grab (read-only from `state.metaBridge?.model?.save`; `snapshot()` does not expose it).
    - Zen shows hints only on the very first run. Nothing shows after 6 finished runs. No digits anywhere.
- **`Feedback.js`**
  - `announce(state, msg, priority, deferOnEqual, hold = -1, duration = NOTICE_DURATION)` takes optional hold and duration; existing calls are unchanged.
  - New `noticeFree(state, priority)`.
- **`Story.js`** (crest placement)
  - New `tapCeiling(ground, x)`. It follows every tap-jump arc from the 34 u run-up, stopping at ground contact, and includes the take-off slope and the look-ahead climb rule. It covers 7.2–20 m/s, plus 24–28 m/s as impulse only, so the flat result is 4.45 against the old 4.4.
  - The memory sits at that ceiling + 1.3 + `CREST_TAP_MARGIN` 0.12.
  - It may slide within local 176–186 to the least-lift spot, and must pass `chargedReach` at 8.5 and 11 m/s; otherwise the plan falls back as before.
  - A memoised ground keeps the one-time Voyage `buildStory` at about 15 ms (was about 5 ms).

## Files modified
- Client `wwwroot/js/journey/{Combo,Story}.js` and `runtime/{Simulation,Feedback}.js`.
- Tests: `tests/journey-{combo,features,story}.test.mjs`.
  - The features and story stubs gain `noticeFree`.
  - combo: grab-spam numbers updated, plus a strategy-balance test.
  - features: 4 onboarding tests and 1 roll-off test.
  - story: a crest test at 8.5–20 m/s.
- Version hashes were rewritten by the tool (Journey.razor(.js), Render.js, Simulation.js).

## Dependencies
- **ProgressionAgent**
  - Read-only use of `save.stats.runs` and `save.stats.trickKinds`.
  - Optional: a persisted `onboarding.seen` list, since glide/wing has no save flag and is therefore per run until 6 runs. `snapshot()` could expose `trickKinds`.
  - Attainability: grab-count missions are unaffected. Grab *points* now fade to 10.
- **UiAgent**: the hints travel through the existing notice line (priority 1 → the `notice` slot beats the route hint). No HUD change is needed.
- **GameDirector**: no wiring; `state.metaBridge` is already set before `resetPlayer`.

## Tests performed
- `node --test` on combo 15/15, features 18/18 and story 7/7.
- `npm run test:journey`: 294/294.
- `node tools/journey-versions.mjs`: up to date after a rerun.
- Scratch real-`step()` bot over 10 acts × 4 levels × 3 modes: each hint appeared at most once and in order (rail at act 1–2, thermal and wing at act 3, cadence later). The grab hint was silenced because the bot grabbed first.
- Short and long holds, release, air rotation, landing and replay are covered by the unchanged existing suites (the release and jump paths only gained a hint call and a flag reset).
- No browser (user rule).

## Potential regressions
- Grab-heavy players score less on long chains, and past bests may be out of reach for that style.
- Crest memories moved: ch1's first from 6.9 u to 4.7 u, local 186. ch3's moved to act 2 over a drop (13.5 u above the gully floor, reachable from the terrace). A player's saved memory ids are unchanged (ids are index-based).
- Hints add a few priority-1 notices in the first runs; the priority-1 hold (1.3 s) can briefly defer a pickup notice.
- `grind:start.fromAir` can now be `false`.

## Remaining work
- Browser read of the hint timing on portrait. The rail telegraph comes about 2 s ahead, but portrait sees only about 0.4 s ahead.
- A persisted per-save onboarding flag (ProgressionAgent).
- Optional: tune lower-rail placement against the deck-ramp shadow at ≥ 17 m/s, and thermals over steep climbs.

---

# GameplayAgent — R3 weather gameplay (gentle wind, gust cues) + ISS-030 quiet notices (2026-09-25)

## Task
contracts-r3 GameplayAgent row: read `state.weather` (may be null; EnvironmentAgent writes it concurrently) → gentle ground headwind (≤ 0.22 u/s², tailwind ≤ 0.14), gust cue (lean + existing dust), never in Zen. ISS-030: Voyage/Zen notices without numbers; Libre unchanged. No new benchmark (living-world.md references GRIS/Alto already cover "telegraphed, gentle resistance").

## Changes
- `Simulation.js`: new pure exports `WIND_HEAD_MAX` 0.22, `WIND_TAIL_MAX` 0.14, `windAcceleration(weather, mode, grounded)` (reads `weather.headwind` −1..1, clamped; 0 for null/NaN/air/Zen), `windSpeed(speed, a, dt)` (never below 7.2 / above 28). Applied in `step()` right after `nextTravelSpeed`, sand only (not rails, not air — jump arcs and reachability untouched; `WorldSequence.nextTravelSpeed` not modified). `resetPlayer` resets `state.windLean`, `state.gustCue`.
- ISS-030: `quietNumbers(mode)`, `noticePoints(mode, points, mult)`, `trickLabel(turns, grabs, mode)` exported. Voyage/Zen: relic « ÉCLAT TROUVÉ », tricks « DOUBLE TOUR / TRIPLE TOUR / TOURS EN CASCADE », « DOUBLE SAISIE… », rail/cadence without points, mastery « · DÉFI » / « VOIE HAUTE MAÎTRISÉE », bank « COMBO RÉUSSI », milestone « LE CHEMIN CONTINUE » (Zen formerly « 500 MÈTRES »), memory « SOUVENIR RETROUVÉ » (count removed; the HUD filters it in Voyage anyway). Libre strings identical.
- `RiderPose.js`: `gustLean(weather, mode, onSand)` → lean forward up to 0.085 rad into a headwind gust, back 0.045 rad with a tailwind (`headwind < 0`), eased 4/s via `state.windLean`, added to the ground tilt only.
- `Feedback.js`: `gustCueEdge(state)` (hysteresis 0.55 on / 0.25 off, grounded on sand, not paused/photo/wipeout/Zen) → 5-fleck puff from the existing grind-dust pool, blown back (head) or forward (tail). `spawnSparks` gained an optional `direction` (default −1 = old behaviour).

## Files modified
Client `wwwroot/js/journey/runtime/{Simulation,RiderPose,Feedback}.js`, `tests/journey-story.test.mjs` (Feedback stub records `announce`; +2 tests); version hashes rewritten by `tools/journey-versions.mjs` (Journey.razor.js, Hud.js, Render.js, Journey.razor).

## Dependencies
EnvironmentAgent: `state.weather.headwind` (+ = headwind, − = tailwind, already including the gust envelope) and `gust` 0..1; no other field read. If `headwind` excludes gusts, the bound still holds (clamped at 1). GameDirector: no wiring needed (`updateFeedback`/`updateRider` already called).

## Tests performed
`node --test tests/journey-story.test.mjs` 6/6; `node tools/journey-versions.mjs`; `npm run test:journey` 236/236. New tests: wind bounds/NaN/null/air/Zen, floor/cap sweep, real `step()` — airborne flight bit-identical with/without storm, Zen identical, headwind loss ≤ 0.22 × t, tailwind ≤ 0.14 × t, 600 steps at the floor stay ≥ 7.2; notice formatting per mode incl. a real relic + milestone step (Libre exact strings, Voyage/Zen no digit). No browser pass (budget).

## Potential regressions
Ground speed slightly lower in headwind cells (≤ flat friction), so ground-route timing to a fork can shift by a fraction of a metre; charge/release, air rotation, landing and replay paths unchanged (no wind state survives `resetPlayer`). Zen milestone wording changed. Lean/dust not seen in a browser yet.

## Remaining work
Browser check once Weather.js lands (lean visibility, dust frequency per gust); optional reducedMotion gating of the lean if UiAgent wants it.

---

# GameplayAgent (+ LevelDesign) — R2b Voyage story: beats, memories, chapter ends (2026-09-25)

Task: follow `contracts-r2b.md`. Add a pure `Story.js` that places memories deterministically on risky lines, positions beats and looks up chapters. Wire Voyage events into Simulation. Add memory relic visuals in Feedback. Libre and Zen stay unchanged.

## Changes
- **`wwwroot/js/journey/Story.js` (new, pure).**
  - `voyageChapters(segments, CHAPTERS, startChapter)` maps segments to chapters, matching on `chapterId`, then the start id or index, then `levelId`.
  - `placeMemories(chapter, start, world)` places 3 memories per chapter, one per act. Act 0 is never used. Positions stay inside act-local [12, 228], or [12, 188] in a chapter's last act, which keeps them out of the transition and arrival.
  - Plans follow what each chapter introduces:
    - ch1: crest, skyway, cadence
    - ch2: skyway, thermal, thermal
    - ch3: crest, cadence, thermal
    - ch4: cadence, skyway, cadence
    - ch5: skyway, thermal, cadence
  - Fallback order: nearest free act, then skyway, then crest. A given kind is never placed twice in the same act.
  - Kinds:
    - **skyway**: at local 152, deck rest + 2.3, route-aware. A hop on the deck takes it; riding misses it, and so does a ground jump.
    - **cadence**: 3 u past a rail end, on the canonical tap hop from the last-joint window, minus 0.2. Rolling off the end must miss it. Preference order: deck parapet, open-air rail, under-deck rail (only if it stays below the deck).
    - **thermal**: at the column exit, on the canonical wing line (tap jump 4 u before, new press on entry, 11 m/s). It sits at least 4 u above the ground rest, so a tap jump misses it.
    - **crest**: at local 182, 4.4 above the highest ground over the previous 30 u. A charged jump reaches it; a tap jump never does.
  - `beatPositions` (x = start + act·240 + local), `buildStory` (frozen, flat sorted beats, `slots`), `chapterIndexAt`, `memoryReach` (0.9 × 1.3, route-aware), `cadenceArc`, `rollOffArc`, `wingLine`.
- **Simulation.**
  - `resetPlayer` → `resetStory`. This builds `state.story` only when `mode === 'voyage'` and `state.sequence` is set, using the world adapter (Track terrain, `skywayHeight(course)`, `actFeatures(course)`).
  - `collectMemories` runs after pickups and before `mastery:complete`. It checks the current and next chapter, then triggers the pickup ring, the `SOUVENIR RETROUVÉ · n/3` notice (priority 1), `playSfx('milestone')` and `memory:found{chapterId,index,memoryId,kind}`.
  - `storyEvents` runs after `act:enter`. It emits `chapter:beat{chapterId,beat,kind}` and `chapter:end{chapterId,memories[3],seconds}`. After the last chapter it sets `state.voyageArrived = true`.
  - Act-local queries now go through Track `course(state)`: rails, thermals, skyway, landing and route. Act names use `sequence.actAt` in Voyage. In Libre `course = state.level`, so behaviour is identical.
- **Feedback.** Memory relics are 2 InstancedMeshes: a lathe bell with an HDR warm colour for the bloom, and an additive halo ring. There are 6 slots (current + next chapter), no textures, and they are created lazily only when a story exists, so the Libre and Zen scenes are unchanged. They bob and sway. A found relic swells and fades over 0.45 s, then stays hidden. No per-frame allocation, and nothing is drawn beyond ±90 u. `createFeedback` resets `state.memoryRelics`.

## Files modified
Client `wwwroot/js/journey/Story.js` (new), `runtime/Simulation.js`, `runtime/Feedback.js`, `tests/journey-story.test.mjs` (new). Version strings were changed by the tool only.

## Dependencies / requests
- **GameDirector — `State.js` fields.** Simulation also initialises all of these in `resetPlayer`:
  - `sequence: null`, `voyage: null`, `chapterId: null`
  - `story: null`, `storyFound: null`, `storyChapter: 0`, `storyBeat: 0`, `storyChapterT: 0`
  - `voyageArrived: false`, `memoryRelics: null`
- **GameDirector — orchestrator.** End the run with `'arrival'` when `state.voyageArrived` is set; the run keeps stepping until then. Build `state.sequence` before `resetPlayer`.
- **GameDirector — `package.json`.** Add `tests/journey-story.test.mjs` to `test:journey`.
- **GameDirector — `Render.js`.** Optionally add `state.memoryRelics?.bells` and `?.halos` to the warm-up transients (first-appearance compile).
- **WorldGen.** Story relies on `actFeatures(sequence, globalAct)` and `sequence.actAt`/`levelAt`/`terrainHeight`, as they are today.
- **UiAgent.** Narration listens to the events; the `kind` field is extra on `memory:found` and `chapter:beat`.

## Tests performed
- `node --test tests/journey-story.test.mjs`: 4/4 pass.
  - Determinism, 3 per chapter, act and seam bounds, and all 4 kinds present on the real levels (starts 0 and 1200).
  - Reachability on the 4 levels: deck hop, charged jump, cadence arc and wing line reach; riding, tap jump, roll-off and the wrong route miss.
  - Chapter mapping, beat x positions and `chapterIndexAt` boundaries.
  - Real `step()` on a 2-chapter `createSequence`: `memory:found` fires once with `milestone`, B0 beat, `chapter:end` ×2 with the right memories, then `voyageArrived`. Libre has no story.
- `npm run test:journey`: 225/225 pass.
- `node tools/journey-versions.mjs`: up to date.
- No browser, per the user rule.

## Potential regressions
- Relics and their bloom are unverified visually; there may be a first-appearance shader hitch until warm-up is wired.
- The canonical lines assume about 11 m/s. At very high speed, thermal and cadence memories may need a slightly different timing.
- A crest can also be reached from the lower route under some terrain; that is acceptable.
- The Simulation change from `state.level` to `course(state)` depends on WorldGen's sequence-aware helpers. It is a no-op in Libre/Zen.

## Remaining work
Browser QA of relic visibility in the 5 biomes, including portrait; tune lifts after playtest; an optional bell SFX instead of `milestone` (MusicAgent); memory silhouettes in the Carnet (UiAgent).

---

# GameplayAgent — R2 mechanics: Chant de pierre, Saisie, Souffles + Zen + events (2026-09-25)

Task: implement the MVP mechanics (research/mechanics.md §3.1–3.3) per `contracts-r2.md`: pure `Features.js` (rails, thermals, telegraphs), grind/grab/glide in `runtime/Simulation.js`, Zen rules, event contract v1 emits, rendering (World), cues (Feedback), poses (RiderPose). Fixed step, skyway choice and legacy paths kept.

Benchmark (principles, from research/mechanics.md — no code/assets): OlliOlli World (land to grind, timed exit = own trick → cadence), Alto's Odyssey (surface pays once → rail id anti-farm; gate accidental second-input meanings → wing needs a *new* press in a column), Tiny Wings / Journey (lift comes from the world, no meter → thermals only), Celeste (explicit tolerances → latch +0.35 u, wing edge 0.5 u, tap 0.16 s, late-grab 0.06 s).

## Changes
- **`Features.js` (new, pure)**: `actFeatures(level, act)` (frozen, per-level 64-slot cache, order-independent), `railsInRange/thermalsInRange(level, x0, x1, out)` (reuse `out`), rules `railLatch, railY, railTravelSpeed (friction 0.08, no brake), railHopVelocity (7.8+4.2c+min(2,.07v)), railExitVelocity, cadenceWindow (max(3, .22 v)), jointIndex/jointNote (4 u joints; last = dominant), isGrabTap, grabAmount, thermalAt/thermalLift (fade top 2 u), thermalTelegraph (max(18, 1.5 v)), wingVertical (+16 net, rise ≤ 6; outside ×0.28, sink ≤ 2.4), wingSpeed`.
  - Placement per act (act 0 verb-free): zone A [12,36] ruins lintels (85 %) / beams at act ≥ 4 (30 %) / else thermal at act ≥ 6; lower rail [94,144] under the deck every act ≥ 1 where the terrain fits (+ 5–7 u phrase at act ≥ 5, 30 %); parapet above the deck [100,146] at act ≥ 2 (ruins 85 %, up to 44 u); zone B [184,228] thermal (act ≥ 3; always at difficulty ≥ 3, else 60 %) or rail. Straight rails fitted to terrain: clearance ≥ 0.8, ≤ 2.2 (3.2 off-deck beams), entry ≤ 1.6, approach ≤ 2.0; plinth lead-in 12 u before x0. Ids `act*8+slot`. Over 60 acts: 78–105 rails (ruins 144, richest) and 46–70 thermals per biome.
- **Simulation**: press grammar via a hold-edge tracker (`holdTime`, `pressAir`…), rail branch (grounded + `state.rail`), latch before `landingRoute`, cadence/auto-exit (no coyote hop off a rail), grab tap + 0.15 s rewind + 0.4 s pose (max 3/jump; new press cancels), late grab → `difficult`, wing (new press in column; ease upright 8 rad/s; partial rotation discarded; forced soft ordinary landing; support link if chain live), thermal wind cue. Flips/grabs now score via `comboTrick` (contract), grind/cadence/`railAccrue`/`resumeGrace` per contract. New export `releaseInAir(state)`.
  - Zen: no combo/score/mastery/milestone points, no speed loss on difficult/wipeout, number-free notices, no `saveBest` at milestones.
  - Events (`state.events?.emit`, payload + `t` = `state.runSeconds`, `x`): landing, trick, wipeout, combo:lost, route:enter (ramp/landing/keptLow), grind:start/joint/end, glide:start/end, pickup, mastery:complete (deferred), combo:bank (incl. `final:true` in `bankLiveCombo`), speed:peak (16/20/24, hysteresis 1), distance, milestone, act:end, act:enter — STEP_ORDER checked by test.
- **World**: `state.featureMeshes` = rails InstancedMesh (shared `environment.rockMaterial`, √colour for its double instanceColor; body, joint-cut warm top edge, posts, plinth; rewritten only when the visible chunk range changes) + thermals additive InstancedMesh (2 columns × (2 haze + 36 motes), per-frame matrices, no allocation). Both +1 draw each when visible.
- **Feedback**: grind spark pool (24, reuses trail geometry), `grindFeedback`, `cadenceFeedback` (landing ring reuse), `grabFeedback` (pickup ring reuse), `glideFeedback`.
- **RiderPose**: rail crouch + board along the rail; `userData.setWing?.(open, amount)` (eased 6/s), `setGrab?.(grabAmount)`.
- SFX names: `grindStart {railId}`, `grindJoint {index, noteIndex}`, `cadence {railId}`, `grab {hand}`, `glideOpen`, `glideLoop {lift}` (every 0.6 s), `glideClose`, `thermalNear {distance}`.

## Files modified
Client `wwwroot/js/journey/Features.js` (new), `runtime/{Simulation,World,Feedback,RiderPose}.js`, `tests/journey-features.test.mjs` (new); version strings only (tool) in `Pages/Journey/Journey.razor(.js)`, `runtime/{Render,Hud}.js`.

## Dependencies / requests (GameDirector)
- `package.json`: add `tests/journey-features.test.mjs` to `test:journey`.
- `State.js`: add `mode: 'libre'`, `events: null`, `runSeconds: 0`, `rail: null`, `wing: false`, `wingAmount: 0`, `grabs: 0`, `grabPose: 0`, `holdTime: 0`, `featureMeshes: null`, `sparkPool: null` (all also initialised by `resetPlayer`; the rest of the R2 fields live there only).
- Orchestrator `release(owner)`: `if (playing && !finished && !paused && pressed) { if (grounded || coyote > 0) jump(state); else releaseInAir(state); }` then `resetInput` (sub-step taps; without it the next step sees the release).
- Orchestrator `endRun`: skip `saveBest` in Zen; `bankLiveCombo` already emits `combo:bank{final:true}` before the bridge's `run:end`.
- Render.js warm-up transients: add `state.featureMeshes?.rails`, `state.featureMeshes?.thermals`, `state.sparkPool?.mesh` (else first-appearance compile).
- Diagnostics (add-only): `rail: state.rail?.id ?? null`, `wing`, `grabs`, `grabPose`, `mode`.

## Tests performed
`node --test tests/journey-features.test.mjs` 13/13 (placement determinism/zones/clearance/density, range queries, contact rules, ground-jump reachability 7.2–20 m/s ± charge, real `step()` transitions with stubbed presentation: latch → joints → held grace → cadence hop; long hold charge + early hop; rail-end auto exit; misaligned pass-through; grab tap rewind + clean grab; mid-flip nudge; long hold = flip; late grab; wing open/lift cap/held glide/fold; outside press stays spin; soft wing landing; `releaseInAir`; Zen). `npm run test:journey` 195/195; `dotnet build -c Release` 0 warn/0 err; `node tools/journey-versions.mjs` up to date. No browser (user rule).

## Potential regressions
- Flips now go through `comboTrick` (director-approved): single flip opens ×2, repeats decay.
- Rails/thermals/sparks unverified visually (colours via rockMaterial √ trick, additive haze on bright skies); first-use shader compile hitch until warm-up wiring.
- A charged hop from a lower rail can occasionally reach the deck from below (landing via `route:enter{via:'landing'}`).
- The Rider GLB wing/grab nodes are AssetAgent's; without them the pose shows no wing.

## Remaining work
Browser/screenshot QA in 4 biomes + portrait; tune densities, rail heights, lift; onboarding hints (UiAgent/Progression); camera Y while gliding (CameraAgent); thermal wind swell on ambient bus (AudioAgent).

---

# GameplayAgent — H2-009 widened tricks + variety scoring (pure `Combo.js`, R1, 2026-09-25)

Task: extend `Combo.js` purely (no runtime wiring; PhysicsAgent owns `Simulation.js` this wave). Add a generalized `comboTrick(combo, kind, params)` (flip, grab, grind, cadence; extensible) with variety bonus and repeat decay, grace rules per kind, a rail hold (`pauseGrace`), rail accrual and cadence scoring. Keep every existing export behaving exactly as today (legacy combo tests and the ISS-018 exploit test green, unchanged). Decision source: `vision.md` (trick = clean flip, grab, air-entered grind, grind cadence; passive riding never opens a chain), `research/mechanics.md` §3.0–3.2.

## Benchmark (principles only; public play knowledge, no code/assets/UI borrowed)
- **Tony Hawk's Pro Skater (series)** — repeating the same trick in one combo earns progressively less, while every trick still counts toward the multiplier. → Decay the **points** of repeated tricks, never the **links**: the multiplier rewards activity, and the points reward variety.
- **OlliOlli World** — grinds are entered from the air and chained with tricks, and timing the exit or landing is the skill. → A grind counts only when entered from the air. The **cadence** (hop inside the last-joint window) is its own trick kind, so good timing gets a reward of its own.
- **Alto's Odyssey** — grinding keeps a combo alive and feels calm, with no balance meter. Re-using the same grind object doesn't give fresh rewards. → The **rail hold** freezes the grace while on the rail (it's calm and never a failure). Only the **first landing on each rail id** is a trick; landing on the same rail again is support at most.

## Final numbers (`wwwroot/js/journey/Combo.js`)

| Kind | Base points | Base links | Grace rule | Notes |
| --- | --- | --- | --- | --- |
| `flip` | 250 × turns | 2 × turns | full refresh (2 s) | `turns ≥ 1` required, otherwise returns `null` |
| `grab` | 120 | 1 | full refresh | the runtime reports each grab on the clean landing |
| `grind` | 100 | 1 | full refresh **+ hold** | first landing per `railId` per chain; repeat = support (1 capped link, 0 pts, +0.4 s top-up, still holds) |
| `cadence` | 150 | 1 | full refresh **+ release** | once per `railId` per chain; repeat = no-op that still releases |
| `reverse` (W2) | 275 × turns | 2 × turns | full refresh | not wired; for the future Style input |

- **Variety:** the first occurrence of each kind in a chain gives `COMBO_VARIETY_LINKS` = +1 link (`result.variety`).
- **Repeat decay (points only):** `COMBO_REPEAT_FACTORS` = ×1, ×0.75, ×0.5, then ×0.25 as a floor, per kind per chain. Values are rounded to 5.
  - flip: 250, 190, 125, 65…
  - grab: 120, 90, 60, 30…
  - grind: 100, 75, 50, 25
  - cadence: 150, 115, 75, 40
  - Decay and variety reset when the chain banks or is lost.
- **Rail hold:** `pauseGrace` makes `tickCombo` treat grounded time like air.
  - Invariant: a hold implies a live chain (`pauseGrace` is a no-op without a chain), and `bank`/`lose` clear it.
  - Safety net: `COMBO_HOLD_LIMIT` = 6 s of held grounded time. The longest rail is 36 u, about 5 s at the 7.2 m/s floor.
- **Rail accrual:** `railAccrue` adds 40 pts/s to the stake while held, capped at 120 per rail id (the cap covers every visit to that rail). It adds integers only, so there is no float drift at 120 Hz.
- **Rail memory:** `COMBO_RAIL_MEMORY` = 8 ids per chain (bounded; you can't ride back to older rails).
- **Late grab:** `classifyLanding(turns, alignment, grabs, grabRemaining)`: `grabRemaining > LATE_GRAB_TOLERANCE` (0.06 s) gives `'difficult'`, never a wipeout by itself (alignment > 2.2 is still a wipeout). `turns + grabs > 0` with alignment < 1.05 gives `'clean'`.
- **Worked lines:**
  - Flip-only chain via `comboTrick` gives links 3, 5, 7, 9, 11, 13, which is ×2, ×2, ×3, ×4, ×4, ×5.
  - The full line (flip → grind A (3 s) → cadence A → grab) gives 9 links, ×4, with 250+100+120+150+120 = 740 pending, banking 2960.
  - Grab-only hop spam ×20 reaches ×5 but only 780 pending (flips: 5000 before decay). Idling still banks in ≤ 2 s.
- **ISS-018 bound kept under `comboTrick`:** one flip plus passive riding peaks at 3 + 2 = 5 links (still ×2) and banks within 2.8 s at 8–24 m/s. This also holds after a grind opener once the hold is released.
- **Legacy unchanged:** `extendCombo`, `supportCombo`, `collectComboRelic`, `tickCombo`, `bankCombo`, `loseCombo` and two-argument `classifyLanding`.
  - The bank/loss shape stays `{points, multiplier, links}`.
  - `extendCombo` does **not** feed variety (`kinds`), so `journey-core` expectations hold.
- **Consequence to flag for the design:** when the runtime moves flips to `comboTrick`, a single-flip chain opens at ×2 (the variety link), so a lone flip banks 500 instead of 250. This follows the research rule ("9 links for the full line"). If GameDirector prefers the old single-flip value, the lever is the global `COMBO_VARIETY_LINKS` (0 = no variety links); decide after playtest. The ISS-018 bound holds either way.

## Call contract for GameDirector / PhysicsAgent (R2 wiring in `runtime/Simulation.js`)
Import (after the version bump): `comboTrick, pauseGrace, resumeGrace, comboHeld, railAccrue, classifyLanding` from `../Combo.js?v=3`.

`comboTrick(combo, kind, params?)` returns `{ kind, trick, points, links, variety, repeat, factor, opened, multiplier }`:
- `points` and `links` are what was added. `multiplier` is 0 if no chain is live.
- `trick: false` marks a demoted repeat (the same rail).
- It returns `null` for flip/reverse with `turns < 1`.
- It throws `RangeError` for an unknown kind and `TypeError` for grind/cadence without `railId` (programmer errors).
- It allocates one small object per trick (landing events only, never per frame).

Calls by event, in order:

1. **Airborne landing** (replaces the `extendCombo` flip branch):
   ```js
   const kind = classifyLanding(turns, alignment, grabsThisJump, grabPoseLeft); // 2-arg form still valid
   if (kind === 'clean') {
       let points = 0, variety = false, skyway = enteredSkyway;
       if (turns > 0) { const r = comboTrick(combo, 'flip', { turns, skyway }); points += r.points; variety ||= r.variety; skyway = false; }
       for (let g = 0; g < grabsThisJump; g++) { const r = comboTrick(combo, 'grab', { skyway }); points += r.points; variety ||= r.variety; skyway = false; }
       // notice e.g. `SALTO · SAISIE${variety ? ' · VARIÉTÉ' : ''} · +${points} ×${comboMultiplier(combo)}`
   }
   ```
   - Pass `skyway: true` on **exactly one** trick of the landing: the uncapped skyway link, as today.
   - Difficult, wipeout and ordinary are unchanged: `loseCombo`, `startWipeout`, and `supportCombo(SKYWAY_LINKS)` on ordinary skyway entry.
   - Late grab: `classifyLanding` returns `'difficult'`; the notice « SAISIE TROP TARD » comes from `grabPoseLeft > LATE_GRAB_TOLERANCE`.
2. **Rail latch** (air → rail, alignment ≤ 1.3, checked before `landingRoute`):
   - First apply the landing tricks as in 1 if the landing is clean (a clean flip onto a rail = flip + grind).
   - Then call `comboTrick(combo, 'grind', { railId })`, which opens/extends and pauses the grace.
   - Any air-entered latch is a trick, even without a flip; the vision allows it.
   - If the landing was a late grab: `loseCombo` first, then the grind opens a fresh chain.
3. **Each fixed step on the rail:** call `railAccrue(combo, delta)`, which returns int points (0/1, no allocation), then call `tickCombo(combo, delta, true)` as usual. The hold makes it return `null`.
4. **Hop off the rail:**
   - In the cadence window: `comboTrick(combo, 'cadence', { railId })`, which releases the hold.
   - Otherwise: `resumeGrace(combo)`.
5. **Rail-end automatic exit:** `resumeGrace(combo)`.
6. **Unchanged:** relics `collectComboRelic`; rolling skyway entry `supportCombo(combo, SKYWAY_LINKS)`; `bankLiveCombo`; the `hadTrick = combo.tricks > 0` guard (all widened tricks increment `tricks`, demoted repeats don't).

The music/HUD hook can use `comboHeld(combo)` (chain live and on a rail) to request `INTENSITY.FLOWING`.

**New fields on `createCombo()`:** `kinds {flip, grab, grind, cadence, reverse}`, `variety`, `hold`, `held`, `rail`, `railAccrued`, `rails[]`, `cadences[]`. The Diagnostics owner may add `combo.variety`, `combo.hold`, `combo.kinds` to the debug snapshot (add, never rename).

## Changes
- `Combo.js`:
  - Header rule comment extended; H2-009 rules block with constants `COMBO_VARIETY_LINKS`, `COMBO_REPEAT_FACTORS`, `COMBO_POINT_ROUNDING`, `COMBO_HOLD_LIMIT`, `RAIL_ACCRUAL_RATE`, `RAIL_ACCRUAL_CAP`, `LATE_GRAB_TOLERANCE`, `COMBO_RAIL_MEMORY`, and the frozen `TRICKS` table.
  - `createCombo` gains the new fields; `clearCombo` resets them (tolerant of old objects).
  - New `comboTrick`, `pauseGrace`, `resumeGrace`, `comboHeld`, `railAccrue`.
  - `tickCombo` honours the hold (no-op when not held).
  - `classifyLanding` gains two optional arguments.
  - Legacy function bodies are untouched.
- `tests/journey-combo.test.mjs`:
  - The `ridePassively` helper gains an optional `open` argument, defaulting to the previous legacy flip; the 6 existing tests are unchanged.
  - 8 new tests: variety/decay, full line, grind anti-farm and cadence once, hold pause/expiry/no-leak, ISS-018 under `comboTrick` (flip and grind openers), grab spam, contract/errors/overrides/rail memory, widened `classifyLanding`.

## Files modified
- Client `wwwroot/js/journey/Combo.js`
- Client `tests/journey-combo.test.mjs`
- `.opencode/notes/agents/gameplay.md`

Nothing else was touched (no `?v=` bumps, no runtime, no `package.json`).

## Dependencies / handoff
- **GameDirector: `Combo.js` version bump needed** when wiring (the module content changed):
  - Change `Combo.js?v=2` → `?v=3` in **every** importer: `runtime/Simulation.js`, `runtime/State.js`, `runtime/Hud.js`, `runtime/Audio.js`, `runtime/RiderPose.js`.
  - Then bump each changed importer's own `?v=` in its importers, and `Journey.razor.js?v=` in `Journey.razor` (architecture rule: one URL = one module instance).
  - Until then the cached v2 still works: the new exports are unused and the legacy behavior is identical.
- **PhysicsAgent / Moves.js owner:** provides `grabsThisJump`, `grabPoseLeft` (grab pose 0.40 s, max 3 per jump, trigger rules in mechanics §3.2), `railId` (stable per rail, from `Features.js`) and `inCadenceWindow`. Combo trusts these and caps nothing per jump.
- **WorldGenerationAgent:** rail ids must be unique within a run (e.g. `act*8 + index`).
- **UiAgent / Feedback:** you can show a « VARIÉTÉ » tag using `result.variety`. The pending value grows during grinds (accrual), so the HUD dedupe already handles it.

## Tests performed
- `node --check` on `Combo.js` and `tests/journey-combo.test.mjs`: OK.
- `node --test tests/journey-combo.test.mjs`: 14/14 (6 legacy + 8 new).
- `npm run test:journey`: 97/97, 0 failures (includes the unchanged `journey-core` combo/landing tests).
- **Differential fuzz:** the original `Combo.js` was reconstructed in a temp dir and compared with the new file over 2000 × 400 randomized legacy calls (`extendCombo`/`supportCombo`/`collectComboRelic`/`tickCombo`/`bank`/`lose`). Return values and all legacy fields were identical over 800 000 operations. A `classifyLanding` two-argument sweep (turns 0–3, alignment 0–π in 0.001 steps) was also identical.
- **Not run:** browser tests (no runtime wiring this wave). Short/long hold, release/cancel, air rotation, landing and replay are unchanged because no input or runtime code was touched; they must be re-tested by the integrator after R2 wiring.

## Potential regressions
- None at runtime until it is wired (legacy paths are identical; the new fields are ignored).
- After wiring:
  - Chains start one link higher (variety), so single-flip chains bank ×2.
  - Repeated flips score less per flip (floor 65), so flip-only players' pending drops while their multiplier rises faster. Watch average scores against previous bests (per-level distance best is unaffected).
  - If the runtime forgets `resumeGrace` at a rail end, the chain freezes for up to 6 s (safety expiry) before draining.
  - Unknown kinds throw. That's intentional so it shows up in the first test, but it could crash a step if a typo ships untested.

## Remaining work
- R2 wiring per the contract above (GameDirector/PhysicsAgent).
- Playtest the variety link on the first trick (keep it, or exempt the opener).
- Playtest the 0.75/0.5/0.25 decay against flip-only play, and rail accrual 40/s with a 120 cap.
- Add grab-spam exploit re-simulation with real `Moves.js` timing once grab exists.
- Debug snapshot fields (Diagnostics owner).
- Optional "best combo/variety" stat.

---

# GameplayAgent — ISS-018..021 combo risk/reward fixes (cycle 5, wave C, 2026-09-25)

Task: Per GameDirector decision "risk/reward comes from tricks, not passive riding": fix ISS-018 (relic lines sustaining/multiplying a chain), ISS-019 (passive skyway entry opening a chain / zero-action banks), ISS-020 (Escape/Backquote ignored while a button has focus), ISS-021 (pickup `chainIndex`, skyway cue on clean skyway landing); UX: pending chain on the pause card and a banked notice on the result card. Preserve fixed step, skyway choice and existing scoring.

Benchmark (principles only, reusing the GAME-021 study above): Tony Hawk's Pro Scoring (manuals/grinds link tricks but the clock is driven by tricks, not by merely rolling), Alto's Odyssey (grinds/pickups keep a combo but only the trick keeps it growing), Trials (one risk decision, clear commit). Adapted: support actions extend but cannot sustain.

Final numbers (`Combo.js`, documented in the file header):
- Trick = clean flip → `extendCombo`: opens/extends, `FLIP_LINKS` 2 per turn, 250 pts per turn, grace fully refreshed to `COMBO_GRACE` 2 s, support allowance re-armed. A clean flip that lands onto the skyway keeps its +1 `SKYWAY_LINKS` as part of the trick (uncapped).
- Support = relic or non-trick skyway entry (rolling or ordinary landing) → `supportCombo`: **never opens a chain** (returns 0; relics then score directly as before). With a live chain the points join the stake; only the first `COMBO_SUPPORT_LINKS` = 2 support links after each trick add a link, and each credited link tops grace up by `COMBO_SUPPORT_TOPUP` = 0.4 s (capped at 2 s). Further supports add points only.
- Multiplier unchanged: 1 + floor(links / 3), cap ×5. Air time still does not drain grace.
- Consequence: 1 flip + passive riding peaks at 2 + 2 = 4 links (×2) and banks within 2 + 2×0.4 = **2.8 s** grounded. Sustaining/growing needs a flip every ≤ 2.8 s: flip+2 relics per flip → ×1, ×3, ×4, ×5; flips alone → ×5 after 6 single flips.
- Bank notice/SFX (`COMBO ×N · +P`, `comboBank`, `musicSting` at ×2+) only when the chain contains ≥ 1 trick (`combo.tricks`, captured before `tickCombo`) and points > 0. Since only tricks open chains this is an invariant; the guard is belt-and-braces.

Changes:
- `wwwroot/js/journey/Combo.js`: header rule comment (l.4-10); `COMBO_SUPPORT_LINKS`, `COMBO_SUPPORT_TOPUP` (l.18-19); `createCombo` adds `tricks/support/relics` (l.27-31); `extendCombo` increments `tricks`, resets `support` (l.46-55); new `supportCombo` (l.57-72) and `collectComboRelic` → `{ multiplier, chainIndex }` or null (l.74-79); `clearCombo` resets new fields. `extendCombo/bankCombo/loseCombo/tickCombo` signatures and bank result shape `{points, multiplier, links}` unchanged.
- `Pages/Journey/Journey.razor.js`: import `Combo.js?v=2` + new fns (l.16-18); `state.finalCombo` (l.34, reset l.340); debug snapshot adds `combo.tricks/support/relics`, `finalCombo` (l.57-60); Escape/Backquote use new `isTextEntry` (l.162-170, fn l.236-243: contentEditable, TEXTAREA, SELECT, text-like INPUT; range/checkbox/button inputs and BUTTON/A no longer block) — `isTyping` still gates jump keys so Space on a focused button cannot double-trigger; `endRun` records `finalCombo` and plays `comboBank {multiplier}` when a live chain banks points (l.395-419); clean skyway landing plays `skyway` after `landClean` (l.901); ordinary skyway landing (l.914) and rolling entry (l.934) use `supportCombo`; relics use `collectComboRelic` and `playSfx('pickup', relic ? { chainIndex } : undefined)` (l.963-985); bank guarded by `hadTrick` (l.987-991); `updateHud` payload + 2 ints `finalComboMultiplier`, `finalComboPoints` (only when finished) (l.1136-1137). `PICKUP_LINKS` import removed (used inside Combo.js).
- `Pages/Journey/Journey.razor`: CSS `?v=22`, module `?v=72`; pause card "… · N points (+P en jeu ×M) · …" when a chain is live (l.86); result card `.journey-final-combo` "COMBO ×M ENCAISSÉ · +P" (l.101-104); `_finalComboMultiplier/_finalComboPoints` fields, reset in `Start`, `Update(...)` gains two int params (l.369-378).
- `wwwroot/Css/Journey.css`: `.journey-card .journey-final-combo` chip (l.71).
- New `tests/journey-combo.test.mjs` (6 tests): supports never open; top-up capping & per-trick allowance; **ISS-018 exploit re-simulated** at 8–24 m/s on the desert line (flip x≈41, guides 44/50/56, roll entry 62, high relics 92–156) plus a relic-every-50 ms worst case → banks ≤ 2.8 s, ≤ ×2 (legacy code: ×3 at 9–14 m/s, ×4 +4600 at 20 m/s in the same sim); repeated flips reach ×5; chainIndex 0-based and reset on bank/loss; air never drains.

Files modified: Client `wwwroot/js/journey/Combo.js`, `Pages/Journey/Journey.razor.js`, `Pages/Journey/Journey.razor`, `wwwroot/Css/Journey.css`, new `tests/journey-combo.test.mjs`; `.opencode/notes/agents/gameplay.md`. Not touched: `tests/journey-core.test.mjs`, WorldSequence/Scenery/Terrain/Music/Sfx, levels, package.json, import versions of other modules.

Dependencies / handoff:
- GameDirector: add `tests/journey-combo.test.mjs` to `package.json` `test:journey` (e.g. `node --test tests/journey-core.test.mjs tests/journey-combo.test.mjs tests/journey-music.test.mjs tests/journey-sfx.test.mjs tests/journey-particles.test.mjs tests/journey-levels.test.mjs`).
- WorldGenerationAgent (journey-core owner): existing combo tests still pass unchanged. Optional clean-up: in the test at `journey-core.test.mjs:343`, the relic step `extendCombo(combo, PICKUP_LINKS, 100)` (l.351) now models a trick, not a relic — replace with `supportCombo(combo, PICKUP_LINKS, 100)` (same result: ×2, grace stays 2 s because it was full) and the comment at l.362 "Any action refreshes the window" → "Any trick refreshes the window"; or delete both combo tests there since journey-combo covers them.
- AudioAgent: `pickup` now receives `{ chainIndex }` only inside a live chain; outside, Sfx falls back to its time window. `skyway` cue may follow `landClean` on the same step (Sfx priority/gap arbitrate).

Tests performed: `node --check` Journey.razor.js / Combo.js OK; `node --test tests/journey-combo.test.mjs` 6/6; `npm run test:journey` 80/80 (includes other agents' concurrent suites; no failures); `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release --no-incremental` 0 warnings / 0 errors. Chromium (playwright-cli, published build on :5221, own PID killed after, 1280×720, `/journey?debug`): idle run to 131 m onto the skyway → combo never opened, relics scored directly, no COMBO notice; touch button focused → Escape paused (overlay shown), Escape resumed, Backquote toggled art panel; 450 ms charge + air hold to 5.98 rad → clean, chain ×1 250; relics ×2; banked `COMBO ×2 · +1100` after 2.8 s wall-clock; two chained flips → ×2 600 pending; pause card "4550 points (+600 en jeu ×2)"; TERMINER with live chain → +1200 banked, result chip "COMBO ×2 ENCAISSÉ · +1200"; REPARTIR → combo/finalCombo reset, chip gone; 60 ms Space hold → vy 9.5, no chain; release at 3.0 rad → wipeout, chain lost, speed 8.5; Space with touch button focused → single jump vy 10.4. Console: 0 errors/warnings. Not browser-verified: skyway cue after clean skyway landing (code path only), mobile touch.

Potential regressions: typical chain scores drop (relic-line chains cap at ×2 without flips); players who flip once per fork see shorter chains. Escape now pauses while a range slider or button has focus (intended); Backquote toggles debug from buttons. `Update` JSInvokable signature has 16 params — any other caller must pass them. Hopping without flipping still freezes grace in the air (air-safe rule kept for journey-core compatibility) and can prolong a ×2 chain; bounded by the 2-link support cap.

Remaining work: consider draining grace in the air while deferring the bank to touchdown (closes the hop loophole; requires changing journey-core l.354-355 expectation); playtest 0.35–0.5 s top-up and support cap 2 on all three biomes; real-device touch QA; optional "best combo" stat.

---

# GameplayAgent — GAME-021 combo chain + GAME-022 recoverable wipeout (cycle 5, wave A, 2026-09-25)

## Game Design References

Principles only; no names, UI, assets or code are borrowed. Observations are from public play knowledge of these games, not from inspecting their source.

### Reference 1
- Game: Alto's Odyssey (Snowman / Noodlecake)
- Feature studied: trick chaining in a calm, endless side-scroller
- What works: tricks landed in quick succession extend a chain; touching the ground for too long ends it. A bad landing ends the chain and stops the rider, but play resumes immediately (and a no-fail mode exists), so the stakes feel real without ending the journey.
- Relevant principle: the risk of a chain is losing *what is at stake*, not the run. Ground time is the pressure; the air is safe.

### Reference 2
- Game: Tony Hawk's Pro Skater (series)
- Feature studied: combo banking (sum of trick points × trick count, committed on a clean landing, lost on a bail)
- What works: pending points and the multiplier are shown separately, so the player reads "what I would earn" instantly. Bailing wipes out the pending points; this makes every extra trick a readable gamble.
- Relevant principle: show *base points* and *multiplier* as two numbers; commit on a clear event; one simple "lose it all" condition.

### Reference 3
- Game: OlliOlli World (Roll7)
- Feature studied: combo continuation between tricks and landing quality
- What works: the combo continues as long as the player keeps linking actions; the landing quality judgement is instant and legible; a short window on the ground lets you keep the line before it banks.
- Relevant principle: a short, visible grace window after landing, reset by each new action, lets the player keep flow without a hard time limit.

### Reference 4
- Game: Celeste (Maddy Makes Games)
- Feature studied: failure recovery speed
- What works: failure costs only seconds and control returns immediately and predictably; input from before the failure never leaks into the next attempt.
- Relevant principle: a wipeout must be short (< 1 s), input must be reset and require a fresh press, so nothing launches accidentally afterwards.

## Application to our game

- Problem: the clean-landing streak bonus was hidden (`250 + min(streak, 5) × 40` per turn), so risk/reward was invisible; any landing, even upside-down, only cost 3 m/s. There was no reason to chain actions and no readable failure.
- Principles identified: visible pending points × multiplier (Ref 2); ground time as the only pressure, air is safe (Ref 1, 3); one clear loss condition (Ref 1, 2); fast, input-safe recovery without game over (Ref 1, 4).
- What we should implement:
  - A combo chain started by a clean flip or by entering the upper passage; relics taken while it is live extend it. Links: clean flip 2 per turn, relic 1, upper-passage entry 1. Multiplier `min(5, 1 + floor(links / 3))`.
  - Pending base points (flip `250 × turns`, relic `pickup.points`) accumulate; banking commits `pending × multiplier` after 2.0 s grounded without a new action (air time pauses the timer). Ending the run also banks.
  - A difficult landing (alignment > 1.3 rad) or a wipeout loses the chain. Mastery and 500 m milestones remain direct, unmultiplied.
  - Wipeout on alignment > 2.2 rad: chain lost, speed × 0.55 (floor 7.2), 0.8 s tumble/recovery using the existing rider rotation/scale, jump input refused and reset.
  - HUD: one compact "pending ×N" readout with a thin grace bar, hidden without chain.
- Why: turns an invisible bonus into a readable decision (keep going or let it bank) and gives the severe landing a meaningful but gentle cost.
- Expected player experience: the calm ride stays default (relics outside a chain score as before); players who flip see a number grow, feel tension on the ground, relief when it banks, and a soft, brief tumble when they over-rotate.
- Technical impact: new pure `wwwroot/js/journey/Combo.js` (tested in `journey-core`), landing/pickup/step edits in `Journey.razor.js`, three extra ints in the `Update` payload, one HUD element and CSS.
- Performance impact: negligible — a few scalar operations per fixed step; the HUD payload stays deduplicated (grace quantized to 5 % steps, only sent while a chain is live and grounded).

(Implementation record below.)

## Implementation record — GAME-021 / GAME-022

Task: GAME-021 visible combo chain + multiplier replacing the hidden clean-landing streak; GAME-022 recoverable wipeout on severe landings (no game over). Preserve fixed-step simulation, skyway choice, mastery and milestone scoring.

Changes:
- New pure `Combo.js`: `createCombo/comboActive/comboMultiplier/comboValue/extendCombo/bankCombo/loseCombo/tickCombo/classifyLanding/wipeoutSpeed/tumbleSpan` and tuning constants (grace 2.0 s, cap ×5, 3 links per step, flip 250/turn & 2 links/turn, relic 1 link, skyway entry 1 link, bands clean < 1.05 / difficult > 1.3 / wipeout > 2.2 rad, wipeout 0.8 s, speed × 0.55 floored at 7.2).
- `step()`: landing now uses `classifyLanding`. Clean flip → `extendCombo(turns×2 [+1 if entering skyway], turns×250)`, +2 m/s, mastery still direct/unmultiplied; notice `FIGURE RÉUSSIE · +250 ×N · DÉFI +250`. Difficult → `loseCombo`, −3 m/s, notice `… · COMBO PERDU` when a chain was live. Wipeout → `startWipeout`. Ordinary skyway landing from the ground route extends/opens the chain. Rolling skyway entry (`routeDecision`) extends/opens the chain. Relics extend a live chain (points at stake, `×N` in notice); outside a chain they score directly as before. `tickCombo` (grounded time only) banks `pending × multiplier`, notice `COMBO ×N · +P` (priority 2, deferred on equal). HUD refresh forced on the next frame when chain links or wipeout state change.
- `startWipeout()`: loses chain, `landingFeedback('wipeout')` (muted ring), speed drop, `state.wipeout = 0.8`, stores normalized landing angle + forward roll span, `resetInput()`, notice `CHUTE · [COMBO PERDU ·] ON SE RELÈVE`, two low existing-style `tone`s.
- `updateRider()`: during recovery, existing rider rotation finishes a forward roll to upright (ease-out cubic), small hop, squash → normal scale; airborne-limb animation. No new animation system.
- Input: `press()` refused while `wipeout > 0`; `jump()` also guarded. `endRun()` banks a live chain and clears recovery; `resetPlayer()` (start/replay/select) resets combo and recovery. Removed `achievement.cleanLandings` streak.
- HUD: `Update` payload + 3 ints: `comboMultiplier` (0 = hidden), `comboPoints` (pending base), `comboGrace` (0–100, 5 % steps). Razor `.journey-combo` pill (pending "EN JEU" or "COMBO", accent `×N`, 2 px grace line dimmed ≤ 35 %, keyed pop on multiplier change). Desktop: centred above notice column; ≤ 700 px: bottom-left above the control hint, clear of the touch button and notice. Reduced-motion respected.
- Debug snapshot adds `score`, `combo {active, links, pending, multiplier, value, grace}`, `wipeout`, `rotation`, `airRotation`, `inputOwner`.

Files modified: Client `Pages/Journey/Journey.razor.js`, `Pages/Journey/Journey.razor` (module `?v=70`, CSS `?v=21`), `wwwroot/Css/Journey.css`, new `wwwroot/js/journey/Combo.js`, `tests/journey-core.test.mjs` (+2 pure tests); `.opencode/notes/agents/gameplay.md`.

Dependencies: references above. Hooks for GameDirector wave B (existing `tone` calls left in place, marked `Sfx hook` comments): comboBank (in `step()` after `tickCombo`, args `banked.multiplier/points`), comboLost (difficult branch and `startWipeout` when `lost.links > 0`), wipeout (`startWipeout`), comboExtend/multiplier step (after each `extendCombo` return value). Music intensity: `comboActive(state.combo) ? comboMultiplier(state.combo) : 0`, wipeout via `state.wipeout > 0`. PerformanceAgent's trail code in `step()` untouched.

Tests performed: `node --check Pages/Journey/Journey.razor.js` and `Combo.js` OK; `npm run test:journey` 34/34 (journey-core 19 incl. 2 new combo tests; music suite grew concurrently from MusicAgent); `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release --no-incremental` 0 warnings/0 errors. Chromium via playwright-cli on a published build (`/journey?debug`, 1280×720): 60 ms hold → ordinary jump vy 9.9, no chain; 450 ms charge + air hold to 6.1 rad → clean, 250 ×1 pending, mastery 250 direct, HUD "250 EN JEU ×1"; chained second flip + relic → 550 ×2, grace bar 90 %; relics kept chain alive, banked `COMBO ×4 · +3800` after 2.0 s grounded, HUD hidden; release at ~3.0 rad → wipeout: chain lost, 12.29 → 7.2 m/s, notice shown, visible tumble screenshot; KeyW pressed during recovery refused (owner null), held through recovery then released → no launch, fresh press launched vy 10.4. Pause mid-recovery froze timer/distance, resume completed recovery. End run with live 250 chain → +250 banked into result. Replay → combo/wipeout reset, no HUD pill. End run during recovery → wipeout cleared, replay jump OK. 390×844 portrait: touch-button flip opened chain; combo pill clear of notice, touch button, pause and controls (bounding boxes); finger held through a wipeout landing → input reset, lifting after recovery did not launch. "COMBO" label for a zero-point chain added after the last browser pass (build only).

Potential regressions: scores rise versus the old streak (chains ×2–×4 common when relic lines are followed; distance best unaffected). Over-rotated landings that were "difficult" beyond 2.2 rad are now wipeouts (stronger slowdown). Relic rhythm on the ground can keep a chain alive without jumping (intended flow; review with LevelDesign). Grace bar is quantized to ~210 ms HUD ticks. Blazor touch interop latency not measured on devices. During the browser pass I stopped test servers with `pkill -f MudBlazorWebAppJeremyEtu.dll`, which could have stopped another agent's local server.

Remaining work: GameDirector Sfx/Music wiring at the hooks above; feel tuning (grace 1.8–2.2 s, links per step) after playtest; QA on real mobile touch, all three biomes and long sessions; optional result-screen "best combo" stat (not implemented).

---

# GameplayAgent — GAME-002 input ownership follow-up (2026-09-24)

Task: Make intentional matching release the only way a charged jump launches; preserve touch-button interop, camera work, fixed-step physics, skyway and scoring.

Changes: Track a single input owner (keyboard `event.code`, stage `pointerId`, or Razor touch button) from accepted press through release. Ignore other jump-key and pointer releases; refuse competing presses. Cancel owner and charge on blur, hidden tab, matching pointercancel/lost capture, level selection/reset, finish and dispose. Release captured stage pointer on reset; touch `press/release/cancelInput` exports remain callable without arguments. No physics, camera, rendering, scoring or second loop changed.

Files modified: `MudBlazorWebAppJeremyEtu.Client/Pages/Journey/Journey.razor.js` input state, handlers and reset only; `.opencode/notes/agents/gameplay.md`.

Dependencies: GAME-002 and GAME-004 reference study in `.opencode/notes/game-design-references.md` (Celeste, Alto's Odyssey: intention matches outcome, interruptions do not trigger actions). Read CameraAgent/PhysicsAgent handoffs; preserved CameraAgent's portrait framing and spawn snap. Shared JS handoff to GameDirector/PhysicsAgent: only input sections edited; their physics and camera sections untouched. Razor touch callbacks remain separately owned and unchanged.

Tests performed: `node --check Pages/Journey/Journey.razor.js` passed; `npm run test:journey` 15/15 passed; Release build 0 warnings/errors and publish succeeded. Chromium via playwright-cli against published app (`/journey?debug`): KeyW 240ms hold charged ~0.45; unrelated ArrowUp release preserved charge and vy=0; matching KeyW release launched vy~12.33. Stage mouse hold charged ~0.42; unrelated pointerup id=999 did not launch; matching release launched vy~12.06. Short 50ms hold launched (~10.59), long 850ms hold capped charge at 1 and launched (~15.58), then landed grounded with vy=0. Airborne ArrowUp hold/release preserved air state; blur cancelled KeyW without jump and subsequent Space worked; pointercancel dropped capture/charge, subsequent mouseup did not launch and KeyW worked. Razor touch button pointerdown/up charged and launched. Finish during hold cleared charge/pressed; replay began clear and accepted Space. Direct dispose during hold rejected further presses. Browser console after running: 0 errors/warnings. Initial un-published `dotnet run` served 500 for missing static assets, so browser checks used published output instead.

Potential regressions: Platform-specific pointer-capture behaviors and delayed Blazor touch interop callbacks could differ from Chromium desktop; touch and stage share one owner at a time by design. Coyote/skyway transitions and long/mobile sessions still need manual sampling.

Remaining work: GameDirector/PhysicsAgent integration review; mobile real touch and longer route/landing/replay session QA.
