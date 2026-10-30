# VfxAgent

## Journey-next runtime effects: FxArt + FxRenderer + FxEvents (2026-10-02)
- **API.** `Particles.createParticles({capacity: 320, seed})` (pool, seeded, priority recycle, ambient cap 26); `FxArt.createAtlas()` paints 20 painterly/toon cells (leaves, petals, sparkles, glow, dot, puffs, rings, streak, impact star, bubble, chips) into one 1024² canvas texture, `layoutAtlas`/`paintSprite` pure; `FxRenderer.createFxRenderer({capacity})` → 1 instanced draw per blend mode (add z40, normal z41, depth off, z≈5.2), zero per-frame allocs, ortho culling, `stats`; `FxEvents.fxForEvent(event, player, particles, {reduced, theme})` → count for all 27 sim events + `fxContinuous` (run dust, wall-run streaks, glide trail, charge gather, pound/speed lines, themed ambient motes). Reduced motion: ×0.4 counts, slower, calm — focal piece always kept.
- **Effect list.** land/jump/wall-jump/wall-vault/wall-run dust+foliage; pickup/memory gold (star+glow+rings); charged/portal/respawn mint gather; attack/heavy slash; pound streaks + pound-land/shockwave/boss-slam ground rings; enemy-hit/boss-hit burst+flare+sparks; guard/stagger sky-blue; spring/crumble leaf+chip; checkpoint/finish gold; hurt coral; perfect-timing ring.
- **Cost (source-level, not measured).** ≤320 instances, 2 draws worst case; atlas 1 texture upload once; per frame ≈ items×(look+4×4 floats). No browser/GPU benchmark per testing budget.
- **Integration (GameDirector).** NOT wired: WorldView still uses dots mesh + inline `effect()`; swap to `fx.update(particles, camera)` + `fxForEvent`/`fxContinuous` in render, remove dots, pass `level.theme` + `reducedMotion`. `regrow`/`chapter` intentionally effect-less (UiAgent territory).
- **Weaknesses.** No browser/screenshot pass (budget rule); audio-file lint failures pre-exist in `journey-next-audio` (7, untouched); fresh-spawn alpha is 0 on frame 0 (needs `particles.update` before `fx.update`); shared `context` object is not reentrant.
- **Tests.** New `tests/fx.test.mjs` 6/6; `test:journey` 437/437; game suite 48/48; `test:journey-next` green except pre-existing audio 7; oxlint clean on owned files (repo-wide lint still flags `MusicPreview.js`); `journey-versions` ok; `dotnet build -c Release` 0/0.

## Horizons 3.0 — wave V6 storm polish (done by CameraAgent with storm VFX authority, 2026-09-26)
The full report is in `camera.md` (V6). This section is the VFX-side contract.
- **`VfxRules.stormDanger(storm)`** is the single danger for storm visuals and framing:
  - 0 without a storm (Voyage / Zen) and during the grace (`storm.active === false`, GameplayAgent V6);
  - 1 when caught;
  - otherwise `storm.danger`.
  - StormFx (plume, streaks, vignette) and Camera use it. Grace draws 0 storm objects.
- **Plume** (`STORM_PLUME`, `stormPlume`):
  - Two screen-anchored quads inside the storm-body mesh (`StormFx.STORM_QUADS`, depth-sorted: far, body, **plumeBack −1.6**, ground, **plumeFront +2.4**, veil).
  - Same material and draw call. The new attribute `stormC` = (ground offset, strength, height scale, noise frequency) is `(0, 1, 1, 1)` on the V4 layers, so they render as before.
  - The reach goes from 6 % to 30 % of the view width between danger 0.5 and 0.95, scaled per layout (desktop ×0.75, compact ×0.85, portrait ×1).
- **Depth contract, extended:**
  - Every quad in front of the rider now ends ≥ 1.7 u left of the rider (the plume front quad, and the veil as before).
  - The plume back quad is behind the rider and keeps its 0.5 contour ≥ 0.9 u left of it.
  - Tested exhaustively in `journey-particles` (rules) and per vertex in the runtime smoke.
- **Vignette** stops short of the rider before the catch (`stormVignetteReach`, uniform `clear`). The engulf is unchanged.
- **Overtaking dust** (`STORM_OVERTAKE`): from danger 0.6, up to 40 % of the storm streaks pass the rider, reaching 0.35 of the view width ahead of it. They stay at z ≤ `STORM_STREAK_Z.max` (0.5) < `RIDER_Z`. None under reduced motion.
  - This replaces the V4 rule « streaks never pass `state.x − 1.5` ». They still never cover the rider, because the depth test keeps it on top.
