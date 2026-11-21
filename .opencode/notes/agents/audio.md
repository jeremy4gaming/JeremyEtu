# AudioAgent

History: GAME-014 (mix buses + controls) shipped through GameDirector: one gesture-created AudioContext, master → music/sfx/ambient gains, procedural wind, persisted sliders (see `progress.md`).

---

# GAME-023 — Procedural event SFX module (cycle 5, wave A)

## Game Design References

Evidence note: these are principle-level observations from playing and from public talks/interviews, not from inspecting assets or code. Exact implementation details (middleware parameters, sample counts) are **uncertain** and none of their material is used.

### Reference 1
Game: Celeste (Maddy Makes Games, audio by Power Up Audio / Lena Raine)
Feature studied: jump, dash and landing sounds heard thousands of times per session.
What works: movement cues are very short with soft tails, vary a little on every play and are quieter than the rare reward cues. The ear stops noticing them yet still reads timing precisely.
Relevant principle: frequent sounds should be short, quiet and varied, with tight onsets. Save loudness and length for rare events.

### Reference 2
Game: Hades (Supergiant Games, audio by Darren Korb)
Feature studied: dense combat feedback that never turns to mush.
What works: each event category has its own timbre (hits, pickups, UI, rewards). Important cues cut through busy moments while repeated small cues are thinned out.
Relevant principle: give each event a distinct identity, use priority/voice limiting so important cues are never masked and cap stacking of repeated cues.

### Reference 3
Game: Journey (thatgamecompany, score by Austin Wintory)
Feature studied: player sounds that belong to the music.
What works: the character's "chirp" and interactions sound musical and in harmony with the score, so feedback reads as part of the world, not as UI.
Relevant principle: pitch tonal cues in the current key of the score so they never clash.

### Reference 4
Game: Alto's Odyssey (Snowman / Team Alto)
Feature studied: coin/trick feedback and landings in a contemplative runner.
What works: gentle, airy tones, soft snow/sand contact textures, rising tones on chained collection and forgiving failure sounds (zen tone rather than punishment).
Relevant principle: chained rewards climb a scale (earned anticipation). Failure is audible but soft, and textures (sand hiss) carry contact rather than beeps.

## Application to our game

Problem: all event feedback used `tone()` with one fixed pitch per event, e.g. pickup always 880 Hz and a clean landing always 784 Hz. Rapid pickups stacked identical sines. Landings were just a lower beep. There were no cues for skyway, act, pause, combo or wipeout (GAME-021/022). Nothing was in the key of the biome's score.

Principles identified: short and quiet cues for frequent events, with rare events longer and richer (Celeste). Distinct timbre per category, plus priority and voice caps (Hades). Tonal cues in the score's key (Journey). A rising pentatonic ladder for chains, sand texture for contact and soft failure (Alto).

What we should implement: a self-contained `Sfx.js` with 14 synthesized events.
- Sand hiss for landings and wipeout comes from a single cached noise buffer.
- Pickups climb a major-pentatonic ladder in the biome key.
- Every play varies slightly: ±5–20 cents, ±8 % level, ±0.18 pan, 4–10 ms onset and strum spacing.
- Voice limits are a per-event gap/queue, a per-event max and a global 10-voice cap with priority stealing (a 12 ms fade, not a click).
- Suspended/closed contexts and dispose make play a safe no-op.

Why: it removes repetition and harsh stacking, makes each event readable by ear and keeps the airy desert mood coherent with Music.js.

Expected player experience: landings feel like board-on-sand rather than beeps. Chained pickups sing a small rising phrase that resets when the chain breaks. Clean landings strum a chord scaled by turns. Difficult landings and wipeouts are heavier but soft. Act/skyway/milestone moments get a gentle swell. UI and pause are barely there.

Technical impact: one new module (no dependencies, no imports), wired by GameDirector into the existing `state.audio.sfx` gain. No new AudioContext, no new bus above SFX and no samples or network.

Performance impact: no per-frame work. Measured on mock graph (Node, M-series): ~2.2 µs JS per `play()`. Rate-limited spam costs ~0.15 µs/call. The noise buffer (1.5 s mono, ~290 KB Float32 at 48 kHz) is built once at creation, inside the Start gesture: 0.3 ms instead of 1.6 ms on the first landing. Nodes per event range from 4 (uiClick/pause) to 25 (landClean at 4 turns, rare). Worst-case simultaneous audio nodes ≈ 10 voices × ~15. All per-play nodes are disconnected on `ended`. Real-device CPU and audio-thread measurement is pending.

## Task
GAME-023: design and implement an original procedural event SFX module plus tests. Wiring is done by GameDirector.

## Changes
- `Sfx.js` exports `createSfx(context, destination, random = Math.random, options = {})` returning `{ play(name, params) → boolean, setBiome(id), setKey(midi), stats(), dispose() }`.
  - `options`: `{ maxVoices = 10, root = 62, level = 1 }`.
  - `stats()` returns `{ active, pending, maxVoices, root, played, dropped, stolen }`.
- Also exported: `SFX_EVENTS`, `PICKUP_LADDER` `[0,2,4,7,9,12,14,16]`, `PICKUP_CHAIN_WINDOW` (1.8 s), `BIOME_ROOTS` (D 62 / Bb 58 / E 64, tested against Music.js `THEMES`), `pickupStep`, `pickupSemitone`, `DEFAULT_MAX_VOICES`.
- Events and params:
  - `jump {charge 0..1}`: an airy whoosh plus a rising fifth. Charge raises sweep, length and pitch.
  - `landOrdinary`: a sand puff plus a low thump.
  - `landClean {turns}`: sand plus a strummed chord arpeggio of (turns+1) notes (max 5).
  - `landDifficult`: a long scrape, grit and a dull thud.
  - `wipeout`: a 1 s falling sand tumble, 3 decaying bumps and a sinking tone.
  - `pickup {chainIndex?}`: a glass chime on the pentatonic ladder. It alternates between the top two notes past the top. Without `chainIndex` the ladder advances internally and resets after 1.8 s. `chainIndex: 0` resets it explicitly.
  - `comboBank {multiplier}`: a warm triangle chord that gains a 3rd at ≥3 and a 9th at ≥5. Its lowpass brightens with the multiplier.
  - `comboLost`: a soft fifth → second descent with an air puff.
  - `skyway`: a rising air sweep plus a shimmering fifth dyad.
  - `milestone`: a two-note bell (octave, then fifth).
  - `act`: a slow pad swell (root/5th/10th) plus a wind swell.
  - `uiClick`: a tiny tick.
  - `pause`: a downward glide.
  - `resume`: an upward glide.
- Worst-case in-phase peaks (module level, before SFX/master gains): uiClick .036, pause/resume .052, comboLost .086, jump ≤ .123, milestone .128, skyway .135, pickup .137, landOrdinary .147, comboBank .177, act .182, landDifficult .191, landClean .197, wipeout .209. The old `tone()` cues were .11–.24.

