# H2-003: Living world design (weather, full day/night, fauna, rare events, seamless biome transitions, depth)

Authors: EnvironmentAgent, writing from WorldGenerationAgent's point of view as well. Date: 2026-09-25. Status: **R0 design, docs only. No code, JSON or asset was edited.**
Reviewers needed: WorldGenerationAgent (pure world API, tests), ArtDirectionAgent (layers, readability), AssetAgent (new GLB nodes), MusicAgent/AudioAgent (transitions, ambience), PerformanceAgent (budgets), GameDirector (the decisions in § 7).

Paths are relative to `src/MudBlazorWebAppJeremyEtu.Client/`. "u" means world units, and a rider covers about 8–28 u/s. An **act** is 240 u; a **chunk** is 48 u, so there are 5 chunks per act.

---

## 0. Audit: facts from the current code that constrain this design

| # | Fact (read in code / `.agent`) | Consequence |
|---|---|---|
| F1 | `Environment.update`: `timeOfDay = (distance / 3500) % 1`. `nightFactor = smoothstep(t, .62, .85)` stays at 1 until t → 1, then **drops to 0 at once**. | Every 3500 u, full night cuts straight to day in one frame. The endless and story modes will expose this. It must be fixed before we sell a "full cycle". |
| F2 | `buildWorld`: `scene.fog = FogExp2(level.skyBottom, .012)`. Only the debug slider changes it, and only its density. | At night, fogged ridges fade toward the *day* horizon colour. Fog colour has to follow the sky. |
| F3 | The camera is an `OrthographicCamera` (view height 18, or 15 on narrow screens) at z 32. The three `Distant_ridge_*` meshes are cloned per chunk and locked to the world, so they cost 3 × 5 = **15 draws** and scroll 1:1 with the track. `state.scenery` (with its `layer.factor` parallax hook) is always empty. | An orthographic camera gives **no parallax from depth**, so today's depth comes only from fog and value. Real parallax has to be scripted by scrolling layers with the camera. The upside: it can *reduce* draws (see § 5). |
| F4 | `createEnvironment(level, …)` is per level. It regenerates two surface bump textures (4096² on desktop; long tasks of 183–220 ms) and new materials. | A seamless transition **cannot** rebuild the environment. One environment must live for the whole run and blend palettes through uniforms. |
| F5 | The ruins look is chosen at creation (`if (ruins)` builds a different sky and skyway node graph). The day/night caps are per environment. | Blending into or out of ruins needs a single node graph with uniform-weighted features (stars, moon, clouds, deck). |
| F6 | `Music.setBiome(id)` silences every voice and restarts bar 1. | A biome change mid-run would be a hard musical cut, so a scheduled transition is needed. |
| F7 | `Terrain.terrainHeight` loops over `level.length` (196–232) and eases the seam to `terrain[0].y`, which is 0 in all four levels. `journeyRelief` is 0 at every 240 u act boundary. The skyway covers act-local [62, 174); fork guides sit at 44/50/56. | Act-local [174, 240) ∪ [0, 44) (**110 u**) has no route decision. A 96 u transition zone centred on an act boundary, [B−48, B+48], fits inside it and is exactly two chunks. |
| F8 | The per-chunk pebble and pier `InstancedMesh` each compile a vertex program per chunk (`NodeBuffer_<id>`; GAME-027). First use of a pipeline causes 250–300 ms frames. | Every living-world mesh must be **session-lifetime, created once, prewarmed**, and never built per chunk or per event. |
| F9 | `Particles.js` has 72 instanced dust flecks at the rider, in the accent colour. "Rives des lucioles" and "Palmeraie nocturne" exist only as **mood names**. There is no fauna at all. | Fireflies are new work, not an extension. |
| F10 | Wind ambience is a looping 2 s noise buffer on the ambient bus, filtered and levelled by speed only (`updateAmbient`). | Weather can drive the same loop. We don't need new looping sources for wind. |
| F11 | The sand, rock and ridge shaders use `positionWorld.x` inside high-frequency `sin()` (for example `sin(x·33)`). | In float32 these patterns lose precision far from the origin. The endless mode needs a precision probe (see § 6.5). |
| F12 | Budgets measured in cycle 5 (M3 Pro, headless Chromium, **not a phone**): 62–97 draws per frame, 25–53k triangles, 26 textures (158 MiB desktop / 43 MiB portrait, nearly all the two surface maps), 42–50 live programs. | Living-world additions must be ALU-first with 0 new textures, and should be paid for by the parallax refactor. |

---

## Game Design References

### Reference 1
Game: Alto's Odyssey (Snowman, 2018). Source: the App Store listing, fetched 2026-09-25.
Feature studied: weather, lighting and biomes inside one endless run.
What works:
- **Fact** (listing): "dunes, canyons, temples… each area boasting unique visuals and gameplay" in an endless journey; "dynamic lighting and weather effects like sandstorms and shooting stars"; "swirling wind vortexes and rushing water"; a Zen Mode with its own soundtrack.
- **Fact** (one player review, anecdotal): "constantly changing weather patterns and daylight cycles that can even affect how well I perform."
- **Inference:** the biome changes *during* the run and is not picked from a menu. Weather is mostly mood, occasionally mechanical, and never a fail state.
Relevant principle: variety arrives along the run itself, and weather is mood first, gentle mechanic second. **Not to copy:** shooting stars as a named event, rideable wind vortexes, balloons, lemurs, llamas, or their Zen/photo framing.