- **`forceSinglePass`** on the body material: transparent DoubleSide was 2 passes, now 1.
- **Budgets:**
  - Storm draws are unchanged: body 1 + streaks 1 + overlay 1.
  - Plume CPU cost: 8 vertices and 2 small attribute uploads per frame, 0 allocations.
  - Plume GPU cost (not measured): ≈ 0.25–0.35 screens of extra transparent fill in portrait at high danger.
- Tests: `journey-particles` 18/18 (a new V6 rules test and an extended runtime smoke).

## Horizons 3.0 — wave V4 « Flow »: storm front, Flow VFX, trick feedback, pooled bursts (2026-09-26)

### Task
V4 brief (VfxAgent, parallel wave): replace the V3 flat storm plane with a volumetric-looking sand front that stays **behind/left** of the rider (fix the depth), plus:
- forward dust, a danger vignette, a last-chance pulse and a catch engulf before the results;
- Flow VFX (ribbon, aura, trail colour, streak density, burst ring, fade-out);
- trick poses (Salto / Salto arrière / Saisie tendue / flip + grab);
- perfect-launch spark, down-face landing speed lines, « AU RAS ! » edge flash, chasm dust and readable lips, and rock or wipeout debris.

Everything is pooled, stays within the performance.md budgets, degrades per effects tier and respects reduced motion. I also audited `Particles.js`, the trail, the landing pulse and the speed streaks. They now live in `runtime/Feedback.js`; `Journey.razor.js` holds no VFX any more since H2-000.

### Changes (what the player sees)
**Storm (Libre)**, in `runtime/StormFx.js` (new), with numbers in `VfxRules.js` (new, pure):
- **Body (1 draw).** One merged mesh of 4 layered billboards, drawn back to front. The TSL material uses 2-octave 2D Perlin billows that roll up and forward inside the wall. A warm rim sits on the edge and brightens with the pulse. The colour darkens at night (`nightFactor`).
  - `far`, z −9: a shelf behind the dunes that leans 5 u forward at the top.
  - `body`, z −2.2: the main mass just in front of the crest.
  - `ground`, z −0.4: a low band of lifted sand running 5 u ahead of the front.
  - `veil`, z +2.6: in front of the dunes; its density ends 1.7 u **behind** the front.
- **Depth fix.** The V3 plane sat at z 1.6, in front of the rider at z 1. Now:
  - Every layer in front of the rider ends behind the front. The rider is always right of the front until caught, so it is never covered.
  - Layers behind the rider may lean past the front, because the opaque rider wins the depth test.
  - The streaks stay at z ≤ 0.5 and never pass `state.x − 1.5`.
  - All of this is pure and tested: `stormLayerViolations()`.
- **Forward dust (1 draw, existing InstancedMesh).** Streaks blow from inside the wall toward the rider. They appear at the left screen edge from danger > 0.5, i.e. before the wall is on screen. The wall is visible only from about gap < 12–15 u on desktop, so danger ≈ 0.9.
- **Lifted sand.** Burst-pool puffs rise just ahead of the front while it is on screen.
- **Vignette / pulse / engulf (1 screen quad, depthTest off).**
  - The left edge darkens from danger 0.5 up to 0.55 opacity (0.69 in last chance).
  - Last chance pulses at 1.2 Hz, under the 3 Hz rule; reduced motion gets a steady tint.
  - On `storm:caught`, sand sweeps across the screen from the left over **0.8 s** (a plain fade under reduced motion), then settles to a 0.55 veil behind the results card.
  - The quad covers only the left half of the view unless engulfing, which halves the fill cost.
- **Results wait for the engulf.** Feedback sets `state.stormHold = 0.8` on `storm:caught`, and `Render.js` (one-line hook) calls `onStormCaught` only once the hold has elapsed.
- **After the catch** (CameraAgent handoff 1):
  - The body stays visible while `finished && caught` and keeps rolling ≤ 7 u past the frozen `storm.x` (visual only).
  - Timeline: catch → 0.8 s engulf, run still playing, step frozen → `endRun('storm')` and the results card → CameraAgent's `STORM_HOLD` 1.3 s pose hold (starts on `finished`), during which the sand settles to the 0.55 veil (from +0.5 s, over 1.2 s) → the camera blends to results.
