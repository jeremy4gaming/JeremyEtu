# PhysicsAgent

## Horizons 3.0 — wave V1 « Flow »: pump / momentum / airtime, 2026-09-26

### Task
The player is bored. Speed was passive: slope gravity, friction, a [7.2, 28] clamp. Holding on the ground only charged the jump and braked it (0.6). Airtime topped out at about 2 s, so multi-flips were impossible.

The goal is a one-button Tiny Wings / Alto feel:
- **Ground hold means "plonger/pomper"** (dive/pump). Holding speeds you up in descents and costs a little on climbs; it never brakes.
- **Release means jump.** The jump is carried along the up-face you just rode. A release inside a crest window counts as "parfait".
- **Momentum matters.** The floor is lower, the cap is higher, and landings convert the fall into speed.
- **3–4 s airs** are possible at high speed.
- **Fork rule:** only a real jump before the ramp keeps the lower lane.
- **Hooks for later waves:** Flow mode, feedback, storm.

The work follows vision.md « Horizons 3.0 ».

### Changes
All physics is pure, in `WorldSequence.js`. The runtime and the tests call the same functions; there is no second physics system.

1. **Travel profiles** (`FLOW` / `VOYAGE_FLOW` / `ZEN_FLOW`, `travelProfile(mode)`, `WorldSequence.js:126-152`). These are frozen constants, so there is no per-step allocation.
   - `nextTravelSpeed(speed, slope, grounded, dt, pumping, profile, capBonus)` (`:164`):
     - pumping on a downslope adds `-slope × pumpDown`;
     - pumping on an upslope costs `slope × pumpUp`;
     - holding on flat ground is exactly the passive ride. The brake is gone.
   - Above the cap (when a bonus ends), speed eases down at `capEase` instead of snapping.
2. **Cap hook:** `speedCap(profile, bonus)` (`:155`). The runtime uses `state.speedCapBonus`, which defaults to 0 and is reset per run.
3. **Touchdown conversion:** `landingSpeed(speed, vy, slope, …)` (`:180`).
   - Falling onto a down-face gains `0.5·vy·slope`, at most +6.
   - Flat ground: nothing.
   - An up-face loses `0.45·…`, at most −5.
   - A rising contact (vy ≥ 0) converts nothing. Zen never loses.
   - Applied only to clean and ordinary landings. Difficult and wipeout keep their own rules; Combo.js is untouched.
4. **Floating air:** `airGravity(speed)` (`:201`).
   - It is 20 u/s², bit-identical, up to `FLOAT_SPEED = 20`, and eases linearly to `FLOAT_GRAVITY = 10` at 40.
   - As a result, every reachability guarantee measured at 7.2–20 m/s is unchanged: Story memories, rails, relics, fork hops. The wing keeps its own 20 (`Features.GRAVITY`).
5. **Launch:** `launchVelocity(..., faceSlope, perfect)` (`:253`).
   - Four-argument calls are historical (Story.js uses them).
   - The flow bonus is `LAUNCH_CARRY·face·speed + PERFECT_LIFT`. It only adds lift, and never pushes past `LAUNCH_VY_MAX = 18`. The climb floor (climb + 6) still always applies.
   - `isCrestRelease(behind, ahead)` (`:240`) returns true when the ground was climbing `CREST_LATE` s behind and turns down `CREST_EARLY` s ahead.
   - `launchAheadSlope` (`:220`) adds a second 0.2 s look-ahead sample above 20 m/s, so a jump at 40 u/s at the foot of a climb still reads as a hop.
   - `launchSpeed` has a `cap` parameter, and a speed already above the cap is kept.