### Reference 2
Game: Journey (thatgamecompany, 2012).
Feature studied: sand and light as the emotional arc.
What works:
- **Fact:** John Edwards gave the GDC 2013 talk "Sand Rendering in Journey", which treats sand shading (glitter/specular, ripples) as a core art investment.
- **Fact** (widely documented playthroughs): the chapters move through clearly different lights: a bright desert, a golden sunset sand-slide, dark underground, a cold storm ascent, a luminous summit.
- **Inference:** light and colour carry the dramaturgy more than new geometry does, and the storm low point makes the clear arrival feel earned.
Relevant principle: author time of day and weather for story chapters; contrast (storm, then clearing) creates emotion; spend on light, not props.

### Reference 3
Game: ABZÛ (Giant Squid, 2016).
Feature studied: fauna schools and creatures that react to the player.
What works:
- **Fact:** the game shows very large, animated fish schools that part and flow around the diver, alongside a few large hero creatures.
- **Uncertain:** the studio has presented this publicly (GDC 2017 talks). The exact talk titles and technical details were not verified in this session.
- **Inference:** a few archetypes with many cheap instances, plus simple reactive rules (flee, follow), make "presence" read immediately. A rare large creature becomes a memory.
Relevant principle: few archetypes, many GPU-driven instances, reactions to the player, and one rare large creature per biome.

### Reference 4
Game: GRIS (Nomada Studio, 2018).
Feature studied: side-view depth layers, telegraphed wind, and restrained foreground.
What works:
- **Fact:** it is a side-view game built from layered, painted planes. One chapter has wind gusts that push the heroine back; the player braces against them with a heavy form. Colour returns to the world as the story progresses.
- **Inference:** a brief headwind that is visible and audible *before* it hits reads as poetry, not punishment. Dark foreground silhouettes frame the view without covering the character.
Relevant principle: resistance must be telegraphed and gentle; foreground occluders are for framing, never a hazard; colour/palette change as progression.

### Reference 5
Game: No Man's Sky (Hello Games, 2016+).
Feature studied: seamless transitions and seed-deterministic worlds.
What works:
- **Fact:** the universe is generated procedurally from deterministic seeds. Players fly from space to a planet's surface without a loading screen, and everyone who visits the same planet sees the same planet.
- **Inference:** determinism is what makes shared discovery ("I saw it at x on seed y") and multiplayer consistency possible. Seamlessness comes from streaming in advance with a consistent far representation, not from fast loading.
Relevant principle: the world (including weather and events) is a pure function of seed and position; transitions are streamed and blended, never loaded; far layers announce what is coming.

## Application to our game

Problem: Horizons plays one biome per run, the environment is rebuilt per level, day and night pop at 3500 u, and the world is still (no fauna, no weather, no rare moments). Distant ridges scroll 1:1, so the 2.5D depth is flat. Story chapters and the endless mode need one long descent that crosses biomes without a cut.

Principles identified:
1. Variety comes from the run itself (Alto).
2. Light and weather follow the dramaturgy, with contrast (Journey).
3. Few archetypes, many GPU instances, reactive to the player, plus one rare giant (ABZÛ).
4. Resistance is telegraphed and gentle; the foreground frames and never hides (GRIS).
5. Everything is a pure function of seed and x, streamed and blended, and far layers announce what is coming (NMS).

What we should implement:
- A **Course** abstraction: a sequence of levels with act-aligned boundaries and 96 u blend zones. A single level is a Course with one segment, byte-identical to today.
- **One persistent environment** with two palette slots and per-pixel blending.
- A cyclic **time-of-day** with the dawn pop fixed.
- **Deterministic weather cells** per act.
- A **GPU-instanced fauna** system of four families.
- An **event slot** every third act.
- **Camera-scrolled parallax layers** that replace the 15 per-chunk ridge draws.

Why: this reuses the existing systems (acts, moods, `Environment` uniforms, the ambient bus, `Music` intensity layers) rather than duplicating them, as `decisions.md` 2026-09-25 requires. The parallax refactor also frees the draw-call budget the new life costs.

Expected player experience:
- On a long ride, the player sees the next land on the horizon before reaching it. Palms start to mix into the dunes, the music thins to its pad, and the new theme blooms on a downbeat while the new biome's hero gate rises.
- A dust wall shows on the far layer; the sandstorm arrives with the relics glowing through it, and the sky opens afterwards on a horn chord.
- Swifts burst off a cliff as the rider passes. Once in a long while, something immense breaches the far dunes while the rider is on the aqueduct deck.

Technical impact:
- New pure modules: `Course`, `TimeOfDay`, `Weather`, `LivingEvents`.
- New session-lifetime render modules: `Parallax`, `WeatherFx`, `Fauna`.
- `Environment` becomes blend-capable; `Scenery`/`Landmarks` take a course; `Music` gains `transitionTo`/`setWeather`.
- The runtime modules only wire things together. Details in §§ 2–6.

Performance impact:
- Target: net draws ≤ today's same-x baseline + 2 in calm scenes, and ≤ +10 at peak (storm + flock + event).
- 0 new textures, ≤ +10 programs (all compiled before play), ≤ 0.3 ms JS per frame. See § 6 for the budget table and the required measurements.

---

## 1. Seamless biome transitions (the Course model)

### 1.1 Sequence data format (`wwwroot/journey-sequences/<id>.json`, with a byte-identical server copy)

```jsonc
{
  "id": "chapitre-1-la-traversee",
  "name": "La traversée",
  "mode": "story",                    // "story" | "endless" (endless: generated, see 1.4)
  "seed": 20260925,                   // weather/event/time seed (uint32)
  "segments": [                       // boundaries are ACT-aligned: acts × 240 u
    { "level": "aube-des-dunes",      "acts": 2 },
    { "level": "les-falaises-roses",  "acts": 3,
      "weather": [{ "act": 1, "state": "breeze", "intensity": 0.8 }] },
    { "level": "jardins-du-ciel",     "acts": 2, "events": [{ "act": 1, "id": "fogbow" }] },
    { "level": "arches-de-lune",      "acts": 2 }
  ],
  "time": [                           // optional keyframes on the cyclic clock t∈[0,1)
    { "act": 0, "t": 0.05 },          // morning
    { "act": 5, "t": 0.50 },          // golden/sunset over the oasis
    { "act": 7, "t": 0.80 }           // night for the ruins; linear in x between keys
  ],
  "end": { "afterActs": 9, "kind": "finish" }   // or omitted: last segment loops
}
```

