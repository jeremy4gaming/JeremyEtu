# CameraAgent

## Horizons 3.0 — wave V6b: landing prediction mirrors the runtime; big-air caps for V6 speeds (ISS-043), 2026-09-26
### Task
GameplayAgent V6 changed the air game:
- « plongée »: an air press made less than 0.75 s before touchdown dives, with gravity ×1.5 past a grab tap;
- new pump constants;
- a Libre start speed of 12;
- a storm retune.

Two camera tests failed after that:
- « ballistic landing prediction »: p90 0.088 against a threshold of 0.08;
- « big airs … landing zone in frame »: desktop surface at 1.031 of the view height, 1 s before touchdown of a 4.5 s air (`aube-retrouvee#1`).

Goals: fix `predictLanding` to match the runtime, reusing its pure functions, and fix the framing without loosening thresholds.

### Root cause
1. **The prediction was an approximation of the runtime, not a mirror.** It differed in five ways:
   - It stepped at 1/15 s instead of the runtime's 1/120 s. Semi-implicit Euler at the coarser step sits ≈ 0.6 u·s⁻¹ × t lower.
   - It used a constant speed and gravity. The runtime applies air drag and a cap ease every step, and re-evaluates `airGravity(speed)`.
   - It had its own deck rule (vy < 0 and "was above the deck", at the current x), where the runtime uses `landingRoute`:
     - `landingRoute` reads the previous-x deck profile;
     - it catches on the rising entry ramp, whatever vy is;
     - it honours `skipSkywayRamp`;
     - it catches on a deck gap's far edge.
   - It stopped at 5 s, while V6 Flow-speed skyway airs reach 5.6 s.
   - It ignored Flow ending mid-air: the cap bonus drops and the speed eases down.
   - The dive gravity (×1.5) was absent.
2. **The framing failure was not the prediction.** With the mirrored prediction, `aube-retrouvee#1` is predicted to the step and the failure remains. It is geometry: V6 Flow-speed airs outgrew the V4 zoom caps.
   - Desktop: 1 s before touchdown the rider is 21.9 u above the landing. With the rider kept ≥ `AIR_TOP_HARD` (.30, the HUD row) and the ground ≤ `AIR_GROUND_HARD` (.97), that needs 21.9 / 0.67 ≈ 32.7 u of view. The cap was 26 × 1.15 = 29.9 u.
   - Compact 844×390: 0.75 s before touchdown the clearance is 17.6 u, which needs 26.2 u. The cap was 24.9 u, the V4 overshoot on the readability-floor max.

### Changes (`runtime/Camera.js`)
- **`predictLanding` mirrors `Simulation.js`'s airborne branch** (`:366-440`), per 1/120 s step (`LAND_DT`, `:116`):
  1. `nextTravelSpeed(speed, 0, false, dt, false, travelProfile(mode), capBonus)`. The Flow cap bonus lasts `flow.timeLeft`.
  2. `x += speed·dt`.
  3. Gravity is `airGravity(speed)`, × `DIVE_GRAVITY` when `state.diving && state.pressed` and the hold is past `GRAB_TAP` (imported from `Features.js`). A held dive is assumed to continue.
  4. `vy −= g·dt`, `y += vy·dt`, and the runtime's own `prevY` expression.
  5. Contact comes from the runtime's **`landingRoute(...)`**, called with `previousX`, `previousGroundHeight` and `skipSkywayRamp`. Over a chasm, only its pit floor counts, as in the runtime's fall.
  - Rails and rock collisions are not predicted.
  - The horizon grows from 5 s to 7 s (`LAND_STEPS = 840`).
  - **Cost:** the track is queried every `LAND_PROBE = 4` steps. A probe that ends near a surface (0.2 u), or crosses a gap boundary, re-runs those 4 steps with the exact per-step contact test.
  - No allocation (module scratch objects). Measured **10.5 µs per call** (Node, M3 Pro, 70 k airborne calls).
- `DIVE_GRAVITY = 1.5` (`:119`) mirrors `Simulation.DIVE_GRAVITY`, which lives in a module with side effects. A test pins them equal.
- **Big-air zoom cap** (`AIR_OVERSHOOT = 1.3`, `AIR_MIN_PX_PER_UNIT = 14.5`, `airViewCap`, `:78-94`; follow `:716-729`).
  - Only the big-air need may pass `max × VIEW_OVERSHOOT`, up to `min(max × 1.3, stage height / 14.5)`:

    | screen | new big-air cap |
    | --- | --- |
    | desktop | 33.8 u (21 px/u) |
    | 844×390 | 26.9 u (14.5 px/u) |
    | portrait | 29.9 u (unchanged) |

  - Flow, storm and punch still stop at `max × VIEW_OVERSHOOT`. Whenever the air need is ≤ that, the result is bit-identical to V4.
  - Justification for the 14.5 px/u transient floor: at 26.9 u on a 390 px tall screen the rider is still 6.3 % of the screen height, more than desktop's 5 % at its widest. It applies only while airborne, and only as far as the air needs. The HUD limits `AIR_TOP_HARD` / `AIR_GROUND_HARD` are unchanged.

### Tests (`tests/journey-camera.test.mjs`)
- **« zoom stays inside its bounds »:** the cap is now `airViewCap`. This follows the new design constant, not a looser tolerance: it also asserts cap ≤ max × 1.3 and cap = max × 1.15 or ≥ 14.5 px/u.
- **Sky / parallax / shadow coverage and the balloon sweep:** both also run at `airViewCap`.
- **« ballistic landing prediction »:** thresholds **tightened** from p90 < 8 % / median < 3 % to **p90 < 1 % / median < 0.2 %**. Measured on the crest bot: median 0, p90 0.36 %, p99 0.47 %, worst 0.45 %; was p90 8.8 %.
- **New « held plongée dives land where predicted »:**
  - A scripted policy over the real `Simulation.step` holds in the dips, releases on the climbs (a jump), and presses late in the air to dive, holding until touchdown. It runs over 5 levels.
  - Result: **68 held dives, worst landing error 0.000 u** (the assertion allows one step, ≤ 0.45 u).
  - Rails, rock hits and wipeouts are excluded, as they are not ballistic.
  - `Cam.DIVE_GRAVITY === Sim.DIVE_GRAVITY`.