6. **`runtime/Simulation.js`.** The changes are localized and commented under a "Flow V1" header block.
   - `state.pumping` is `grounded && !rail && pressed && !wipeout` (`:816`).
   - Profile speed and the rail cap are passed through.
   - `windSpeed` takes the profile floor and cap.
   - The airborne branch uses `airGravity` (`:847`). `AIR_SPIN_RATE = 7.4` and `AIR_SPIN_DELAY = .23` are exported unchanged (`:66`).
   - Touchdown conversion is at `:927`, with `state.lastLandingBoost`.
   - Clean +2 and difficult −3 now use the live cap and the profile floor.
   - In `jump()`:
     - the face slope, crest window, `PERFECT_SPEED` (+1.5) and `state.lastLaunch` (a reused object `{t, x, speed, vy, face, charge, perfect, route}`, `:230`);
     - helpers `liveCap`, `faceSlope`, and the exported `crestWindow(state)` (`:488`), usable by bots and feedback.
   - The fork uses `routeDecision(..., state.skipSkywayRamp)` only (`:954`). `WorldSequence.skywayEntrance` and `routeDecision` are documented accordingly.
   - Onboarding adds `ONBOARD.pump = 32` and `ONBOARD.crest = 64` (`ONBOARD_ALL = 127`), for act 0 only:
     - « DESCENTE · MAINTENEZ POUR FILER » on the first descent;
     - then « RELÂCHEZ AU SOMMET · ENVOLEZ-VOUS » on the first climb taken while holding.
     - Past act 0, both are silently marked as known.
7. **`Features.js`:**
   - `SPEED_CAP` is now the Flow cap (40), and `GRAVITY` is re-exported from WorldSequence.
   - `railTravelSpeed(…, cap)` and `wingSpeed` keep the 7.2 floor but never *raise* a slower rider to it.
8. **`runtime/Camera.js`:**
   - The speed lean scales to the new cap (`SPEED_LEAN_MAX = .07`, the same 0.044 at 28).
   - `airFraming(state, profile)` (`:266`) moves a rider more than 4–12 u above the ground toward the top of its band. On desktop that shows about 9 u of ground below instead of 6.5 u.
   - There is no zoom-out: the sky plane is sized exactly to the frustum.
9. **French copy:**
   - HUD controls hint (HudView): « Maintenir en descente · relâcher au sommet · tourner en l'air », with a toggle variant.
   - Jump-button aria labels, in HudView and `Settings.jumpButtonLabel`.
   - The Journey.razor "Charge du saut" description.
   - I kept the notices' "vous" register for consistency, rather than the "tu" in the brief's example.

**Tuning table**

| constant | Libre (`FLOW`) | Voyage | Zen | before |
| --- | --- | --- | --- | --- |
| floor / cap (u/s) | 5 / 40 (+`speedCapBonus`) | 7.2 / 40 | 7.2 / 32 | 7.2 / 28 |
| slope gravity | 11 | 11 | 11 | 11 |
| ground friction | 0.30 | 0.30 | 0.22 | 0.22 |
| hold: flat | 0 | 0 | 0 | −0.6 brake |
| hold: downslope | +9·\|s\| | +9·\|s\| | +7·\|s\| | −0.6 |
| hold: upslope | −5·s | −5·s | 0 | −0.6 |
| landing: down-face / up-face | +0.5·vy·s (≤ 6) / −0.45· (≤ 5) | same | + / 0 | 0 |
| air gravity | 20 → 10 (20→40 u/s) | same | same | 20 |
| carry / lift cap | 0.6·face·v / 18 | same | same | — |
| perfect release | +2.5 vy, +1.5 u/s | same | same | — |
| crest window | behind ≥ .06 at −0.06 s, ahead ≤ −.02 at +0.1 s | same | same | — |
| spin | 7.4 rad/s after 0.23 s | same | same | same |

Flat-ground launch numbers:

| speed | tap air / apex | full charge air / apex | full + perfect air / apex |
| --- | --- | --- | --- |
| 20 | 1.04 s / 2.7 u | 1.62 s / 6.6 u | 1.80 s / 8.1 u |
| 34 | 1.69 s / 4.7 u | 2.58 s / 10.9 u | 2.77 s / 12.5 u |
| 40 | 2.20 s / 6.0 u | 3.36 s / 14.1 u | 3.60 s / 16.2 u |