- **Less clutter.** `World.stormWeather` now ramps the whole-screen weather sand in from danger 0.55 (smoothstep, same 0.65 peak). Before, it was linear from danger 0, so ~0.3 sand showed 60 u away and competed with the storm's own cues.

**Flow**, via `Particles.createFlowRibbon` (new, 1 additive draw while Flow shows):
- A tapered warm ribbon (40 points, ≥ 0.28 u apart, 0.5 s life) plus an aura quad behind the rider (z 0.4–0.45 < 1).
- Levels I/II/III raise ribbon opacity (0.30 → 0.50), width and aura, and add denser speed streaks (the cap goes from 12 to 18).
- Trail flecks warm toward gold.
- `flow:start` fires a warm burst ring and glow. On `flow:end` everything eases out in ≈ 0.6 s and the trail colour is restored.

**Trick feedback:**
- **Poses.** `Rider.userData.setTrick(tuck, layout, stretch)` is new; `RiderPose.updateTrickPose` computes the targets with `VfxRules.trickPoseTargets` and eases them in at 14/s and out at 8/s.
  - « Salto » (front spin): a compact tuck. Crouch, board and legs pulled up, hands in to the knees.
  - « Salto arrière » (back spin): an open layout. Arms spread level, torso back, legs extended.
  - « Saisie tendue »: the grab loses its crouch. The board is pushed out and tweaked ×2.1, the body counter-leans and the free arm reaches high (2.45 rad).
  - Flip + grab in the same air: a tucked grab (tuck 0.65 plus the grab IK).
  - Remote and legacy rigs are unchanged.
- **Perfect launch.** A small bright ring, 3 sparks (colour > 1, so they touch the bloom) and a 4-puff dust kick at the crest. This is polled on `state.lastLaunch.t`.
- **Down-face landing boost** (`lastLandingBoost` ≥ 0.5, the gameplay `BOOST_STYLE` threshold): 5 speed lines streak back, plus one puff.
- **« AU RAS ! »** (`obstacle:clear` / `gap:clear` with `close`): a 0.16 s thin flash on the rock's top edge, or along the far lip.
  - Full tier: a white core plus cyan and warm chromatic fringes.
  - Reduced tier or reduced motion: a single, dimmer core.
  - It sits behind the rider (z 0.8 / 0.2).
- **Chasms.** Sand trickles off both lips into the void (5/s per lip in full, 2/s in reduced).
  - `World.fillHazards` adds a pale-warm edge slab on each lip crest (1 × 0.1 × 3.4 u), so both edges of the void read at a glance.
  - This is the same hazard InstancedMesh (capacity 32 → 48) and costs 0 extra draws.
- **Wipeout / rock hit.** 6 dark chips plus 3 debris puffs on rocks and pillars; 3 chips plus 4 sand puffs otherwise. A Voyage stumble (`obstacle:hit` without a wipeout) gets half of that.

### Audit and pooling (performance)
| item | before (V3) | after (V4) |
| --- | --- | --- |
| speed streaks | 12 `WindStreak` clones → **up to 12 draws**, typical 7 at 20 u/s | **1 InstancedMesh** (asset geometry + material, T·S·assetLocal per instance), ≤ 12 instances (18 in Flow; reduced 8 / 10). The pattern spreads with `1 / camera.zoom` (CameraAgent handoff 2: views up to ~53 u wide). |
| grind sparks / gust puff | own 24-slot InstancedMesh (1 draw) | shared **burst pool** (1 draw for all event bursts; `state.sparkPool = null`) |
| event bursts (new) | — | burst pool: one plain Mesh, 64 quads (reduced limit 32), compacted per frame, empty draw range + hidden when idle (ISS-032 safe) |
| Flow ribbon + aura (new) | — | 1 draw only while Flow shows (reduced: 24 points) |
| storm | wall plane + streaks = 2 draws while on screen | body 1 + streaks 1 while on screen, overlay 1 from danger > 0.5 or during the catch; **0** when far, off or reset |
| rider dust (`Particles.createParticles`) | 72 × `Object3D.updateMatrix` + `setMatrixAt`, absolute world coordinates | direct array writes, mesh anchored at the rider (float32-safe far down the track), identical matrices (tested) |
| chasm lips | 2 pale stones per chasm | + 2 edge slabs, same mesh, 0 extra draws |