- **« big airs »:** unchanged thresholds (landing ≤ 1.0 over the last 1 s, or 0.75 s on 844×390; rider ≥ .29). It now passes on desktop, portrait and 844×390.

### Results
- `node tools/journey-versions.mjs`: up to date.
- `npm run test:journey`: **437/437** (436 plus the new dive test).
- ESLint on the touched files: clean.
- `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release`: 0 warnings, 0 errors.
- No browser session (per brief).

### Potential regressions
- In the final descent of the biggest Flow airs, desktop can zoom out to 33.8 u.
  - The sun shadow box stays capped at ±26 u, so shadow edges may show at the far left/right for ~1 s. The sky and parallax cover every zoom (tested).
  - The rider is smaller for that moment (21 px/u).
- On 390 px tall phones the widest air view is 14.5 px/u (transient).
- A dive press that is released after the grab tap but before touchdown gets a slightly early prediction until the release. The next frame corrects it.
- Airs over 7 s (thermal glides are predicted separately) fall back to the ground at 7 s ahead.

### Coordination
- **GameplayAgent:** if the air step, `DIVE_GRAVITY`, `GRAB_TAP` or `landingRoute` change again, the mirror must follow. The dive-constant pin and the tightened ballistic test will flag it.
- **UiAgent:** the big-air view is wider only for about 1 s. The HUD limits (rider ≥ .30 from the top) are unchanged.

---

## Horizons 3.0 — wave V6 polish: portrait storm readability (ISS-036) and the dunes balloon (ISS-041), 2026-09-26
CameraAgent, with VFX authority over the storm for this task. Paths are relative to Client `src/MudBlazorWebAppJeremyEtu.Client`.

### Task
- **ISS-036 (medium).** In portrait 390×844 the storm is barely readable before the catch. At last chance only an orange left-edge tint shows (`catch390-last.png`).
  - Measured in the V5 rig: the wall is **0 px** on screen at danger 0.6 and 0.9. The front sits 48 u and 12 u behind the rider, and the portrait view is only ≈ 11 u wide.
  - Make the threat readable without hurting look-ahead:
    - a portrait framing bias proportional to danger;
    - a left-edge plume that reaches into frame;
    - dust overtaking the rider from danger 0.6.
  - Constraints:
    - Keep the V4 rule: nothing covers the rider before the catch.
    - Respect reduced motion and the effects tier.
    - Read `state.storm.active === false` (the grace period, GameplayAgent V6) as danger 0.
- **ISS-041 (info).** Since the V4 zoom-out, the dunes hero `DesertBalloon` is often cut at the top edge and reads as a floating rock (`catch1280b-w2.png`, `catch1280b-last.png`).

### Changes
**1. Portrait storm framing** (`runtime/Camera.js:107-117`, follow `:620-640`).
- New `STORM_FRAME_PORTRAIT`, selected by `stormFrameFor(layout)`:

  | parameter | desktop / compact (unchanged) | portrait |
  | --- | --- | --- |
  | danger ramp | 0.55 → 0.95 | 0.50 → 0.92 |
  | rider x shift (≤ band right − .03) | +0.10 | +0.18 |
  | pull-back | ×1.05 | ×1.10 (25.3 u ≤ 26.45 overshoot; 33 px/u > 18 floor) |

- The danger comes from `VfxRules.stormDanger`: it is 0 without a storm and during the grace (`active === false`), and 1 when caught. The framing is also off while `active === false`.
- New: the storm framing **holds through the 0.8 s engulf** (caught, still running). Before this, the rider drifted back left while the sand swept in.

**2. Storm presence in narrow frames** (`VfxRules.js:100-175`, `runtime/StormFx.js`).
- **Plume, the core change.** Two screen-anchored quads are slotted by depth into the existing storm-body mesh (`STORM_QUADS`, `StormFx.js:38-43`). They use the **same material and the same draw call: +0 draws, +0 pipelines.**
  - The body shader gains one attribute, `stormC` (ground offset, strength, height scale, noise frequency). It is `(0, 1, 1, 1)` for the V4 layers, so the wall is unchanged.
  - `writePlume` (`StormFx.js:331`) rewrites 8 vertices and 2 small attributes per frame, with no allocation.
  - Geometry comes from `stormPlume(danger, layout, viewWidth, riderOffset)` (`VfxRules.js:142`):
    - The reach is 6 % → 30 % of the view width (ease-out from danger 0.5 to 0.95), scaled ×0.75 on desktop, ×0.85 on compact and ×1 on portrait.
    - Tendril wobble and softness scale with the view width.
    - **Back quad** (z −1.6, behind the rider, so the depth test keeps the rider on top): its density-0.5 contour stays ≥ 0.9 u left of the rider.
    - **Front quad** (z +2.4, a low sand band in front of the dunes, from danger 0.6): the **whole quad ends ≥ 1.7 u left of the rider**. This is the same guarantee as the V4 veil, and it is tested.
- **Vignette clear of the rider.** Before the catch, the overlay's edge darkening now stops 1.2 u + wobble left of the rider (`stormVignetteReach`, uniform `clear`). The V4 0.46-width reach used to tint portrait riders at x ≈ 0.2–0.4. The engulf is unchanged.
- **Overtaking dust.** From danger 0.6, up to 40 % of the storm streaks run from the left edge to 0.35 of the view width *past* the rider. They stay at z ≤ 0.5 < rider z, so they are behind it in depth (`stormOvertakeCount`, `StormFx.js:261-300`).
  - Reduced motion: no overtaking.
  - Reduced tier: the streak count is halved, as before.
- **Grace.** Plume, streaks and vignette all use `stormDanger`, so the grace draws 0 storm objects.
- **Reduced motion and tier.**
  - The plume uses the body's slowed noise time (×0.35) and no bob.
  - The reduced tier keeps the plume (detail octave 0) and drops the far layer as before.
- **`forceSinglePass` on the body material** (PerformanceAgent V6 note): a transparent DoubleSide material rendered in 2 passes. This saves 1 draw while the storm shows.