A clean triple needs 2.71 s of air.

For comparison, 1 s at 20 u/s changes speed by:

| ground | passive | held |
| --- | --- | --- |
| slope −0.3 | +3.0 | +5.7 |
| slope +0.3 | −3.6 | −5.1 |
| flat | −0.3 | −0.3 |

**Bot results** (the real `step()`, 120 s, aube-des-dunes):

| policy | average speed (u/s) | peak (u/s) | max air (s) |
| --- | --- | --- | --- |
| passive | 8.9 | — | — |
| always hold | 19.9 | — | — |
| rhythm (release at the crest, onto down-faces) | 26.4 | 40 | 3.7 |

Across the 5 levels, the rhythm bot reaches 2.3–3.7 s max air and 25–40 peak.

### Files modified
Paths are relative to Client:
- `wwwroot/js/journey/WorldSequence.js`
- `wwwroot/js/journey/Features.js`
- `wwwroot/js/journey/runtime/Simulation.js`
- `wwwroot/js/journey/runtime/Camera.js`
- `wwwroot/js/journey/runtime/HudView.js`
- `wwwroot/js/journey/runtime/Settings.js`
- `Pages/Journey/Journey.razor` (hint string only)
- `?v=` hashes from `tools/journey-versions.mjs`
- Tests:
  - `tests/journey/journey-core.test.mjs`
  - `tests/journey-features.test.mjs`
  - `tests/journey-meta.test.mjs`
  - `tests/journey-sequence.test.mjs`
  - `tests/journey-settings.test.mjs`
  - `tests/journey-story.test.mjs`
- Docs: `.opencode/notes/agents/physics.md`, `.opencode/notes/progress.md`

### Dependencies / coordination
- **GameplayAgent (tricks/flow/storm, next wave):**
  - Read `state.speed`, `state.pumping`, `state.airTime`, `state.lastLaunch` (`.perfect`), `state.lastLandingBoost` and `crestWindow(state)`.
  - For Flow mode, set `state.speedCapBonus`. The speed eases back when it drops.
  - `Combo.js` is untouched. Its `SPEED_FLOOR = 7.2` (used by `wipeoutSpeed`) still says "matches nextTravelSpeed's floor", which is only true for Voyage and Zen now. It is harmless (wipeouts never drop under 7.2), but the comment is stale.
- **Terrain/World agents (procedural terrain):**
  - Crests matter now: the crest window needs a climb (slope ≥ .06) followed by a real turn-down.
  - Smoothstep knots are flat, so a mid-descent knot is *not* a crest.
  - Keep the maximum slope around ≤ 1.2. A climb at 40 u/s plus the lift floor gives vy up to about 54.
- **CameraAgent:** a real zoom-out for big airs needs Environment's sky plane (and parallax) oversized by 1/zoom. Not done.
- **GameDirector:** the versions are regenerated. `package.json` is unchanged.