- **Draw-call balance** (source count, not measured):
  - At full rush the streaks drop from 12 draws to 1 (−11); at 20 u/s from 7 to 1 (−6).
  - Worst case, Flow + storm on screen + bursts: V3 12 + 1 + 2 = **15**; V4 1 + 1 + 1 + 3 = **6** VFX draws.
  - A new cost is the vignette overlay (+1) from danger 0.5, but it only replaces weather sand that used to cover the whole screen from danger 0.
- **Warm-up.** Pool, ribbon, storm body and overlay join `World.createPipelineKeepers` (`state.vfx.keeperMeshes`). The storm body and streaks keep the `state.stormWall.{wall, streaks}` names that `Render.js` already warms, and the streak InstancedMesh stays in `state.speedStreaks`. So no programs compile on first use.
- **GPU estimate** (source level, **not measured**):
  - Storm on screen at gap ≈ 5 u on desktop is about **1.1 screens** of transparent fragments with 2 Perlin evaluations each: far ~45 %, body ~35 %, veil ~25 %, band ~8 % of the screen.
  - Reduced tier drops the far layer (≈ 0.65 screen). The second octave is multiplied by 0 but still evaluated (follow-up: a no-detail material variant).
  - The overlay is 0.5 screen of cheap sine math, or 1 screen during the 0.8 s engulf.
  - The ribbon and bursts are small quads.

### Benchmarks (Node 26, Apple M3 Pro, real three r186 `three.core.js` for the legacy path; µs per rendered frame, 200k frames after a 20k warm-up)
| path | before | after |
| --- | --- | --- |
| rider dust, 72 instances | 2.56 µs (Object3D compose) | **0.86 µs** (direct writes) |
| speed streaks | 0.21 µs (12 clone transforms + `updateMatrixWorld`) | **0.14 µs** (18 instance writes) |
| burst pool, 64 live, 2 spawns/frame, 3 attribute writes | — | 1.07 µs (idle 0.13 µs) |
| Flow ribbon, 40 points + aura at 30 u/s | — | 0.30 µs (after replacing `Math.hypot` with `Math.sqrt`: 0.78 → 0.30 µs) |

- **Allocations.** The V8 sampling heap profiler (256 B interval) attributes **0 B** to the ribbon, the burst pool (aligned sparks, with spawns) and the V4 dust over 200k frames. A deliberate probe allocation of ~5 KiB was detected, so the profiler does see allocations at this scale.
- The runtime smoke test also asserts that no three object is constructed per frame.
- These are CPU-only Node numbers, **not a browser or GPU benchmark**.

### Files modified (Client-relative)
- New: `wwwroot/js/journey/VfxRules.js`, `wwwroot/js/journey/runtime/StormFx.js`.
- `wwwroot/js/journey/Particles.js`: `createParticles` direct writes (optional `three` param), plus `BURST`, `createBurstPool`, `RIBBON`, `createFlowRibbon`.
- `wwwroot/js/journey/runtime/Feedback.js`:
  - `state.vfx`, the bus subscriptions (`state.vfxOff`), the instanced speed streaks, and the event bursts.
  - Flow FX and chasm dust.
  - Grind sparks now come from the pool; the V3 storm wall was removed.
  - Exports are unchanged.
- `wwwroot/js/journey/runtime/World.js`: hazard lip edge slabs (capacity 48), VFX pipeline keepers, `clearScene` unsubscribes and nulls `state.vfx` / `stormHold`, and the storm weather ramp.
- `wwwroot/js/journey/runtime/RiderPose.js` (`updateTrickPose`, `setTrick` call) and `wwwroot/js/journey/Rider.js` (`setTrick` hook and pose overlays).
- `wwwroot/js/journey/runtime/Render.js`: **one line** (GameDirector / CameraAgent file). The storm catch waits on `state.stormHold`.
- `tests/journey-particles.test.mjs`: the three stub gains runtime classes, plus 7 V4 tests (pool, ribbon, dust parity, rules/tiers/depth, streak/Flow/pose rules, runtime smoke).
- `?v=` hashes via `tools/journey-versions.mjs`.
- Docs: this file and `.opencode/notes/progress.md`.

