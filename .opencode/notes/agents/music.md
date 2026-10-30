# MusicAgent
Task: preserve the existing three-theme score across voluntary/visibility pauses without doubled scheduled audio (GAME-014 / GAME-018); fix started pad/cello disappearing until the next bar.
Changes: snapshot only active, non-silenced string/cello voices on pause. On resume, fade in the remaining sustain at its elapsed envelope position; sampled voices seek into the same recording and synth voices use the same partials/pitches. Neither transport step nor phrase restarts; already-queued attacks retain their existing replay rules. Repeated resume, stop, biome switches and muting cannot resurrect held voices. Existing buses, original arrangement, sample loader and CC BY 3.0 attribution remain unchanged.
Files modified: Client `wwwroot/js/journey/Music.js`, `tests/journey-music.test.mjs`; `.opencode/notes/agents/music.md`.
Dependencies: AudioAgent owns master/SFX/settings. Music still connects to the supplied destination (currently the existing master gain) and does not change master volume or gesture unlock. GameDirector: replace `scoreMusic?.stop()` on user pause with `scoreMusic?.pause()`, `scoreMusic?.start()` on resume with `scoreMusic?.resume()`; on visibility hidden call `pause()` and on visible call `resume()` only if playing and not user-paused. Preserve `start()` on new game and `stop()` on finish; `update(speed, airborne, muted)` unchanged. Visibility and UI integration are not performed here.
Tests performed: `npm run test:journey` (25/25, ~81 ms) and `node --check wwwroot/js/journey/Music.js`. Existing fake AudioContext now covers an already-started synth pad/cello at long pause/resume, matching pitches and shorter remaining duration, one queued offbeat, second interruption, mute, biome change and stop; loaded sample path checks nonzero playback offsets. Existing loop and mute tests pass. Reference benchmark: existing GAME-018 notes compare explicit pause-state principles in Wasteland Rally and uninterrupted contemplative pacing in Alto's Odyssey; no borrowed audio or implementation.
Potential regressions: resynthesized partials restart their oscillator phase (the gain fades in), and browser sample offset/AudioContext suspension timing and sample-decoding races need listening QA. Muted sound still advances steps as before. Sample credit stays at `wwwroot/audio/journey/ATTRIBUTION.md` (tonejs-instruments, Nicholaus P. Brosowsky, CC BY 3.0).
Remaining work: GameDirector to wire pause/resume in shared Journey runtime, AudioAgent to coordinate user-facing mixer; browser QA for visibility, sample-loaded playback, long-session looping and volume controls.

---

# GAME-024 — Adaptive intensity layers (cycle 5, wave A)

## Game Design References
These come from general knowledge of the games and their public talks. They were not re-verified by playing or listening during this task, and no audio, stems or code were borrowed.

### Reference 1
Game: Journey (thatgamecompany, 2012; score by Austin Wintory).
Feature studied: the score swells in density and instrumentation during surfing and gliding sections, then thins out during quiet walking. It stays on one continuous musical idea instead of switching tracks.
What works: the player feels momentum as orchestration. The theme never restarts, and changes arrive on phrase boundaries, so they feel composed.
Relevant principle: vary intensity by adding and removing voices over the same harmony and transport. Don't swap cues.

### Reference 2
Game: Hades (Supergiant, 2020; Darren Korb).
Feature studied: layered stems (for example, the rhythm section and the lead) enter and exit with combat state. They are always tempo- and bar-locked.
What works: vertical layering responds quickly without a jarring cut, because every layer is written against the same grid.
Relevant principle: vertical layers on one clock. Commit on beats and bars, and use hysteresis so short lulls don't strip the mix.

### Reference 3
Game: SSX Tricky (EA, 2001).
Feature studied: the music reacts to trick performance. It builds up when the player is "Tricky" or on a trick streak, and drops away or filters after falls.
What works: a combo and a fall are audible events, so the player's risk and reward is reinforced in the music.
Relevant principle: short reactions for combo payoff and wipeout, placed on the running groove. They shouldn't be separate jingles that interrupt it.

### Reference 4
Game: Alto's Odyssey (Snowman, 2018).
Feature studied: a calm, continuous ambient score that doesn't punish or loudly celebrate. Performance feedback comes mostly from SFX and pace.
What works: it keeps the game contemplative. Adaptive changes are gentle crescendos, never alarms.
Relevant principle: cap the loudness of the extra layers and keep them in upper registers, with long fades down and no ducking.