### Game Design References (for game-design-references.md; GameDirector to copy)
- **Tiny Wings** ([App Store listing](https://apps.apple.com/us/app/tiny-wings/id417817520), fetched 2026-09-26).
  - Documented: a « simple "one button" (ok... maybe "one tap") » arcade game where you « use the hills as jumps - slide down, flap your wings and fly », against gravity and the clock.
  - Not documented there, general knowledge only: *hold to dive into down-slopes, release to fly off the up-face*.
  - Principle: speed is earned by timing against the terrain's rhythm, and the same finger means different things by slope.
- **Alto's Odyssey** (official site, already referenced). This is inference: long, readable airs at speed allow chained flips, and landings aligned with the slope keep the flow.
- **Application:**
  - Hold to dive, and release at the crest to jump along the face.
  - A down-face landing gives speed; an up-face landing costs it.
  - Fast riders float, so the air is long without leaving the frame as high as 20 u/s² would.
  - The expected experience is "descente → sommet → envol": passive riding feels slow, and a good rhythm reaches 40 u/s and triple-flip air.
- **Performance:** no new allocation per step. `jump()` makes one closure and a few slope samples per jump.

### Tests performed
- `node tools/journey-versions.mjs`, then `npm run test:journey`: **309/309 pass**.
- `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release`: **0 warnings, 0 errors**.
- No browser session.

New tests in `journey-core`:
- **Pump:** gains on a descent, small cost on a climb, holding on flat ground equals the passive ride (no brake), air drag.
- **Floor and cap:** per mode, cap bonus and ease-back; Zen is never harsher than the old held ride.
- **Landing conversion:** down-face, flat, up-face, bounds, Zen, rising contact.
- **`airGravity`:** identical up to 20 and monotonic.
- **Launch:** carry, perfect bonus, bounds, crest window.
- **No tunnelling at 34/40 u/s** around 48 u chunk seams, act seams and lap seams in all 5 levels (> 500 flights per level).
- **Existing sweep** extended to 40 u/s:
  - penetration ≤ 1e-9 everywhere;
  - correction ≤ one step;
  - visible-snap bound 0.4 u up to 28 u/s and 0.6 u above;
  - coyote tests at 40 u/s.

New tests in `journey-features` (these drive the real `step()` / `jump()`):
- **Dive vs coast:** measured on a real descent and a real climb in all 4 levels; `state.pumping` follows the hold.
- **Rail:** holding still charges the hop, with no pump; the rail hop velocity is unchanged.
- **Crest release:** perfect releases get the bonus and set `lastLaunch`; mid-climb releases are not perfect.
- **Perfect charged release at the cap:** best air is at least the triple-flip air and at least 3 s, at most 5 s, with no penetration.
- **Ideal-rhythm bot over 120 s:**
  - max air ≥ 3 s and a peak at the cap;
  - the cap and floor are respected at every step;
  - rhythm > diving + 3 > passive + 3, and passive averages under 12;
  - Zen stays under its cap.
- **Fork, 4 levels:**
  - diving onto the ramp takes the skyway at 9/16/28 u/s;
  - rolling in unchanged also takes the skyway;
  - a jump before the ramp keeps the lower line at 9/16 u/s.
- **Zen:** no loss on an up-face landing (Libre loses) and no climb cost.
- **Onboarding:** pump then crest hints in act 0, none later.

Updated tests:
- `journey-meta` tier-I speed goal: now replayed with a diving rider.
- `journey-sequence` and `journey-core` floor budgets: kept with the historical passive profile (`ZEN_FLOW`), plus a diving rider under `FLOW` / `VOYAGE_FLOW`.
- `journey-story` wind: floor and cap per profile.
- `journey-settings`: labels and the new air-framing test.

Story memory tests are unchanged and pass.

### Potential regressions
- **Big airs leave the ground out of frame.** At 40 u/s a perfect charged jump peaks about 16 u above the ground; the frame shows about 9 u below the rider on desktop. The camera has no zoom-out, and landings are still judged by position.
- **Libre passive riders are slow by design.** About 20 % of the time is spent at 5 u/s. Players who never press will feel it, which is intended, but it is a visible change.
- **Taps now jump higher at 7.2–20 m/s.** The runtime adds the face carry and the perfect bonus, but Story places crest memories with the historical four-argument launch. A perfect tap at a crest can now take a crest memory meant for charged jumps. That makes it easier, and it is never unreachable.
- **Fast pre-fork jumps can land on the deck.** At 28+ u/s a jump before the ramp can clear it and land on the visible deck, which takes the skyway. This was already true before; the fork test asserts the lower line only at ≤ 16 u/s.
- **Visible landing snap grows at 40 u/s.** It can reach about 0.5 u (one step of relative travel; it was 0.36 u at 28).
- **Tuning that depended on the old 28 cap is now off:**
  - HUD, music intensity, wind ambience and `SPEED_PEAKS` [16, 20, 24] were tuned against 28. They clamp, so nothing breaks, but 28–40 is not differentiated.
  - Missions M06 and speed:peak are now easy.

### Remaining work
- **Camera/Environment:** oversize the sky plane and parallax so the camera can zoom out modestly (about 0.8) during high air.
- **Feedback:** a "PARFAIT" cue from `lastLaunch.perfect` and an optional "now" cue from `crestWindow`; a deeper crouch and sand spray while `state.pumping`; landing boost feedback from `lastLandingBoost`.
- **LevelDesign/Story:** optionally pass `faceSlope` / `perfect` in `Story.tapCeiling` so crest memories follow the new runtime tap.
- **Progression:** rescale `SPEED_PEAKS` and the speed missions to the 5–40 range.
- **Procedural terrain wave:** rerun the rhythm bot (`journey-features` "ideal rhythm") on new profiles. It is deterministic, but its landing planner is a heuristic, so a big terrain change may need its level choice revisited.
- **Browser playtest:** check feel, coyote at speed, ramp dives and 3 s airs on desktop and portrait.

---

## H2-005 / GAME-028 — rising ground resolves as a landing (ISS-022), R1 wave, 2026-09-25

Task: an airborne rider could be overtaken by a rising slope: 0.6–1.1 u inside the terrain, then a 1.34 u snap on landing. It is reproduced in arches-de-lune: lower route, act 1, tap at x≈341, and an offline sweep finds it in every level. The fix makes rising ground resolve as a landing with no visible snap, and must not break any of these:
- skyway landings and crossings;
- the lower-route decision (`skipSkywayRamp`);
- the short jump near the fork;
- landing classification (clean/ordinary/difficult/wipeout);
- the combo;
- coyote time.

Game feel over realism. One physics system: the runtime and the tests call the same pure functions.

### Changes
1. **Contact is positional** (`WorldSequence.js` `landingRoute`). The `velocity >= 0 → null` early exit is removed. If the ground rises above the rider's feet (y ≤ ground + .45), that is a landing even while vy > 0.
   - The upper deck keeps its one-way swept rule: it only catches a rider who was above it at the previous step. It now also does so while rising, which is the case where the deck or ramp rises faster than the rider.
   - `skipSkywayRamp` handling is unchanged.
   - The `velocity` argument is kept for call compatibility and is ignored.
   - The rider is therefore never integrated below a surface. The landing correction is at most one step of relative travel: rider |vy|·dt plus the surface rise over the step.
2. **A jump always separates from the slope** (`launchVelocity`, `launchSpeed`, `JUMP_MIN_LIFT = 6`, `JUMP_LOOKAHEAD = .1` in `WorldSequence.js`).
   - Contact alone would swallow jumps on steep climbs: the terrain's climb rate (slope × speed) reaches 6–13 u/s in normal grounded play, against a tap impulse of about 10. The sweep measured 0.04 / 2.20 / 3.92 / 1.42 % of launches landing within 0.1 s (dunes / canyon / oasis / arches).
   - The launch is now `max(historical impulse, max(0, slope, slopeAhead) × launchSpeed + 6)`. `slopeAhead` is read 0.1 s ahead, so the foot of a terrace counts as a climb.
   - The historical impulse is bit-identical on flat ground, downhill and gentle climbs. Only steep climbs get the lift. The maximum clearance above the ground in the sweep is unchanged (12.5 / 15.2 / 17.6 / 10.5 u), so there are no new giant airs.
3. **`runtime/Simulation.js`**:
   - `jump()` uses `launchVelocity` / `launchSpeed` through a small `launchSlope(state, x, route)` helper. The look-ahead is evaluated on the launch route, so the skyway uses the deck profile.
   - The airborne branch of `step()` is unchanged: it already snaps to the contact returned by `landingRoute`.
   - No new per-step allocation. `jump()` does one extra slope evaluation, per jump only.
   - Import bumped to `WorldSequence.js?v=10`. This is needed for the new exports: a stale v9 would be a missing-export crash.

Behavior by case:
- **Classification and combo:** logic untouched. A rising contact is an ordinary landing unless the rider is mid-flip. A flip interrupted by a visible rising slope now resolves as difficult or wipeout; before, it finished underground.
- **Skyway exit roll-off and coyote:** unchanged code. A roll-off onto rising ground now touches down on the next step instead of sinking. It is still one ordinary landing, as before.

### Files modified
- `MudBlazorWebAppJeremyEtu.Client/wwwroot/js/journey/WorldSequence.js`
- `MudBlazorWebAppJeremyEtu.Client/wwwroot/js/journey/runtime/Simulation.js`
- `MudBlazorWebAppJeremyEtu.Client/tests/journey/journey-core.test.mjs`
- `.opencode/notes/agents/physics.md`

### Dependencies / coordination
**GameDirector** must do the cache-bust cascade. Every changed URL is bumped in every importer, per architecture.md "Rules for parallel work".
1. `WorldSequence.js?v=9 → ?v=10` in `Terrain.js`, `Environment.js`, `Landmarks.js`, `Scenery.js`, `runtime/Track.js`, `runtime/Hud.js`, `runtime/Camera.js`, `runtime/Diagnostics.js` and `runtime/World.js`. `runtime/Simulation.js` is already at v=10.
   - Until this is done, the browser loads two WorldSequence instances. That is harmless (pure functions plus a deterministic phrase cache) but against the rule.
2. The files touched in step 1 now change, so bump them in turn:
   - `Terrain.js?v=7→8` in `Track.js`;
   - `Environment/Landmarks/Scenery` in `World.js`;
   - `Track.js` in `RiderPose/Simulation/State/World`;
   - `Hud/Camera/Diagnostics/World` in `Render.js` and `Pages/Journey/Journey.razor.js`.
3. `Simulation.js?v=1→2` in `runtime/Render.js` and `Pages/Journey/Journey.razor.js`.
4. `Render.js`, `RiderPose.js` and `State.js` in their importers, then `Journey.razor.js?v=75→76` in `Journey.razor`.
5. Merge with whatever the other R1 agents bumped.

Other agents:
- **GameplayAgent:** `Combo.js` is untouched. `classifyLanding` is called exactly as before. Rising contacts are ordinary unless the rider is mid-flip.
- **CameraAgent / UiAgent:** the steep-climb lift can raise the rider higher above the launch point, but not higher above the ground. The Y clamp of 14 was not revisited.
- **QA helper scripts** in `$TMPDIR/opencode/qa-final-shots` import `WorldSequence.js?v=9`.
- **Future grind and glide surfaces** (research/mechanics.md §swept contacts) should reuse `landingRoute`'s positional rule: contact whatever the vy sign, and one-way surfaces checked against the previous step.

### Game Design References (for game-design-references.md; GameDirector to copy)
- **Celeste** ([official site](https://www.celestegame.com/)), "super-tight" controls. What is documented: the promise of precise, trustworthy controls. My inference: collision must never contradict the image, so the rider is never inside solid ground, and an input always produces its announced effect. The site does not document the internals.
- **Alto's Odyssey** ([official site](https://altosodyssey.com/), fetched 2026-09-25), a flowing sandboarding game. What is documented: the page only has a trailer, awards and press quotes such as "Meditation in motion". It does **not** document the controls. The one-touch jump on dunes comes from general knowledge of the series and is not verified here. My inference: jumps on slopes must feel consistent relative to the slope under the board. A tap that "does nothing" on a climb reads as a dropped input.
- **Application:**
  - Resolve rising contact as a landing, which is collision honesty.
  - Guarantee a minimum lift relative to the climb. That gives a predictable hop and keeps the historical impulse wherever it already worked.
  - Expected experience: jumping at the foot of a terrace makes a short arc that lands on the step face, with no clipping and no pop-up. Taps on steep climbs always hop.
- **Performance impact:** none on the hot path.

### Tests performed
**Syntax, unit tests and build:**
- `node --check` passes on `WorldSequence.js`, `runtime/Simulation.js` and `tests/journey/journey-core.test.mjs`.
- `npm run test:journey`: **107/107 pass** across all 6 test files. No failures from other agents' suites at run time.
- `journey-core`: 31/31. Four tests are new (listed below). Two existing ones were updated:
  - `landingRoute(…, ground + 1 → ground + .3, vy 6)` now expects `'ground'`, and a rising rider clear of the ground still expects `null`.
  - The arches elevated-relic reachability test now uses `launchVelocity` / `launchSpeed` instead of a restated formula. It still passes.
- `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release`: **0 warnings, 0 errors**.

**New tests** (`flight()` mirrors `jump()` and the airborne branch of `step()` using the same pure functions; a `legacy` flag replays the pre-fix rules so the sweeps cannot be vacuous):
1. **ISS-022 repro, arches x=339–343:** speeds 7.2–16, 60 ms tap (charge .11). It lands on the ground route with no penetration, the correction is at most one step, the air time is ≥ 0.25 s and rising contacts are exercised. The legacy rules sink more than 0.5 u.
2. **Airborne sweep, all 4 levels:**
   - Ground launches: 960 x positions × 7 speeds (7.2–28) × 4 charges.
   - Deck launches: 3 acts × deck positions × 4 speeds × 3 charges.
   - Checks: penetration ≤ 1e-9; landing correction ≤ one step of relative travel and ≤ 0.4; no flight shorter than 0.1 s; fewer than 0.5 % of flights under 0.25 s; more than 50 rising contacts per level; skyway landings still happen; the legacy rules fail (> 0.5 u).
   - Runtime is about 2 s.
3. **Skyway exit roll-off and coyote jumps:** 12 acts × 4 speeds, a coyote jump from every airborne step of the 0.13 s window, charge 0 and 1. No penetration, correction at most one step, and every coyote jump reads as a hop.
4. **Launch lift:** identical to the historical impulse on flat, downhill and slope-0.1 ground, and never below climb + `JUMP_MIN_LIFT`.

**Offline probe numbers** (same pure code; x∈[0,1200) step .5, speeds 7.2–28, charges 0/.5/1):

| Metric | dunes | canyon | oasis | arches |
| --- | --- | --- | --- | --- |
| Before: max airborne penetration (u) | 2.02 | 3.60 | 5.00 | 3.81 |
| Before: max landing snap (u) | 2.08 | 3.71 | 5.08 | 3.81 |
| After: airborne penetration (u) | 0 | 0 | 0 | 0 |
| After: max landing correction, ground launches (u) | 0.27 | 0.34 | 0.33 | 0.33 |
| After: max landing correction, deck launches (u) | 0.27 | 0.36 | 0.33 | 0.32 |
| After: flights under 0.25 s (of 35,840) | 46 | 49 | 31 | 1 |

After the fix, the landing correction equals exactly one step of relative travel in every case (max 0.36 u, at 28 u/s). The shortest flight is 0.108 s, only at 28 u/s when jumping from under the fork ramp: the visible ramp catches the rider.

**Browser check** (Chromium; Release build run in Development on port 5261 only, PID 16477, stopped by PID):
- `/journey?debug` in arches. Held Space through the act-1 fork: route `ground`. Then a 60 ms tap at x≈340.
- Samples [x, y, ground + .45, grounded, vy]:

  | x | y | ground + .45 | grounded | vy |
  | --- | --- | --- | --- | --- |
  | 340 | −4.60 | −4.66 | F | 10.4 |
  | 343 | −3.05 | −3.88 | F | 6.7 |
  | 345 | −2.04 | −2.76 | F | 2.1 |
  | 346 | −1.96 | −2.10 | **T** | 0 |

  The rider lands on the rising step while still rising, with a +0.08 lift.
- Then a 45 s tap soak with varied charges: 4,776 frames, 2,391 airborne, **0 frames below the terrain**, 32 landings, maximum per-frame lift at landing 0.11, 60 fps, no errors.

### Potential regressions
- **Flips into a visible rising slope** now end as difficult or wipeout instead of completing underground. This is honest collision, but players who relied on flipping through terraces will see more imperfect landings.
- **Steep-climb jumps are higher in absolute y.** They get extra vy (at most +14 u/s in the stress sweep, +6–10 at realistic speeds). The height above the ground is unchanged, but the climb rate at the crest carries over, so crest launches go further. Launches affected: 6.3 / 14.3 / 16.6 / 8.1 % of the uniform sweep. Only those slopes are affected; 5–17 % of grounded time in real play has a climb rate above 4 u/s.
- **Jumping from the ground under the entry ramp** just after the fork (lap-local > 66, when `skipSkywayRamp` has cleared) can now be caught by the rising ramp and put the rider on the upper route. Before, the rider passed through the ramp.
- **Earlier landings on rising ground** start the combo's grounded grace tick slightly earlier.
- **Pickup windows:** elevated-relic windows are unchanged (their test passes). Upper-route pickups reached by passing through rising terrain are no longer possible, which was a bug.

### Remaining work
- GameDirector: the cache-bust cascade above.
- QA: longer live sessions in canyon and oasis (steepest climbs, largest lift) at high speed. Check crest launches against the camera Y clamp, and the feel of flips cut short by terraces.
- Possible polish, not done: sub-step contact interpolation would reduce the ≤ 0.36 u one-step landing correction at extreme speeds. It is not visible at 60 fps in the soak (max lift 0.11).
- The skyway roll-off keeps the y of the last deck step. It can start a few mm under the ground, absorbed on the next step. A clamp could be added if grind rails reuse the roll-off.

---

## Earlier task (cycle 4): grounded-entrance `skipSkywayRamp` regression test

Task: Add deterministic regression coverage for the director's grounded-entrance `skipSkywayRamp` retention. Test only; do not edit the shared runtime or `WorldSequence.js`.

Changes: Added one all-biome journey-core test using real levels, `terrainHeight`, `landingRoute`, and `routeDecision`. A short pre-fork jump at 120 Hz lands inside the entrance; subsequent grounded steps keep the lower route while jump intent remains set, then clear it after the entrance. The unjumped counterpart switches to the skyway inside the entrance and stays there. Uses a simplified fixed-step trajectory, not an alternative production physics system.

Files modified: `src/MudBlazorWebAppJeremyEtu.Client/tests/journey/journey-core.test.mjs`; `.opencode/notes/agents/physics.md`.

Dependencies: GameDirector/GameplayAgent retains `skipSkywayRamp` through grounded entrance steps in `Pages/Journey/Journey.razor.js`. Existing pure route functions in `WorldSequence.js` and level geometry in `Terrain.js` are unchanged. This test checks the intent lifecycle against those functions, not browser input handling.

Tests performed: `npm run test:journey` from the client directory: 26 passed, 0 failed (final run). No failures encountered.

Potential regressions: Fixed-speed, simplified jump steps do not prove production launch charge/speed, coyote timing, air control, landings' scoring/feedback, or high-speed entrance behavior. The test deliberately isolates the grounded entrance decision from rendering and the live loop.

Remaining work: Browser-playtest lower and upper lines at varying speeds and across all biomes, including seams, slopes/ramps, coyote releases, air control and imperfect/perfect landings; coordinate any runtime corrections with GameplayAgent rather than adding a second physics system.