**3. Dunes balloon** (`Scenery.js:17-50`, `:396-403`, `:423-437`; `runtime/World.js:792-793`).
- Scale 1.75 → 1.4, altitude +6 → +4.6 (`BALLOON`). The envelope top is ≈ 10.7 u above its ground instead of ≈ 13.6 u, which was above the resting 18 u view.
- **Sky band.** `skyBandLift(camera, y, z)` gives each frame a soft clamp: a C¹ exponential knee over the last 5 % of the view height. It keeps the envelope top ≥ 10 % of the view height under the top edge, clear of the SON / PAUSE row, at every zoom, aspect and camera height.
  - It only lowers the balloon, which reads as parallax on a distant object.
  - Photo mode passes `null`, which keeps the last lift, so a photo pan never drags the balloon along.
- `animateScenery(chunks, elapsed, camera)` has a new optional argument. `World.animateWorld` passes `state.photo?.active ? null : state.camera` (one line, shared runtime).

### Measurements (camera rig: scripted rider, storm held at the gap, 6 s steady state)
| screen | danger | V5 rider x / storm on screen | V6 rider x / storm on screen | route ahead V5 → V6 |
| --- | --- | --- | --- | --- |
| portrait 390×844 @12 u/s | 0.6 | 0.200 / 0 px | 0.222 / 54 px (plume) | 8.5 → 8.4 u |
| portrait 390×844 @12 u/s | 0.9 | 0.298 / 0 px | 0.381 / 116 px | 7.8 → 7.2 u |
| portrait 390×844 @24 u/s | 0.9 | 0.289 / 0 px | 0.373 / 115 px | 7.9 → 7.3 u |
| portrait 360×800 @24 u/s | 0.6 / 0.9 | 0.200 / 0 px; 0.289 / 0 px | 0.212 / 45 px; 0.373 / 106 px | 8.3 → 8.3; 7.7 → 7.1 u |
| desktop 1280×720 @24 u/s | 0.6 / 0.9 | wall 0 / 183 px | plume 149 px / wall 183 px, plume 285 px | 29.7 / 31.2 u (unchanged) |

- The look-ahead cost is ≤ 15 % against the calm frame (≥ 7.0 u ahead). The `#hz-hazard` cue still covers anything beyond the edge.
- Desktop and compact framing are unchanged: the desktop wall is on screen for 100 % of last chance, as in the existing test.

### Files modified
- `wwwroot/js/journey/runtime/Camera.js`: portrait storm frame, `stormDanger` / grace, hold through the engulf.
- `wwwroot/js/journey/VfxRules.js`: `stormDanger`, `STORM_PLUME` / `stormPlume`, `stormVignetteReach`, `STORM_OVERTAKE` / `stormOvertakeCount`.
- `wwwroot/js/journey/runtime/StormFx.js`: plume quads, `stormC`, vignette clear, overtaking streaks, `forceSinglePass`.
- `wwwroot/js/journey/Scenery.js`: `BALLOON`, `skyBandLift`, camera-aware `animateScenery`.
- `wwwroot/js/journey/runtime/World.js`: one line (`animateScenery` camera argument).
- Tests:
  - `tests/journey-camera.test.mjs`: +3 V6 tests.
  - `tests/journey-camera-rig.mjs`: fake-camera quaternion; Object3D / Group stubs for Scenery.
  - `tests/journey-particles.test.mjs`: +1 V6 rules test; the runtime smoke now covers grace, plume, rider clearance, overtaking and reduced motion.
- `?v=` hashes via `tools/journey-versions.mjs`.
- Docs: this file, `vfx.md`, `.opencode/notes/issues.md` (ISS-036, ISS-041), `.opencode/notes/progress.md`.
- Not touched: `Environment.js`, `TimeOfDay.js` (no change needed: the sky refit and parallax already cover every zoom), `Landmarks.js` and `Journey.razor.js` (hashes only).

### Dependencies / coordination
- **GameplayAgent:**
  - `storm.active` is read, never written.
  - Two camera suites fail with V5 camera logic too, which I verified by reverting my Camera edits: « ballistic landing prediction » (90th percentile 0.088–0.105 against < 0.08) and « big airs … landing zone in frame » (desktop 1.031, `aube-retrouvee#1`, a 4.5 s air). Both follow the in-flight `Simulation.js` / terrain changes. The prediction uses `WorldSequence.airGravity(speed)` at constant speed. If the air model changed (gravity, speed in the air, launch), `Camera.predictLanding` must mirror it. Please ping me.
- **UiAgent:**
  - The HUD storm strip (ISS-038) and the plume use the same grace rule.
  - Portrait riders now sit at x ≤ 0.42 at high danger. This is still inside the band, so the band contract is unchanged.
- **PerformanceAgent:** storm draws are unchanged (the plume shares the body draw), and the body is 1 pass instead of 2. No browser GPU measurement was taken.
- **GameDirector:** the `World.js` line and the `Scenery.animateScenery` signature (the new argument is optional and backward compatible).
- **ArtDirection:**
  - The balloon is smaller, lower and parallax-clamped.
  - It still passes behind zone A (top-left panel) on desktop for ≈ 1 s per act. A fade under zone A would need a per-instance material clone (+1 pipeline) and was left out.
  - The envelope asset has no ropes between basket and envelope.

### Tests performed
- `node tools/journey-versions.mjs`: updated, then up to date.
- `node --test tests/journey-particles.test.mjs`: **18/18**.
- `tests/journey-camera.test.mjs`: 16/18. Every V4 and V6 camera test passes. The 2 failures are the Simulation-driven suites above; they fail identically with the V5 camera logic.
- `npm run test:journey`, final run: **433/436**.
  - Failing: the 2 camera suites above, plus « bot survival … passive < holding ≈ human … ». That third one is GameplayAgent's test, renamed and edited during this session.
  - Earlier runs in this session gave 424/431 and 430/432 while GameplayAgent's grab / glide / flow / obstacle suites were red. They are green now.
  - None of the failures touch my files.
