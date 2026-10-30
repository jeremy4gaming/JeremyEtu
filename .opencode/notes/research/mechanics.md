# H2-001 — Horizons 2.0: new mechanics (design research, 2026-09-25)

Author: GameDesignResearchAgent, from GameplayAgent's point of view. **Docs only.** GameDirector must approve this before any implementation (see `.opencode/notes/vision.md`).
Scope: `/journey`, a side-view orthographic runner. It runs a fixed 120 Hz step and has one input (hold, release, hold in the air).

Evidence legend, used throughout:
- **[DOC]**: quoted or paraphrased from an official source that I fetched on 2026-09-25.
- **[SRC]**: read directly in a public source file (path given).
- **[PLAY]**: general player knowledge of the game. I did not observe it in this pass.
- **[INF]**: my own design inference.

Numbers marked *(calc)* come from the current `jump()` / `nextTravelSpeed()` formulas, simulated at 120 Hz in a scratch script. Every other number is a starting value to tune.

## 0. Baseline audit (read-only, code as of 2026-09-25)

**Input**
- `press` / `release` / `cancelInput` accept a single `inputOwner`.
- On the ground, holding charges the jump at 1.8/s and brakes speed by 0.6 m/s².
- Releasing launches `jump()` when the rider is grounded or has coyote time left (0.13 s).
- In the air, holding for more than 0.23 s of air time rotates the rider backward at 7.4 rad/s.

**Jump**
- Launch speed: `vy = 9 + 5.8·charge + 1.4·max(0, −slope) + min(2, 0.07·speed)`. Charge also adds `+1.1·charge` m/s of forward speed. Gravity is 20.
- Uncharged jump at the 7.2 m/s floor: vy 9.5, 0.95 s airborne, **6.8 u** of reach *(calc)*.
- Full charge at 12 m/s: vy 15.6, 1.56 s airborne, **20.5 u** of reach *(calc)*.

**Landing**
- `landingRoute()` does a swept test against the skyway ramp or deck and the ground, with a 0.45 u offset.
- `classifyLanding(turns, alignment)` returns clean (< 1.05 rad), difficult (> 1.3) or wipeout (> 2.2).
- A wipeout lasts 0.8 s, multiplies speed by 0.55 (floor 7.2) and refuses input during the tumble.

**Combo (`Combo.js`)**
- Only a clean flip opens a chain or refreshes grace to the full 2 s. Relics and skyway entry are support actions: at most 2 links and +0.4 s of grace each.
- Multiplier: `1 + ⌊links/3⌋`, capped at ×5. Time in the air never drains grace.

**Camera readability (important for everything below)**
- Visible height is 18 u on desktop and 15 u when narrower than 700 px.
- Desktop 16:9: about 32 u wide with a 6 u lead, so about **16–18 u visible ahead**, roughly 1.3–1.5 s at 12 m/s.
- Portrait 390×844: about **6.9 u wide** with a 1.7 u lead plus speed compensation, so about **5 u ahead**, roughly **0.4 s**.
- So no hazard can rely on being seen in portrait (see risk R1).

**Rider asset (`Rider.js`)**
- Named nodes already exist: `Board`, `Scarf`, `LeftArm`, `RightArm`. Grab, wing and grind poses can drive them without a new rig.

## 1. Benchmark

## Game Design References

### Reference 1
Game: Alto's Odyssey — [App Store listing including version history](https://apps.apple.com/us/app/altos-odyssey/id1182456409) (fetched 2026-09-25).
Feature studied: which traversal verbs are layered onto a one-touch trick system, and how the studio patched abuse and accidental input.
What works:
- **[DOC]** The listing names the verbs: "grind across vines, bounce atop hot air balloons, ride towering rock walls". It adds "moving grind rails, and wall riding", "swirling wind vortexes and rushing water", an "elegant one-touch trick system. Chain together combos" and a Zen Mode with "no scores, no coins".
- **[DOC]** Patch 1.0.4: "we've prevented the Wall Jump trick from triggering more than once on the same wall surface".
- **[DOC]** Patch 1.0.2: "3D Touch button unavailable for use prior to unlocking the wingsuit… to prevent player frustration experienced by accidentally turning this on!"
- **[INF]** Each new verb is a *surface* the landscape offers. The single input stays constant.
- **[INF]** Even that studio had to add (a) per-surface anti-farming and (b) gating of a second input that players triggered by accident.

Relevant principle:
- New verbs should be *contextual to terrain objects*, not new buttons.
- A surface pays once per contact.
- A second input must be optional, hard to trigger by accident, and introduced late.
- **Identity guard:** Horizons must **not** ship this combination: vine or rope grinds, balloon bounce, wall ride, wingsuit power-up, wind vortices. The proposals below deliberately diverge from it (architecture rails that sing, thermals with a handheld wing, no bounce objects, no wall ride).