Validation rules, enforced by the level/manifest test:
- Every segment is at least **2 acts** long, so at most one transition zone is ever inside the 5-chunk loaded window (see 1.3).
- `level` must exist in `index.json`.
- `time` keys are increasing in `act`.
- Weather and event overrides refer to acts that exist.

`levels/*.json` stay untouched: palette, terrain, pickups and length are reused as they are.

### 1.2 Pure API (`Course.js`, owned by WorldGen, Node-tested)

```text
createCourse(sequence, levelsById) -> course
course.segmentAt(x)       -> { index, level, kind, start, end }   // binary search over the prefix table
course.blendAt(x, lead=0) -> { from, to, w }                      // w = smoothstep(B-48, B+48, x+lead)
course.kindOfAct(i)       -> kind of the segment containing i*240 // acts never straddle segments
course.levelOfAct(i)      -> level
courseFromLevel(level)    -> one infinite segment (identity with today)
```

What changes in the existing pure code (WorldGen owns all of it):
- `worldAct`: it now takes the kind from `course.kindOfAct(index)`. The phrase cache is still keyed by kind and the moods are unchanged. With a single level, the output is identical.
- `journeyRelief`: amplitude by the act's kind. It is 0 at B on both sides, so it stays continuous.
- `skywayHeight(level→course, x, g)`: the arch height uses `levelOfAct` (canyon 5, others 4). The skyway never overlaps a zone.
- `terrainHeight(course, x)`:
  - Outside a zone: `h_seg(x) + relief(x)`, where `h_seg` is the level profile at the **segment-local lap coordinate**, `local = (x − seg.start) mod length`.
  - Inside [B−48, B+48]: `mix(h_A(x), h_B(x), w(x)) + relief(x)`.
  - For x < B, `h_B` uses `((x − B) mod L_B + L_B) mod L_B`, which is the end of B's lap and already eases into its start, so B's side stays continuous.
  - Slope bound: `|h'| ≤ max(|h_A'|, |h_B'|) + |h_B − h_A| · 1.5/96`. With |Δh| ≤ 10 that adds ≤ 0.16, so the test must keep the max slope ≤ 1.02, the current oasis maximum.
- Pickups: laps are segment-local, and ids get the segment prefix `${seg}:${lap}:${n}`. Level pickups with x in [B−24, B+24] are suppressed. LevelDesign places a "threshold" trio of ground relics at B−8, B and B+8 (guide value 50) as a welcome gesture.
- Physics does not change otherwise: `landingRoute`, `routeDecision` and `nextTravelSpeed` are untouched, except for the optional wind term in § 2.

### 1.3 Rendering the blend without rebuilding anything

- **Palette slots.** `Environment` holds `lookA`, `lookB` and `blend = {center B, half 48}` uniforms.
  - A *BiomeLook* is derived once per level from its JSON colours plus a frozen `BIOME_LOOKS[kind]` table. That table replaces `RUINS_LIGHT`'s branch and holds:
    - colours: hemisphere sky/ground, directional tint, moon tint, star colour, deck stone/body;
    - scalars: `hemiBase`, `dirScale`, `nightCap`, `sunsetCap`, `cloudScale`, `starAmount`, `moonAmount` (1 means the solar disc becomes a moon that ignores `solarFade`), `coronaScale`, `deckAmount`, `brassGlow`, `fascia`.
- **World materials** (sand, wall, skyway, ridge, rock tint) compute `w = smoothstep(B−48, B+48, positionWorld.x + lead)` per fragment and mix the two palettes. That is about 8 extra ALU, **one program for the whole run**, and no per-chunk material.
- **Camera-attached parts** (sky, lights, fog, dust/trail colour, brass emissive) use CPU weights at the camera x, lerped into preallocated `Color`s with zero allocation.
  - The sky blends per pixel along the screen, with `worldX = cam.x + (uv.x − .5)·viewWidth + lead_sky`. The horizon "front" sweeps across.
- **Per-layer lead**, so far things change first: sky +96, far +72, ridges +48/+32/+16, playfield 0. This is the NMS principle "the far layer announces".
- **Swap protocol.**
  - When the rider passes B + 192, every loaded chunk lies at x ≥ B+48 (w = 1). The environment then copies `lookB → lookA` and moves the blend to the next boundary B′, which is at least 480 u later.
  - This is invisible because slot A is no longer sampled anywhere visible, and it is pure uniform writes: no compile, no texture work.
  - Two-act minimum segments guarantee the next zone isn't loaded yet.
- **Unified sky graph.** The ruins stars, moon, clouds×0.5 and deck terms become features weighted by the `starAmount`/`moonAmount`/`cloudScale`/`deckAmount` uniforms.
  - At weight 0 the arithmetic must reduce to today's non-ruins expression, verified by an A/B pixel diff in the three other biomes.
  - Cost: the ~20-ALU star block now runs in every biome. Gate it with a uniform `If(starAmount > 0)` (a coherent branch) and measure on mobile.
  - `decisions.md` records "nothing behind a uniform branch" for GAME-026. This design **reverses that on purpose** and needs GameDirector's sign-off (§ 7).