### Event → VFX map (for AnimationAgent / AudioAgent / UiAgent alignment)
| event / edge | VFX | timing |
| --- | --- | --- |
| `storm:warn` level ↑ | gust of lifted sand from the left edge | instant, ~1 s |
| `storm.lastChance` | vignette and wall-rim pulse | 1.2 Hz (steady under reduced motion) |
| `storm:caught` | engulf sweep; results after `stormHold` | **0.8 s**, then a 0.55 veil |
| `flow:start` / `flow:end` | burst ring + glow / ribbon, aura and trail ease out | 0.55 s / ≈ 0.6 s |
| `lastLaunch.perfect` (polled) | crest ring + sparks + dust | 0.3 s |
| `landing` + `lastLandingBoost ≥ 0.5` | speed lines | 0.3 s |
| `obstacle:clear` / `gap:clear` with `close` | edge flash | 0.16 s |
| `wipeout`, `obstacle:hit` (stumble) | debris | 0.7 s |
| spin / grab state (polled per step) | tuck / layout / stretch poses | ease in 14/s, out 8/s |

### Dependencies / coordination
- **GameDirector:**
  - Accept the `Render.js` line: `if (state.storm?.caught && state.playing && !(state.stormHold > 0)) state.onStormCaught?.();`.
  - Optional `State.js` fields: `vfx: null, vfxOff: null, stormHold: 0, trickPose: null` (they are created lazily today).
  - Optional Diagnostics: `vfx.pool.live`, `vfx.ribbon.points`, overlay and body visibility.
- **AudioAgent:** the results now appear 0.8 s after `storm:caught`; the engulf cue (Simulation already notes it plays from Audio.js on `storm:caught`) should last ≥ 0.8 s. Flow start: the ring lasts 0.55 s.
- **UiAgent:**
  - `#hz-storm[data-warn=3]` could pulse at `VfxRules.STORM_PULSE_HZ` (1.2 Hz) to match the vignette.
  - The results card sits over a 0.55 sand veil, so keep panel plates (A7 contrast rule).
  - « AU RAS ! » notices coincide with the 0.16 s flash.
- **CameraAgent:**
  - Both handoffs are done: the wall stays visible and rolls during the 1.3 s hold, and the streaks scale with the zoom.
  - The last-chance punch and shake (CameraAgent) and my 1.2 Hz vignette/rim pulse run together.
  - The overlay reads the camera basis and zoom every frame, so zoom and pitch changes are safe.
  - The vignette overlay is hidden in photo mode.
  - `cameraFrame.respawnT` (chasm respawn fade) is not used yet; it is a candidate for a dust veil later.
- **AnimationAgent:** the trick poses are overlays in `Rider.applyPose` (after the base pose, before the grab IK and wing). The IK uses the posed board, so reaches stay correct.
- **WorldAgent:** the lip edge slabs share the hazard mesh; if the hazard layout changes, keep `gap.{x0, x1, lipY0, lipY1}`.

### Tests performed
- `node tools/journey-versions.mjs`, then `npm run test:journey`: **417/417 pass**. At the start of this wave, other agents' suites were red (meta, music, spin, hashes); they were green on re-run.
- `node --test tests/journey-particles.test.mjs`: 17/17.
- `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release`: 0 warnings, 0 errors.
- ESLint (`no-undef`, `no-unused-vars`) on all touched JS: clean.
- No browser session (per the brief).

### Potential regressions
- Not browser-verified:
  - The TSL `mx_noise_float(vec2)` material, the custom attributes on plain meshes (`attribute('fxColor', 'vec4')`, `stormA` / `stormB`) and the `depthTest: false` overlay on WebGPU / WebGL2.
  - Streak asset material on an InstancedMesh (pebbles do the same with GLB materials).
- The Libre results appear 0.8 s later after a storm catch; a « Terminer » during the hold ends as `quit`.
- Weather sand from the storm starts later (danger 0.55) and is less busy at the first warning.
- Transparent sorting:
  - The burst pool is one object (renderOrder 2), so storm lift puffs draw over the veil even where they are geometrically behind it.
  - Weather banks (renderOrder 0) draw a light haze over the storm body.
- The back-flip layout pose shares a raised-arm silhouette family with the wing, but it is horizontal and has no canopy.
- Chromatic fringes are on by default in the full tier; there is no dedicated « Limiter les flashs » setting (reduced motion is used as the limiter).

### Remaining work
- Browser pass (desktop + 390 px), with `?debug` `drawCalls` per frame and FPS at matched speed:
  - storm at gap 30 / 12 / 5, the catch, and results over the veil;
  - Flow I→III;
  - chasm lips in dunes, canyon and ruins;
  - pose readability for all four tricks;
  - the overlay under night grading.