### Reference 2
Game: OlliOlli World (Roll7) — [Steam page](https://store.steampowered.com/app/1190170/OlliOlli_World/) (fetched 2026-09-25).
Feature studied: an input grammar where a few verbs combine into lines; accessibility for new players.
What works:
- **[DOC]** "Flip and flow… as you grind, trick, and air your way", "levels with multiple paths", "Super tight controls… welcomes new players… without fear of faceplanting the curb".
- **[PLAY]** Tricks, grinds and landings are separate small verbs that chain in the air, on rails and on landing. My memory of the exact stick and button mapping is not verified from an official source, so I do not transfer it.
- **[INF]** Depth comes from *combining* few verbs, not from many buttons. The ground between verbs is where the line is at stake.

Relevant principle:
- A small verb set (jump, spin, grab, grind, glide) whose *sequence* creates style.
- Reward variety within a line.
- Keep failures soft so a beginner can still ride through.

### Reference 3
Game: Tiny Wings (Andreas Illiger) — [App Store listing](https://apps.apple.com/us/app/tiny-wings/id417817520) (fetched 2026-09-25).
Feature studied: one input whose meaning comes from the slope under the player.
What works:
- **[DOC]** "Use the hills as jumps - slide down, flap your wings and fly!" and "simple 'one button' (ok... maybe 'one tap') arcade game".
- **[PLAY]** Holding makes you heavier on downhills. Releasing on the rise launches you.
- **[INF]** Rhythm with the terrain is a contemplative skill: it is expressive, never punishing, and taught by the landscape itself.

Relevant principle:
- Horizons' existing hold should mean "tuck into the descent" (pump) on downhills, instead of only braking.
- The same finger, a new meaning, readable from the slope.
- Principle only. Horizons keeps its own charge/brake model and adds no bird, wings, islands or day timer.

### Reference 4
Game: Journey (thatgamecompany) — [official page](https://thatgamecompany.com/journey/) (fetched 2026-09-25).
Feature studied: gliding as wonder rather than as a challenge.
What works:
- **[DOC]** "Soar above ruins and glide across sands as you explore the secrets of a forgotten civilization."
- **[PLAY]** Flight there is tied to a cloth or scarf resource that grows by collecting glyphs. That is a signature identity element.
- **[INF]** Glide feels contemplative when it comes *from the world* (wind, ruins) and has no fail state.

Relevant principle:
- Horizons' glide is **environmental**. Lift exists only in visible thermal columns, with no meter, no collectible length and no power-up.
- The cloth is a **handheld wing-sail** (wing-foil / land-sailing lineage), not the scarf. The rider's scarf stays decorative and serves as a wind telltale.

### Reference 5
Game: Celeste — [NoelFB/Celeste `Source/Player/Player.cs`](https://github.com/NoelFB/Celeste/blob/master/Source/Player/Player.cs).
- The repo README states the classes are published "as a learning resource". Its MIT licence covers only this code, not the game or its assets.
- **[SRC]**, principles only, no code reused.

Feature studied: forgiveness windows that make a precise game feel fair.
What works:
- **[SRC]** Named tolerances: `JumpGraceTime = 0.1f` (coyote time), `WallJumpCheckDist = 3` (a wall jump is accepted 3 px away from the wall), `UpwardCornerCorrection = 4` (nudge around corners).
- **[SRC]** Apex half-gravity while jump is held: `mult = (|Speed.Y| < HalfGravThreshold && Input.Jump.Check) ? .5f : 1f`.
- **[INF]** Leniency is spread across many small, invisible tolerances, not one big assist.

Relevant principle:
- Every new contact gets an explicit, testable tolerance constant: rail latch distance, grab tap time, thermal edge, obstacle hitbox shrink, rising grace.
- Favour the player at every boundary.
- Horizons already has coyote time of 0.13 s; the same philosophy applies to rails and hazards.

## Application to our game
Problem:
- Horizons has one expressive trick (the backflip) and one route decision per act. There is no way to *move with* the architecture it now shows (aqueduct, lintels, terraces), and no soft challenge.
- The user wants grind, glide, more tricks and obstacles. The game must stay contemplative, one-button friendly (two inputs at most), readable in portrait and original.

Principles identified:
- Contextual verbs on world surfaces (Alto's).
- Few verbs combined into lines, with a variety reward (OlliOlli World).
- Terrain gives the input its meaning (Tiny Wings).
- Environmental, meter-free glide (Journey).
- Explicit tolerances on every contact (Celeste).
- Pay once per surface, and gate the second input (Alto's patch notes).

What we should implement:
- MVP wave of three mechanics: **Chant de pierre** (grind on stone lintels and aqueduct parapets, with a musical cadence hop), **Saisie + variété** (a tap-in-air grab and a variety reward in `Combo.js`), and **Souffles** (thermal columns plus a handheld wing).
- Later waves: **Pompage** (pump), **Obstacles lisibles** (rocks and fallen pillars, recoverable stumble), an optional second input (reverse spin, grab anywhere), then **chasms** with a thermal or rail bridge as the answer.
- Wall-ride and bounce are **not recommended** (identity guard, Reference 1).

Why:
- Each verb reuses what exists: hold/release, landing classification, the combo grace window, skyway-style surfaces and the 240-u act determinism.
- Each verb is introduced by the landscape rather than by a new button.

Expected player experience:
- The rider reads a lintel and jumps onto it. Stone joints chime in the biome's key, and hopping off on the last joint resolves the phrase.
- A tap mid-air makes the rider reach for the board.
- In a shimmering column of rising sand, pressing opens a hand wing. The rider floats above the ruins, releases, flips and lands soft.
- Failure costs only the chain or a little speed, never the journey.

Technical impact:
- Two new pure, Node-testable modules: `Moves.js` (move rules) and `Features.js` (deterministic placement).
- Extensions to `Combo.js` and to `WorldSequence.nextTravelSpeed` / `landingRoute`.
- Integration in the new `runtime/*` modules (Simulation, World, Input, Feedback, Hud, Audio), plus instanced meshes and pooled VFX. Details in §3–4.

Performance impact:
- A few scalar operations per fixed step. Each check covers only the ≤ 3 features in the current act.
- Target: 0 allocations per frame; about +1 draw call per feature type (instanced per level, GAME-027 pattern); +1 pooled VFX draw per visible thermal.
- Grind notes stay within the Sfx voice cap of 10.
- Must be measured against the arches/falaises baseline at the same x.

### Technical source study (user-supplied Three.js projects, distinct from game design)

Inspected source files, not READMEs. Licences checked through the GitHub API or LICENSE files. **No code or assets reused.**

| Project (file) | Licence | What the source actually does | Principle for Horizons | Relevance / rejected parts |
| --- | --- | --- | --- | --- |
| Subway Surfers Three.js — [yokki-vans/subway-surfers-3d `game.js`](https://github.com/yokki-vans/subway-surfers-3d/blob/master/game.js). **I am not sure this is the repo the user meant**; several clones exist. | none declared (all rights reserved) | `OBSTACLE_TYPES` tags each hazard with the move that answers it (`action: 'jump' \| 'switch' \| 'walk'`). `MIN_GAP_BETWEEN_OBSTACLES: 24`. The lane is never the same as the last obstacle's. A glow pulses when `dz < 15`. `checkCollisions()` has a rising grace ("frontDist < 2.5 && playerVY > 0 → allow"). | Tag every hazard with its answer (jump, grind or glide). Enforce minimum gaps. Add a proximity telegraph and a rising-grace tolerance. | Relevant to obstacles. Rejected: `Math.random` placement (not deterministic), `new MeshStandardMaterial` per obstacle, game over on contact, three-lane logic. |
| Subway Surfers Three.js — [KSVSC/Subway-Surfers `subway.js`](https://github.com/KSVSC/Subway-Surfers/blob/master/subway.js) | none declared | Two hazard tiers: a train sets `player.alive = 0`; small obstacles apply `alive -= 1` and `zspeed -= 0.05`. | Two-tier consequences: a **stumble** (speed and chain) versus a **wipeout** (existing). | Rejected: `new THREE.Box3` per frame, wall-clock `Date.now()` jump timers (not fixed-step). |
| [Axis Rush `track.js`](https://github.com/tonym128/axis_rush/blob/master/track.js) | ISC (LICENSE.md) | `generateItems()` codes boosts and recharges as emissive neon and obstacles as dark, rough, non-emissive boxes. | Colour semantics: **interactive = light/emissive, hazard = dark/matte, never amber** (amber stays for relics). | Rejected: random ring placement and racing weapons. |
| [Redrock `track.js`](https://github.com/StarKnightt/redrock/blob/main/src/world/track.js) (studied 2026-09-24) | none declared | An explicit phase schedule for the route. | A per-act **feature schedule** (rest, then teach, then combine), not local random spawning. | Car physics and 3D circuit not transferable. |
| [Wasteland Rally `GameState.ts`](https://github.com/askarthemasss/wasteland-rally/blob/main/src/core/GameState.ts) (studied 2026-09-24) | none declared (API, 2026-09-25) | Explicit lifecycle states. | Replace the growing list of booleans with an explicit **rider surface/air-mode state** (§3.0). | Lifecycle is session-level; we apply it to the rider. |
| Nordschleife Racer, Minecraft Three.js (prior entries, MIT) | MIT | Bounded effect pools; bounded instanced world. | Every new VFX is pooled and capped; features are instanced per level. | Camera/FOV and voxels not relevant. |
| Minicraft (likely [0kzh/minicraft](https://github.com/0kzh/minicraft), none declared); Racing Circuit (likely [iivvaannxx/racing-circuit](https://github.com/iivvaannxx/racing-circuit), MIT) | as stated | **Not inspected in depth.** Identification is uncertain because the URLs are not in `.opencode/notes/`. Voxel and circuit projects have no mechanic relevant to a side-view board runner. | — | GameDirector should confirm the URLs if a study is wanted. |

## 2. Input grammar proposal

Rule of thumb for the player: **"On the ground, hold to prepare. In the air, hold to spin. In the wind, hold to glide. A quick touch is a grab."** Rails need no input to latch; you land on them.

### 2.1 One-button grammar (default, complete game)

| Context | Press / hold | Release | Tap (< 0.16 s) | New? |
| --- | --- | --- | --- | --- |
| Ground, flat or climbing | charge, brake 0.6 (existing) | jump (existing) | small hop (existing) | — |
| Ground, descending slope < −0.12 | **pump**: charge without braking, +25 % slope gravity | jump (existing) | small hop | Wave 2 |
| Before the fork (existing) | hold = keep the lower route | — | — | — |
| Rail (grinding) | charge the hop; no brake, crouched pose | **hop off the rail**; inside the last-joint window it counts as a **cadence** | small hop | MVP |
| Air, near upright, no thermal | backflip after 0.23 s of air time (existing) | stop spinning | **grab** (rotation during the tap is eased back) | MVP |
| Air, mid-flip (\|angle\| ≥ 0.6) | keep spinning | stop | nudge (existing behaviour, no grab) | — |
| Air, **inside a thermal**, new press | **open the wing** (the rider eases upright) | fold the wing | — (the wing needs a hold) | MVP |
| Air, wing open, leaving the thermal | keep gliding while held | fold, then free fall; a new press = backflip | — | MVP |
| Stumble (Wave 2) | accepted after 0.25 s | — | — | Wave 2 |
| Wipeout (existing) | refused for 0.8 s; a fresh press is required | — | — | — |

Disambiguation rules (they become tests):
1. A press that began *outside* a thermal stays a spin when the rider enters one. The wing opens only on a **new press** made inside the column.
2. A grab requires air time ≥ 0.23 s at the press, \|normalized angle\| < 0.6 and a release within 0.16 s. Otherwise the current behaviour is unchanged, so fine-tuning mid-flip still works.
3. Rails latch automatically on a descending swept contact when alignment ≤ 1.3 rad. Pressing is never needed to grind.

### 2.2 Optional second input ("Style"), Wave 2

Enabled by a settings toggle "Deux commandes" (default **off**). It is also shown after the player has banked a ×3 chain, following Alto's "gate the second input" lesson. It adds depth and nothing required:

| Context | Style tap | Style hold |
| --- | --- | --- |
| Air (any angle) | grab even mid-flip ("salto groupé", +60 bonus when a grab overlaps rotation) | **reverse (front) spin**, 6.2 rad/s, slower so it reads differently |
| Rail | "posture" style flourish: +40, once per rail | — |
| Ground | nothing (avoids accidental input) | nothing |

Keyboard:
- Primary stays `Space` / `ArrowUp` / `KeyW`.
- Style = `ArrowDown` / `KeyS` / `ShiftLeft` / `ShiftRight`.
- `Escape` / `Backquote` are unchanged.
- Gamepad (later): A = primary, X = style.

### 2.3 Onboarding order (deterministic by act, hints once per profile)

| Order | Where | Mechanic | Hint (Hud `routeHint`, first time only; `localStorage` flag owned by ProgressionAgent) |
| --- | --- | --- | --- |
| 1 | act 0 (existing) | jump + backflip | existing tip |
| 2 | act 1, lower route | first stone lintel, low (0.8 u) and long (28 u) | « SAUTEZ SUR LA PIERRE · ELLE CHANTE » |
| 3 | act 1, end of the same lintel | cadence hop | « RELÂCHEZ SUR LA DERNIÈRE NOTE » (only after the first grind) |
| 4 | act 2 | grab | « TOUCHE BRÈVE EN L'AIR · SAISIE » (after the first jump with ≥ 0.6 s of air time) |
| 5 | act 3 | first thermal, over a safe flat stretch | « DANS LE SOUFFLE · MAINTENEZ POUR L'AILE » |
| 6 | after acts 1–3 | variety (result card tip only; no mid-run text) | « VARIEZ LES FIGURES : CHAQUE NOUVELLE FIGURE AJOUTE UN LIEN » |
| 7 | Wave 2, act ≥ 4 | pump, obstacles | « DANS LA DESCENTE · MAINTENEZ POUR PRENDRE DE L'ÉLAN » / hazards use cues, never text |

Rules:
- Never more than one new verb per act.
- Act 0 of *every run* stays verb-free apart from the existing jump and flip.
- Zen mode (H2-002) shows no hints after the first run.

### 2.4 Mobile touch layout

- **One-button (default):**
  - The whole stage plus the existing right-side `journey-touch` button act as primary.
  - Nothing new on screen.
- **Two inputs (opt-in):**
  - A second round button, "STYLE", sits bottom-left, ≥ 64 px, 16 px + `env(safe-area-inset-*)` from the edges.
  - Primary stays the right button and the right 65 % of the stage. The left 35 % of the stage is Style.
  - Pointer ids get **separate owners**: `primaryOwner` and `styleOwner`, replacing the single `inputOwner`. Each is cancelled independently on `pointercancel`, `lostpointercapture`, blur and pause.
- **HUD conflict:** the combo pill currently sits bottom-left on screens ≤ 700 px. In two-input mode it must move to top-centre (UiAgent).
- **Accessibility:** a setting for the tap threshold (0.12–0.22 s, default 0.16). All hold durations are in simulation time, so they are frame-rate independent.

## 3. Mechanic specs

### 3.0 Shared foundation (prerequisite for all)
- **Rider state:** `surface ∈ {ground, skyway, rail}` when grounded; `airMode ∈ {free, wing}` when airborne; transient timers `grab`, `stumble`, `wipeout`. This replaces implicit combinations of booleans (Wasteland Rally principle). The debug snapshot exposes all of them.
- **Swept contacts:** every new surface uses the `landingRoute` pattern: compare the previous and current step against the same surface function, with a 0.45 u foot offset. **GAME-028 / H2-005 must land first**, because rising slopes currently overtake the rider by 0.6–1.1 u; rails and obstacles would inherit that bug.
- **Placement:** a pure `Features.js`, `actFeatures(levelId, actIndex)`.
  - Returns a frozen list `{ id, kind, x0, x1, … }` computed with `hash(actIndex, salt)` from WorldSequence.
  - Bounded cache like `phraseCache`; identical output whatever the loading order.
  - **Anchoring:** features tied to the skyway use act coordinates (240). Features tied to terrain shape (arches step edges, gorges) use lap coordinates (232) with `terrainHeight`. A validator test sweeps 100 acts and checks there is no overlap with forbidden zones.
- **Forbidden zones (all features):**
  - The fork, act-local [56, 90].
  - Act seams, [0, 8] and [232, 240].
  - Within 6 u of a ground relic.
  - Within 8 u after any forced landing zone (rail end, thermal exit, chasm lip).
  - Two "demands" (rail entry, obstacle, thermal) closer than 40 u apart.
- **Combo extension (GameDirector decision required):**
  - Widen the "trick" class from *clean flip* to {flip, grab, air-entry grind, cadence, reverse spin (W2)}.
  - `comboTrick(combo, kind, links, points)` in `Combo.js` refreshes grace like `extendCombo`.
  - **Variety:** the first occurrence of each `kind` in a chain gives +1 link ("VARIÉTÉ"). Repeats of a kind within a chain score ×1, ×0.75, ×0.5, then ×0.25 as a floor.
  - Supports (relic, skyway, wing-open, clearing an obstacle) keep the existing 2-links-per-trick cap and +0.4 s top-up.
  - A new landing classification: `classifyLanding(tricksThisJump, alignment)`. Clean if tricks > 0 and alignment < 1.05.
  - Invariant kept: passive riding can never open a chain.

### 3.1 Chant de pierre — musical grind (MVP)

**Twist**
- Rails are **architecture**: aqueduct parapets, fallen lintels, broken bridge beams. They are never vines or ropes.
- Each stone joint rings one note of the biome's scale. Hopping off on the final joint resolves the phrase (a "cadence").

**Rules**
- **Latch conditions:**
  - The rider is descending (vy < 0).
  - The swept test crosses `railY(x) + 0.45` with a tolerance of +0.35 above.
  - x is within [x0 + 0.3, x1 − 1.0].
  - Alignment ≤ 1.3 rad (`DIFFICULT_ALIGNMENT`).
  - A clean flip landed onto a rail is both a flip trick and a grind trick.
- **Misaligned contact** (> 1.3): no latch. The rider passes through the rail and resolves the landing on the ground below with the normal classification. Nothing special happens on the rail, so there is no new failure type.
- **On the rail:**
  - Height is `railY(x) + 0.45`; rails are straight lines (x0,y0) to (x1,y1).
  - Speed: `nextTravelSpeed(speed, railSlope, true, dt, false, { friction: 0.08 })`, i.e. slope gravity with lower friction. Holding does not brake.
  - Charge builds at the existing 1.8/s.
- **Hop:** `vy = 7.8 + 4.2·charge + min(2, 0.07·speed)`. Uncharged at 12 m/s that is vy 8.6, 0.86 s and 10.4 u *(calc)*. It allows transfers from one rail to another.
- **End of rail:** automatic exit with `vy = max(2, 0.14·speed)` plus the slope component, like the skyway exit.
- **Cadence window:** the hop is released within the last `max(3 u, 0.22 s·speed)` of the rail.
- **Anti-farm:**
  - Only the first air entry per rail id counts as a trick. Re-landing on the same rail is support at most (Alto's patch principle).
  - Accrual is capped per rail.

**Numbers**

| Constant | Value |
| --- | --- |
| Rail height above ground (lower route) | 0.8–1.4 u |
| Parapet above skyway deck | 1.1 u |
| Rail length | 16–36 u (1.3–3 s at 12 m/s) |
| Joint spacing | 4 u (note rate 3–7 per second at 12–28 m/s) |
| Latch tolerance | +0.35 u |

**Scoring**

| Event | Kind | Points | Links |
| --- | --- | --- | --- |
| Air entry | trick `grind` | 100 | 1 |
| On the rail, chain live | accrual | 40/s into pending, capped at 120 per rail | — |
| Cadence | trick `cadence` | 150 | 1 |

- Grace is **frozen while on a rail**: `tickCombo` treats a rail like the air. The chain can bank only on ground or skyway.
- A full line (flip onto a rail, cadence, then grab) gives about 9 links, ×4 *(calc from the variety rule; review against the ×5 cap)*.

**Failure modes (all recoverable)**
- Misaligned contact: fall-through, then normal landing rules.
- Late hop past the rail end: just the automatic exit.
- Rail ends always lead onto safe ground with at least 8 u clear.

**World placement (WorldGenerationAgent)**

| Where | Rails | Detail |
| --- | --- | --- |
| Lower route, act ≥ 1 | 1 | local 100–136 (under the skyway deck, so the lower line gains its own expression); height 0.8–1.2 |
| Skyway deck, act ≥ 2 | 0–1 | parapet at local 104–136 (inside the deck [86, 150]) |
| Act ≥ 5, 30 % of acts (hash) | 1 two-rail "phrase" | gap 8–10 u, reachable by an uncharged hop at ≥ 9 m/s; test this |

Biome skins:
- Desert: sandstone beams half-buried.
- Canyon: old bridge railings ("Ponts anciens" mood).
- Oasis: stone canal lips.
- Ruins: aqueduct parapet and fallen lintels between terraces, placed from step edges in lap coordinates.

- **Telegraph:** the rail is itself a raised, light-topped silhouette; it needs no warning. For portrait, place a short ground "plinth" 12 u before x0 as a lead-in.
- **Reachability test:** every lower rail must be latchable from uncharged and full-charge jumps at 7.2, 10, 13, 16, 20 and 24 m/s, with ≥ 6 launch points each (same method as world.md test 6).

**Art / VFX / SFX / animation hooks**
- **Art:** one lintel geometry per biome, instanced per level (GAME-027). A thin pale top edge (the interactive value), joints visible every 4 u. Place at z ≈ 0.6, just behind the rider, so riding "on" it reads correctly.
- **VFX:** small sparks or sand puffs at each joint from the pooled trail. A soft ring at the cadence (reuse `landingPulse`).
- **SFX:** `grindStart`, `grindJoint {index, biomeRoot}` using `Sfx.PICKUP_LADDER` semitones above `BIOME_ROOTS`, `grindCadence` (tonic plus fifth), `grindSlipThrough` (soft scrape). Joint notes must duck under music like pickups do.
- **Music:** request `INTENSITY.FLOWING` while grinding. No new layer.
- **Animation (`Rider.js`):** grind crouch (board parallel to the rail, arms out, scarf streaming back), and a small kick pose at the cadence.

**Physics integration points**
- `Features.js`: `railsInAct`, `railY`.
- `Moves.js`: `railLatch(prev, cur, rail, alignment)`, `railHopVelocity(charge, speed)`, `inCadenceWindow(x, rail, speed)`.
- `WorldSequence.nextTravelSpeed`: optional `{ friction, pump }` parameter; the default is unchanged.
- `runtime/Simulation.js` (from `step()`): rail check *before* `landingRoute`, grounded rail branch, rail-end exit.
- `jump()` becomes `launch(kind)`.
- `Combo.js`: `comboTrick`.
- `runtime/World.js`: rail meshes per chunk.

### 3.2 Saisie + variété — grab and style (MVP)

**Rules**
- **Trigger:** air time ≥ 0.23 s at the press, \|angle\| < 0.6 rad, release within 0.16 s.
- The rotation gained during the tap (≤ 1.18 rad *(calc 7.4 × 0.16)*) is eased back to the angle at the press over 0.15 s. The landing is therefore not affected.
- **Grab pose:** 0.40 s, at most 3 per jump. A new press during the pose cancels it and starts spinning.
- **Late grab:** landing while more than 0.06 s of grab pose remains counts as "difficult": chain lost, −3 m/s, notice « SAISIE TROP TARD ». Never a wipeout.
- **Variety** (see §3.0): kinds are flip, grab, grind, cadence, and reverse (W2).
- **Scoring:**
  - Grab: trick `grab`, 120 points, 1 link, plus the variety link the first time in the chain.
  - Three grabs in one jump: 120 + 90 + 60.
  - Flip plus grab in one jump: both count on the clean landing.
- **Wave 2, second input:** Style tap = grab at any angle (+60 "groupé" bonus if a rotation happens in the same jump). Style hold = reverse spin at 6.2 rad/s, 275 points and 2 links per turn. Turns are counted per direction; landing alignment uses the net angle.

**Failure modes:** only the late grab, which is soft and readable by the pose.

**World placement:** none. It happens wherever there is air time ≥ 0.6 s, meaning any charged jump, a rail hop, or a thermal.

**Hooks**
- **Animation:** `LeftArm` or `RightArm` reaches to `Board`; the board tilts 20°. Alternate the hand per grab so repetition looks alive.
- **SFX:** `grab` (cloth snap, short).
- **VFX:** none. The pose is the feedback; keep the sky clean.
- **HUD:** the trick list goes into the existing landing notice only (« SALTO · SAISIE · +370 ×2 »).

**Physics integration**
- `runtime/Input.js`: press timestamp in simulation time.
- `Moves.js`: `classifyTap(pressAirTime, angle, heldTime)` and `grabState`.
- `runtime/Simulation.js`: the airborne branch (rotation rewind), and landing through `classifyLanding(tricks, alignment)`.
- `Combo.js`: `comboTrick('grab', …)`.
- Update tests: `journey-combo` exploit re-simulation with grab spam (the 0.4 s pose times 3 caps it).

### 3.3 Souffles + aile de main — thermals and wing glide (MVP)

**Twist**
- Lift exists only in visible rising-sand or spray columns.
- The rider lifts a small **handheld wing-sail** (land-sailing and wing-foil lineage). There is no meter, no power-up and no scarf mechanic.
- The scarf flutters upward when the rider enters a column, as a telltale.

**Rules**
- **Thermal shape:** width W = 10 u (8–12), top = local ground + 12 u. Lift fades linearly over the top 2 u.
- **Opening:** a new press while airborne inside the column opens the wing. The rider eases upright at 8 rad/s, and any partial rotation is discarded (not scored).
- **Inside, wing open:** net vertical acceleration +16 (lift 36 − gravity 20) up to vy +6. Horizontal drag 1.5 m/s² (floor 7.2).
- **Outside, wing still held:** gravity × 0.28 (5.6), sink capped at −2.4 m/s, horizontal drag 0.35 m/s².
- Releasing folds the wing and restores normal gravity; the next press is a backflip. Re-opening happens only inside a thermal.
- Any landing with the wing open is a forced **soft ordinary landing** (upright, no wipeout).
- **Gain** *(calc, entering with vy 0)*: +7.3 u at 7.2 m/s, +4.0 u at 12 m/s, +1.9 u at 20 m/s. Faster riders gain less, but their jump apex is already higher; tune W or scale the drag with speed if playtests feel flat. Glide from +7 u covers 21–56 u.
- **No hover exploit:** forward speed stays ≥ 7.2, so the rider crosses a 10 u column in ≤ 1.4 s.
- **Scoring:**
  - Wing opened = support `souffle`, 1 capped link, and only if a chain is live.
  - The wing itself earns no points (contemplative). The rewards are thermal relics placed high in or just after the column, and flips done after folding.

**Failure modes:** none. A missed thermal is only a missed opportunity.

**World placement**

| Act range | Thermals per act |
| --- | --- |
| act ≥ 3 | 0–1 |
| difficulty ≥ 3 | 1 |
| Wave 3, chasms ≥ 8 u | mandatory (see 3.6) |

Where they go (by biome):
- Arches: over terrace step edges, in lap coordinates.
- Canyon: gorges.
- Oasis: waterfall or fountain spray columns.
- Desert: over dark sun-heated rock beds.
- Near the skyway exit (local 150–174), to carry upper-route riders.

Clearance: ≥ 14 u of vertical space (for the camera, see R4). No skyway deck directly above.

**Telegraph** (needs ≥ 1.5 s, i.e. 18–42 u at 12–28 m/s):
- The column's particles lean into view before its base does.
- A **wind swell** on the ambient bus 1.5 s ahead, a cross-modal cue that works in portrait.
- The scarf telltale.

**Hooks**
- **VFX (VfxAgent, `Particles.js`):** one pooled `InstancedMesh` of about 48 motes per visible thermal, with vertical scrolling done in the shader (TSL) so no CPU per mote. A cap of 2 thermals visible. Wing trail: reuse the trail pool.
- **Art:** the wing is a new `Rider` GLB node, hidden by default: a low-poly, cream-colored cloth wing so it is not amber.
- **SFX:** `thermalEnter` (airy swell), `wingOpen` / `wingFold` (cloth). Wind ambience gain follows vy.
- **Music:** `FLOWING` intensity, plus an optional sustained pad note while the wing is open.
- **Animation:** arms up holding the wing boom, board trailing, scarf lifted.
- **Camera:** see R4. Y is currently clamped to 14; consider a softer clamp or a slight zoom-out while the wing is open.

**Physics integration**
- `Features.js`: `thermalsInAct`, `thermalAt(x, y)`.
- `Moves.js`: `wingAcceleration(inThermal, heightAboveBase, vy, speed)`.
- `runtime/Simulation.js`: airborne gravity branch and landing override.
- `runtime/Input.js`: distinguishes a new press from one already held (it already has `inputOwner`).
- Tests: glide reach, no hover, a press held from outside does not open the wing, landing with the wing open is ordinary.

### 3.4 Pompage — pump (Wave 2; tiny cost, high feel)

**Rules**
- When grounded, charging and slope < −0.12: no 0.6 braking, and slope gravity gets +25 %.
- On flats and climbs, charging keeps the current braking.
- Example: slope −0.3 gives +1.4 m/s² compared with today while charging; a 2 s descent gives about +2.9 m/s.
- The speed cap of 28 is unchanged.

**Readability:** a deeper crouch while pumping, with sand spray from the trail pool.

**Risks**
- Higher average speed hurts portrait look-ahead and relic reachability. Rerun the world.md jump sweep up to 24 m/s.
- The ISS-018 exploit re-simulation in `journey-combo` must still pass.

**Integration:** the `nextTravelSpeed(..., { pump })` pure change plus tests.

### 3.5 Obstacles lisibles — rocks and fallen pillars (Wave 2)

**Types, each tagged with its answer**
- `rock`: height 0.7–1.0, width 1.2–2. Answer: jump.
- `pillar`: a fallen column, height 1.1, width 3–6. Answer: jump **or grind** (its top is a short rail).
- *No duck-under obstacles*, because there is no duck verb.

**Contact (ground only)**
- **Stumble:** speed × 0.7 (floor 7.2), chain lost, a 0.35 s stagger pose. Input is accepted after 0.25 s, unlike the wipeout's 0.8 s.
- The rider **passes through**; the obstacle tilts or crumbles visually. There is never a hard stop, and never a game over.

**Tolerances (Celeste principle)**
- The hitbox is 80 % of the visual.
- Clear if feet (`y − 0.45`) > top − 0.1.
- Rising grace: vy > 0 within 0.3 u of the front face → pass.
- Uncharged jump launch window over a 0.8 u high, 1.6 u wide rock: 0.54 s at 7.2 m/s, 0.67 s at 12, 0.79 s at 20 *(calc)*.

**Scoring:** clearing an obstacle = support `survol`: +25, and a capped link only when a chain is live. It never opens a chain.

**Placement**
- None in act 0 or in the first 300 u of a run.
- 1 per act at difficulty 1–2, 2 per act at difficulty 3–4. Never more than 2.
- Inside the skyway zone [62, 174]: lower route only, so the upper route is the "safe but demanding" choice.
- Also allowed in [8, 56] and [180, 232]. Never within 6 u of a ground relic, 8 u of a landing zone, or 40 u of another demand.
- On slopes |s| ≤ 0.45 only.
- **Zen mode:** obstacles are off.

**Telegraph**
- A precursor ≥ max(24 u, 1.6 s·speed) ahead: a pebble scatter or cairn.
- Hazards are dark and matte with a pale rim, never amber (Axis Rush principle).
- A short wind-whistle cue.
- **Portrait: blocked until GAME-029 lands.** It needs an edge chevron (Hud) or more portrait look-ahead, since only about 5 u are visible.

**Hooks**
- **Art:** 2 GLB nodes per biome, instanced per level.
- **SFX:** `stumble`, `obstacleClear`.
- **Animation:** stagger (reuse the wipeout squash at 40 % amplitude).
- **Integration:** `Features.obstaclesInAct`, `Moves.obstacleContact`, a Simulation grounded branch.

### 3.6 Chasms (Wave 3, depends on 3.1 and 3.3)

**Types**
- **Narrow** (lip to lip 3–5 u): always cleared by an uncharged jump at the floor speed (6.8 u reach, margin ≥ 1.8).
- **Wide** (8–16 u): **always** has a thermal over it **or** a rail bridge (broken beam) across it.

**Falling in**
- About 0.5 s fade, then respawn at the far lip + 2 u at 7.2 m/s, chain lost. About 1.0 s total, no other penalty.
- The camera follows down by at most 3 u.

**Placement:** act ≥ 6, at most 1 per act, lower route only, never on a phrase seam.

**Technical cost (high)**
- A pure `voidSpanAt(level, x)`: collision is ignored across the span.
- The terrain mesh in `World.js` must split its strip or cap both lips.
- Seam, reachability and determinism tests for all four biomes.

### 3.7 Explicitly not recommended

- **Wall-ride** and **bounce objects** (balloons, awnings, geysers used as trampolines): too close to the documented Alto's Odyssey set (Reference 1). "Wall jump" also appears there.
- **Rope or vine grinds:** the same reason. Rails stay architectural.
- **A balance meter on rails:** stress contradicts the contemplative tone. Grinding is safe once latched.
- If the user insists on a wall verb, it needs its own study and an identity distinct from Alto's (e.g. a carve inside concave aqueduct arches). It is out of scope here.

## 4. Priorities, dependencies, ownership

### 4.1 MVP wave (maximum 3 mechanics)

| # | Mechanic | Why first | Depends on |
| --- | --- | --- | --- |
| M1 | **Chant de pierre** (grind + cadence) | Uses the architecture already shown (aqueduct, lintels); a new verb with no new input; a musical identity | H2-000 split, **GAME-028** swept landing, GAME-027 instancing, Combo decision |
| M2 | **Saisie + variété** (grab + variety scoring) | Pure logic, no world assets; makes M1 and M3 combine into lines | H2-000, Combo decision |
| M3 | **Souffles + aile** (thermal glide) | The contemplative "wow"; one-button native; prepares chasms | H2-000, pooled TSL VFX, camera Y review |

MVP acceptance, per mechanic:
- Pure Node tests: latch, tap, variety, glide reach, exploit re-simulation.
- Browser QA on desktop and 390×844.
- Screenshot review in all four biomes.
- Draw calls ≤ baseline + 3 at the same x.
- 0 allocations per frame.
- Zen mode unaffected.

### 4.2 Later
- **Wave 2:**
  - Pompage (pure, 1 day).
  - Obstacles lisibles (needs **GAME-029** portrait look-ahead and hazard art).
  - Second input "Style" (reverse spin, grab anywhere), with two pointer owners in Input.
  - Rail pairs.
- **Wave 3:**
  - Chasms (needs M1, M3 and terrain void spans).
  - Per-biome rail and thermal variants.
  - Style tips on the result card.
  - Challenges (ProgressionAgent H2-002: "a cadence in every biome", "cross a chasm by wing").

### 4.3 File-ownership proposal (fits `wwwroot/js/journey/runtime/*`)

| Area | Owner | Files | Notes |
| --- | --- | --- | --- |
| Move rules (pure) | GameplayAgent | new `wwwroot/js/journey/Moves.js`, `tests/journey-moves.test.mjs` | no DOM/Three; constants in the header, like Combo.js |
| Combo rules | GameplayAgent | `Combo.js`, `tests/journey-combo.test.mjs` | `comboTrick`, variety, `classifyLanding(tricks, …)`; after the GameDirector decision |
| Feature placement (pure) | WorldGenerationAgent | new `wwwroot/js/journey/Features.js`, `tests/journey-features.test.mjs` | forbidden zones, reachability, determinism; **no JSON schema change** in MVP (code-generated) |
| Travel/landing physics | PhysicsAgent | `WorldSequence.js` (`nextTravelSpeed` option, `landingRoute`), GAME-028 | the default behaviour stays hash-identical |
| Simulation integration | GameplayAgent + PhysicsAgent, serialized | `runtime/Simulation.js` | single owner per wave |
| Input (2 owners, tap timing) | GameplayAgent + UiAgent | `runtime/Input.js`, `Pages/Journey/Journey.razor` (Style button), CSS | keep the no-argument touch exports |
| World meshes | ArtDirection + AssetAgent + PerformanceAgent | `runtime/World.js`, `Scenery.js`, `tools/build_journey_assets.py` | instanced per level |
| VFX | VfxAgent | `Particles.js` (thermal pool), `runtime/Feedback.js` | capped pools |
| Rider poses | AnimationAgent | `Rider.js` (+ wing node) | grab, grind crouch, wing, stagger |
| SFX / music | AudioAgent / MusicAgent | `Sfx.js`, `Music.js`, `runtime/Audio.js` | grind joints on the pickup ladder |
| Camera | CameraAgent | `runtime/Camera.js` | portrait look-ahead (GAME-029), wing Y |
| HUD / hints / settings | UiAgent (+ ProgressionAgent flags) | `runtime/Hud.js`, Razor, CSS | one-time hints; pill relocation |
| Review | QA / TechQA / Perf | `.opencode/notes/*` | after each mechanic |

## 5. Risks

| # | Risk | Mitigation |
| --- | --- | --- |
| R1 | **Portrait readability**: only about 5 u (0.4 s) of look-ahead, so hazards are unreadable | No obstacles until GAME-029. Cross-modal cues (wind swell, whistle). Edge chevrons. Rails and thermals are opportunities, so missing them costs nothing |
| R2 | **Input ambiguity** (tap vs nudge, spin vs wing) | Hard rules (§2.1) turned into tests. A grab needs a near-upright press. The wing needs a new press in a visible column |
| R3 | **Difficulty spikes / cognitive load** | One new verb per act; 40 u between demands; act 0 always clean; obstacles only at act ≥ 4 and capped at 2 per act; Zen mode removes hazards |
| R4 | **Camera**: the wing reaches ground + 12 while Y is clamped to 14; thermals can push the rider off-frame | CameraAgent reviews the Y clamp and a slight zoom while the wing is open; test in the canyon (skyway arch +5) |
| R5 | **Tone**: more notices and numbers erode the contemplative feel | Grind feedback is musical, not text. Notices only for bank ×2+ or first time. Variety explained on the result card. Zen mode hides scores |
| R6 | **Scoring inflation / exploits** | Once per surface; rail re-entry is not a trick; grab cap 3 per jump; supports stay capped; re-run the ISS-018-style simulation for each new verb |
| R7 | **Identity drift toward Alto's / Journey** | §3.7 guard: architecture rails, no vines/balloons/wall-ride; handheld wing, no scarf meter/wingsuit; ArtDirection review of silhouettes |
| R8 | **Physics debt**: rails and obstacles inherit rising-slope penetration (ISS-022) | GAME-028 first; swept tests on every new surface |
| R9 | **Performance** (particles, notes, meshes) | Instanced per level, pooled TSL motes (cap 2 thermals), ≤ 3 features checked per step, joint notes within the Sfx voice cap; measure draws/FPS against the arches baseline; phone GPU still unmeasured |
| R10 | **Determinism across lap (232) vs act (240) anchors** | Explicit anchoring rule + 100-act validator test |
| R11 | **Concurrent refactor (H2-000)** | No implementation before the split lands; all integration points above named by function, not line |

## 6. Summary for GameDirector

**MVP (three mechanics, all one-button):**
1. **Chant de pierre**
   - Architectural rails: lintels, aqueduct parapets.
   - Land to latch (tolerance +0.35 u, alignment ≤ 1.3); hold to charge the hop, release to hop.
   - Every 4 u of stone rings a note of the biome's scale. Releasing inside the last-joint window is a scored "cadence".
   - Grace is frozen on the rail. Only the first air entry per rail counts.
2. **Saisie + variété**
   - A tap under 0.16 s in the air, near upright, is a grab. The rotation during the tap is eased back.
   - A new `comboTrick` gives +1 link for each new trick kind in a chain, and repeats score less.
   - This needs GameDirector to widen "tricks" beyond flips. Passive riding still never opens a chain.
3. **Souffles + aile de main**
   - Visible thermal columns. A new press inside one opens a handheld wing (lift +16, rise up to 6 m/s); holding keeps the glide (sink −2.4).
   - Landing with the wing open is always soft.
   - No meter, no power-up.

**Prerequisites:**
- H2-000 split.
- GAME-028 swept landing on rising surfaces.
- GAME-027 instancing.
- The combo decision.

**Later:**
- Wave 2: pump, readable obstacles with a soft stumble (blocked by GAME-029 portrait look-ahead), and the optional second "Style" input.
- Wave 3: chasms, each always answered by a thermal or a rail bridge.

**Rejected:** wall-ride, bounce objects and rope/vine grinds, for identity reasons.