- **Scenery and Landmarks** get the course instead of the level. Props in a zone pick their kind by deterministic dither: `hash(index, 13) < w(x) ? to : from`. Palms seed into dunes gradually.
  - The act hero at act-local 20 (B+20, w ≈ 0.7) is the **new biome's gate, as a welcome**.
  - Piers and step cairns follow `kindOfAct` and segment-local laps.
  - `skywayFascia` is read per chunk build from `kindOfAct`, never globally.
- **Music.** Add `transitionTo(id, { atStep })`, scheduled from the moment the rider enters B−48. At 12 u/s the 96 u zone is about 5 bars.
  - Bars 1–2: the lead and counter fade out, percussion drops to brush, and pads and harp continue.
  - On the first bar downbeat after w ≥ 0.5, the theme switches. The new tonic pad plays, and the tempo glides over 2 bars (144 → 128 for dunes → ruins).
  - Bars 4–5: the lead comes back in on the answer phrase.
  - Nothing is cut: this uses the existing per-voice envelopes instead of `silenceVoices()`.
  - `Sfx.setBiome` (the pickup root note) switches on the same downbeat.
  - HUD: a biome card ("LES JARDINS DU CIEL") replaces the act notice at B (UiAgent).

### 1.4 Endless mode and time placement

`endlessSequence(seed)` generates segments lazily into a bounded prefix table (about 80 segments per hour of play):
- Length: `acts = 2 + ⌊3·hash(i, seed)⌋`, so 2–4 acts.
- Next biome: any of the other three kinds, weighted. Ruins gets ×3 if the clock at the segment start is in [0.55, 0.95) and ×0.3 otherwise, so the moonlit ruins mostly arrive at dusk or night.
- The first segment is the level the player picked.
- It is random-access and deterministic, so multiplayer presence riders on the same seed see the same world.

---

## 2. Weather system

### 2.1 States and output vector

`weatherAt(course, x, seed)` is a pure function, O(1), usable in any order. It returns `{ weights: {clear, breeze, mist, drizzle, sandstorm, heat}, wind (−1 head … +1 tail), gust (0..1), visibility (0.45..1), wetness, cue (0..1, the telegraph ahead of a gust) }`.

| State | Look | Gameplay (gentle, bounded) | Audio / music |
|---|---|---|---|
| clear | as today | none | as today |
| breeze | grass, banners and lanterns sway more (the existing `sway` × (1+gust)); WindStreak clones even at low speed | gusts: grounded headwind ≤ −0.22 u/s² for ≤ 1.2 s (the size of flat friction, i.e. "slightly slower"); tailwind ≤ +0.14 | wind loop gain/filter sweep 400→1400 Hz on each gust, starting 0.6 s early (the cue) |
| mist | low haze band (height fog in the fog node); far layers desaturate, so the near playfield separates **more** | none | music room reverb 0.18→0.28; wind lower (the effect is quiet) |
| drizzle (oasis; canyon rare) | camera-space rain streaks (1 instanced draw), darker wet sand via `wetness` (roughness↓, value↓), wet spray on the trail | none (pure mood) | high-passed rain noise on the ambient bus, sparse drip ticks through the Sfx pool (≤ 6/s); harp arpeggio layer allowed at intensity 0 ("rain") |
| sandstorm (desert; canyon "dust veil", capped at 0.6) | fog density × (1 + 1.5·(1−visibility)); 1–2 banded storm sheets; the sky's sun becomes a pale disc; **the storm front shows on the far layer one act ahead** | steady headwind −0.10 u/s² plus gusts; visibility ≥ 0.45 (0.5 on mobile) and **clamped ≥ 0.75 on act-local [30, 90]** (fork decision); relics, fork markers and the skyway lip get a beacon glow (emissive uniform), and a soft relic hum plays when a relic is within 10 u ahead | music bus low-pass to 3.2 kHz, lead −6 dB, harp offbeats continue as a heartbeat; when visibility passes 0.9 again, `accent()` plays once ("the sky opens") |
| heat (desert, midday) | subtle shimmer on the far layers only, in their vertex shader (no refraction pass); makes the mirage event eligible | none | none |

Hard rules:
- No wind in the air, so jump reachability tests stay valid.
- The 7.2/28 speed floor and cap are unchanged.
- Wind enters as an optional `wind` argument to `nextTravelSpeed` (default 0, so existing tests are unchanged).
- No lightning or flashes, for photosensitivity.
- `reducedEffects` / Zen: visuals collapse to a fog/sky tint and wind physics is off (GameDirector to confirm the Zen default).

### 2.2 Cells, transitions, determinism

- **Cell n = act n.** Ramps run over [B−48, B+48], the same zone as the biome blend: arriving in a new land brings its own sky. The cell's table is `course.kindOfAct(n)`.
- **Pick:**
  - Take the base weights, multiply by the time-of-day modifiers at the cell centre, and apply the constraints.
  - Weighted choice with `hash(n, seed ^ 0x57)`; intensity is `0.45 + 0.55·hash(n, seed ^ 0x58)`.
  - Constraint: a raw pick of "sandstorm" is rejected if the *raw* pick of cell n−1 was also sandstorm. That neighbour is evaluated memorylessly, so this stays O(1).
  - Act 0 of a run is clear or breeze. Authored overrides win.
- **Gusts:** there are 24 u slots inside breeze and storm cells. A gust fires if `hash(slot, seed ^ 0x59) < p(state, intensity)`. Envelope: 6 u cue, 10 u gust, 70 % headwind.
- **Seed** (§ 7 decision): story mode uses the fixed sequence seed. Free ride uses a *daily* seed (UTC date), so everyone shares the weather of the day and presence stays consistent. Endless uses the run seed, shown on the result screen.