## Application to our game
Problem: the Horizons score only reacts to speed (tempo +22 BPM, lead and counter volume). Chaining clean landings, flips, pickups and skyway (the GAME-021 combo) doesn't change the music, and a wipeout (GAME-022) isn't heard in it.
Principles identified: one transport, with vertical layers added over the same chords. Commit on beats and bars. Use hysteresis and a minimum dwell time. Make every layer note a chord tone of the current biome bar. Stings stay in key and on the grid, without ducking. Level changes should be gentle crescendos.
What we should implement: `setIntensity(0|1|2)` on the existing `createMusic` instance.
- Level 1 adds a harp arpeggio on even eighths (it interlocks with the existing offbeat harp) and a soft even-eighth shaker.
- Level 2 adds a high violin descant (third, then fifth, on half-bars) and counter-instrument fills in the melody's rests.
- `sting('comboBank' | 'wipeout')` plays a short figure on the grid.
- `intensityLevel(speed, multiplier, previous)` is a pure mapping helper.
Why: it reuses the existing scheduler, sample bank, buses and themes, so there is no second music system. The music ends up rewarding flow.
Expected player experience: at high speed the music gains a rolling pulse. A combo adds a shimmering descant. Banking a combo gives a bright rising flourish. A wipeout gives a soft descending sigh, and the layers settle at the next beat. The phrase never restarts.
Technical impact: changes are limited to `Music.js`, where layer volumes are baked into each note's envelope. Crossfades happen note by note, so there are no persistent layer gain nodes and no automation that has to be cancelled or rolled back.
Performance impact: measured with a mock context in synth fallback, the worst case (in the browser the sampled path uses 3 nodes per note). Node creation was 109 nodes/s at level 0, 133/s at level 1 and 152/s at level 2. Sources were 33, 40 and 47 per second. `setIntensity` costs about 1.9 ns per call with no allocation, and `sting` is about 10 nodes per event. There is no new per-frame work: the added cost is per scheduled step (about 5 steps/s), and ended nodes disconnect through the existing `track()` path.

## Task report
Task: GAME-024 adaptive intensity layers (calm, then flowing, then combo) with crossfade, plus combo-bank and wipeout stings.
Changes (`Music.js`):
- Exports `INTENSITY`, `MIN_DWELL_STEPS` (8) and `FALL_GRACE_STEPS` (8), and the helper `intensityLevel(speed, comboMultiplier = 1, previous = 0)`. The helper returns 2 when the multiplier is at least 2. Otherwise it returns 1 when speed is at least 14.5, or at least 12.5 when `previous` is 1 or more. Otherwise it returns 0.
- `scoreAt` also returns `arpeggio`, `descant` and `fill`, all chord tones or `null`. The existing fields are unchanged.
- The instance gains `setIntensity(level)`, `sting(kind)` and `getIntensity()`.
- `setIntensity` clamps the value (anything at least 2 becomes 2, at least 1 becomes 1, anything else including NaN becomes 0) and only records the request.
- The scheduler commits a rise on the next beat (an even eighth). A fall needs one bar of grace and then commits on the next bar line. Reversing direction needs a dwell of one bar, but stacked rises (0 to 1 to 2) don't wait.
- Layer mixes rise by 0.25 per step (full after half a bar) and fall by 0.125 per step (a one-bar decrescendo).
- Pause rolls intensity state back with the unsounded step, so replay makes the same decision exactly once. Held descant sustains resume through the existing held-voice path.
- Mute still advances the level and the mix but schedules no notes.
- `start()` resets to calm. `setBiome()` keeps the level and shifts dwell and grace to the new step 0, and the layers use the new chords.
- `sting` returns false if the score isn't running, is paused or muted, gets an unknown kind, or was called within 300 ms of the last sting. It starts on the next scheduled eighth (at most about 0.3 s ahead). `comboBank` plays rising sixteenths on chord tones 1–3 of the counter instrument (at +12), then a held fifth doubled by harp. `wipeout` plays a descending harp figure over the cello root.
- `wipeout` also requests level 0 at the next beat, skipping the grace and dwell. This happens even while muted.
Files modified: Client `wwwroot/js/journey/Music.js`, `tests/journey-music.test.mjs`, and `.opencode/notes/agents/music.md`.
Dependencies:
- GameDirector wires the calls in `Journey.razor.js`.
- GameplayAgent: needs GAME-021's combo multiplier and GAME-022's wipeout event.
- AudioAgent: music still goes to the given `music` bus and does no ducking. If a `Sfx.js` combo or wipeout cue fires at the same time as a sting, the two should have different registers and timing; this needs a listening check.

Recommended wiring (for GameDirector):
- After `update(...)` in the render loop, around line 1087, call `state.musicIntensity = intensityLevel(state.speed, state.combo?.multiplier ?? 1, state.musicIntensity ?? 0); state.scoreMusic?.setIntensity(state.musicIntensity);`. It is cheap enough to run every frame, or it can go in the 210 ms HUD block. Reset `state.musicIntensity = 0` in the run reset near line 289.
- Call `state.scoreMusic?.sting('comboBank')` when a combo with multiplier ≥ 2 is banked. Call `state.scoreMusic?.sting('wipeout')` when GAME-022 triggers a wipeout. Apply the same `state.sound && state.volumes.music > 0` guard used for `accent()`.
- Keep `accent()` for milestones.
- Don't call `sting` and `accent` in the same frame.