## Files modified
- `MudBlazorWebAppJeremyEtu.Client/wwwroot/js/journey/Sfx.js` (new)
- `MudBlazorWebAppJeremyEtu.Client/tests/journey-sfx.test.mjs` (new)
- `.opencode/notes/agents/audio.md`

Not touched: `Journey.razor.js`, `Music.js`, `package.json` and shared docs. No samples are used, so `ATTRIBUTION.md` is unchanged.

## Wiring instructions for GameDirector (Journey.razor.js)
1. Add the import: `import { createSfx } from '../js/journey/Sfx.js?v=1';`
2. In `initAudio()`, right after `state.audio = { ... }`, add `state.sfx = createSfx(context, sfx); state.sfx.setBiome(state.level?.id);`.
   - Destination is the existing **`sfx` child GainNode** (`state.audio.sfx`), not master and not `context.destination`, so the SFX slider and sound toggle keep working.
   - This keeps it inside the Start gesture, so no new context and no unlock change.
3. In `selectLevel()`, next to `state.scoreMusic?.setBiome(level.id)`, add `state.sfx?.setBiome(level.id);`.
4. Replace `tone()` with a guard helper (then delete `tone`):
   `function sfx(name, params) { if (state.sound && state.volumes.sfx > 0) state.sfx?.play(name, params); }`
5. Call-site mapping:
   - `jump()` ~L470 `tone(460 + state.speed * 18, …)` → `sfx('jump', { charge })`. **Capture `const charge = state.charge;` at the top of `jump()`**, because `state.charge = 0` runs at ~L466 before the tone.
   - Clean landing ~L824 `tone(784, 0.3, …)` → `sfx('landClean', { turns })`.
   - Difficult landing ~L830 `tone(180, 0.12, …)` → `sfx('landDifficult')`. If GAME-022 turns a severe misalignment into a wipeout, call `sfx('wipeout')` **instead** in that branch, and do not also call `comboLost` on that step.
   - Ordinary landing ~L833 `tone(240, 0.06, …)` → `sfx('landOrdinary')`.
   - Pickup ~L909 `tone(880, 0.13, …)` → `sfx('pickup', { chainIndex })`, where chainIndex is the 0-based count of pickups in the current GAME-021 combo. Use `sfx('pickup')` if no combo counter exists; the internal 1.8 s window applies.
   - Milestone ~L917 `tone(660, 0.3, …)` → `sfx('milestone')`.
   - New act ~L920–925 (no tone today) → add `sfx('act')` next to `announce('NOUVEL HORIZON…')` and keep `scoreMusic?.accent()`.
   - Skyway entry ~L848 (`state.route = 'skyway'` inside the `routeDecision` branch) → add `sfx('skyway')`. Optionally do the same in the landing block when `landing === 'skyway'` and the route before landing was not skyway.
   - GAME-021: when the combo banks → `sfx('comboBank', { multiplier })`. When it breaks without a wipeout → `sfx('comboLost')`.
   - `togglePause()`: after `state.paused` is set → `sfx(state.userPaused ? 'pause' : 'resume')`. Do not play on visibility-hidden.
   - UI (coordinate with UiAgent): optional export `export function uiClick() { sfx('uiClick'); }` for Razor buttons. It is a no-op before the first Start, which is correct: no context is created for UI clicks.
6. In `dispose()`, before the `if (state.audio)` teardown, add `state.sfx?.dispose(); state.sfx = null;`.
7. Optional: add `sfx: state.sfx?.stats()` to `window.__JOURNEY_DIAGNOSTICS__`.
8. In `package.json` `test:journey`, append `tests/journey-sfx.test.mjs`.

## Dependencies
- MusicAgent: key table `BIOME_ROOTS` is test-locked to `THEMES[id].chords[0][0] + 12`. A new biome (GAME-026) needs an entry, otherwise the previous key is kept. Music's `accent()` on act/jump overlaps our cues. The `act` pad is slow and low, and the `jump` cue is short, so they are complementary. Listen together after wiring.
- GameplayAgent (GAME-021/022): combo/wipeout call sites and chainIndex source.
- UiAgent: optional `uiClick` hook.
- GameDirector: wiring and package.json.

## Tests performed
- `node --test tests/journey-sfx.test.mjs` (from the Client dir) → 11/11 pass. Covered:
  - all 14 events play with valid, missing and garbage params;
  - every event routes into the supplied bus and has a unique graph/pitch signature;
  - all per-play nodes disconnect after `ended`, and one shared noise buffer is used;
  - the global cap holds and priority blocks low-priority steals;
  - pickup spam: ≤ 3 voices, ≥ 50 ms spacing, queue ≤ 160 ms, overflow dropped;
  - the ladder rises, stays in the pentatonic scale (≤ 5 cents), resets after the window and on `chainIndex: 0`, and follows the biome key;
  - the key table matches Music.js;
  - output is deterministic with a seeded random, differs across seeds, repeated plays are never identical and NaN random is safe;
  - dispose silences, disconnects, makes play a no-op and double dispose is safe;
  - suspended/closed/interrupted contexts return false without creating nodes and play again once running; a throwing context releases partial graphs; a missing context and missing StereoPanner are handled;
  - level balance (sampled envelopes).
- `npm run test:journey` → 26/26 pass (core + music unaffected). The combined run of core, music and sfx → 37/37 pass.
- `node --check Sfx.js` OK. ESLint has no config file in the repo, so it was not run.
- Microbenchmark: see Performance impact.

## Potential regressions
- Audible latency: 4–10 ms of onset jitter on every cue. The 3rd–4th pickup in a burst of pickups less than 50 ms apart is deferred by up to 160 ms (by design).
- If wiring forgets to capture `charge` before it resets, jumps always sound uncharged.
- A stolen voice fades over ~12 ms. Under extreme load a long `act` pad can be cut by another priority-3 cue.
- Browser-only paths (real `onended` timing, Safari `webkitAudioContext`, `interrupted` state on iOS) were tested only through mocks.

## Remaining work
- Listening pass in the browser in all three biomes with music at the default mix. Tune `EVENTS[*].level` only.
- Real-device CPU check (mobile Safari/Chrome) with rapid pickups plus music.
- GAME-026 biome key entry.
- Decide with UiAgent whether UI clicks get sound.

---

## GAME-026 note (edited by MusicAgent, AudioAgent idle)
- `BIOME_ROOTS['arches-de-lune'] = 60` (C). The theme is in A minor, and all Sfx cues use major intervals (ladder `0,2,4,7,9,12,14,16`; 16 in landClean, comboBank and act). The relative major's pentatonic is the A minor pentatonic, so there is no C#/F# against the score. The comment above `BIOME_ROOTS` explains this, and no other Sfx code changed.
- Test `biome roots stay in the key of each Music.js theme`:
  - The expected root is now the tonic of a major theme, or tonic + 3 for a minor theme.
  - Every theme must have an entry.
  - The fundamentals of every tonal cue and ladder step must fall within that theme's chord-tone key. With 57, 10 cue pitches (C# and F#) are outside it.