- Reduced tier: a body material variant without the second noise octave (saves ~40 % of the storm ALU on phones), then a phone GPU measurement.
- Optional: split the burst pool render order into behind-rider and in-front buckets if the sorting artefacts show.

## GAME-012 (2026-09-24)

Task: audit landing effects against `.opencode/notes/game-design-references.md` GAME-012; implement restrained landing readability within assigned Journey landing/notice/pulse/rider-feedback scope.

Changes: classify only resolved airborne-to-ground landings as ordinary, clean scored trick, or difficult, reusing the existing ring and rider scale. Ordinary: small accent ring and light compression; clean: warmer, slightly wider ring and more pronounced recovery; difficult: muted copper, compact ring and lower compression. The ring fades in about 0.1–0.31 s depending on kind and the rider eases back through the existing `updateRider` path. The existing sounds, physics and points are untouched. Landing notices receive a 950 ms hold over pickups/route notices; milestones are retained in one deferred slot and shown after the hold. Restart resets notice/hold/deferred milestone, pulse opacity/visibility and rider scale.

Files modified: `src/MudBlazorWebAppJeremyEtu.Client/Pages/Journey/Journey.razor.js`, `.opencode/notes/agents/vfx.md` only.

Dependencies / ownership: GameplayAgent/PhysicsAgent own landing classification inputs, points and speed; AudioAgent owns existing distinct tones; AnimationAgent owns rider animation (this task uses existing scale and return interpolation); UiAgent owns Razor notice rendering (this task supplies notice priority in JS); GameDirector owns runtime/camera/input integration and final browser sign-off. No changes to camera/input, WorldSequence, audio implementation, or Razor markup.

Audit / performance budget: `Particles.js` already uses one 72-instance mesh, one material and a reused Object3D, updating all 72 matrices every render frame (about 4,320 at 60 fps) plus one instance-buffer upload. The separate ground flecks currently construct meshes at most once per 55 ms and cap at 55 live; not pooled and outside this ownership slice. Twelve cloned wind-streak assets are allocated at level selection, not per frame; visible count scales with speed. The landing effect was already one ring mesh/material per level; it remains one ring and one draw call *only while visible*, no new per-event mesh/material/geometry, and no new per-frame object allocations. Per landing: a few scale/color writes and a tone already present; per pulse frame: scalar/opacity updates on the existing ring. Streaks, trails and dust were deliberately not amplified to avoid clutter. CPU/GPU *timings* and actual draw calls still need browser profiling: this source-level budget is not a measured GPU benchmark.

Benchmark / tests performed: `node --check Pages/Journey/Journey.razor.js` passed; `npm run test:journey` passed 16/16 (post-change run, 51.61 ms total). Static before/after landing resource count: 1 ring mesh, 1 geometry and 1 material per level both before and after; 0 new event allocations. This test suite covers terrain/route/music/quality but not landing UI transitions. No browser QA performed; no local app/browser session or GPU timing collected. For browser sign-off, play at desktop and mobile sizes, land a normal jump, clean trick and misaligned trick; collect a pickup on the landing frame and cross 500 m on a trick, confirm trick notice holds then milestone appears, restart mid-pulse, and compare `?debug` render.calls/FPS plus browser CPU/GPU frame timings with baseline at matched speed and resolution.

Potential regressions: warm/copper ring contrast varies by biome and low-end device; successive landings reuse and restart the same ring, not multiple concurrent pulses. A later major announcement can extend a pending milestone's delay; milestone score and sound still occur at crossing. Existing per-frame fleck mesh creation and 72 matrix writes are unchanged and remain separate performance follow-ups.

Remaining work: GameDirector/AnimationAgent/AudioAgent/UiAgent to validate the event timing and notice hierarchy in browser; PerformanceAgent to measure CPU/GPU frame times, draw calls and readability at mobile refresh rates before additional VFX or trail pooling.

## Pickup confirmation follow-up (2026-09-24)

Task: add a bounded, legible pickup confirmation without increasing trail or speed-streak density. Changes: one small accent-colored ring mesh/geometry/material created per selected level, initially hidden, repositioned and restarted on collection; opacity and scale fade over 0.16 s. A landing hides it and blocks pickup flashes while the landing pulse remains visible, including same-step landings. Reset hides/zeros it; existing `clearScene` scene traversal disposes its geometry/material and clears the reference. Existing pickup score, notice, tone and shared skyway material are unchanged.