Tests performed:
- Ran `node --check` and `npm run test:journey`: **34/34 pass, about 125 ms**. That is the 26 baseline tests plus 6 new music tests; the other 2 are journey-core tests added by other agents at the same time.
- The new tests cover:
  - Chord-tone and key membership for every theme and bar.
  - The hysteresis thresholds of `intensityLevel`.
  - Idempotence: calling 400 times per frame schedules exactly the same score as one call.
  - A rise on the next beat, with the crescendo 0.25 → 1.
  - A fall after grace on a bar line, with the decrescendo 0.875, 0.625, 0.375, 0.125, then silence.
  - Combo flapping keeps level 2. Speed jitter causes at most one change. A reversal waits one bar.
  - Mute schedules nothing, and unmuting resumes at full layer level.
  - Pause before a queued layer attack silences it, and the replay restarts the crescendo without doubling.
  - `stop` and `start` reset to calm.
  - A biome switch late in a phrase follows the new key's arpeggio exactly, and dwell and grace are rebased.
  - Stings are on the grid and in key, rate-limited, and guarded when stopped, muted, paused or given an unknown kind.
  - A wipeout drops the level within one beat.
  - All filter and panner nodes disconnect, and all sources end.
- Mutation checks: removing the grace, the boundary, the dwell, the mix rollback, the start reset, the sting guard, wipeout urgency or the biome rebase each makes at least one test fail. Removing the *level* rollback alone gives the same result as with it, so it is kept for consistency but not independently tested.

Potential regressions:
- The level-2 descant uses `strings`, so it is held over pause like the pads (intended).
- Stings may land up to about 210 ms after the event because they wait for the grid.
- Real-device listening QA is still pending: layer balance against the sampled lead, the harp arpeggio clashing with the airborne +12 harp, and how the stings sit with Sfx.js cues.
- The speed thresholds (14.5 / 12.5) are unverified against real run speeds (range 7.2–28, start 8).
- Sample credits are unchanged (`ATTRIBUTION.md`, tonejs-instruments, CC BY 3.0). All figures are original.

Remaining work:
- GameDirector wiring.
- Browser listening pass in all three biomes, including muted/unmuted, pause over a combo, and a biome change after a run.
- Tune the speed thresholds from debug telemetry.
- Consider a level-2 variant for GAME-026's fourth biome, where the layers derive automatically from its chords.

---

# GAME-026 — `THEMES['arches-de-lune']` (fourth biome score)