### 2.3 Per-biome probability table (base weights per cell)

| kind | clear | breeze | mist | drizzle | sandstorm | heat |
|---|---|---|---|---|---|---|
| desert | .40 | .28 | .04 | 0 | .14 | .14 |
| canyon | .42 | .30 | .14 | .04 | .10 (dust veil ≤ .6) | 0 |
| oasis | .38 | .12 | .26 | .24 | 0 | 0 |
| ruins | .50 | .22 | .28 ("brume d'argent", silver motes) | 0 | 0 | 0 |

Time-of-day modifiers:
- mist ×2 at dawn (t ∈ [.88, 1) ∪ [0, .12]) and ×0.4 in [.2, .5];
- heat only in t ∈ [.12, .45];
- sandstorm ×0 when nightFactor > .5 (legibility) and ×0.5 at dusk;
- drizzle ×1.4 in [.45, .7].

Expected outcome: about 1 desert act in 7 has a storm, so it is a memorable event, not the norm.

---

## 3. Time of day

- **The clock** lives in the pure `TimeOfDay.js`. `t(x) = (t0 + x/3500) mod 1`, or piecewise-linear through the sequence `time` keys. With `t0 = 0` it matches today's clock.
- **Curve fix (F1):**
  - `night = smoothstep(.62, .85, t) · (1 − smoothstep(.93, 1, t))`.
  - A new `dawn = bell(.9 → 1 → .06)` reuses the sunset horizon term with a cooler rose hue.
  - The existing `sunset` curve is unchanged, so values are **identical for t < .93**, i.e. the first 3255 u of every run.
- **Phases:** day, golden (.3–.45), sunset (.45–.62), blue hour (.62–.7), night (.7–.93), dawn (.93–.06).
- **Per biome:** `nightCap`/`sunsetCap`/`moonAmount` come from the blended BiomeLook. Ruins keeps its permanent moon (`moonAmount` 1, night cap .35), and in endless mode it is preferably placed at night (§ 1.4).
- **Fog (F2):** the fog colour is the sky's horizon colour at the current time and weather, updated per frame from the uniforms (it is a CPU copy). Density is scaled by visibility.
- **Cinematic light, with no new light and no new shadow caster:**
  - The sun's height and colour follow `t`.
  - A rider rim term (fresnel × sun colour × backlight factor) is strongest at sunset and dawn (Rider.js, AnimationAgent).
  - A faint sun-shaft fan sits in the sky shader (0 draws).
  - `toneMappingExposure` is 1.6 ± 0.08 by phase. It must pass a HUD legibility check.

---

## 4. Fauna and rare events

### 4.1 Common technique ("LifeSwarm")

- **One InstancedMesh per family, created at level/run load** with a fixed capacity. Identity instance matrices are uploaded once; after that, only `mesh.count` changes.
- **`positionNode` in TSL** computes each instance from `instanceIndex`, a hash, `time` and a handful of uniforms: anchor, velocity, mode, spread, and rider x/y for reactions. No per-frame matrix upload, no compute shaders (they are not available on the WebGL2 fallback), no per-spawn objects.
- **Prewarm:** everything is compiled at load with `renderer.compileAsync` while visible with count 1 off-screen.
- **Lifetime:** meshes are session-owned, not chunk-owned. They are disposed in `clearScene`, and the shared geometries are flagged `sharedJourneyAsset`.

### 4.2 Fauna

| Family (FR name) | Biomes / time | Behaviour | Frequency | Render | Draws | Tris |
|---|---|---|---|---|---|---|
| Birds: swifts ("martinets", canyon), sparrows (oasis), sand larks (desert) | day, golden; none at full night | (a) a flock drifting on a Lissajous path about a moving centre on ridge layer L3; (b) **perched groups on hero or cliff ledges that burst off when the rider comes within 10 u** (flush arc up and away); (c) gliders: 2–3 large birds circling thermals over the canyon, rarely flapping | flock about 1 per 1.5 acts; flush at 40 % of heroes; gliders at 30 % of canyon acts | a code-built 6-vertex chevron; the flap is vertex y ∝ \|x_local\|·sin(ωt+φ); fog-matched silhouette colour (MeshBasic, fog: true) | 1 (capacity 96, shared with migration) | ≤ 400 |
| Fireflies ("lucioles") | oasis, `nightFactor` > .25 or mist; always in "Rives des lucioles" and "Palmeraie nocturne" | wander near palm anchors, blink, drift away from the rider | 64 max | billboard quads, additive, peak emissive ≈ 1.25 (just over bloom 1.15, ArtDirection to judge) | 1 | 128 |
| Glass moths ("phalènes de verre") | ruins, near lanterns; always in "Cour des lanternes", 30 % elsewhere | orbit up to 4 lantern anchors (a uniform array); scatter as the rider passes | 24 | **same mesh and material as fireflies**, mode chosen per instance range | 0 extra | – |
| Fennec | desert, dawn or dusk | appears on a crest ahead at z −4.5, watches, runs beside the rider for 2–3 s, dives behind a dune; never on the playfield plane | 35 % of eligible acts, one per act | rigid-part puppet GLB (≤ 350 tris; parts body, head, tail, 4 legs with a `part` attribute and baked pivots); trot in TSL; CPU root motion on `heightAt` | 1 while visible | ≤ 350 |
| Skinks (optional, P3) | desert/canyon, day | dart off cairns and rocks when the rider is within 6 u | pool of 4 | instanced 4-tri body with a tail wiggle | 1 | 64 |

Readability rules:
- No creature crosses the playfield band (z −3.6 … +1) or the rider's screen rectangle.
- Nothing is pickup-shaped or pickup-coloured (warm is reserved for interactives).
- Birds are dark or cool; fireflies are mint (oasis accent) and never the brass tone.