Files modified: `src/MudBlazorWebAppJeremyEtu.Client/Pages/Journey/Journey.razor.js`, `.opencode/notes/agents/vfx.md` only. Dependencies/ownership: GameDirector owns shared runtime integration and final browser sign-off; AnimationAgent owns rider pose; AudioAgent owns pickup/landing tones; UiAgent owns notice presentation. No changes to their logic.

Audit/budget and benchmark: `Particles.js` remains one 72-instance draw, 72 matrix updates per render frame; existing ground flecks remain nonpooled (up to 55 live, creation no faster than every 55 ms); 12 wind-streak clones remain level-scoped; landing pulse remains one reusable ring. Before/after source-level pickup confirmation resources: 0 → 1 mesh, 1 geometry, 1 material per selected level; 0 new per-pickup and 0 new per-frame object allocations, at most 1 extra draw call while visible for 0.16 s (never simultaneously with the landing ring). Per active frame: scalar/transform writes only. Existing PerformanceAgent local desktop Chromium narrow-viewport baseline is ~60 FPS / 15 calls per frame after ~3 seconds and two more minutes, not physical-mobile or a post-change measurement. No real CPU/GPU timings or matched before/after browser benchmark were collected; GPU impact and readability require profiling at matched speed/biome/resolution with `?debug` calls/FPS and browser CPU/GPU frame tools.

Tests performed: `node --check Pages/Journey/Journey.razor.js` passed (exit 0, no output); `npm run test:journey` passed 25/25, 0 failures, 81.776542 ms total. Tests do not exercise pickup flash, landing collision timing or GPU rendering. Potential regressions: accent contrast varies by biome; quick consecutive pickups restart rather than stack the same effect; browser/mobile timing and ring visibility around the relic remain unverified. Remaining work: GameDirector browser-check simultaneous landing/pickup, repeated collections, restart during flash, level switching/disposal and desktop/mobile frame costs; PerformanceAgent measure CPU/GPU costs before increasing VFX budget.

## R3 living world: fauna + rare events (VfxAgent + AnimationAgent hat, 2026-09-25)

Task: contracts-r3.md VfxAgent row. Deterministic, weather-aware fauna and rare events, GPU-instanced, created once per level, kept out of the playable lane.

Changes (new files only; nothing is wired yet):
- `wwwroot/js/journey/Wildlife.js` is the pure schedule (no three, no DOM).
  - `faunaPlan(seed, biome, act, conditions, out)`: flock, perched flush group, fennec, skinks, fireflies or glass moths.
  - `eventPlan(seed, biome, act, conditions)`: the rare event for an act, or null.
  - `isEventSlot`: slots fall on `(act + phase(seed)) % 3 == 0`, never act 0. A slot fills with probability 0.8 when some event is eligible. The event triggers at act-local 90 to 150, which is on the skyway deck.
  - Helpers: `dominantWeather`, `weatherWeight`, `eventEnvelope`.
  - Event ids match AudioAgent's `rareEventKind`: `leviathan`, `cranes`, `fogbow`, `caravan`, `bloom`, `moonVeil`, `constellation`, and `archChoir` (audio only).
  - Weather rules:
    - Sandstorm: no birds, fennec, skinks, motes or event.
    - Drizzle: half the birds, fewer fireflies.
    - Mist: 0.6 × birds.
    - `bloom` needs drizzle in the previous act. `fogbow` needs mist or drizzle, now or in the previous act, and the sun up.
    - No event when visibility is below 0.6.
  - Ground fauna stays in act-local [174, 240) ∪ [0, 44), away from the fork.
- `wwwroot/js/journey/runtime/Wildlife.js` is the renderer.
  - Exports `createWildlife(state)`, `updateWildlife(state, delta)`, `disposeWildlife(state)`, and `state.wildlife.meshes` (3 meshes).
  - Public read-only fields: `state.wildlife.{event, lastEvent, sightings, instances, draws}`.
  - Reads `state.weather`, `environment.clock` and `environment.fogColor`; never writes them. Levels and moods come from `levelAt` / `sequence.actAt`.
  - Calls `playSfx(state, 'rareEvent', { kind })` once per event, reusing one params object.
  - Pause and photo mode freeze time and trigger nothing new, but instances keep being written each frame, so a photo-mode camera pan stays correct.
  - A restart (x jumping back) clears transient state.