## Game Design References
From general knowledge; not re-verified by listening during this task. No audio, stems or code were borrowed.
- **Journey (Austin Wintory):** a solo cello or violin carries the melody over sparse accompaniment in quiet, nocturnal sections. Principle: one lyrical, legato voice with plenty of space reads as "contemplative". Adding more notes does not.
- **Alto's Odyssey (night sections):** the same pulse continues at lower density at night. Principle: signal the change of mood through tempo, register and rests, not through a separate cue system.
- **Common practice (harmonic minor):** a major V (E, with G#) resolving to i (Am). Principle: the one "out of signature" note at the loop point gives the phrase a clear turn without leaving the key.

## Application to our game
Problem: the fourth level (ruins by moonlight) needs its own score, distinct from the three major-key themes. The spec's data needed validation against the current schema, including the GAME-024 layers.
What we implemented: a 4th entry using the existing schema. There is no new field, sample or scheduler path. The spec data was adjusted in three ways:
1. **Melody bar 3 (C chord)** was `19,24,null,21,19,null,16,14`, which is identical to bar 3 of `aube-des-dunes`. It is now `null,19,null,24,23,null,19,null`: a rest on the downbeat, then G4 C5 B4 G4.
2. **Violin range.** In the spec, answer bars 6–7 and melody bar 4 dropped to D3–F3 (50–53), below the violin's G3 floor. The spec also said the range was 50–69, but its C-bar A5 offset actually gives 72. Bars 4 and 6–7 were rewritten, and the lead now spans **A3–C5 (57–72)**. Answer bar 6 over Dm is D4 F4 E4 D4 B3. Bar 7 over E is B3 E4 G#4 A4 G#4, an appoggiatura that resolves to the opening A4 when the loop restarts.
3. Melody bar 2 (F chord) now lifts to F4 and E4 (the major 7th) instead of repeating bar 1's shape.
The rest is kept from the spec: chords, 128 BPM, the strings lead and flute counter, bass `[0,0,0,7,0,7,12,7]` and descending harp offbeats `[4,3,2,3]`.

## Task report
Task: add the `arches-de-lune` theme, check the pause risk with a strings lead, check the intensity layers in A minor, and add the Sfx key.
Changes:
- `Music.js`:
  - Added `THEMES['arches-de-lune']`:
    - chords Am F C G / Am F Dm E;
    - melody `24,_,19,16,_,12,14,_ | 16,_,19,24,_,23,19,_ | _,19,_,24,23,_,19,_ | 19,_,16,14,16,_,19,_`;
    - answer `12,16,19,_,24,19,_,17 | 24,_,21,19,_,16,19,_ | 24,_,27,_,26,24,_,21 | 19,_,24,_,28,29,28,_`.
  - **Pause fix:** a held voice now needs `voice.at < now` (it was `<=`). A voice starting exactly at `now` was both captured as a held sustain and kept in `pending`, so its downbeat played twice on resume. It was latent for the pads, and a strings lead would hit it on many more steps. **The strings lead is kept:** a violin note that has already started continues on resume at its elapsed offset with a 25 ms fade-in, like the pads. There is no re-attack or double note, and no stuck voice.
  - **Sting octave lift:** new exports `inSampleRange(timbre, note)` and `stingLift(timbre, chord)`. The comboBank figure (chord tones 1–4 at +12) moves up an octave only when part of it would fall outside the counter's samples and all of it fits one octave up. With the flute counter, this happens on F, Dm and E in arches, and on Em in aube. Pitch classes are unchanged, and trumpet counters never move.
- `Sfx.js`: `BIOME_ROOTS['arches-de-lune'] = 60` (C, the relative major). Every tonal cue uses major intervals: the ladder `0,2,4,7,9…`, and 16 in landClean, comboBank and act. A (57) would sound C# and F# against the score's C and F. C major pentatonic has the same notes as A minor pentatonic, so every cue stays in A minor. No other Sfx change.
- Intensity layers need no code change. The arpeggio, descant and fill use chord tones and follow the key; a test checks them against the score over 70 steps.
Files modified: Client `wwwroot/js/journey/Music.js`, `wwwroot/js/journey/Sfx.js` (the `BIOME_ROOTS` entry and its comment), `tests/journey-music.test.mjs`, `tests/journey-sfx.test.mjs`; `.opencode/notes/agents/music.md`, `.opencode/notes/agents/audio.md`.
Dependencies:
- **GameDirector:** in `Journey.razor.js`, bump `Music.js?v=5` to `?v=6` (line 10) and `Sfx.js?v=1` to `?v=2` (line 7). These are the only importers. Music only plays the theme when `setBiome('arches-de-lune')` / `createMusic(..., 'arches-de-lune')` receives that id, and Sfx needs `sfx.setBiome('arches-de-lune')`. Both ids must match the level id. An unknown id makes Music fall back to aube and makes Sfx keep the previous key.
- **WorldGeneration:** the level id must be exactly `arches-de-lune`.
Tests performed:
- `node --check` on Music.js and Sfx.js.
- `npm run test:journey`: **83/83 pass, about 395 ms.** No failures from other agents at the time of the run.
- New and updated music tests:
  - 4 themes, pairwise distinct melodies, answers and chords; unique lead/counter pairs and tempi.
  - arches: slowest tempo; no bar shared with another theme; the key is exactly A harmonic minor; G# only over E; no major third over Am or Dm; lead 57–72; at least 12 rests.
  - Every voice is within 10 semitones of a recorded sample: lead, pads, cello, harp (with the airborne +12), arpeggio, descant, fills, speed counter, accent, flourish, and the sting with its lift.
  - `stingLift` for all themes.
  - Pause while the violin A4 is sounding: 5 continuations (3 pads, cello, lead), same pitch, a fade-in instead of an attack, shorter than the original; later lead notes on the grid exactly once; everything ends and disconnects after stop.
  - Pause exactly on an attack: the step is replayed once and not also held.
  - Loop over 70 steps at level 2 (melody → answer → melody): lead, arpeggio, descant and fill match `scoreAt`; the G# sounds; 16 stings are in key with the lift on the right bars; mute schedules and holds nothing; the violin returns on unmute; stop leaves nothing sounding.
- Sfx test: every theme has a root equal to the tonic, or the relative major for a minor theme. The fundamentals of every tonal cue and all 8 ladder steps are inside that theme's chord-tone key. This covers the four biomes.
- Mutations, each caught by at least one test: `<=` pause boundary; no lift; strings not held; the spec's aube-copied bar; the spec's low bars 6–7; Sfx root 57 (10 C#/F# cue pitches); missing Sfx entry.
- Benchmark (mock context, synth fallback, 60 s at speed 7):
  - arches: 100 nodes/s at L0, 138 at L2 (31/43 sources/s);
  - aube: 110/154; falaises: 121/155; jardins: 117/151;
  - `update()` costs 1.5–2.7 µs per frame.
  - arches is the lightest theme because of its rests and slower tempo.
Potential regressions:
- The sting lift also moves aube's Em-bar flourish up an octave (from 59–71 to 71–83 on flute, same notes).
- The pause boundary change applies to all themes: a pad starting exactly at pause time is now replayed from `pending` instead of held. This is equivalent audibly and removes a double note.
- Pre-existing, not changed: `jardins-du-ciel`'s flute lead goes down to 54–61 and harp to 83, so those notes use the synth fallback. aube and falaises have a few chromatic passing notes (68, 64, 70), and a falaises Cm pad is at 48 on strings.
- The violin lead shares its register with the string pads. It is about 4× louder and panned +0.2, but this needs a listening check.
- Sample credit is unchanged (`wwwroot/audio/journey/ATTRIBUTION.md`, tonejs-instruments, CC BY 3.0). All theme data is original.
Remaining work:
- GameDirector: import version bumps and biome wiring.
- Browser listening in arches: balance of lead and pads, the G#→A loop point, flute stings, and a level-2 combo.
- Optional AudioAgent follow-up: a minor-mode Sfx ladder with root 57.
- Optional follow-up: move jardins' low flute notes into the sampled range.

---

# H2-010 — Seamless in-run biome transitions (`transitionTo`)

## Game Design References
These come from general knowledge and were not re-verified by listening. No audio, stems or code were borrowed.
- **Journey (Austin Wintory):** between areas the score thins down to a sustained bed, then the next area's material enters over it. Principle: a key change is less noticeable when only the pads are playing, and the new material should enter on a phrase boundary.
- **Hades (Darren Korb):** a stem change is always tempo- and bar-locked. Principle: switch on a bar downbeat of the running grid, never mid-bar.
- **Alto's Odyssey:** the tempo and density shift gradually from zone to zone. Principle: glide the tempo (144 → 128 over two bars) instead of stepping it.
- Living-world design § 1.3 and risk table: "2-bar thin-out to pad and harp, switch on a downbeat, tempo glide; nothing is cut."

## Application to our game
Problem: `setBiome` silences every voice and restarts bar 1 (F6), which would be a hard cut for a future in-run biome change.
Implemented: `transitionTo(id, { bars, onSwitch })`. It reuses the existing scheduler, envelopes and per-note volume crossfade from GAME-024. There are no new nodes, no bus automation and no `silenceVoices()` call. `setBiome` stays the immediate path for the menu.

## Task report
Task: H2-010. Add a seamless, bar-locked theme transition that works mid-run, plus a no-op-safe weather mood hook.

### API (`Music.js`, instance returned by `createMusic`)

**`transitionTo(id, { bars = 2, onSwitch = null } = {})`**
- Returns `true` when the transition is scheduled.
- If the score is not running, it calls `setBiome(id)` immediately, calls `onSwitch(id, now)` once and returns `false`.
- It only records the request, so it is cheap and idempotent every frame (about 10 ns per call with the same id). `bars` is rounded and clamped to 1–8. Unknown ids fall back to aube, like `setBiome`.
- **Thin phase:**
  - It starts on the next scheduled step.
  - The switch is on the `bars`-th bar line: `lead = bars·8 − beat` steps. If that is fewer than 4 steps, one bar is added, so there is always at least half a bar of thinning.
  - The lead, speed counter, timpani, shaker and intensity layers (arpeggio and shaker, descant, fills) scale linearly by `1 − thin`. Thin reaches 1 on the step before the switch.
  - The pads, cello, bass, harp offbeats and brush continue at full level.
  - The phrase-end horn flourish is left out whenever the score is not settled.
- **Switch:**
  - On that downbeat only, the theme, key and phrase change (the new theme starts at bar 1, on its tonic pad).
  - The old theme's step there is never scheduled, so there is no double downbeat.
  - `onSwitch(id, audioTime)` fires when the downbeat is scheduled, about 0.17 s ahead. A pause can roll it back and fire it again, so the callback must be idempotent (for example `Sfx.setBiome`).
- **Bloom:**
  - Over `bars·8` steps, thin goes 1 → 0.
  - The base tempo glides linearly from the old tempo to the new one; the speed bonus still applies.
  - After that the transition is cleared.
- **Rapid requests:**
  - A new destination before the switch keeps the planned downbeat. The skipped theme never sounds.
  - Asking for the running theme before the switch cancels it: no switch, no phrase restart, and it blooms back from the current thinness.
  - A request during a bloom starts a new thin from the current thinness and the glided tempo, with no jump.
- **Intensity** requests, level, mix, dwell and grace carry on unchanged, because the global step keeps counting and a phrase `origin` is used instead of resetting `step`. Layers follow the new chords.
- **Pause/resume:** theme, id, origin and transition are snapshotted with every pending step and rolled back with the other state, so a queued switch is replayed exactly once. Held pad and cello sustains work as before.
- **Mute:** the transition keeps advancing but nothing is scheduled or held, as before.
- **`stop()`** cuts as before and commits the destination, so the next `start()` plays it from bar 1.
- **`setBiome()`** is still an immediate cut and cancels any transition.

**Other additions**
- `getTransition()` returns `null` or `{ to, phase: 'thin' | 'bloom', thin, tempo, stepsToSwitch }`. This is the scheduler's view, about 0.17 s ahead of what is heard.
- `getBiome()` returns the theme currently being scheduled.
- `setMood({ brightness, density })` / `getMood()` is a reserved weather hook. Values are clamped to 0–1 and stored; nothing audible uses them yet (tested). Default is 0.5 / 0.5.
- New export: `TRANSITION_BARS = 2`.
- `sting()` and `accent()` now use the theme and phrase position of the step they land on, so they stay in key across a switch.

### Files modified
Client `wwwroot/js/journey/Music.js`, `tests/journey-music.test.mjs`, and `.opencode/notes/agents/music.md`.

### Dependencies
- **GameDirector:** in `wwwroot/js/journey/runtime/Audio.js` line 4, bump `'../Music.js?v=6'` to `'../Music.js?v=7'`. That is the only importer. No existing caller changes behaviour: `setAudioBiome`, which is called on level load, still uses `setBiome`.
- **For future in-run biome changes** (living-world § 1.3):
  - Call `state.scoreMusic?.transitionTo(nextId, { bars: 2, onSwitch: id => state.sfx?.setBiome(id) })` once the rider enters B−48. Calling it every frame is also fine.
  - Don't call `setAudioBiome` mid-run.
  - The biome-card timing can read `getTransition()?.stepsToSwitch`.
- **AudioAgent:** no bus, master or settings change. Music still feeds the supplied `music` bus. Thinning is per note, and no ducking or bus automation is added. A future `setWeather` or `setMood` mapping (for example a sandstorm music low-pass or a lead −6 dB) is still to be agreed: either inside Music or on the AudioAgent-owned bus.
- **WorldGeneration:** biome ids must match the `THEMES` keys.

### Tests performed
**Runs**
- `node --check wwwroot/js/journey/Music.js`.
- `npm run test:journey`: **108/108 pass**, about 9.3 s in total because of the other suites. The music file alone is 27 tests in about 0.2 s. All 20 existing music tests are unchanged and pass.
- In one intermediate run, two journey-core tests failed while another agent was editing concurrently; they passed on the re-run and aren't touched by this change.

**New tests** (existing fake-AudioContext rig, synth fallback)
1. **Timing, glide and bloom:**
   - A request in bar 1 switches exactly at step 24 (a bar line). Phases go null → thin → bloom → null.
   - `onSwitch` fires once, at the downbeat time.
   - Every downbeat has exactly 3 pads and 1 cello. The old theme's bars run up to the switch, then the new tonic plays on the glided grid.
   - Bar lengths change monotonically from 144 to 128 BPM with real intermediate values.
   - The lead fades by the exact linear formula, is absent on the switch downbeat, has the new phrase's notes from bar 1, and blooms by `t/16`.
   - Level 1 is kept: the arpeggio thins, then returns at full level in the new key.
   - No envelope is ever cancelled (nothing is cut).
   - After stop, everything ends and disconnects.
2. **No spike, no gap:** at level 2, the summed peak level during the transition is at most the steady maximum of either theme. It stays ≥ 0.04 every 20 ms (the pads are continuous) and is thinner before the switch.
3. **Pause mid-thin, then pause on the queued switch:**
   - The switch rolls back (`getBiome` returns aube).
   - The heard score is identical to an unpaused reference (note, level and pan, in order), with no double downbeat.
   - `onSwitch` is announced again at the rescheduled time.
   - A repeated request while paused changes nothing.
   - Everything ends and disconnects.
4. **Mute during the transition:**
   - Nothing is scheduled while muted, and a pause/resume while muted holds nothing.
   - The switch still happens on time.
   - After unmute, the score is identical to the unmuted reference at its current bloom level.
5. **Rapid requests:**
   - Retargeting falaises → jardins hits the planned downbeat, and falaises never sounds.
   - Cancelling back to aube: the tempo and bar progression are untouched, and the lead goes down, then monotonically up to full.
   - Chaining from mid-bloom with `bars: 1`: thinness doesn't jump, tempo is within 1.5 BPM, and the step spacing never changes by more than 1.2 %.
   - 400 alternating requests per frame for 10 s: one pad chord per downbeat, fewer than 60 concurrent sources, and everything ends and disconnects.
   - 300 identical requests per frame schedule exactly the same score as a single one.
6. **Stop and menu:**
   - Stop mid-thin: everything stops, ends and disconnects. The destination is kept, and the next `start()` begins it at bar 1 at its own tempo. Stop during a bloom behaves the same way.
   - Not running: the transition is immediate, `onSwitch` fires once, and it returns false.
   - An unknown id falls back. `setBiome` mid-run is still an immediate cut and cancels the transition.
   - `setMood` clamps, and the scheduled score is identical to a run without it.
7. **Late one-bar request and flourish:** a one-bar request made 1 step before a bar line moves the switch one bar later. Thinning across phrase bar 8 drops the horn flourish.

**Mutation checks** (each caught by at least one test):
- no theme rollback on pause;
- switch off the bar line;
- lead not thinned;
- cut at the switch;
- no tempo glide;
- stop drops the destination;
- no cancel branch;
- retarget restarts the thinning;
- a chain thins from 0;
- no minimum thin;
- no origin reset;
- flourish during a transition.

Not independently testable: rolling back the `transition` object itself. The slowest pulse is ≥ 0.18 s (166 BPM maximum) against a 0.17 s look-ahead, so at most one step is pending and replay rebuilds the same state. It is kept as defensive code, like the GAME-024 level rollback.

### Benchmark
Mock context, synth fallback (the browser worst case), speed 7, aube, 60 s, a new transition every 5 s through all four themes:

| | Nodes/s | Sources/s |
| --- | --- | --- |
| L0 steady | 110 | 33 |
| L0 with transitions | 104 | 32 |
| L2 steady | 154 | 47 |
| L2 with transitions | 138 | 43 |

Thinned notes are skipped, so transitions never add nodes.
- `update()` costs about 2–4 µs per 60 Hz frame. That is JIT-noisy and in line with the earlier 1.5–2.7 µs.
- `transitionTo` costs about 10 ns per call with the same id and about 19 ns when alternating ids (which allocates a small request object).
- Per step there is one extra small object and a few flops. There is no per-frame allocation when the id is stable.

### Potential regressions
- The pending-step snapshot grows by 6 fields.
- `accent()`, `sting()` and layers now index by `step − origin`. This is identical outside transitions, because `origin` is 0.
- The flourish now also needs `keep = 1`, which only differs during transitions.
- A mid-run `setBiome` is unchanged (it still cuts).
- The thin/bloom balance still needs a listening check in the browser. In particular:
  - the old pads' release overlapping the new tonic, e.g. aube's A major pad (C#) ringing into Am on aube → arches;
  - the glide feel for jardins → arches (136 → 128) and aube → arches;
  - the brush-only bars at high speed.
- Sample credit is unchanged (`wwwroot/audio/journey/ATTRIBUTION.md`, tonejs-instruments, Nicholaus P. Brosowsky, CC BY 3.0). No new samples; all material is original.

### Remaining work
- GameDirector: the `?v=7` bump, and the in-run wiring when course transitions land (R2).
- Listening QA of all 12 theme pairs.
- `setWeather` / `setMood` mapping with AudioAgent (R3).
- `ambientChord()` for the arch choir (R3).
- Optional: let the new lead re-enter on the answer phrase, as the living-world spec suggests for bars 4–5. Currently it restarts on the melody.

# R2b — Voyage: sequence-following score, finale theme `aube-retrouvee`, arrival coda

## Task report

### What changed
- **`runtime/Audio.js` `updateMusic`**: when `state.sequence` is set, it reads `sequence.levelAt(state.x)?.id` each frame. On a change it calls `scoreMusic.transitionTo(id, { bars: 2, onSwitch: id => state.sfx?.setBiome(id) })`, as the contract asks. The last followed id and the options object are stored in a `WeakMap` keyed by the sequence (and checked against the score instance), so a steady frame allocates nothing and a new Voyage acts on its first frame. When `state.sequence` is null (Libre/Zen), the code path is the same as before.
- **New `musicResolve(state)` export** (respects the sound toggle and music volume) → **`score.resolve()`** (Music.js): a gentle ending cue.
  - On the next free eighth, it plays the tonic of the theme heard there: held string pads, the cello root, a low bass, a rising harp through the chord, and the lead on the upper tonic, over about 3 s.
  - After that the scheduler stops, so the phrase simply ends there.
  - A `stop()` that follows lets the coda and the room tail ring out. `start()`, `setBiome()`, mute and `dispose()` still cut it.
  - It works once per run. It returns false when the score is not running, paused, muted or already resolved.
  - Without a `resolve()` call, `stop()` behaves exactly as before.
- **`THEMES['aube-retrouvee']`**: an original G-major finale for flute and harp at 132 BPM, slower than the dunes (144) and still above arches (128).
  - Progression: G–Bm–C–G / Em–C–D–G. The dunes' D-major tonic chord comes back as the dominant, so the loop closes on a V–I, where the dunes end on a half cadence.
  - The flute opens on the dunes' rising fifth–root–third, spans D4–G5, and rests on G through the F# leading tone.
  - The theme has more rests than the dunes, and all its material is original.
  - All voices, stings and layers stay within the recorded sample ranges (combo-sting lift = 0).
- **`Sfx.js`**: `BIOME_ROOTS['aube-retrouvee'] = 55` (G3, which is the first chord root + 12, following the existing rule).

### Files modified
`runtime/Audio.js`, `Music.js`, `Sfx.js`, `tests/journey-music.test.mjs`, `tests/journey-sfx.test.mjs`, and this report. `tools/journey-versions.mjs` also rewrote the `?v=` hashes of importers.

### Tests
There are 3 new focused music tests:
- the finale's key, ranges, originality and relation to the dunes;
- `updateMusic` acting only on a change, including the new-sequence case and Libre as a no-op;
- the `resolve` coda: on the grid, tonic only, nothing scheduled afterwards, rings through `stop` and then everything is disconnected, cut by `start`, guarded when muted, paused or repeated.

Two existing checks were extended: the theme count (4 → 5) and the Sfx root clamp.

Results: `npm run test:journey` passes 215/215, and `journey-versions --check` is up to date. As instructed, no browser checks or benchmarks were run. The per-frame cost is one `levelAt` call plus one `WeakMap` lookup.

### Needs from others
- **GameDirector**: on a Voyage arrival, call `musicResolve(state)` just before `scoreMusic.stop()` / the end with `'arrival'`. Also call `setAudioBiome(state, firstLevelId)` before `start()` in `startVoyage`; otherwise the first frame makes a 2-bar transition instead of starting in that key.

### Remaining work
- Listening QA of the arches → finale transition (Am → G, 128 → 132 BPM) and of the coda's balance.

# R3 — setMood shapes the score (weather)
See `.opencode/notes/agents/audio.md` § R3: `moodShape` (neutral 0.5/0.5 is unchanged; dark → lazy low-pass + lead −6 dB at .12; sparse → softer counter/shaker/fills + wetter room; full → calm-intensity harp arpeggio). Driven by `runtime/Audio.js` from `state.weather`. Tests in `journey-music.test.mjs`.

# journey-next soundtrack to shippable (2026-10-02)
Scores: 7 original Web-Audio-only compositions in MusicScores.js — jardins/marees/orage 32 bars·5 sections (96/112/12-8/128 BPM), galerie 16·4, 3 cadences 16·4 with 1-bar count-in matching Score.js LEAD_IN=4. 4 intensity layers, sections, deterministic hash humanisation, validateMusicScore() clean.
Instruments: pure-DSP kit (Karplus-Strong pluck, modal marimba/kalimba/bell, pad, bass, breath flute, 7 synth drums, generated stereo IR + dotted-8th delay, compressor + independent buses); filtered-noise beds (wind/water/night/hall); in-key SFX + pickup ladder; caps 56 voices/10 FX, safe disposal.
Fixes: exported hash() (MusicPreview import was broken), removed redundant bed onended, dropped unused midiHz import. Game.js/WorldView/Simulation untouched; public API unchanged.
Tests: rewrote journey-next-audio mock (+createConvolver/createDelay/createStereoPanner/createPeriodicWave/real buffers); 15 tests incl. scheduling determinism, layers, cap, disposal, near-key FX, intensity/mood/stingers. `npm run lint` clean; `test:journey-next` 80/80; `test:journey` 437/437; `dotnet build -c Release` ok; journey-versions ok.
Loudness (static DSP only — no browser session per testing budget): worst one-shot peak −0.9 dBFS pre-mix (kick/tom), in-mix lower via strip/velocity scaling + limiter (−10 dB, ratio 12). Per-track full-mix peak/RMS NOT measured — needs OfflineAudioContext render (port 5335, session music2).
Lead: no integration needed; optional calls: music.setIntensity(0..1) with flow, music.stinger(checkpoint|memory|boss-start|boss-defeated|finish|respawn) on events, music.setMood('gallery') in hub.
Weaknesses: no listening QA or in-browser calibration; pause suspend deferred 90 ms; SFX scoop means near-key (±1 semitone) not exact in tests.