### 4.3 Rare events

**Slot rule:** event slots are acts where `(act + phase) % 3 == 0`, with `phase = hash(seed) % 3`. That is an implicit cooldown with no memory, so any order works.
- Never in act 0, and at most one event active.
- Each slot picks from the eligible list with the probabilities below.
- Timing is act-local [90, 150], **on the aqueduct/skyway deck**, the elevated vista.
- The story mode can author guaranteed events.
- First sightings feed ProgressionAgent's journal (H2-002).

| Event | Conditions | p / slot | Duration | Where / render | Draws | Audio / music |
|---|---|---|---|---|---|---|
| **Les baleines de sable** (sand leviathans): a pod slowly breaching the far dunes, sand pouring off their backs, a dust plume from the blowhole | desert, t ∈ [.05, .6], no storm | 10 % (about 1 per 25 desert acts; guaranteed once in chapter 1) | 25 s | far layer L1; GLB ≤ 900 tris with vertex wave; the sand cascade reuses the storm-sheet material | +2 | sub drone (a 40 Hz sine from the Sfx pool), the cello holds the tonic |
| **Voile de lune** (moon veil): slow curtains of pale violet light | ruins, night at cap, clear or mist | 12 % | 40 s | sky shader bands above the star band | 0 | the descant layer is forced on for its duration |
| **Constellation du veilleur**: the stars of one region connect, one line at a time, into an arch-and-rider glyph, then fade | ruins, mood "Veille des étoiles" | 20 % | 30 s | sky shader, hashed segments between existing star cells | 0 | harp answers each line (in key) |
| **Migration des grues**: 2–3 V-formations crossing the far sky | desert/oasis, dusk | 10 % | 30 s | bird mesh, migration mode, up to 60 instances | 0 extra | faint distant calls (Sfx, rate-limited) |
| **Arc de brume** (fogbow): a pale white arc opposite the sun after mist or drizzle | oasis/canyon, previous cell mist/drizzle, sun up | 50 % if eligible | until the cell ends | sky shader | 0 | none (quiet) |
| **Mirage**: an inverted, shimmering copy of the far layer with a phantom palm grove that fades as it is approached | desert, heat cell | 30 % of heat cells | 20 s | 1 extra instance of the L1 strip, flipped, with shimmer in the vertex shader | +1 | high glassy harp pedal |
| **Chœur des arches** (arch choir): wind through the aqueduct sounds chord tones of the current bar, panned pier by pier | ruins, breeze | 25 % | one deck pass | audio; the 12 existing WindStreak clones flow through the arches | 0 | `Music.ambientChord()`: string chord tones on the scheduler, in key |
| **Caravane de lanternes** (lantern caravan): a procession of 5–7 walking silhouettes with lanterns on the horizon | desert, dusk or night; 30 % in mood "Caravane des vents", 6 % elsewhere | see conditions | 35 s | far layer; 1 instanced silhouette draw plus lantern glints in the firefly mesh | +1 | none |
| **Floraison** (bloom): chunks built after a drizzle cell choose bloom variants of the existing OasisFlower/OasisGarden, so the world "remembers" rain | oasis, after drizzle | deterministic | – | existing scenery props, dither bias | 0 | none |
| *Éclipse* | story-only chapter finale | authored | 45 s | sky shader and exposure | 0 | authored sting |

Originality check:
- We avoid Alto's shooting stars, vortex riding, balloons, lemurs and llamas, and do not replicate their events.
- Sandstorms are natural desert weather. Ours differ in mechanics: a front announced on the horizon, beacon relics, and a fork clamp.
- The leviathan, constellation, arch choir and bloom memory are our own ideas.

---

## 5. Depth and parallax plan (orthographic camera, F3)

Apparent scroll = `f` × the camera's motion. A layer is a camera-scrolled strip: `mesh.x = cam.x·(1−f)` plus 2 tiles on a 48 u pitch as instances, so **1 draw per layer instead of 1 per chunk**. Layers use `fog: true` with blended look uniforms and per-layer lead (§ 1.3).

| Layer | Content | f | z | Draws | Notes |
|---|---|---|---|---|---|
| L0 sky | gradient, sun/moon, clouds, stars, veil, constellation, fogbow, shafts, weather tint | 0 | camera | 1 (existing) | ALU-only events |
| L1 far horizon (new) | a procedural silhouette ribbon from a 1D noise height per kind, blended; hosts the storm front, leviathans, caravan, mirage | 0.08 | −110 | 1 | leviathan/mirage +1–2 while active |
| L2 far ridge | `Distant_ridge_0` | 0.2 | as GLB | 1 | was 5 |
| L3 mid ridge | `Distant_ridge_1`; bird flocks, gliders | 0.4 | as GLB | 1 | was 5 |
| L4 near ridge | `Distant_ridge_2` | 0.65 | as GLB | 1 | was 5 |
| L5 backdrop | scenery, heroes, landmarks (world-locked) | 1 | −4.7…−16 | existing | fox at −4.5; perched birds |
| L6 playfield | track, skyway, piers, relics, rider (z 1) | 1 | −3.6…+1 | existing | nothing new here except rain streaks passing in front |
| L7 foreground (new) | per-biome silhouettes (grass tufts, reeds, column drums, rock lips); nearest rain streaks; storm sheet 2 | 1.25 | +6…+9 | 1 (BatchedMesh, ≤ 16 instances; fallback ≤ 3 InstancedMesh) | strict rules below |

L7 rules:
- Only in the bottom 14 % of the screen.
- Alpha fades to 0 within 3 u (in screen space) of the rider, the next two relics and the fork ramp. This is a CPU check over ≤ 16 instances per frame, no allocation.
- Off during the 2 s before a fork.
- Dark value tinted by fog; no depth-of-field pass.
- Portrait: half density or off.
- ArtDirection screenshot gate in all biomes, times and weathers.