- `tests/journey-wildlife.test.mjs`: 4 tests.
  - Order-independent determinism and seed sensitivity.
  - Slot spacing and event/flock frequency.
  - Weather gating.
  - A runtime smoke test with stubbed three. It checks: 3 meshes and no re-creation, the idle warm-up contract, every instance at z ≤ −4.8, exactly one `rareEvent` cue, the pause freeze and idempotent dispose.

Rendering and budget (source-level count; nothing measured):
- 3 InstancedMeshes per level, 0 textures, 3 programs:
  - birds: V chevron, 2 tris, capacity 48, `MeshBasic`, double-sided;
  - motes: soft disc, additive, the Particles.js opacity node, capacity 64;
  - figures: octahedron parts, 8 tris, capacity 64: fennec puppet (11 parts, trot and sit), skinks, whales, caravan walkers, flowers.
- 0 draws when nothing shows, up to 3 at peak. Peak ≤ 176 instances and ≤ 736 tris.
- CPU per frame: direct writes into the existing typed arrays, a few `terrainHeight` calls (cached per mote cell) and about 108 integer hashes for motes. Nothing is allocated per frame.
- Instance offsets are relative to a mesh anchor at round(camX), for float32 precision in long runs.
- Silhouettes use `fog: false` and are hazed on the CPU toward `environment.fogColor` and by `(1 − visibility)`. The same haze fades whales, cranes and walkers in and out.
- Depths:
  - near fauna at z −4.9 to −6.2;
  - caravan at −12.5;
  - flock at −30 with scripted parallax 0.3;
  - whales at −62, behind ridge 0, parallax 0.08;
  - sky events at −84, in front of the sky plane at about −98.
- Colours: no warm pickup colours. Lanterns are pale. The slowest blink period is > 2.5 s, and there are no flashes.
- Not built: `mirage` (needs EnvironmentAgent's far layer) and a visual for `archChoir` (audio cue only).

Required GameDirector wiring:
1. `Pages/Journey/Journey.razor.js`:
   - Import `{ createWildlife, disposeWildlife }` from `../js/journey/runtime/Wildlife.js?v=…`.
   - In `prepareScene`, call `disposeWildlife(state)` just before `clearScene(state)`, and `createWildlife(state)` right after `createLevelScene(state, level)`.
   - In `dispose()`, call `disposeWildlife(state)` before `clearScene(state)`.
   - This order is required: if `clearScene` runs first, it frees the meshes and leaves a stale `state.wildlife`.
2. `runtime/Render.js`:
   - Call `updateWildlife(state, delta)` right after `updateEnvironment(state, delta)`, so weather, clock and fog are current. It must also come before `beginWarmupFrame`.
   - In `startPipelineWarmup`, add `...(state.wildlife?.meshes ?? [])` to `transients`. Idle pools keep `count 1` on a zero-scale instance with `visible false`, so the forced-visible warm-up builds the real pipelines.
3. `runtime/State.js`: add `wildlife: null`. `runSeed` is set in `start()` as the contract says; the plan picks up a seed change automatically.
4. `package.json`: add `tests/journey-wildlife.test.mjs` to `test:journey`.
5. Run `node tools/journey-versions.mjs`.
6. Optional: expose `state.wildlife?.{draws, instances, event, lastEvent, sightings}` in Diagnostics or journal hooks.

Audit follow-ups (not my R3 files, unchanged):
- `Particles.js` still writes 72 matrices per frame through `Object3D.updateMatrix`. It could move to direct array writes like the trail pool.
- The trail pool, landing pulse, pickup ring and 12 speed-streak clones stay as reported above.

Tests performed:
- `node --test tests/journey-wildlife.test.mjs`: 4/4 pass.
- `npm run test:journey`: 246/246 pass, 2.75 s.
- `node tools/journey-versions.mjs`: up to date.
- ESLint (`no-undef`, `no-unused-vars`) on the 3 new files: clean.
- Not done, per the testing budget: browser, screenshot and GPU/CPU benchmark.

Risks, pending browser sign-off by ArtDirection and GameDirector:
- The TSL mote node and `instanceColor` on `MeshBasic` / `MeshBasicNodeMaterial` are expected to work in r186 but have not been run on WebGPU or WebGL2.
- Whale and caravan framing depends on the ridge and parallax refactor.
- Fennec and flower ground contact at z −5 to −6 assumes the backdrop ground is near `terrainHeight`, the same assumption Scenery makes.
- Firefly peak 0.9 × additive may reach bloom.
- Warm-up with `count 1` has not been verified in the browser.