- ESLint (`no-undef`, `no-unused-vars`) on the touched files: clean.
- `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release`: 0 warnings, 0 errors.
- **Browser** (`ASPNETCORE_URLS=http://localhost:5298 dotnet run --no-launch-profile …`, `playwright-cli` Chromium WebGPU, `/journey?debug`, a passive Libre run on the dunes; server stopped afterwards). Screenshots are in `$TMPDIR/opencode/journey-qa/`:
  - `v6cam390-d60.png`, `-d75`, `-d85`, `-last.png`, `-engulf-0.png`, `-hold.png` (portrait): at 0.6 a sand column is at the left edge; at last chance the rider is at ≈ 0.38 with ≈ 110 px of plume behind, and the rider is never covered.
  - `v6cam1280-d60/-d75/-d85/-last.png` (desktop): the plume is at the edge at 0.6–0.75. At last chance the real wall shows plus overtaking streaks past the rider.
  - `v6cam1280-balloon-1…6.png`: the balloon is whole (envelope and basket) under the top HUD row.
  - Console: 0 errors, 0 warnings.
  - `forceSinglePass` was added after the browser pass and is not re-shot. `Ghost.js` uses the same flag, browser-verified by PerformanceAgent.

`tests/journey-camera.test.mjs` V6 checks:
- **Portrait storm:**
  - 390×844 and 360×800 at 12 and 24 u/s: storm on screen ≥ 0.11 × width at danger 0.6 and ≥ 0.26 × width at 0.9.
  - Rider shift ≥ +0.01 / +0.15, inside its band.
  - Route ahead ≥ max(6.8 u, 0.82 × calm).
  - The front plume quad ends ≥ 1.7 u left of the rider.
  - The portrait shift is > desktop + 0.03.
  - Compact / desktop presence ≥ 0.08 / 0.15 × width, and the desktop wall shows at last chance.
- **Grace:** at `active: false` and danger 0.95, framing and zoom equal the calm frame, with no punch.
- **Balloon:**
  - The chunk's balloon carries `float`, `top` and `lift`, and its natural top is ≤ 11 u over its ground.
  - Sweep on 8 screens × 4 zooms (rest → max × overshoot) × camera heights ±16 u × 3 bob phases: the envelope top is always ≥ the 10 % margin, and the lift is continuous.
  - Photo (`null`) keeps the lift.
  - Real `tricks` bot on seeded dunes on desktop, portrait, compact 844×390 and ultrawide: the balloon is in view on > 60 frames and never cut.

`journey-particles` V6 checks:
- `stormDanger` rules: grace, Voyage/Zen, caught, legacy shape.
- The plume is monotonic, strong at 0.6 and layout-scaled.
- Exhaustive depth contract over widths, offsets and dangers.
- Vignette reach and overtake counts.
- Runtime smoke:
  - grace = 0 draws;
  - plume via the body mesh with the wall off screen;
  - every z > rider vertex ≤ rider − 0.5 u;
  - vignette clear;
  - overtaking streaks present but behind the rider;
  - none under reduced motion;
  - 0 three objects per frame.

### Potential regressions
- The plume is screen-anchored. It is a *feeling* of the storm, not its true position: at danger 0.6 the front is still 48 u away. The HUD meter keeps the true gap.
- At danger ≥ 0.8, portrait riders sit ≈ 0.38 into the frame: about 1 u less route ahead. Hazards are still cued.
- The plume back quad is drawn in the sky above the dune line. Under strong night grading it darkens (`tint`), like the body.
- The balloon lift moves with camera shake when clamped (≤ 0.09 u), and it can sit behind zone A on desktop.
- The TSL `stormC` attribute and the per-frame attribute uploads were browser-checked on WebGPU only, not on WebGL2.

### Remaining work
- Re-run the two camera suites once GameplayAgent's Simulation edits settle, and realign `predictLanding` if the air model changed.
- Phone GPU timing of the plume (≈ 0.25–0.35 screens of extra transparent fill in portrait at 0.9).
- Optional: a zone-A-aware balloon fade, and rope detail in the balloon asset (ArtDirection).

### Game Design References (for game-design-references.md; GameDirector to copy)
1. **Temple Run / Subway Surfers** (chaser genre, via gameplay.md V3; general knowledge):
   - The pursuer is shown on screen right behind the runner when it closes in, and hidden when the runner is safe.
   - Applied: the plume and overtaking dust show only above danger 0.5, and the grace draws nothing.