- Possible follow-up for AudioAgent: add mode-aware intervals (a minor pentatonic ladder, minor tenth) so a minor biome can use its own tonic.
- GameDirector must bump `Sfx.js?v=1` to `?v=2` in `Journey.razor.js`.

---

# R2a — Mechanics SFX: Chant de pierre, grab, thermal glide (AudioAgent)

## Game Design References
Evidence note: principle-level observations from playing and public talks. None of their material is used.
- **Journey** (thatgamecompany): player sounds sit inside the score's key → joint bells use the biome key and the pickup ladder.
- **Alto's Odyssey** (Snowman): contemplative feedback is soft and airy, with no punishment sound → glide is atonal wind and failures stay silent.
- **Celeste / Hades** (from GAME-023): frequent cues are short, quiet and varied; rare rewards are richer; per-event caps → joints are gentle and capped at 3, the cadence is a richer reward.
- **Lithophones** (general instrument knowledge, not a game): struck stone has quickly damped inharmonic partials → the "stone bell" timbre, distinct from the glass pickup chime.

## Application to our game
Problem: the R2 mechanics (`contracts-r2.md`, `research/mechanics.md` §3.1–3.3) have no audio. Rules: the grind must sing a phrase in key, the glide needs a sustained but safe loop, and no per-frame allocation.
What we implement: 8 new events in `Sfx.js`, on the existing module, bus, voice cap and priorities. There is no new context, bus or sample.
Expected player experience: landing on stone gives a gritty bite; each 4 u joint rings a soft stone note that climbs the pentatonic ladder, an octave below the pickups. Hopping on the last joint resolves ninth → tonic over a strummed stone chord. A grab is a cloth snap. Opening the wing gives accelerating flaps and air filling the sail, then a breathy wind that brightens with lift. Folding gives two descending flaps. A thermal ahead gives a faint rising shimmer.

## Task / Changes (API)
`createSfx(...).play(name, params)` → boolean. The new events are appended to `SFX_EVENTS` (22 total):

| Event | Params | Sound | prio / level / gap / max |
| --- | --- | --- | --- |
| `grindStart` | – | scrape bite, body puff, low stone knock (tonic −1 oct). Resets the joint counter. | 1 / .45 / .15 / 1 |
| `grindJoint` | `{index?, noteIndex?}` | stone bell `root + PICKUP_LADDER[pickupStep(noteIndex ?? index)]`, first joint accented then a lilt, grit tick. Without `index`, counts from `grindStart`. | 1 / .55 / .09 (+.05 queue) / 3 |
| `cadence` | – | passing 9th → stone chord (−12, 5th, 10th, octave), air bloom | 2 / .65 / .4 / 1 |
| `grab` | – | cloth snap: crack, thup, echo flap (noise only) | 1 / .5 / .1 / 2 |
| `glideOpen` | – | 4 accelerating flaps, air swell, soft 5th | 2 / .7 / .3 / 1 |
| `glideLoop` | `{lift 0..1}` or a number | **managed internal voice** (see below) | 2 / .5 / .2 (+.25 queue) / 1 |
| `glideClose` | – | fades the loop (0.07 s) plus 2 descending flaps, air settle, soft tonic | 2 / .5 / .2 / 1 |
| `thermalNear` | – | faint rising band sweep plus a 5th/octave/10th shimmer | 1 / .4 / 1.5 / 1 |

- **Glide loop:** call `play('glideLoop', {lift})` every step or frame while the wing is open, then call `play('glideClose')` when it folds.
  - The first call builds 2 noise layers (bandpass body and highpass air) at playback rates 0.86/1.17, so the loop periods never line up. It has no tonal content, so it cannot clash with music.
  - Later calls take an allocation-free fast path. They renew at most every 0.1 s, or sooner if lift moves by > 0.06. A renewal retargets the band (380–1530 Hz, with a slow sine wander) and the layer gains, and extends a lease (`GLIDE_LEASE` 0.5 s) by re-calling `stop()`.
  - If calls stop (pause, missed close), it fades and frees itself in about 1 s.
  - A `glideLoop` within 0.12 s after `glideClose` is ignored (same-frame ordering).
  - If the voice cap refuses the loop, retries are held off for 0.25 s.
- `stats()` gains `gliding`. New export: `GLIDE_LEASE`.
- `play()` now applies the gap/queue rate limit before copying params or allocating, so per-frame spam of `thermalNear` or `glideLoop` is cheap. The pickup chain semantics are unchanged.
- Peaks (module level, balance test): grindJoint .072, glideOpen ~.055, glideClose .037, glideLoop .067, thermalNear .027, grab .084, grindStart ~.115, cadence .151. For comparison: pickup .125, landClean .197.

## Files modified
`Client/wwwroot/js/journey/Sfx.js`, `Client/tests/journey-sfx.test.mjs`, this file. `tools/journey-versions.mjs` rewrote `?v=` hashes (Audio.js, Simulation.js, Journey.razor.js and razor; Camera/Render/Settings.js were already stale from parallel work).