Net draws:
- Ridges: −15 → +3.
- L1: +1.
- L7: +1 to +3.
- **Total: −8 to −10 in calm scenes.** That margin pays for weather and fauna.
- Placement determinism: layers L1–L4 and L7 are decorative and computed from `cam.x`, so they have no physics or pickup coupling. The world-locked layers keep their current deterministic placement.

---

## 6. Budgets, phases, ownership, risks, measurements

### 6.1 Budgets

Baseline = the same x, the same biome, after LW-2.

| Item | Budget |
|---|---|
| Draw calls, calm | ≤ baseline (parallax saving included); absolute max ≤ 97 desktop (today's max) |
| Draw calls, peak (storm + flock + event) | ≤ +10 over baseline, ≤ 100 desktop / ≤ 78 portrait |
| Textures / texture memory | **+0 / +0 B**. Optional: one shared 256² R8 noise texture (64 KiB) only if mobile ALU needs it. Separate recommendation to PerformanceAgent: cap surface maps at 2048² (the 4096² pair accounts for most of the 158 MiB desktop estimate vs 43 MiB at 1024²; format/mip split not measured) |
| Triangles | ≤ +6k at peak |
| Programs / pipelines | ≤ +10, **all compiled before the first frame of play**; 0 new compiles while travelling, in transitions or at event start |
| JS per frame (M3 reference) | living-world update ≤ 0.3 ms mean, ≤ 1 ms p99; **0 allocations per frame**; chunk build ≤ +0.5 ms |
| Fill (full-screen equivalents) | rain + storm + mist sheets ≤ 0.6 mean; ≤ 0.35 on the mobile tier |
| Audio | ≤ +2 persistent loops (rain, storm hiss); events go through the Sfx pool; ≤ +15 AudioNodes/s mean |
| GLB growth | ≤ +80 KB (fox, leviathan, L7 silhouettes, caravan), appended under the byte-prefix rule |
| Quality tier (new in `RenderQuality`) | low: rain 96 (instead of 256), 1 storm sheet, fireflies 32, birds 48, L7 off in portrait |

### 6.2 Phases (each ends with a benchmark and screenshot gate)

1. **LW-0 prerequisites.**
   - H2-000 runtime split.
   - GAME-027: level-lifetime pebble and pier instancing, plus the shader prewarm.
   - Real-phone baseline.
   - Float-precision probe at x = 10k, 50k and 100k (screenshot sand/rock grain and ridge edges).
2. **LW-1 Sky and clock.**
   - `TimeOfDay.js`, the dawn fix, fog following the sky, the `BIOME_LOOKS` table, the unified sky graph.
   - Gate: pixel-diff A/B in 4 biomes × 4 times, draws +0.
3. **LW-2 Parallax.**
   - L1–L4 camera-scrolled, L7 foreground.
   - Gate: draws −8 or better; ArtDirection review.
4. **LW-3 Course and transitions.**
   - `Course.js`, sequence JSON plus server parity, palette slots, scenery dither, `Music.transitionTo`, biome card, a chapter-1 sample, the endless generator.
5. **LW-4 Weather.**
   - Pure `Weather.js`, `WeatherFx.js`, the ambience move, `Music.setWeather`, the wind term.
6. **LW-5 Fauna.** Birds, then fireflies and moths, then the fennec (the fennec needs AssetAgent).
7. **LW-6 Rare events.** Sky-shader events first (0 draws), then the leviathan, mirage and caravan; journal hooks.

### 6.3 File ownership (disjoint per wave)

| File | Owner | Change |
|---|---|---|
| `wwwroot/js/journey/Course.js` (new, pure) | WorldGen | sequence → segments, blend, kind/level of act, endless generator |
| `WorldSequence.js`, `Terrain.js` | WorldGen | course-aware `worldAct`/relief/skyway/terrain; single-level identity |
| `TimeOfDay.js` (new, pure) | Environment (WorldGen tests) | clock, keys, curves |
| `Weather.js`, `LivingEvents.js` (new, pure) | WorldGen | `weatherAt`, `gustAt`, `eventAt` |
| `Environment.js` | Environment | BiomeLook slots, unified sky, fog/lights, weather uniforms, sky events |
| `Parallax.js`, `WeatherFx.js`, `Fauna.js` (new, render) | Environment (+ArtDirection, +Animation for the puppet) | session-lifetime meshes, `update(frame)`, `dispose()` |
| `Scenery.js`, `Landmarks.js` | ArtDirection | course parameter, kind dither, bloom variants |
| `Particles.js` | Performance/VFX | dust and trail colour from the blend; wet-spray variant |
| `Rider.js` | Animation | rim term |
| `Music.js` | MusicAgent | `transitionTo`, `setWeather`, `ambientChord` |
| `Sfx.js`, `Ambience.js` (new: the wind loop moves out of the runtime, plus rain/storm) | AudioAgent | ambient bus layers |
| `RenderQuality.js` | Performance | quality tiers |
| `wwwroot/js/journey/runtime/*` | runtime owner (GameDirector / H2-000) | **wiring only**: build the course, call `living.update(ctx)` once per frame, pass the course to the chunk builder, add disposal to `clearScene`, HUD biome card, diagnostics (`weather`, `t`, `blend`, `event`) |
| `journey-sequences/*.json` (client + `App_Data`), contract, endpoint, parity test | WorldGen + LevelDesign + TechQA (server) | data and validation |
| `scenery.glb` | AssetAgent | appended nodes: `FoxPuppet`, `SandLeviathan`, `Fore_*`, `CaravanWalker` |

### 6.4 Tests (Node, pure; WorldGen)

1. Single-level identity: a SHA-256 over terrain, act, skyway and reward outputs for all four levels equals the pre-change value (the GAME-026 method).
2. Continuity across all 12 ordered biome pairs:
   - |Δh| < 1e-9 at chunk seams;
   - max slope ≤ 1.02;
   - floor-speed time ≤ 4.5 s per 240 u through the zone, **with worst-case weather wind**;
   - zones never overlap the skyway, fork or guides; segments ≥ 2 acts.
3. Out-of-order determinism: `weatherAt`, `eventAt`, `segmentAt` and scenery picks give the same result shuffled and sequential.
4. Reachability: jump sweeps unchanged (no airborne wind); threshold relics collectable on the ground.
5. Music: a scheduler unit test shows a transition never stops a sounding voice, and the key changes on a bar downbeat.

### 6.5 Risks and mitigations

| Risk | Mitigation |
|---|---|
| Per-chunk or first-use shader compiles (F8, 250–300 ms hitches) multiplied by new content | Only session-lifetime instanced meshes; `compileAsync` prewarm behind the loading state; a diagnostics counter of programs and pipelines compiled during travel must stay at 0 |
| Unifying the sky graph changes the existing biomes | Arithmetic identity at weight 0, pixel diff, and GameDirector sign-off to reverse the GAME-026 "no uniform branch" note |
| Mobile fill rate (rain, storm, mist, sky ALU in all biomes) | Put haze and tint in the fog, sky and post (`outputNode`) instead of extra full-screen sheets; quality tier; GPU timestamp queries (`trackTimestamp`) on real phones |
| Readability (storm, foreground, fauna near the route) | Fork visibility clamp, beacon relics, L7 fade masks, no warm-coloured fauna, screenshot gate in each biome, time and weather |
| Float32 precision at large x in endless (F11) | LW-0 probe; if it fails, a floating-origin rebase at a segment swap (the world shifted by a multiple of 240 u) or chunk-local pattern coordinates |
| Abrupt key changes between themes | 2-bar thin-out to pad and harp, switch on a downbeat, tempo glide |
| Determinism drift (multiplayer and journal "where") | Everything is a pure function of (seed, x); no `Math.random` in world, weather or events |
| Chunk lifecycle leaks | Living-world objects never go in chunks; `clearScene` disposes them; shared geometry is flagged; the same leak checks as the cycle-5 final gate (uniform buffers, listeners, programs bounded) |
| Photosensitivity and motion | No lightning or flashes; `reducedEffects` collapses weather to tint; fauna motion is slow and on background layers |

### 6.6 Measurements required before approving each phase

Same protocol as the cycle 5 final gate: Release publish, `/journey?debug`, 1280×720 and 390×844, plus **at least one physical mid-range Android and one iPhone**.
- Draws min/mean/max at a fixed list of x values per biome, and across 20 scripted transitions.
- Frames > 33 ms, especially at B, at the swap point B+192, and at event start.
- Programs and pipelines compiled while travelling (must be 0 after warm-up).
- Chunk-build JS time.
- Post-GC heap slope over 5 and 15 minutes.
- `info.memory` textures (must be unchanged).
- GPU frame time for the sky, weather and post (timestamp queries) in the worst weather.
- AudioNodes/s, and music clicks in a recorded transition.
- The WebGL2 fallback: sin-hash banding in stars, veil and constellation.
- An endless run past x = 50k for precision and cache bounds.

---

## 7. Open decisions for GameDirector

1. Weather seed: daily in free ride, fixed in story, per run in endless (recommended).
2. Allow the unified sky graph with a uniform branch; this reverses the GAME-026 note.
3. Zen: wind physics off (recommended) and weather visuals on.
4. Minimum segment length of 2 acts; ruins keeps its permanent moon.
5. Warm-bloom fireflies (emissive just over the bloom threshold): ArtDirection to decide.

---

## Standard task report (EnvironmentAgent / WorldGenerationAgent, H2-003)

- **Task:** design the living world (weather, full day/night cycle, fauna, rare events, seamless biome transitions, depth and parallax) with a benchmark, specs, budgets, phases and ownership. Docs only.
- **Changes:** created `.opencode/notes/research/living-world.md` (this file). No code, JSON, asset or other `.agent` file was edited. `agents/environment.md` was deliberately not touched, because the request restricted writes to this file.
- **Read:** `.opencode/notes/{architecture,decisions,performance,backlog}.md`, `.opencode/notes/agents/{environment,world,art-direction}.md`; `Environment.js`, `WorldSequence.js`, `Scenery.js`, `Landmarks.js`, `Particles.js`, `Music.js`, `Terrain.js`, `RenderQuality.js` and the chunk, fog, audio and camera parts of `Pages/Journey/Journey.razor.js` (all read-only); the four level JSONs (headers only).
- **Dependencies:** H2-000 (runtime split), GAME-027 (instancing and prewarm), H2-002 (journal and story chapters), and AssetAgent for the new GLB nodes.
- **Tests performed:** none (docs). Facts in § 0 come from reading the source. The external benchmark facts are the Alto's Odyssey App Store listing (fetched 2026-09-25) plus widely documented facts; the uncertainties are marked.
- **Resource cost / benchmark:** none measured yet. The budgets in § 6.1 are targets, **not results**.
- **Potential regressions (in future implementation):** sky pixel changes in existing biomes, precision at large x, mobile fill rate, music transitions.
- **Remaining work:** GameDirector decisions (§ 7); WorldGen review of the Course and terrain-blend math; ArtDirection review of the layer plan; PerformanceAgent review of the budgets; then LW-0.