2. **Ori and the Blind Forest** ([Wikipedia](https://en.wikipedia.org/wiki/Ori_and_the_Blind_Forest), fetched 2026-09-26):
   - Documented: its « escape sequences » were singled out by reviewers as « difficulty spikes » and « needlessly punishing » (GamesRadar, Game Revolution).
   - Inference (general knowledge of the sequences): the rising threat is framed at the screen edge behind Ori while the route ahead stays visible.
   - Applied: the threat is made **readable** (plume, dust, framing), never covering the rider, and it keeps ≥ 82 % of the look-ahead, so a catch always reads as fair.
3. **Itay Keren, "Scroll Back"** ([Game Developer](https://www.gamedeveloper.com/design/scroll-back-the-theory-and-practice-of-cameras-in-side-scrollers), as cited in the V4 report):
   - Documented: lerp smoothing can hide incoming threats until the last minute; shake conveys « an action that's more powerful than the player ».
   - Applied: the danger-proportional forward focus is *shifted toward the threat*, the framing holds through the engulf, and shake stays reserved for last chance.
4. **Alto's Odyssey** ([official site](https://www.altosodyssey.com/); general knowledge of its sandstorm weather):
   - Weather reads through screen-scale sand and haze more than through a single object.
   - Applied: the plume is screen-anchored and scales with the view width, so it reads the same on every aspect ratio.

### Application to our game
- **Problem:** in an orthographic side view, an 11 u wide portrait frame can never contain a wall that is 12–48 u behind the rider. A distant decor prop (the balloon) that is only partly in frame reads as noise.
- **Principles:**
  - Signal the threat in screen space, proportionally, before the true front can be seen.
  - Bias the framing toward the threat in the narrow layout only.
  - Never cover the rider.
  - Keep decor whole or out of frame.
- **Expected experience (portrait):**
  - From « tempête proche » a sand column grows on the left edge.
  - At « elle gagne » the rider slides toward the centre, and dust passes them.
  - At last chance the storm fills a third of the frame behind the rider.
  - The dunes balloon is always a whole balloon floating under the HUD.
- **Performance:**
  - +0 draw calls and +0 pipelines (the plume shares the body draw); −1 pass (`forceSinglePass`).
  - Per frame: ~40 float writes and 3 small attribute uploads while the plume shows, and one `exp` per balloon.
  - No allocation per frame (tested).

---

## Horizons 3.0 — wave V4 « Flow »: dynamic orthographic framing, 2026-09-26

### Task
Before V4 the play camera had a fixed height: 18 u on desktop and 17.25 u in portrait. Its look-ahead lean was capped for 40 u/s. That produced four problems:
- Flow now reaches 52 u/s, and a perfect jump at 40 u/s peaks about 16 u above the ground. Only about 9 u below the rider was visible (physics.md V1).
- Chasms and rocks arrived late, and portrait showed about 5 u ahead (world.md V2, ISS-023).
- A chasm respawn moved the rider about 12 u with the camera snapped by its band clamp (world.md).
- The storm wall stayed off screen until contact (gameplay.md V3).

The goals were:
- speed- and air-driven zoom with no breathing;
- the landing zone in frame before touchdown;
- hazards seen at least about 1.2 s ahead;
- storm framing, a last-chance punch and shake, and a hold when the storm catches the rider;
- a smooth respawn, a landing kick and a Flow pull-back;
- sky, fog and parallax sized so the widest zoom shows no edge;
- photo mode and menu framing unchanged.

### Changes

**1. Zoom model** (`runtime/Camera.js`, "V4 constants" `:62-119`, pure math `:256-440`, follow `:570-720`).
- The zoom is still `camera.zoom = frustum height / view height`, so every consumer that divides by `camera.zoom` needs no change: culling, weather, wildlife, the storm wall and photo mode.
- The **view height** per frame is `max(look-ahead need, big-air need) × (1 + FLOW_ZOOM·flow) × (1 + STORM_FRAME.zoom·storm) × (1 + punch)`.
  - It is clamped to `[base, max]`. Flow, the storm, the punch and the big-air need may go up to `max × VIEW_OVERSHOOT (1.15)`.
- **Bounds** (`VIEW_HEIGHTS :69`, `viewBounds :258`):

  | layout | base → max (u) |
  | --- | --- |
  | desktop | 18 → 26 |
  | portrait | 17.25 → 23 |
  | compact | frustum (15 or 18) → ×1.4 |

  - The max is also limited by a readability floor, `MIN_PX_PER_UNIT = 18` CSS px per unit. A 390 px tall landscape phone therefore stops at 21.7 u.
  - The base is exactly the old resting view, so photo mode and `skyViewHeight` are unchanged.
- **Look-ahead need** (`lookAheadViewHeight :268`): the height that shows `LOOK_AHEAD_SECONDS = 1.2` s of route plus 1 u ahead of the rider's x fraction.
- **Rider x fraction** (`leadFraction :282`):
  - The rider leans left in its band with speed (`SPEED_LEAN_MAX = .07`, smoothstep 8 → 40 u/s).
  - The fork look (`forkX`) is kept.
  - Once the need exceeds the widest view, the rider leans further, up to the band's left edge + .005.
- **Speed filter against bumps** (`SPEED_FILTER :82`, `filterSpeed :290`):
  - A low-pass (rise 2/s, fall 0.6/s) is followed by a ±1.5 u/s backlash (hysteresis).
  - The look speed is the upper edge of the hold.
- **Zoom easing** (`ZOOM_RATES :86`, `stepViewHeight :305`):
  - Out on speed at 0.8/s.
  - Out in the air at 3/s.
  - Back in at 0.45/s, and only once grounded: the frame never zooms in during an air, so there is no pumping on 3–4 s airs.
- **Big-air need** (`airViewHeight :299`): fits the rider at `AIR_TOP = .36` and the lowest ground toward the landing at `AIR_GROUND = .9`.
  - The ground is sampled by `lowestGround :366`: 9 samples from the rider to min(landing, right edge). Chasm pits are skipped, and decks count when the rider is above them.
  - The landing comes from `predictLanding :322`: a ballistic prediction with the runtime's `airGravity(speed)` and Track heights. Chasm pits let the rider fall through; decks catch a descending rider. While gliding, the frame targets the ground 1 s ahead.
- **Vertical follow in the air**:
  - Only on the way down, the target leads by `vy / FOLLOW_RATE`, so the landing never trails above the frame. On the way up, the old lag keeps the jump feeling tall.
  - The soft target keeps the ground at ≤ .9 and the rider at ≥ .36.
  - Hard limits: over the final `LANDING_GUARD = 1.5` s, the landing surface stays at ≤ `AIR_GROUND_HARD = .97`, and the rider at ≥ `AIR_TOP_HARD = .30` from the top.

**2. Hazard telegraph data** (`nextHazard :384`, `updateHazardCue :728`).
- `cameraFrame.hazard` holds the nearest hazard ahead: `{x, kind, distance, seconds, inView}`.
- It also holds the first hazard still beyond the right edge: `{cueX, cueKind, cueSeconds, cue}`. `cue` is true within 1.2 s (+2 frames).
- Hazards covered: lower-line chasms and rocks/pillars, deck gaps on the skyway, and the lower line past the deck end.
- UiAgent's `#hz-hazard` (HudModel.hazardView, 2.2 s) already reads `cameraFrame.riderScreen`, so it follows the zoom automatically. `frame.hazard` is the camera-side contract, used by the tests.

**3. Libre storm** (`STORM_FRAME :106`).
- From danger .55 to .95 (eased at 1.5/s), the rider's x fraction moves right by up to +0.1, toward revealing `storm.x` 1.5 u inside the left edge (capped at band right − .03). The view also pulls back by ×1.05.
- Entering last chance triggers:
  - a zoom punch (+5 %, decays at 4/s);
  - a shake (`SHAKE_AMP = .09` u at 18 u of view, two incommensurate sines per axis, stronger as the gap closes).
- **Caught** (`holdForStorm :560`): the base pose holds `STORM_HOLD = 1.3` s, with a slow −3 %/s push-in unless reduced motion is on. The results blend then runs at 0.7/s instead of 1.4/s.

**4. Respawn, landing kick, Flow.**
- **Teleport**: a `chasmFalls` change, or an x jump above 4 u + 1.5 × the travel of the step. Rail latches and deck snaps are not teleports.
  - The camera eases in `RESPAWN_SECONDS = .5` (smootherstep) toward the steady pose. The band clamp is suspended during the ease.
  - `cameraFrame.respawnT` (0 → 1) is exposed for a VFX fade.
- **Landing kick**: a critically damped spring (ω 12), impulse `KICK_SPEED = 11` × `kickSeverity(fallVy 12→26, air 1→2.4 s)`. The peak is about 0.34 u at 18 u of view.
- **Flow**: `FLOW_ZOOM = .06`, eased at 1.2/s.
- **Offsets**: shake and kick are added on top of the damped base pose (`offX`/`offY`), so they never feed the follow. Every other pose writer (`setPose`) clears them.
- **Reduced motion** (`prefersReducedMotion`): no shake, no punch, no kick. The respawn is a cut (like menus). The slow zoom and the storm framing stay, because they carry information.

**5. Sky, parallax and shadow** (`TimeOfDay.js :197-219`, `Environment.js :797-802, 855-885`).
- The camera-attached sky plane is refitted every frame to the *zoomed* frustum (`skyPlaneScale`). It is identical to the old `resize` size at rest.
- Its gradient, sun and stars stay screen-fixed at every zoom, including photo zoom-in.
- The sun shadow box centres on the view (the camera leads the rider). Its half-width (`shadowHalfWidth`) is the historical 18 at rest and widens with the view up to 26. The light direction is unchanged.
- Parallax strips already follow `camera.left / zoom`: 6 × 48 u of tiles covers any view up to 240 u wide. Fog is `FogExp2` on view depth, so it is zoom-independent.

**6. Render.js**: `resize()` takes the frustum height from `Camera.frustumViewHeight` (the same 15 or 18). The pixel-ratio budgets and the adaptive loop are untouched.

**7. Menus, photo, preview, snap.**
- Menus ease the view height back to the frustum (zoom 1); reduced motion cuts.
- `frameLevelPreview` resets to zoom 1 at (9, 7).
- `snapCameraToSpawn` resets every dynamic (storm, kick, respawn, filters) and starts at the spawn look-ahead height.
- `restoreCameraPose` (photo exit) keeps the entry view height, so the follow resumes without popping.
- The photo limits are unchanged: zoom in only, from the entry zoom.
- **`layoutClass` breakpoints are unchanged** (Journey.css).

**Look-ahead achieved** (in frame, seconds before a rock at constant speed; the telegraph cue is ≥ 1.2 s on every screen and at every speed):

| screen | 5 u/s | 10 | 20 | 30 | 40 | 52 |
| --- | --- | --- | --- | --- | --- | --- |
| desktop 1280×720 (18→26 u) | 4.2 | 2.1 | 1.25 | 1.1 | 0.85 | 0.66 |
| ultrawide 2560×1080 | 5.6 | 2.8 | 1.45 | 1.23 | 1.12 | 0.87 |
| compact 844×390 (18→21.7 u) | 5.0 | 2.5 | 1.28 | 1.08 | 0.82 | 0.62 |
| portrait 390×844 (17.25→23 u) | 1.55 | 0.78 | 0.40 | 0.28 | 0.20 | 0.15 |

- **Before V4**: desktop had about 21–23 u ahead (1.2 s only up to about 18 u/s; 0.55 s at 40), and portrait about 5–6 u ahead (0.15 s at 40).
- **Portrait now** shows 8.4 u ahead at speed.
- **1.2 s in frame at every speed is geometrically impossible in an orthographic side view.** At 52 u/s it needs 62 u of route ahead. Portrait would need a view about 150 u tall, and desktop 16:9 about 44 u. The zoom model gets as close as the readability bounds allow, and the telegraph covers the rest.

### Files modified
Paths are relative to Client:
- `wwwroot/js/journey/runtime/Camera.js`: V4 framing, rewritten follow; photo section kept.
- `wwwroot/js/journey/runtime/Render.js`: resize frustum height only.
- `wwwroot/js/journey/Environment.js`: sky refit, shadow box.
- `wwwroot/js/journey/TimeOfDay.js`: `skyPlaneScale`, `shadowHalfWidth`, parallax note.
- `tests/journey-camera.test.mjs`: new, 15 tests.
- `tests/journey-camera-rig.mjs`: new helper, not a test file.
- `tests/journey-settings.test.mjs`: +1 camera test and imports.
- `package.json`: `test:journey` + `tests/journey-camera.test.mjs`, minimal edit.
- `?v=` hashes via `tools/journey-versions.mjs`.
- Docs: this file, `.opencode/notes/progress.md`, `.opencode/notes/issues.md` (ISS-023).

### Dependencies / coordination
- **UiAgent**:
  - The breakpoints are unchanged.
  - In big airs the rider may rise to .30 from the top for up to about 1.5 s. The rider box extends 2.5 u above, so its top is about .20 at 26 u of view. Keep the top HUD row above about 18 % in landscape.
  - During a chasm-respawn ease (.5 s) the rider may briefly leave its band (portrait: up to x ≈ .66).
  - `cameraFrame.hazard.cue/cueX/cueSeconds` and `cameraFrame.respawnT` are available.
  - `#hz-hazard` needs no change: it reads `riderScreen.pxPerUnit`, which now varies with the zoom.
- **VfxAgent**:
  1. `Feedback.updateStormWall` hides the wall as soon as `!state.playing`. During the 1.3 s engulf hold (`storm.caught && finished`) the wall should stay visible, and ideally keep advancing.
  2. The speed streaks use fixed offsets (camera x + 16 − 38·cycle). At 26–30 u of view (46–53 u wide) they cover about the centre 38 u; consider scaling by `1 / camera.zoom`.
  3. An optional fade on `cameraFrame.respawnT < 1`.
- **GameplayAgent / PhysicsAgent**: nothing changes in `step()`. The camera reads `chasmFalls`, `airTime`, `vy`, `flow.active` and `storm.{danger, lastChance, caught, x, params}`.
- **GameDirector**: `package.json` has one added path. `Journey.razor.js` is untouched (its `?v=` hashes were rewritten by the tool).

### Tests performed
- `node tools/journey-versions.mjs`.
- `npm run test:journey`: **417/417 pass** (all agents' suites, ≈ 7 s; journey-camera about 1.5 s).
- `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release`: 0 warnings, 0 errors.
- No browser session (per brief).

`journey-camera.test.mjs` drives the real `followRider` (three stub, fake orthographic camera and stage, 60 Hz) over scripted riders and over the real `Simulation.step()` bots (`journey-bots.mjs`):
- **Zoom bounds**: per layout and on 8 screens (desktop, ultrawide, two compact, tablet, two portrait); readability floor; base = sky/photo base; real runs stay in `[base, max × 1.15]` and actually zoom.
- **Damping**:
  - ±3 u/s at 1 Hz plus ±1.5 u/s at 2.7 Hz over bumpy ground: view height peak-to-peak < 0.05 u.
  - Flat constant speed: zero oscillation reversals.
  - Hold bots on 5 levels × 60 s: ≤ 6 zoom reversals per minute (0.25 u hysteresis), step < 0.25 u per frame.
- **Big airs** (tricks bot, 5 levels × 2 seeds × 75 s; desktop, portrait, compact 844×390):
  - at least 60 airs of 1.2 s or more, and 20 of 3 s or more;
  - the rider is always in frame (y ≥ .29, x inside the band);
  - the actual landing surface is in frame on every frame of the final 1 s (compact: 0.75 s) while it is horizontally on screen, for airs ≤ 4.5 s;
  - ballistic prediction: median error < 3 %, 90th percentile < 8 % of the flight.
- **Hazards**:
  - Rocks at 5–52 u/s on 8 screens are in frame at least min(1.2 s, 97 % of the geometric best at max zoom).
  - They are telegraphed (in view or cue) at least 1.2 s ahead.
  - Desktop 16:9 shows the full 1.2 s at 28 u/s, and portrait at least 8 u ahead.
  - On real portrait terrain, every rock or chasm reached was telegraphed at least 1 s ahead (at the speed of the moment) and exists in `hazardAt`.
- **Fork**: portrait leans to `forkX` near the authored fork, and the skyway ramp is on screen at least 8 u before it; `forkLook(x, course)` is 0 in fork-less acts.
- **Storm**: the passive bot is caught.
  - Desktop shows the wall on 100 % of last-chance frames.
  - Punch > 0.04 and shake offset between 0.05 and 0.25 u.
  - Reduced motion: offsets and punch are exactly 0, and the framing stays.
  - The catch holds 1.3 s (both motion settings), then the results blend starts.
- **Respawn** on a real chasm (desktop and portrait): the per-frame camera move is < 1.2 u (a cut is 5–7 u), the ease settles in 0.5 s, reduced motion cuts, and there is no kick.
- **Kick and Flow**: a 2.5 s, −24 u/s landing kicks between 0.15 and 0.6 u and settles; a hop does not kick; Flow is +6 % (±20 %).
- **Menus and photo**: the results screen eases back to zoom 1 (a cut with reduced motion); photo restore keeps the view height; the preview resets.
- **Sky, parallax and shadow coverage**: at every zoom (rest, max, overshoot, photo zoom-in) on 9 screens up to 32:9; the sky equals the historical size at rest.
- **Per-run reset** via snap.

### Potential regressions
- Not browser-verified:
  - the look of the refitted sky under zoom (gradient and stars are screen-fixed, like before);
  - shadow-map density at 26 u (2048 px over 52 u, about 39 texels/u);
  - the cost of widening the shadow box on mobile. Its 1024 px map keeps ±18 in portrait, because the view stays narrow.
- The desktop rider now sits a little further left at speed (the lean reaches the band edge once the zoom is maxed), and the frame is wider at speed. The HUD overlap benchmark (`__JOURNEY_DIAGNOSTICS__.hud()`) should be re-run.
- Large airs (4.5–9 s, 25–100 u of clearance, skyway drop-offs) cannot fit the rider and the ground. The rider wins, and the ground enters during the final descent.
- Compact 390 px tall phones show the landing only over the final 0.75 s on their largest airs, because of the readability floor.
- The shake and punch are subtle by design (≤ 0.13 u, 5 %). Tune after a playtest.

### Remaining work
- Browser pass: desktop, portrait 390×844 and landscape phone, at 40–52 u/s:
  - sky and ridge edges at 26–30 u of view;
  - shadow edges;
  - storm wall at last chance;
  - the engulf hold with VfxAgent's wall;
  - respawn ease readability;
  - HUD overlap diagnostics.
- VfxAgent: keep the wall during the hold; scale the speed streaks with the zoom; optional respawn fade.
- Possible later work: per-biome zoom caps, and a portrait "Flow" max above 23 u if playtests find portrait too tight.

### Game Design References (for game-design-references.md; GameDirector to copy)
1. **Itay Keren, "Scroll Back: The Theory and Practice of Cameras in Side-Scrollers"** ([Game Developer, GDC 2015 talk](https://www.gamedeveloper.com/design/scroll-back-the-theory-and-practice-of-cameras-in-side-scrollers), fetched 2026-09-26). Documented there:
   - *Super Smash Bros.* "zooms out as much as needed when the distance between them grows" (**zoom-to-fit**).
   - *Sonic the Hedgehog* uses a narrow window "as the player must always maintain a clear vision of what's quickly coming ahead", a taller window "to further limit the vertical motion produced by smaller jumps", and platform-snapping.
   - *Defender* focuses "around 25 % screen-width forward" (**static forward focus**).
   - Lerp smoothing "can easily hit the edges of screen before the camera can catch up, keeping incoming enemies hidden till the last minute" for fast characters.
   - Projected focus "may not work well in platforms, especially vertically, where jumps and especially landing don't extrapolate well".
   - Shake conveys "an action that's more powerful than the player".

   Applied here:
   - zoom-to-fit on the rider plus the predicted ground (a real ballistic prediction instead of plain extrapolation, which Keren warns against);
   - speed forward focus;
   - lag compensation (a lerp without it would hide hazards);
   - vertical hysteresis (no zoom-in in the air, backlash on speed), as in Sonic's tall window;
   - shake reserved for the storm's last chance.
2. **Tiny Wings** ([Wikipedia](https://en.wikipedia.org/wiki/Tiny_Wings), fetched 2026-09-26): documents the one-touch dive-and-fly-off-hills loop only. General knowledge, not in that source: the camera zooms out as the bird climbs so the hills stay in view. Applied: the air need zooms out fast with height and never back in before touchdown.
3. **Alto's Odyssey** ([official site](https://www.altosodyssey.com/); inference from its promotional imagery, as in the earlier report): a wide landscape framing with the rider small and low-left at speed. Applied: speed lean toward the band's left edge, wide desktop and ultrawide views, and a readability floor so phones keep the rider legible.
4. **Temple Run / Subway Surfers** (chaser genre, via gameplay.md V3): the chaser is shown on screen when it closes in. Applied: the storm back-off reveals the wall at the left edge during last chance (desktop 100 % of frames).

### Application to our game
- **Problem**: fixed orthographic frames could not show the route at Flow speeds, lost the ground on big airs, and hid the storm.
- **Principles**:
  - frame what the player must decide on (route ahead, landing);
  - never breathe on noise;
  - reserve camera effects for drama (storm);
  - respect reduced motion.
- **Expected experience**:
  - the frame widens as you gain speed and lifts on big airs;
  - you always see where you will land during the descent;
  - hazards are seen or signalled early;
  - the storm is felt behind you at the end;
  - respawns glide instead of jumping.
- **Performance**: a constant amount of arithmetic per frame, plus about 75 ballistic steps (3 track queries each) only while airborne, and 2 cached layout scans for the telegraph. There is no allocation per frame. The sky and shadow objects are touched only when the zoom changes; the shadow projection updates on steps > 0.25 u.

---

## History (earlier task: GAME-010)
Task: GAME-010 — preserve route anticipation and rider visibility in portrait; snap follow camera on Start/replay.
Changes: portrait lead is capped at one quarter of the orthographic view width (maximum 3 world units); desktop lead, view height, damping and vertical jump follow remain unchanged. Start snaps camera once to spawn using the same target as follow. Initial level selection keeps its existing fixed preview framing.
Files modified: client `Pages/Journey/Journey.razor.js` (camera only), `.opencode/notes/agents/camera.md`.
Dependencies: GameplayAgent (spawn/reset), LevelDesignAgent (branch visibility); shared JS runtime — no WorldSequence or terrain edits.
Tests performed: `node --check` passed. Numerical framing check at 360×800, 390×844, 430×932, 768×1024 and 1280×720/1920×1080: portrait 360×800 has 1.69 units behind and 5.06 ahead; desktop retains 6-unit lead. Chrome is installed, but no Journey server was running (localhost:5000 served AirTunes 403; localhost:5173 refused); per request, no server started, so jumps, horizon, respawn and real-world aspect rendering were **not** browser-tested.
Potential regressions: portrait rider/board may still clip during flips or steep jumps; narrow devices show less forward route than landscape. 0.85 aspect threshold retains existing abrupt lead change; changing this would affect tablet/desktop framing. Existing vertical follow clamp and sky/horizon positioning are unchanged.
Remaining work: in-browser sampling of portrait/landscape jump apex, ground/skyway fork and horizon at speed; Start and replay after travelling far, then resize, to verify snap and sustained following.

## Game Design References

### Reference 1
Game: [Alto's Odyssey (official site/screenshots)](https://www.altosodyssey.com/).
Feature studied: landscape and rider composition in a side-scrolling sandboarding game.
What works: official screenshots show the rider within a broad visible landscape; exact camera offsets and tracking rules cannot be inferred from promotional images.
Relevant principle (inference): maintain space for the approaching terrain without pushing the rider off a narrow screen.

### Reference 2
Game: [Redrock (camera source)](https://github.com/StarKnightt/redrock/blob/main/src/car/camera.js).
Feature studied: velocity-following camera in a downhill game (technical reference from `.opencode/notes/game-design-references.md`).
What works: speed-aware framing and damping support anticipation; perspective car values do not translate directly to an orthographic side-view.
Relevant principle (inference for Horizons): retain current smoothed follow and forward bias, but bound bias by available horizontal space.

### Reference 3
Game: [Nordschleife Racer (camera source)](https://github.com/yassinsolim/nordschleife-racer/blob/main/src/Application/Racing/Camera/RaceChaseCamera.ts).
Feature studied: motion-responsive framing (technical reference from `.opencode/notes/game-design-references.md`).
What works: motion cues are considered alongside camera framing; its perspective FOV is not appropriate here.
Relevant principle (inference for Horizons): preserve existing speed readability instead of changing zoom/FOV to fix portrait clipping.

## Application to our game
Problem: fixed 3-unit portrait lead can exceed half the visible world width (e.g. 360×800 view width 6.75); damped camera also trails the old location when replay starts after a long run.
Principles identified: visible rider, forward route space, consistent follow targets, one-time reposition at spawn.
What we should implement: cap only portrait lead proportionally to view width and snap only on Start/replay, not each frame or when merely selecting a level.
Why: the cap keeps the rider at most a quarter-view from screen centre while reserving three quarters ahead; snap prevents cross-world fly-in after replay.
Expected player experience: readable rider and upcoming obstacles in portrait; immediate return to spawn on replay; unchanged landscape preview and desktop pace.
Technical impact: small camera-only helper and Start call; orthographic resize still sets frustum, render still dampens follow.
Performance impact: constant arithmetic per frame, no extra objects or rendering passes.