## Wiring for GameplayAgent / GameDirector (via `playSfx(state, name, params)`)
- Rail latch → `grindStart`. Each 4 u joint crossed → `grindJoint {index, noteIndex}`. Cadence hop → `cadence` (the cue already resolves to the tonic, so don't also play the last joint).
- Grab trigger → `grab`.
- Wing opens → `glideOpen`. Every sim step while the wing is open → `glideLoop {lift}`: reuse one params object, with lift = in-thermal lift 0..1 (e.g. `clamp(vy/6, 0, 1)` inside, ~0.2 outside). Fold or land → `glideClose`.
- Thermal telegraph (~1.5 s ahead) → `thermalNear` (self-limited to 1 per 1.5 s, safe to call repeatedly).
- `playSfx` drops the boolean; not needed.

## Dependencies
- MusicAgent: joints and cadence use `BIOME_ROOTS` (key-locked by test, including the arches relative major). The glide loop is atonal, so the optional music pad under the wing stays free.
- UiAgent: none.
- VfxAgent/AssetAgent: independent.

## Tests performed (budget: focused unit tests only)
- `node --test tests/journey-sfx.test.mjs` 13/13. The existing tests now cover all 22 events: garbage params, distinct graphs, disconnect after ended, key-lock (new tonal events plus 10 joints in every biome), balance, suspended/closed/throwing contexts, dispose. The throwing-oscillator test now expects `grab` and `glideLoop` (noise-only) to play and every failed build to be released.
- New: (1) the joint ladder in key, one octave below pickups; noteIndex override; grindStart reset; same-instant spam → 1 note; ≤ 3 ringing joints; cadence 9th → tonic. (2) Glide: 240 renewals at 120 Hz create 0 nodes and keep the loop alive; throttled (< 40 retargets over 2 s); band opens with lift; lease lapse frees all nodes; close plus a same-frame reopen is ignored; fresh reopen works; suspended is a no-op; dispose disconnects.
- `npm run test:journey` 191/191. `node tools/journey-versions.mjs` → up to date.
- No browser, benchmarks, mutation tests or sweeps (user rule).

## Potential regressions
- `play()` order change: stale-voice pruning now happens after the rate-limit check. Behaviour is identical because `audible()` already filters ended voices.
- Re-calling `stop()` to extend the lease relies on the spec's "last stop() wins". This is not verified in real browsers. If a browser ignored it, the loop would stop after ~1 s and restart on the next renewal after the 0.2 s gap, which is audible as a dip.
- A long glide holds 1 of the 10 voices. The loop is priority 2, so priority-1 cues (joints, pickups, jumps) cannot steal it.

## Remaining work
- Listening pass with music in all four biomes: joint rate at 28 m/s, cadence against the pickup ladder, glide loop loudness against the wind ambience (the ambient bus could also swell with vy, per the doc).
- Optional `grindSlipThrough` (misaligned pass-through scrape) if gameplay wants it.
- Mode-aware minor ladder (open since GAME-026).

# R3 — Weather ambience, weather mood, `rareEvent` cue (AudioAgent + MusicAgent hat, 2026-09-25)

## What changed
- **`runtime/Audio.js`**
  - The ambient bus gets weather layers. There is one shared ambience buffer, 4 s, built once in the Start gesture:
    - [0, 2 s) white noise: the existing wind loop plus a weather "air bed";
    - [2, 4 s) rain patter: droplets made of a noise tick plus a damped 1.4–4.2 kHz plip.
  - There are 2 new persistent loops, which is the living-world budget:
    - **air** (white region, rate 0.87) → sandstorm band hiss, mist hush, and heat shimmer (a narrow Q16 band at the biome tonic + 2 octaves, so it stays in key and follows `scoreMusic.getBiome()`);
    - **rain** (patter region) plus the air's 5.2 kHz hiss → drizzle.
  - The existing wind loop carries breeze, the sandstorm roar, the mist hush-down (−45 %) and **gust swells** (`weather.gust`: gain up and the filter swept about +900 Hz, with a fast rise and slow fall). A storm `front` adds a distant muffled roar.
  - Weights crossfade on `blend` between `kind` and `next`, scaled by `intensity`. This is done by the pure `weatherMix(weather, out)` export (it takes null, partial or garbage input and allocates nothing).
  - Updates are throttled: everything runs inside `updateAmbient` (about 5 Hz plus the pause/end/visibility calls). `ramp()` schedules automation only on a real change, so steady weather adds zero events. Slow incommensurate sine wanders keep the rain, storm and heat from sounding looped.
  - When paused, ended or in the menu, every layer fades (τ 0.3) like the wind. Mute and volume still act on the master and ambient buses. `disposeAudio` stops and disconnects both loops and all 10 layer nodes.
  - `score.setMood({brightness, density})` is called from the mix, with values rounded to 0.01 and a reused object. It is neutral when not playing.
    - Moods at full intensity: breeze .56/.5, mist .40/.28, drizzle .44/.74, sandstorm .12/.34, heat .62/.38.
    - "The sky opens": when a sandstorm clears (weight < .1, visibility ≥ .9) after being above .35, `musicAccent` plays once.
- **`Music.js`**: `setMood` now shapes the score gently. The logic is in the pure `moodShape`. 0.5/0.5 is exactly the old arrangement (tested).
  - Brightness < .5:
    - adds an end-of-chain Butterworth low-pass, created lazily on first need and fully open at neutral (≈3.2 kHz at .12);
    - lowers the lead (−6 dB at .12).
  - Density < .5 softens the counter, shaker and fills, and opens the room (.18 → .28).
  - Density > .5 brings in the harp arpeggio at calm intensity (drizzle "rain").
  - Pads, bass, harp offbeats and brush are never touched.
  - The filter and room glide over about 1 s. The room is never woken while paused or stopped.
- **`Sfx.js`**: new event `rareEvent {kind}` (prio 2, gap 2 s, max 1), 23 events in total.
  - Each kind has a soft, original, in-key gesture:
    - `leviathan`: sub swell on the low tonic, fifth, blowhole exhale, sand pour;
    - `cranes`: faint falling two-note calls;
    - `mirage`: glassy tonic/fifth pedal;
    - `caravan`: distant low-passed bells;
    - `constellation`: rising harp line per star line;
    - `moonVeil`: airy swell with third/fifth;
    - `archChoir`: whistling chord tones.
  - Unknown kinds (and `fogbow`, `bloom`) play a generic shimmer.
  - A turn counter rotates voicings, so repeat sightings differ.
  - Names are case-, space-, `-`- and `_`-insensitive with aliases (e.g. `sandWhales`, `migration`, `moon-veil`). New exports: `RARE_EVENT_KINDS`, `rareEventKind`.

## Tests
- sfx: event count 23; the key-lock test now also covers every rare kind twice in all biomes. New test: rare kinds are soft (peak < .2), distinct, unknown → shimmer, rate-limited, rotating, fully disconnected, and use one noise buffer.
- music: 2 new tests:
  - mood: neutral is identical, lead −6 dB, pads unchanged, rain arpeggio, the cutoff, the paused room guard and dispose;
  - weather ambience via `initAudio` with a mocked context: null-safe, blend crossfade, gust sweep, no automation in steady weather, paused silence, sky-opens once, garbage input, shared buffer, dispose.
- `npm run test:journey` 244/244. `node tools/journey-versions.mjs` updated hashes (including other agents' stale importers); `--check` passes. No browser or benchmark runs (user rule).

## Needs from others
- **VfxAgent**: call `playSfx(state, 'rareEvent', { kind })` once when an event becomes visible. Use the kinds above (aliases are accepted).
- **EnvironmentAgent**: `state.weather` as contracted. `blend` = progress from `kind` to `next`; `intensity` is applied to both.
- **UiAgent**: nothing. The ambience obeys the existing ambient volume slider.

## Risks / remaining
- Levels were set from RMS estimates only, so a listening pass is needed (patter vs wind at 28 u/s, storm loudness, heat shimmer audibility).
- The patter loop is 2 s long. The wander and the hiss mask it, but check it by ear.
- The lazy tone filter re-routes compressor → destination once, the first time the mood turns dark (same task, so it should be atomic).

# R4 — Mix safety, level table, ducking, menu silence (AudioAgent + MusicAgent hat, 2026-09-25)

## References (principles only, nothing borrowed)
- ITU-R BS.1770 / LUFS: judge loudness K-weighted, not by raw peaks (a 73 Hz bass or a narrow noise band misleads raw RMS).
- Game mixing practice (side-chain ducking in Journey-style scores and most console mixes): duck only a few moments, by a few dB, with a fast dip and a slower return. Frequent cues never duck, or the score pumps.
- Web Audio spec § 1.19: DynamicsCompressor adds a fixed makeup gain `(1/curve(1))^0.6` and the knee shape is UA-defined. Hence the hard knee below, whose makeup is exact.

## Changes
- **Master limiter** (`runtime/Audio.js`): master → `DynamicsCompressor` (hard knee, −12 dBFS, 6:1, 3 ms / 250 ms) → destination.
  - It is created once in `initAudio`, which runs in the Start gesture as before. A second Start reuses it, and `disposeAudio` disconnects it.
  - Its makeup is exactly +6 dB, so the master gain is lowered by the same 6 dB (`LIMITER_MAKEUP_DB`). Below the threshold the output is exactly the old level. It only acts above about −6 dBFS of the old output. Normal play peaks at about −13 dBFS worst case (in phase), and anything louder is held under about −3 dBFS.
  - Mute and volume stay on the master gain in front of it. If `createDynamicsCompressor` throws, the old direct route and level are used.
- **Level fixes from the table** (roles: see below; the rule is at most ±6 dB from the role median):
  - `Sfx.js`:
    - pickup level .6 → .42 (−3 dB);
    - grab .5 → .8 (+4);
    - glideOpen .7 → 1.3 (+5.4);
    - glideClose .5 → 1.1 (+6.8);
    - thermalNear .4 → .56 (+3; it is a telegraph and was 24 dB under the score);
    - leviathan sub peak .16 → .07 (−7);
    - cranes peaks ×2 (+6).
  - `Music.js`: synth bass .13/.084 → .104/.067 (−2 dB); level-2 descant .013 → .026 (+6 dB).
  - `Audio.js` ambience:
    - `AMBIENT_TRIM = 4` (+12 dB) on every ambient layer. At the default 35 % slider the wind at full speed was 33 dB under the score, i.e. masked.
    - The sandstorm's share is 3 dB lower (it was the one weather more than 6 dB above the others).
- **Ducking**:
  - `score.duck(db, hold)` (Music.js) dips the existing music bus pre-reverb: settles in about 0.1 s, holds, returns over about 0.75 s. Depth is clamped to −4…0 dB and hold to at most 2 s. When ducks overlap, the deeper depth and the later end win. It is a no-op when stopped, paused, muted or resolved, and pause/resume/stop reset the bus.
  - `playSfx` calls it only when the cue actually played (after rate limits and the voice cap), with music volume > 0 (`MUSIC_DUCKS`):
    - wipeout −3 dB / 0.45 s;
    - act (chapter/act arrival) −2 dB / 0.8 s;
    - rareEvent −3 dB / 1.2 s.
  - Nothing frequent ducks.
- **Title/menus**:
  - Audited. Before the first Start there is no context, so nothing plays. On menus:
    - the score is stopped (only the arrival coda rings, as intended);
    - weather and wind fade;
    - the mood is neutral;
    - accent, sting, duck and `update` are no-ops;
    - Wildlife rare events and `Simulation.step` are guarded by `playing`.
  - Intended sounds on the result screen: the run-end `comboBank` from `bankLiveCombo` and uiClick.
  - One leak fixed: a wing loop open at pause or run end kept blowing for about 1 s. `updateAmbient` now calls the new `sfx.hush()` whenever the run isn't live, which gives a quiet fade with no fold cue.

## Level table (from code, `node tests/journey-audio-levels.mjs`)
The tables below come from a recording mock AudioContext:
- **Metric:** K-weighted short-term RMS, taking the loudest 100 ms window, in dBFS at the master output with default volumes (master/music/sfx 1, ambient .35). "Peak" is the worst case in-phase sum of envelopes.
- **Source models:** sine .707 and triangle .577. Noise is run through the actual biquads (RBJ / Web Audio formulas). The ambience uses the real `initAudio` buffer.
- **Samples:** measured RMS of each mp3 (all are normalized to −3 dBFS peak).
- **Music chain:** includes the bus (.76) and the music compressor's makeup (about +4 dB, knee modelled).

Reference M = score, calm −34.9 / combo L2 −33.8. All five themes are within 1.2 dB.

| Source (role) | Before | After | vs M |
| --- | ---: | ---: | ---: |
| **Music** full mix calm / combo / arches / jardins | −33.7 / −32.8 / −33.8 / −32.6 | −34.9 / −33.8 / −34.7 / −33.6 | 0 |
| rhythm: bass · harp offbeats · percussion | −34.4 · −41.6 · −46.5 | **−35.9** · −41.6 · −46.5 | +2 · −8 · −13 |
| melody: lead (calm / combo) | −41.3 / −39.0 | = | −6…−5 |
| bed: pads (3 violins) · cello | −49.9 · −51.8 | = | −15…−18 |
| layers (L2): arpeggio · descant · fills · speed counter | −45.8 · −54.9 · −46.5 · −44.2 | −45.8 · **−48.9** · −46.5 · −44.2 | −11…−15 |
| cues: accent · sting comboBank · sting wipeout | −39.0 · −41.9 · −46.0 | = | −5…−12 |
| **SFX frequent**: jump · landOrdinary · pickup · grindStart · grindJoint · grab · glideClose | −46.5 · −45.0 · −37.8 · −48.7 · −43.6 · −53.8 · −58.0 | −46.5 · −45.0 · **−40.9** · −48.7 · −43.6 · **−49.8** · **−51.1** | median −12 |
| **notable**: landClean · landDifficult · comboBank · comboLost · skyway · cadence · glideOpen | same except glideOpen −50.5 | −37.5 · −44.0 · −39.9 · −44.5 · −43.4 · −40.7 · **−45.1** | median −9 |
| **big**: wipeout · milestone · act | −43.3 · −38.0 · −38.0 | = (plus a duck) | −3…−9 |
| **rare**: leviathan · cranes · mirage · caravan · constellation · moonVeil · archChoir · shimmer | −38.0 · −57.2 · others same | **−43.5** · **−51.5** · −43.2 · −48.8 · −48.4 · −50.9 · −48.7 · −48.4 | median −14 (−11 ducked) |
| **ui**: uiClick · pause · resume (menus have no score) | −51.4 · −45.6 · −45.9 | = | – |
| **bed SFX**: glideLoop lift .2/.5/1 · thermalNear | −54.2/−49.6/−44.6 · −57.9 | = · **−54.9** | −10…−20 |
| **Ambient** wind clear, speed 7 / 28 | −87.4 / −70.1 | **−75.0 / −57.9** | −40 / −23 |
| breeze · breeze + gust | −71.0 · −62.6 | −58.8 · −50.5 | −24 · −16 |
| mist · drizzle · heat · storm front | −76.2 · −71.6 · −73.8 · −73.3 | −64.1 · −59.6 · −61.5 · −61.1 | −25…−29 |
| sandstorm · sandstorm + gust at 28 | −63.8 · −55.2 | **−54.7 · −44.7** | −20 · −10 |

"Before" music rows are measured the same way (makeup included). They are 1 dB above "after" because the bass trim also lowers the full mix. SFX role spread after the fix: every event is within ±6.0 dB of its role median (largest: landClean +5.9, pickup +5.6, mirage +5.4, uiClick −5.4, wipeout −5.3). Role order: big > notable > frequent > bed, and ui and rare are below big.

Worst-case peaks at the master (everything in phase): score −13.6 plus 3 SFX of −26 plus a storm at −34 comes to about −8.4 dBFS. That is below the limiter's −6 dBFS, so the limiter is a safety net and does not colour the mix.

## Files
`runtime/Audio.js`, `Music.js`, `Sfx.js`, `tests/journey-music.test.mjs`, `tests/journey-sfx.test.mjs`, new helper `tests/journey-audio-levels.mjs` (imported by tests, also a CLI; not in `test:journey` by itself), this file. `tools/journey-versions.mjs` rewrote the importer hashes.

## Tests / benchmark
- `node --test` music 37/37, sfx 16/16. There are 7 new tests:
  - limiter: route, params, exact makeup, identity below the threshold, held under −2 dBFS above it, mute/volume, reuse, dispose, fallback without a compressor;
  - duck: shape, overlap, clamps, garbage input, pause/mute/stop guards, no stuck duck;
  - playSfx ducks only the 3 events, only when played, never without music/SFX/sound;
  - menu silence: layers at 0, wing loop hushed, score reactions build no node, uiClick still plays;
  - R4 music/ambient table bands: themes within 3 dB, music roles ±6, cues under the score, wind bed −18…−30 vs M, storm < M−6, weathers ±6;
  - R4 SFX role spread ±6 and role order;
  - `hush`.
  - The existing descant volume assertion was updated.
- `npm run test:journey`: 285/287. The 2 failures are `journey-combo` "grab spam" (460 ≠ 780) and `journey-story` "every memory is reachable". GameplayAgent was editing `Combo.js`, `Simulation.js` and `Story.js` at the same moment (mtimes 23:41–23:43), and these files are not touched by audio.
- `node tools/journey-versions.mjs` updated the hashes; `--check` reports up to date.
- Benchmark (mock): `duck` 0.18 µs per call; `hush` with no loop 5.7 ns; the table script about 0.3 s. There is no new per-frame work: ducks are event-driven, and the limiter is one native node.

## Risks / remaining
- The browser makeup gain is assumed to follow the spec (Chrome, Firefox and Safari share the WebKit kernel). If a UA skipped it, the game would be 6 dB quieter.
- The ambience is +12 dB, based on analysis only. Listening pass: wind at 28 u/s, sandstorm with gusts, and drizzle patter against the score. Tune `AMBIENT_TRIM` only.
- By K-weighting, frequent SFX sit about 12 dB under the score. That is intended (soft, contemplative) but needs an ear check, especially jump and grindStart on laptop speakers. The synth bass dominates the music RMS, so on small speakers the score will seem quieter than the table says.
- The act duck also dips the horn accent played at the same moment (−2 dB). If that dulls it, drop `act` from `MUSIC_DUCKS`.

# Horizons 3.0 — wave V4 « Flow » audio: carve, tricks, Flow music state, storm (AudioAgent + MusicAgent hat, 2026-09-26)

## Game Design References
Evidence note: principle-level observations from playing and public talks. No material from these games is used; everything is synthesized or plays the existing CC BY 3.0 instrument samples (`wwwroot/audio/journey/ATTRIBUTION.md`, unchanged).
- **Tiny Wings** (Andreas Illiger): the slide pitch rises with speed and the "fever" state layers a brighter loop over the score → the carve follows speed/pump and Flow adds tiers on the running score, in its key.
- **SSX Tricky / Tony Hawk's** (EA / Neversoft): each completed rotation is audible and escalates; a special state changes the music, not just the SFX → one whirr per turn climbing chord tones; Flow = kit → arpeggio → pad.
- **Alto's Odyssey** (Snowman): board-on-sand texture carries speed; failure is soft → a noise-only carve bed, soft falls, no punishment stings.
- **Temple Run / horror-chase scoring (general practice)**: a chaser is heard before it is seen, it gets louder *and brighter* as it closes, and a heartbeat marks the last moments → danger² roar with an opening low-pass, ostinato at warn 2, heartbeat at the last chance.

## Application
Problem: V3 had no audio for the new mechanics: storm catch and Flow start reused `wipeout` / the `comboBank` sting, hazards reused `wipeout`, the wind and the intensity thresholds were tuned for the old 28 u/s cap, and the V1 pump/perfect/boost had no sound.
Implemented (existing graph only: one gesture context, master → limiter, music/sfx/ambient buses, the 10-voice SFX cap; no new source, no sample, no new bus):
- **`Sfx.js`**: 12 new events (35 total), one managed loop, 2 variants on existing events.
- **`Music.js`**: retuned intensity thresholds, a beat-synced Flow layer (3 tiers), storm pressure (tone/lead dip, ostinato, heartbeat) and a `flow` sting.
- **`runtime/Audio.js`**: wind 5..52 u/s, a storm roar/rumble bed on the existing air loop, event-bus subscriptions, and per-frame ride SFX (carve, spin whirr) plus Flow/storm → score.
- **`runtime/Simulation.js`**: 8 one-line hooks marked `Flow V4 audio`.

### Event → sound
| Trigger (source) | Sound | Event / prio / level / gap / max |
| --- | --- | --- |
| grounded on sand, not rail/wipeout (per frame, `updateMusic`) | carve loop: band noise whose band/playback rate follow speed (5→52 u/s), grit layer "grained" by a 5–28 Hz LFO; pumping = lower, heavier, grittier; hushed at take-off | `carve` 1 / .4 / .2 / 1 (lease 0.4 s, renew ≤ 10 Hz, 0 nodes per renewal) |
| `jump` with `lastLaunch.perfect` (Simulation hook) | singing high-Q air band from the 5th to the upper 5th + 2-note chime, figure rotates (3 figures) | `perfect` 2 / .75 / .25 / 1 (played by `jump {perfect}`) |
| landing boost ≥ `BOOST_STYLE` (hook) | forward swish brightening with the gain | `boost {amount}` 1 / .9 / .2 / 1 |
| each completed air turn (per frame, `airRotation`, 0.3 rad lead) | whirr + chord tone rising per turn (5th, 8ve, 10th, 12th, 15th); back flip: hollow reversed swell, triangle an octave down | `spin {turn, back}` 1 / 1 / .12 / 2 |
| grab tap (hook adds `stretch`) | cloth snap; « tendue »: + fluttering tail | `grab {stretch}` unchanged |
| chain callout « Enchaînement ×N » / named chain (hook) | climbing plucked arpeggio after the landing strum, starts a step higher per N; named: held chord bloom | `chain {count, special}` 2 / .85 / .5 / 1 |
| `obstacle:clear` close (bus) | panned whoosh-by + relieved 5th→8ve | `closeCall` 2 / 1.1 / .35 / 1 |
| `gap:clear` (bus) | ravine resonance (low tonic + 5th below, Q14 hum), far-wall bell echo ×3, longer when wider; close adds the whoosh-by | `gapClear {width, close}` 2 / .65 / .5 / 1 |
| rock/pillar wipeout (Libre, hook passes `cause`) | stone thud (pillar heavier) + crack + 4–6 random pebble ticks + short tumble | `wipeout {cause:'rock'\|'pillar'}` |
| chasm fall (hook) | falling air, sinking tone, far thud | `wipeout {cause:'chasm'}` |
| Voyage stumble on a rock (hook) | thud + debris only | `rockHit {kind}` 2 / .7 / .3 / 1 |
| `flow:start` (bus) | SFX riser → low whomp → in-key shimmer (+1 note per level) **and** score `sting('flow')`: pluck run through the chord on the grid → held high string chord | `flowStart {level}` 3 / .75 / 1.5 / 1 |
| Flow active (per frame) | score layer: I sixteenth hats + thumps on beats 3/6, II sixteenth pluck arpeggio (chord tones), III high string pad per bar; Voyage gentle (×0.6, no thumps); fades in over ½ bar, out over 1 bar; intensity forced to 2 | `score.setFlow(level, gentle)` |
| `flow:end` timeout (bus; a wipeout end is covered by the wipeout) | settling air, soft falling 5th | `flowEnd` 2 / 1.1 / 1.5 / 1 |
| storm danger (5 Hz `updateAmbient`, Libre only) | ambient roar (danger², low-pass 180 → 2600 Hz, pan −0.75 → −0.15) + rumble (95 Hz, danger^1.5) | `stormAudio()` → ambient layers |
| storm danger / warn (per frame) | score low-pass from danger .4 (20 kHz → 1.5 kHz at contact), lead/counter/fills −3.7 dB at contact; warn 2 → cello ostinato (3+3+2); last chance → heartbeat (lub-dub on beats 0/4) | `score.setStorm(danger, tension)` |
| `storm:warn` 1 / 2 / last chance (bus; level 0 = recede: silent) | distant sand-thunder roll / closer + gust / sand blast + lub-dub | `stormWarn {level 1..3}` 2 / 1.35 / 1.2 / 1 |
| `storm:caught` (bus) | engulf: roar swelling open then closing (low-pass falls), sand blast, sub impact, tonic sinking an octave under a falling 5th; ducks −4 dB / 1.5 s | `stormCaught` 3 / .75 / 2 / 1 |

Removed reuse: `playSfx('wipeout')` on the storm catch and `musicSting('comboBank')` on Flow start (now bus-driven, distinct cues).

### Retuning
- **Music intensity** (`INTENSITY_SPEED`): the flowing layer enters at 21 u/s and leaves under 17.5. It was 14.5 / 12.5, i.e. about half the old 28 cap. Passive riding (~9 u/s) never lifts the score, holding (~20) hovers without flapping, and a crest rhythm (~26) holds it.
- **Wind** (`WIND_SPEED`, `windIntensity`): linear from 5 to 52 u/s, level .006 + .03·i, tone 350 + 900·i Hz. At 28 u/s it is −2.3 dB vs R4 (the bed is now −25 dB under the score, still in band), at 40 +1.9 dB above the old maximum, and at 52 +5.3 dB with a brighter 1.25 kHz tone.
- **Zen**: `setFlow(0)`, `setStorm(0)` and `stormAudio` are silent, and the `flow:start` handler returns early (Flow is disabled there anyway). **Voyage**: a gentle Flow layer and no storm.

### Mix table (`node tests/journey-audio-levels.mjs`, K-weighted loudest 100 ms, dBFS at master, default volumes; M = score calm −34.9 / combo −33.8)
| Source | RMS | vs role median |
| --- | ---: | ---: |
| carve 5 / 20 pump / 40 / 52 pump (bed) | −71.0 / −56.9 / −56.5 / −49.3 | bed −54.9 |
| spin front 1/3 · back 2/4; boost .5/6 (frequent) | −48.0/−47.5 · −48.8/−48.5; −47.2/−43.8 | frequent −46.5 |
| perfect · chain 4 / 7 named · closeCall · gapClear · rockHit · flowEnd · stormWarn 1/2/3 (notable) | −41.9 · −46.6/−38.6 · −45.2 · −40.6 · −40.8 · −45.2 · −54.2/−51.6/−38.6 | notable −43.0 |
| wipeout generic / rock / chasm · flowStart · stormCaught (big) | −43.3 / −40.4 / −43.3 · −41.9 · −40.2 | big −40.2 |
| score Flow III @44 u/s full mix · flow arpeggio · flow pad | −33.5 · −46.1 · −49.3 | +0.3 dB vs combo mix; layers median −46.2 |
| score storm last chance: full mix · lead · ostinato | −34.5 · −42.7 (−3.7) · −49.7 | (low-pass not modelled) |
| ambient wind 28 / 40 / 52 | −60.2 / −56.0 / −52.6 | −25 / −21 / −18 vs M |
| ambient storm chase danger .5 / .8 / 1 | −61.9 / −53.3 / −45.6 | −27 / −18 / −11 vs M |

Every SFX is within ±6 dB of its role median (largest: pickup +5.6, landClean +5.5, glideLoop +5.5, uiClick −5.4, stormWarn −5.1), and the role order still holds. Worst new in-phase peak: stormCaught −24.6 dBFS, stormWarn 3 −24.8.

### Fatigue / voice cap
- Every new cue varies its pitch, level and pan (±5–10 cents, ±8 %, ±0.18) and its timing.
- Rotations and climbs avoid repeats:
  - the perfect chime rotates through 3 figures;
  - chain starts one ladder step higher per count;
  - the spin climbs per turn;
  - debris pitch and timing are random per hit.
- Gaps: chain .5 s, closeCall .35, gapClear .5, flowStart 1.5, stormWarn 1.2, stormCaught 2.
- The carve bed is priority 1, so it yields first when the cap is full, and retries at most every 0.25 s.
- Test: a simulated 10-minute trick-heavy Flow run at 60 Hz (carve, spins, landing clusters, hazards, storm warnings, Flow, wipeouts):
  - ≤ 10 voices at every frame;
  - no two consecutive identical landing-cluster cues;
  - every node disconnected;
  - one noise buffer.

## Files
- `Client/wwwroot/js/journey/Sfx.js`
- `Music.js`
- `runtime/Audio.js`
- `runtime/Simulation.js` (8 hooks)
- `tests/journey-sfx.test.mjs` (+6 tests)
- `tests/journey-music.test.mjs` (+9 tests)
- `tests/journey-audio-levels.mjs` (V4 variants, roles, Flow/storm score rows, wind and storm-chase ambient rows)
- this file and `progress.md`

`InstrumentSamples.js` is untouched: the Flow pluck is a synth timbre, and the pads and ostinato use the existing violin and cello samples. `tools/journey-versions.mjs` rewrote the importer hashes.

## Hooks in Simulation.js (all marked `Flow V4 audio`)
1. `jump`: `{ charge, perfect }`
2. `startGrab`: `{ hand, stretch }`
3. landing boost: `boost`
4. `scoreAirTricks`: `chain`
5. `startWipeout`: `{ cause }`
6. Voyage stumble: `rockHit`
7. `flowStep`: the comboBank sting is removed (the cue now comes from the bus)
8. `stormStep`: the `wipeout` on the catch is removed (the cue now comes from the bus)

Event-bus subscriptions live in `attachAudioEvents`. It is called in `initAudio`, or lazily on the first frame, and `disposeAudio` detaches it.

## Tests / build / benchmark
- `node --test` sfx 22/22 and music 46/46.
- `node tools/journey-versions.mjs`, then `npm run test:journey`: **373/373**.
  - A first run showed 9 failures in ProgressionAgent's files (meta Catalog/Progression/MetaBridge, and journey-flow mastery through their `challengeRun` edit in `completeMastery`). A later run was green.
- `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release`: 0 warnings, 0 errors.
- No browser session was run.
- Benchmark (mock context, synth fallback = the browser worst case, 60 s at 30 u/s, L2):

| Case | Score nodes/s | `update` µs per frame |
| --- | ---: | ---: |
| L2 | 189 | 7.0 |
| + Flow III | 322 | 10.9 |
| + storm last chance | 244 | 13.0 (JIT noise) |
| + both | 377 | 8.9 |

  - Full `updateMusic` (score, Flow/storm, carve, spin watch): 11.7 µs per frame.
  - Carve renewal fast path: 0.13 µs per call, 0 nodes.
  - The storm bed adds 5 nodes, created once. Steady danger adds no automation, because it is quantized to 0.02 and ramped only on change.

## Risks / open items
- Everything above was tuned by analysis only. It needs a listening pass on desktop and phone speakers:
  - carve loudness at 40–52 u/s against the wind;
  - roar at danger ~.5, which is heard during most Libre runs;
  - Flow hats and thumps against the brush;
  - the heartbeat on laptop speakers (70 Hz, may be inaudible; `stormWarn` 3 also carries a lub-dub).
- Flow III adds ~130 score nodes/s. Watch on low-end mobile, and drop the off-sixteenth hat first if needed.
- Voyage has a gentle Flow layer. The pads and ostinato use the violin and cello samples, and very low chords (falaises Cm, 36) keep the cello at the edge of its range.
- The spin whirr runs on the render frame. After a long frame hitch, two turns can collapse into one cue (only the higher turn plays).
- UiAgent: no dependency. The storm meter's `data-warn` and the audio read the same `state.storm`.
- VfxAgent: independent. The storm wall rendering and `stormAudio` share the same danger curve source.
- ProgressionAgent: none.

---

# Echo v2 — tout l'audio du Bois des Sources (sauf musique), 21/11/2026

## Task
Moteur Web Audio, bruitages de tous les `SimEvent`, ambiance spatialisée en couches, onglet Audio, sons originaux ou CC0.

## Changes
- `Scripts/echo2/` : `AudioEngine.ts`, `AudioSettings.ts`, `SoundBank.ts`, `SoundRules.ts`, `Cues.ts`, `Soundscape.ts`,
  `GameAudio.ts` ; branchements dans `Salle.ts`, `Bindings.ts`, `MenuFields.ts`, `ControlsMenu.ts` ; accesseur des pieds
  posés (`FootLock.steps` → `HeroModel.footfalls()` → `View.footfalls()`).
- `tools/echo2_audio.ts` + `tools/echo2-audio/` (DSP, recettes) ; `wwwroot/assets/echo2/audio/` (146 prises ×
  Opus/AAC, 4,4 Mo, `SOURCE.md`). Kenney « Impact Sounds » (CC0) pour pas/coups/bois ; le reste synthétisé.
- `tests/echo2/audio.test.ts` (16 tests).

## Verification
typecheck, lint, test:echo2 (109), build, test:stack OK. Chrome : contexte créé au premier clic, 146/146 décodées,
sons aux bons événements (pas, sauts, plané, eau, frappe + cosse, jalon, défi, interface), crête ≤ 0,63, 0 voix
perdue sur 40 s, 109 → 103 i/s.

## Remaining
Écoute au casque (mélange, coutures des boucles, chants d'oiseaux, pas Kenney), musique (MusicAgent : bus `music`).

---

# Echo v2 — pluie, météo et mixage, 21/11/2026

## Task
Comparer l'audio de « threejs-conference » (ektogamat, MIT) et reprendre ce qui sert ; son de la météo (`Weather.ts`) ;
mélange lisible sous la pluie, limiteur jamais saturé.

## Changes
- `WeatherSound.ts` (pur) : mélange météo (feuilles/sol/eau/roche, vent, oiseaux, insectes, gouttes, esquive), couvert
  des arbres, tonnerre (auto ou après éclair, 3 s/km), pas mouillés, flaques stables (`puddleAt`).
- `GameAudio.ts` lit `weather` de `Weather.ts` (ou `setWeather`) ; `Soundscape.ts` : couverts et rochers ; `Cues.ts` :
  clapotis/flaques, foulée de secours à la distance.
- `AudioEngine.ts` + `AudioGraph.ts` : colle de l'ambiance, limiteur -3 dBFS + écrêteur doux 0,99, esquive × pluie,
  premier plan (fondu, suspension, relance après veille/interruption), options muet et arrière-plan.
- 8 sons synthétisés (22 prises, 1,7 Mo ; total 6,1 Mo) : `recipes-weather.ts`.

## Verification
typecheck, lint, build OK ; test:echo2 : tests audio OK (l'échec restant : options d'affichage, champ `weather` de
l'agent météo). Chrome : 168/168 décodées, tonnerre, gouttes, pas mouillés, flaques, oiseaux ×1,9 à l'éclaircie ;
crête ≤ 0,56 sous averse + tonnerres proches + cascade, limiteur 0 dB, 0 voix perdue, 0 erreur.

## Remaining
Écoute au casque : grain de la pluie (feuilles/sol), roulement du tonnerre sur haut-parleurs de portable, densité des
flaques. Le rendu peut dessiner ses flaques avec `puddleAt` ; éclairs : incrémenter `weather.lightning`.
