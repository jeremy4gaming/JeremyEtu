# ProgressionAgent

## Horizons 3.0 — wave V4 « Flow »: records, medals, run challenges, ghost (2026-09-26)

### Task
vision.md « Horizons 3.0 » chantier 6 (« Records & défis »). Problem: score never persisted, no records, the three in-run mastery goals were identical every run. Goals: persistent records (versioned save), Libre medals, run challenges drawn per run, skill XP (never raw score), star rewards past level 20, the V3 back flip mapped (`reverse` on), ~10 missions / ~8 achievements on the V3 verbs, a ghost of the best run on its seed, a results screen that makes « encore une » one key.

### Audit (before adding anything)
- **Per-run score** (V3): tricks (escalating flips, Flow ×2 in Libre), relics, style links, +300 per 500 m milestone, combo banks up to ×5. It is highly skewed (expert bot 16 k–927 k) and partly passive (milestones), so XP still never comes from it directly.
- **Milestone bonus** +300 / 500 m: AFK-farmable; distance XP stays capped at 80 per run.
- **Coins**: a count only (no shop, no currency — unchanged).
- **Local per-level distance best** `journey-best-<id>`: still written by `Hud.saveBest`, merged by max on load and mirrored on write; since V4 it also feeds `records[id].distance`.
- **Mastery**: 3 fixed flags (clean flip, skyway flip, 2 high shards), always the same — the replay problem. V4 keeps the channel (bits, `mastery:complete`, M08, A10, HUD dots) and changes what is behind it in Libre.

### Benchmark (real `step()`, tests/journey-bots.mjs, 5 levels × seeds 11/2026/7, ≤ 15 min; scratch scripts in the temp dir)
Score per bot policy:

| bot | min | median | max | Libre medals reached (15 runs) |
| --- | --- | --- | --- | --- |
| passive | 600 | 600 | 900 | none |
| hold only | 900 | 900 | 1 860 | bronze 6 (with challenge bonuses) |
| crest rhythm | 4 320 | 9 140 | 23 316 | silver 11 |
| crest + single flips | 19 350 | 179 680 | 597 640 | gold 10, horizon 2 |
| expert (multi-flips front/back) | 16 170 | 341 105 | 927 305 | gold 11, horizon 8 |

Challenge completion (all 51 evaluated on every run, counts over 15): e.g. « Survis 3 min » hold 7 / crest 14; « Survis 5 min » crest 7 / singles 14; « Franchis 3 ravins » crest 14; « Atteins 45 m/s » crest 3 / singles 15; « Enchaîne ×4 » crest 4 / singles 15; « Un passage AU RAS ! » crest 6 / expert 14; « 3 AU RAS ! » expert 7; « Score 20 000 » crest 1 / singles 15; « Salto arrière saisi » 0 for the bots (they never grab before a back flip) but reachable: a scripted real-step air (grab while rising, back flip after the apex, 1.75 s of air) completes it (test). Tuned from this: perfect launches 15→20 / 40→60, clean distance 4 000→6 000, « au ras » ×4→×3.
Costs (Node, M-series): `drawChallenges` 7.4 µs, begin + event + finishRun 15.7 µs, `challengeEvent + challengeTick` per step < 2 µs (in-suite bound), `encodeGhost` of 9 000 samples 0.76 ms (60 110 chars), `decodeGhost` 0.32 ms. Nothing allocates per step.

### Design
**Save v2** (`meta/Save.js`, `SAVE_VERSION` 2, `MIGRATIONS[1]`):
```
records: { [levelId]: { score, distance, seconds, combo (×), comboPoints, trick: {name, points, turns} | null,
                        medal 0..4, seed (record-run seed), ghost (trace stored), ghostDistance, runs, at } }
lifetime: { tricks, backFlips, maxTurns, flows, flowSeconds, closeCalls, chasms, hazards, perfects, stormRuns, stormCatches,
            stormSeconds, longestStorm, challenges, challengeSets, libreRuns, bestScore }
```
v1 → v2 seeds `records` from `libre.best` / `libre.bestCombo` (kept: legacy mirror, biome unlocks) and zero lifetime. Legacy `journey-best-<id>` keys are merged into `records.distance` on every load. A v1 client opens a v2 save read-only (existing downgrade rule). Records are Libre only; Voyage keeps its chapter best times; Zen stays inert.

**Medals** (Libre, per level, on the run score; `Catalog.MEDALS`): Bronze 1 200 (≈ hold-only bot surviving ~2 km), Argent 8 000 (crest rhythm), Or 50 000 (crest + tricks), Horizon 300 000 (expert). XP the first time each tier is reached on a level: 30 / 50 / 80 / 120. Cosmetics: T7 « Or du couchant » (gold on 1 level), B8 « Argent des crêtes » (silver on 3), S13 « Quatre vents » (gold on 4), O8 « Tempêtière » (Horizon on 1); A28 « Tempête apprivoisée ».

**Run challenges** (`meta/Challenges.js`, pure): 51 challenges, 15 types in 4 families (air: flip, back, tricks, grab, grind · flow: flow, speed, perfect, combo · hazard: chasm, close, hazard · endurance: survive, clean, score), tiers 1–4. Draw: seeded by the run seed; the player level gives the top tier (`tierForLevel`: 1 / 3 / 7 / 12); slot 0 is always top tier; slots 1–2 weighted (one tier under 3, top 2, two under 2, else 1; level difficulty ≥ 3 → top +1, difficulty 1 → tier 1 +1); 3 distinct types, ≤ 2 per family; feature-gated (`requires`). Evaluation: event goals (`on` type or list, `where`, `count` / `sum`, `sequence`) fed from Simulation's own `emit`, tick goals (`time`, `speed`, `clean` since the last wipeout, `score`, `perfects`) once per step. In-run bonus 400 / 1 000 / 3 000 / 8 000 by tier (not scaled by Flow), all three: +50 % of the sum. XP 15 / 25 / 35 / 50, all three +30. Voyage keeps the legacy mastery; Zen none.

**XP for skill**: challenges (above), medals (above), a beaten score record +20 once per run (not on the very first run of a level). Raw score, coins and milestones still give no XP.

**Stars past level 20** (1 per 1 000 XP): every 5 stars a cosmetic or a title, alternating — 5 S11 « Voie lactée », 10 « Astre errant », 15 B7 « Météore », 20 « Gardien des étoiles », 25 O7 « Manteau d'étoiles », 30 « Horizon sans fin », 35 T8 « Queue de comète », 40 « Porteur d'aube », 45 S12 « Nuit claire », 50 « Légende des sables » (`titleFor(level, stars)`, `starRewards()`).

**Back flip**: `reverse` flag ON; `trickKindOf` maps `trick {kind:'flip', direction:'back'}` to kind `reverse` for `stats.trickKinds` (A19 « Répertoire » now asks for it too) — missions counting flips/turns keep seeing kind `flip`.

**New missions** M31–M41: salto arrière (I), tenir 3 min face à la tempête (I, Libre), 2 Flows (II), 5 ravins (II), 10 défis de course (II, cumul), triple salto (III), double salto arrière (III), 2 « au ras » (III), 30 s en Flow (III), quadruple salto (IV), 10 min face à la tempête (IV, Libre). **New achievements** A21–A29: triple, quadruple, Contre-salto (back flip), Dans le flow, L'œil du cyclone (10 min, Libre), Au ras du monde (3), Sauteur de ravins (12), Tempête apprivoisée (Horizon medal), Coureur de défis (5 × all three). New goal features: `on` lists, `eval: 'time'`, `mode` (mission/achievement only progresses in that mode), meta kinds `medal` / `lifetime`, cosmetic sources `medal` / `stars`. M08 / A10 texts now say « défis de course » (same ids, same bits). All 11 new missions are completed by the expert bot on 3 seeded runs (test); the former missions are unchanged and their R4 attainability tests still pass.

**Ghost** (`meta/GhostTrace.js` codec + `runtime/Ghost.js` view): the recorder samples the rendered rider (x, y, board angle) every 0.1 s of run time into typed arrays; `encodeGhost`: 5 bytes/sample (dx uint16 1/100 u, y int16 1/100 u, angle uint8 1/256 turn), base64 in a JSON header `{v, seed, levelId, score, distance, seconds, dt, n, x0, d}`; ≤ 60 KB (`GHOST_MAX_BYTES`); past 9 168 samples the recorder halves its rate (any length fits; 15 min at 10 Hz fits). Stored under `horizons-ghost-<levelId>` (one per level, the best-score run) by `MetaBridge.endRun` when the run beats the score record; `records[id].ghost` then set. `ghostPlan(levelId, seed)` at `start()`: on the record seed → the ghost (translucent rider clone, own transparent materials, z behind the rider) + a gold flag at that run's distance; any other seed → a pale flag at the best distance; a notice when the flag is passed.

**Results UX** (`Pages/Journey/Journey.razor`, Libre): score + medal badge (word + star icon) + « Nouveau record ! +Δ » (or « Premier record ») + next medal and remaining points; distance / time / combo / best trick with « · record +Δ » when beaten; the run's three challenges (done + XP, or progress); end reason (« La tempête t'a rattrapée. »); XP rows gain « Médailles » and « Record battu ». Actions: **Encore une** (primary, new seed), **Rejouer cette graine** (« · avec ton fantôme » on the record seed), Menu, Changer de mode. Keys on the results region: Space / Enter = Encore une, R = rejouer la graine, Échap = menu — armed only by a fresh, non-repeated keydown ≥ 600 ms after the screen appears (the storm catch often lands mid-hold), and only when the region itself has focus (buttons keep their native keys). Modes: per-level record (pts · m · time) + medal on the level cards, « Défier mon record · N pts · fantôme » (record seed), the medal scale. Title: the selected level's record line in Libre. Collection: a third tab « Records » (records per level, lifetime stats, star rewards). Missions: the old fixed list replaced by a sentence on the drawn challenges.

### HUD contract for UiAgent (already consumed by `Hud.js` / `HudModel.challengeRows`)
- `state.challenges`: Libre only, else `null` — `[{ id, label, type, tier, progress (integer), target, done, bonus, unit ('' | 's' | 'm/s' | 'm' | 'pts') }] × 3`, one array per run (items mutated in place).
- `state.challengeText`: « Défis 1/3 · <next label> · <progress>/<target> » (or « · tous réussis »), rebuilt only when a progress integer changes. `masteryText` compatibility: `state.mastery` bit (1 << slot) = slot done.
- Notice: « DÉFI RÉUSSI · <LABEL> · +N » (« · TOUS LES DÉFIS » on the third), priority 2 deferred, announced after the step's landing result.

### Changes
- `meta/Catalog.js`: `reverse` on; MEDALS, `medalForScore`, `RECORD_XP`, `CHALLENGE_XP`, `CHALLENGE_SET_XP`; M31–M41, A21–A29, 9 cosmetics (medal / stars sources), `STAR_TITLES`, `titleFor`, `starRewards`; M08 / A10 / A19 texts.
- `meta/Challenges.js` (new, pure), `meta/GhostTrace.js` (new, pure).
- `meta/Save.js`: v2, migration, `emptyRecord` / `sanitizeRecord` / `emptyLifetime`, records merged with legacy bests.
- `meta/Progression.js`: `trickKindOf`, `on` lists, `time`, `mode`, lifetime counters, `commitRecords` (records, medal, XP), challenge XP (legacy fallback), `markGhost`, `levelRecord`, `nextMedal`, `medalCount`; report fields `records, medal, challenges, seed, recordRun, anyRecord, ghost`, xp buckets `medals, records`; snapshot `biomes[].record`, `medals`, `lifetime`, `starRewards`, star titles.
- `meta/Events.js`: `optional` fields on trick / wipeout / obstacle:clear / mastery:complete (documentation + goal checks; `validateEvent` unchanged).
- `runtime/MetaBridge.js`: `LIVE_FEATURES.reverse`, summary (seed, best trick, perfects, challenges), ghost storage on a new score record, `ghostPlan`, `record`.
- `runtime/MetaView.js`: hints for `stars` / `medal` sources, `recordsView` (collection `records`).
- `runtime/Simulation.js` (« Flow V4 » blocks): `resetChallenges` (draw from `state.runSeed`, player level, level difficulty), challenge evaluation inside `emit`, `tickChallenges` before `flushMastery`, `completeMastery` off in Libre, `mastery:complete.challengeId`.
- `runtime/Ghost.js` (new), `runtime/Network.js` (one hook line: `state.ghostUpdate?.(state, delta)` in `updateRemotes`).
- `Pages/Journey/Journey.razor.js`: `start(name, seed?)` (seed chosen before `resetPlayer`), `setupGhost` after `startRun`, `disposeGhost` on scene change / dispose, `state.ghostUpdate`, export `getRecord(levelId)`.
- `Pages/Journey/Journey.razor`: results, modes, title, missions, collection sections and DTOs as above; `Journey.css?v=31`.
- `wwwroot/Css/Journey.css`: appended block `/* V4 progression */`.
- `package.json`: `tests/journey-progression.test.mjs` added to `test:journey`.

### Files modified
Client-relative: `wwwroot/js/journey/meta/{Catalog,Save,Progression,Events}.js`, new `meta/{Challenges,GhostTrace}.js`, `runtime/{MetaBridge,MetaView,Simulation,Network}.js`, new `runtime/Ghost.js`, `Pages/Journey/Journey.razor(.js)`, `wwwroot/Css/Journey.css` (end block), `package.json`, tests `journey-meta.test.mjs` (counts, flag, contract / triple checks updated), `journey-flow.test.mjs` (one assertion: the Libre mastery bit now belongs to the challenges), new `journey-progression.test.mjs` (21 tests); `?v=` hashes by `tools/journey-versions.mjs`.

### Dependencies
- **UiAgent**: HUD contract above (already wired through `HudModel.challengeRows`); CSS block appended after theirs and the stylesheet version bumped to `?v=31`.
- **GameplayAgent**: relies on `trick.direction`, `gap:clear.close`, `obstacle:clear.close`, `flow:start` / `flow:end.seconds`, `runStats.perfects / bestTrick`, `state.runSeed` set before `resetPlayer`. The flow test's legacy-mastery assertion was replaced (Libre bits are the challenges).
- **PerformanceAgent / GameDirector**: the ghost rider (≈ rider draw calls, transparent) and the flag (2 meshes, 1 basic material) are not in the pipeline warm-up: a first-appearance compile may hitch at the start of a record-seed run. `Render.js` untouched (the frame hook goes through `Network.updateRemotes`).
- **CameraAgent / VfxAgent**: the ghost sits at z 0.82, the flag at z 0.35.

### Tests performed
- `node tools/journey-versions.mjs`, then `npm run test:journey`: **400/400** (with the other agents' parallel work; 21 new in `journey-progression`), ≈ 6.8 s.
- `dotnet build MudBlazorWebAppJeremyEtu.sln -c Release` (and `--no-incremental`): **0 warnings, 0 errors**; the new French strings are in the Client dll.
- ESLint `recommended` (temporary config) on the new / changed meta, runtime and test files: 0 problems.
- Covered: v1 → v2 migration, legacy merge, v3 read-only, sanitize clamps; records first / beaten / worse, deltas, record XP once; medal tiers, XP once per tier and level, cosmetics, A28; Voyage / Zen without records; snapshot / lifetime; back-flip mapping (A19, A23, M31, flag off); star rewards; challenge draw determinism, variety (400 seeds × 5 levels: distinct types, ≤ 2 per family, top tier in slot 0, ≥ 150 distinct sets), gating, evaluator (count, lists, sum, sequence, ticks, wipeout reset, set bonus, text); challenge XP + legacy fallback; ghost round trip, interpolation, garbage, 40-min cap, storage; bridge ghost lifecycle and plan; real-step challenge completion with STEP_ORDER; « Salto arrière saisi » reachability; expert-bot attainability of M31–M41 and A21–A25 / A27.
- Short / long holds, release, air rotation, landing and replay paths: unchanged code paths, covered by the existing suites (all green). No browser session (per brief).

### Potential regressions
- Libre no longer awards the three fixed mastery goals (250 / 400 / 450) nor their notices; challenge bonuses replace them. Hud's route hint « 2 éclats hauts = défi » is now misleading in Libre (UiAgent).
- Scores in Libre gain challenge bonuses (≤ 1 800 at tier 1, ≤ ~36 000 at tier 4), so a first medal comes slightly earlier; the storm is unaffected.
- A v2 save is read-only for an older client (by design); a rollback loses nothing but cannot write.
- `reverse` on: A19 needs a back flip for new players (already unlocked ones keep it).
- Ghost / flag rendering unverified in a browser (transparent node materials, sorting against the storm wall, first-use compile).
- The results screen now keeps focus on the region in Libre / Zen (Space / Enter restart) instead of moving it to the primary button; Voyage unchanged.

### Remaining work
- Browser pass: results keys (held Space at the storm catch must not restart), ghost look and draw calls, flag placement on decks and chasms, Records tab on portrait.
- Ghost of Zen runs (seed replay works, no ghost), a ghost for the best *distance* run, a per-level challenge history (« déjà réussi »).
- Tune challenge weights and medal thresholds after real players; add the ghost and flag to the pipeline warm-up.

---

## R4 — mechanic-gated content on, attainability pass, copy polish (2026-09-25)

Task (contracts-r4): turn on the Catalog defaults for shipped mechanics; check that every mission and achievement can be reached with the events Simulation really emits; tune thresholds against the gameplay numbers; polish the French copy; keep saves compatible.

### Audit (re-checked, unchanged)
- Score is per run and never becomes XP.
- The milestone +300 can be farmed, so distance XP is still capped at 80 per run.
- Coins are a count only.
- The local `journey-best-<id>` is still mirrored and merged.

Nothing new was added on the reward side.

### Benchmark (small pure simulations on the real levels, acts 1–20/40, no runtime or browser)
- **Spin.** Rotation is 7.4 rad/s after 0.23 s in the air.
  - A clean double needs **1.86 s** of air; a triple needs **2.71 s**.
  - Maximum air time is 2.1–2.65 s depending on the biome, so **a triple is unreachable**. It is also impossible through a thermal (0/40 acts per biome).
  - A double is possible from about 22–38 % of charged deck launches, and deck-to-deck from 10–17 %, in every act.
  - A double with one turn kept through a folded wing is possible in 22–38 thermal acts per biome.
- **Rails.** Ground rails are 12–28 u and deck rails 16–24 u (ruins 20–36 u). A 40 m grind only fits the one 44 u ruins parapet, so it is unreachable in practice.
- **Glides** (tap jump into the column): median 5.6–6.3 s; 4–18 % last ≥ 8 s; maximum 10–11 s. The first thermal is at act 3.
- **Passive ground speed** peaks at 13–16 m/s, and `speed:peak` only reports 16, 20 and 24.

### Changes
Catalog (`meta/Catalog.js`):
- `DEFAULT_FEATURES` now has grind, grab, glide and voyage **on**; obstacles and reverse stay off. Only M18 and M26 remain gated.
- Header comment records the numbers above.

Thresholds and retired goals (ids and rewards kept, so no save migration is needed):

| Id | Before | After |
| --- | --- | --- |
| M06 | 20 m/s | **16 m/s** |
| M17 | 6 s | **10 s** in total (about two souffles) |
| A17 | 40 m | **20 m** |
| M29 | triple flip | « Poser un double tour en repliant l'aile en vol »: sequence `glide:end` → `trick` flip with turns ≥ 2 within 2 s; requires glide; reward S8 unchanged |
| A03 | triple flip | « Saisir, puis poser un double tour sur le même saut »: sequence flip with turns ≥ 2 → grab within 0.05 s (same landing); requires grab |

Copy polish:
- Routes are always « passage haut » and « passage bas »; « voie » is no longer used.
- Biome missions use the form « Biome : … ».
- No arrows in mission texts.
- Rails are called « pierres ».
- Wrong hints fixed:
  - M02: pressing prevents the ramp, so the hint now says to roll without pressing.
  - M05, M04 and M11 now describe how the combo links actually build.
  - M09 and M21 now point to the deck.
  - M17 explains that a new press is needed in the column.
  - M25 and M28 are reworded.
- Chapter `introduces` now echoes `Story.MEMORY_PLANS`:
  - ch1: + chant de pierre
  - ch2: souffles, plané
  - ch4: cadence, aqueduc
- The dead chapter `fallback` strings are removed.

Bridge (`runtime/MetaBridge.js`), `noticeFor`:
- Voyage and Zen show words only: « MISSION ACCOMPLIE », with no « +N XP » (ISS-030).
- Memory and chapter notices return `null`. Simulation and the HUD story layer already voice them; they were a duplicate that the HUD filtered anyway, and they used up a 4 s notice slot.
- The biome notice is now `UN HORIZON S'OUVRE · <NOM>`, so it no longer clashes with the act notice « NOUVEL HORIZON · … ».

### Files modified
- `wwwroot/js/journey/meta/Catalog.js`
- `wwwroot/js/journey/runtime/MetaBridge.js`
- `tests/journey-meta.test.mjs`: flag tests now use `ALL_OFF`, and a new describe block « R4 — attainability » adds 8 tests.
- `?v=` hashes, rewritten by the tool.

### Dependencies
- **GameplayAgent**: the goals rely on:
  - `glide:end` being emitted on a fold in the air (M29);
  - flip and then grab `trick` events sharing one step's `t` (A03);
  - `grind:end.length` being measured from the latch;
  - `speed:peak` tiers of 16, 20 and 24.

  If the spin rate, the 0.23 s spin delay, launch velocity or rail lengths change, the R4 tests will flag it (the spin constants are mirrored in the test).
- **UiAgent**: Hud `STORY_NOTICE` can stay as it is (the bridge no longer sends these notices). The chapter select shows the new `introduces`.

### Tests performed
- `node --test tests/journey-meta.test.mjs`: 71/71 (with the imports and cosmetics suites, 78/78).
- `node tools/journey-versions.mjs`, then `--check`: up to date.
- `npm run test:journey`: 281/285. The 4 failures are in suites other agents are changing right now, not meta:
  - `journey-combo` grab spam (GameplayAgent's R4 grab decay in progress);
  - `journey-story` memory reach;
  - `journey-music`/sfx master limiter (AudioAgent).
- No browser, per the contract.

### Potential regressions
- The pure default is now "on". Any caller that relied on everything being off must pass `features` explicitly (the tests use `ALL_OFF`).
- An M17 in progress with a best of 6 s now shows 6/10.
- Voyage mission notices lose their XP number; the result card still shows the XP.

### Remaining work
- Playtest M29/A03 (the lines are expert on purpose) and the 16 m/s tier-I target.
- Re-run the R4 tests after GameplayAgent's R4 numbers settle.

## R2b — Voyage as one continuous descent (2026-09-25)

Task: implement the `.opencode/notes/contracts-r2b.md` meta side.
- Turn the `voyage` flag on by default in the bridge.
- Handle a Voyage run that covers several chapters.
- Expose chapter select and story texts in the snapshot.
- Leave Libre and Zen unchanged.

### Audit (re-checked, nothing new on these)
- Score stays per run and is never converted to XP.
- The milestone +300 is farmable, so distance XP stays capped at 80 per run. A full voyage is about 6960 m and is still capped: chapters pay through their one-time `firstXp`, not through length.
- Coins are a count only.
- The local per-level best `journey-best-<id>` is still mirrored and merged. Voyage never writes `libre.best`.

The only new reward-like data is a **best time per chapter**. It is a mastery record, gives no XP and has no unlock attached.

### Changes
Bridge (`runtime/MetaBridge.js`):
- `LIVE_FEATURES` now includes `voyage: true`. The Catalog `DEFAULT_FEATURES` stays all-off, so pure-test gating is unchanged.
- Once voyage is on, these become visible: M15, A13–A15, the chapter cosmetics, and the finale biome (locked, hint « Au bout du Voyage. »).

Multi-chapter runs (`meta/Progression.js`):
- `beginRun` resolves the start chapter from an id, an index, or the level.
- The run keeps `chapter` (current), `chapterT0`, `segment {levelId, startX}`, `levels`, `visited`, `chapters[]`, `ending` and `epilogue`.
- Each `chapter:end` is processed once per run:
  - it merges memories, marks the chapter done and grants `firstXp` once (via `story.claimed`);
  - on ch5 it sets `endingSeen`;
  - it records the segment time as `t − chapterT0`, falling back to `payload.seconds`, and keeps it as `bestSeconds` if it is lower;
  - it then advances `run.chapter`, `run.levelId` and `run.segment` to the next chapter;
  - finally `settle` runs, which covers A13/A14, cosmetics and the finale biome.
- Chapter N+1 is unlocked when chapter N is done. Chapter I is always open.

Epilogue:
- It becomes available when `endingSeen` is true and all 15 memories are found.
- A one-off effect `{kind:'epilogue'}` fires when it becomes available, from either `memory:found` or `chapter:end`.
- `markEpilogueSeen()` sets `story.epilogueSeen`.

Run end:
- `finishRun` with reason `'arrival'` while the current chapter is the ending chapter also completes that chapter, as a safety net if its `chapter:end` was missed.
- `runs++` counts every chapter visited in the run.
- New report fields: `chapters[]`, `nextChapter`, `arrival`, `ending`, `epilogue`. `report.chapter` is the last chapter completed (compatible with R2).

Biome missions:
- They measure from the start of their own segment, e.g. M14's clean distance in the ruins.
- Idle and best counters apply to every biome visited.
- In Libre the segment is the whole run, so behaviour is identical.

Bridge additions:
- Start-chapter resolution: explicit `startRun(mode, levelId, chapterId)`, else `state.voyage.startChapter` (id or index), else `state.voyage.chapterIndex`, else `state.chapterId`.
- `run:start` carries the normalised `chapterId` and `levelId`.
- `endRun('quit')` reports `'arrival'` when `state.voyageArrived === true`. The orchestrator currently hard-codes `'quit'`.
- New commands: `markEpilogueSeen()`, `resetStory()` and `isChapterUnlocked(id)`.
- New notice: `TOUS LES SOUVENIRS · ÉPILOGUE`. `epilogue` counts as an important effect (saved at once, throttled to 1/s).
- Chapter progress is therefore saved mid-run.

Save (`meta/Save.js`):
- Additive field `story.chapters[id].bestSeconds` (0 = no time yet). `SAVE_VERSION` stays 1.
- `resetStory` (« Nouveau voyage ») keeps best times, which are records, and resets done, memories, runs and `epilogueSeen`.

Snapshot: `snapshot().story` is built by the new `storySnapshot(model)`, also exported.
```
story: {
  enabled, heroine, premise: string[3], ending: string, endingSeen,
  epilogue: { available, seen, text|null },
  memories, memoryTotal, complete /* all 5 done */, resume /* first unlocked not-done id | null */,
  chapters: [{ id, numeral, title, levelId, biomeName, time, acts, introduces[], arrival /* line|null */, ending,
               unlocked, completed, memoriesFound, memoriesTotal, memorySlots: bool[3],
               bestSeconds /* number|null */, runs, firstXp /* XP still to claim, 0 once claimed */,
               done, memories, memoryCount /* R2 aliases */ }]
}
```
The `chapterComplete` effect carries `chapterId`, `numeral`, `title`, `arrival`, `ending`, `next`, `seconds`, `bestSeconds`, `newBest`, `memoriesFound`, `memoriesTotal`, `xp` and `first`.

### Files modified
- `meta/Progression.js`
- `meta/Save.js`
- `runtime/MetaBridge.js`
- `tests/journey-meta.test.mjs`
- this file

`tools/journey-versions.mjs` also rewrote `?v=` hashes in importers, which is its normal job.

### Dependencies
- **GameplayAgent**: emits `chapter:end {chapterId, memories, seconds}` with `t` = run seconds at each segment end, and `memory:found`. Sets `state.voyageArrived`.
- **GameDirector**:
  - `startVoyage` sets `state.mode='voyage'` and `state.voyage.startChapter` before `start()`. `startRun` then picks the chapter up; passing it explicitly also works.
  - Should export `markEpilogueSeen`, `resetStory` and `isChapterUnlocked` from the bridge.
- **UiAgent**: chapter select, premise, ending and epilogue screens read `snapshot().story`, and the chapter card uses the `chapterComplete` effect or the report.

### Tests performed
- `node --test tests/journey-meta.test.mjs`: 63/63 pass. There are 4 new tests and 2 updated assertions (`bestSeconds` shape, voyage flag on):
  - **ch1 → ch5 in one run**: 5 `chapter:end`, a duplicate ignored, firstXp `[250×4, 400]` once, segment times, current level follows, finale biome, A14/A15, epilogue once, arrival report. A replay from ch4 gives no double XP and improves the best time.
  - **Stop midway**: unlocks, resume and `runs` are correct. An index works as the start chapter. The arrival safety net completes ch5. `resetStory` keeps best times.
  - **M14** clean distance is counted from its segment.
  - **Bridge**: `state.voyage` start chapter, save mid-run, `voyageArrived` → `'arrival'`, snapshot, `resetStory`.
- `npm run test:journey`: 214/215. The one failure is `journey-music` « resolve: a tonic coda… », owned by MusicAgent and in progress (Music.js); it is unrelated to meta.
- `node tools/journey-versions.mjs`: done; `--check` is clean.
- No browser or benchmarks, per the user's rule. The existing in-suite benchmark guard for `applyEvent` still passes.

### Potential regressions
- With voyage on, M15 can be drawn in Libre mission slots. It only progresses in Voyage, which is acceptable because it is a cumulative mission.
- The locked finale card now appears in the Libre and Zen biome lists.
- An older client drops `bestSeconds` when it rewrites the save (additive field; best times are lost on rollback).
- If Simulation's `chapter:end` `t` is not run time, best times fall back to `payload.seconds`.

### Remaining work
- The orchestrator should pass `'arrival'` itself and export the new commands.
- The UI screens need building.
- After playtest: decide whether `openAll` should also open chapters (it currently does not), and tune chapter lengths.

## R2 — MetaBridge + orchestrator patch (2026-09-25)

Task: wire the pure meta layer to the runtime according to `.opencode/notes/contracts-r2.md`. This means:
- `runtime/MetaBridge.js`, which exposes `createMetaBridge(state, { onMeta, onNotice, storage })`;
- an orchestrator patch for GameDirector that adds the bus, the bridge lifecycle, the exports `setMode`, `getMeta`, `swapMission` and `equipCosmetic`, `OnMeta`, and `summary.meta`.

### Audit (re-checked before wiring, nothing new added on top)
The H2-008 audit still holds.
- **Score**: stays per run and is never turned into XP.
- **Milestone +300**: AFK-farmable, so distance XP stays capped at 80 per run.
- **Coins**: a count only, with no shop.
- **Local best** (`journey-best-<id>`):
  - `Hud.saveBest` writes it at each milestone (Simulation) and at `endRun`.
  - The bridge mirrors `libre.best` to that key when it saves.
  - `loadSave` merges it back by max.

The bridge adds no goal and no unlock. It only routes events that already exist into the reducer: mastery, risk and reward, low persistence cost.

### Changes
`runtime/MetaBridge.js` is new. On creation it:
- loads the save with `loadSave`, builds the model and subscribes once to `state.events` `'*'`;
- creates the bus itself if it is missing, and re-exports `createEventBus`.

Run lifecycle:
- The bridge owns the lifecycle. `startRun(mode, levelId)` calls `beginRun`. `endRun(reason='quit')` builds the summary from `state` (`x`, `score`, `coins`, `mastery`, `finalCombo`, and `runSeconds` if present), calls `finishRun` and returns the report.
- It emits `run:start` and `run:end` on the bus for other listeners. It ignores its own emits (`selfEmit`), so the reducer never sees them twice.
- A `run:end` emitted by someone else (a future Voyage arrival) finishes the run. The next `endRun()` returns that report, and a second call returns `null`.
- A `run:start` emitted by someone else only starts a run if none is active.

Saves:
- At most 1 per second (`SAVE_INTERVAL`).
- During a run, only important effects schedule a save: mission, achievement, unlock, memory, chapter and biome. Plain progress, including cumulative progress, waits for the end of the run.
- A synchronous flush happens on `pagehide`, on `visibilitychange` → hidden, and on `dispose`.
- A refused write (`readonly`, `newer` or `unavailable`) is not retried in a loop.

`onMeta(snapshot)`:
- Sent at most once per 2 s while there are changes.
- Menu commands and the end of a run push at once.
- Nothing is sent on dispose.

Notices:
- `onNotice(message)` fires at most once per 4 s.
- The queue holds 3 and keeps the freshest.
- Notices only fire while a run is active, and the queue is dropped at run end, because the result card shows the report.
- `quietNotices` keeps only mission and chapter notices.
- In Zen the model is inert, so there are no notices.
- French texts: `MISSION ACCOMPLIE · +N XP`, `ÉCHO ACCOMPLI`, `SUCCÈS · …`, `NOUVEL OBJET · …`, `SOUVENIR RETROUVÉ`, `CHAPITRE ACCOMPLI`, `NOUVEL HORIZON OUVERT`.

Commands:
- `swapMission(id | slot)`
- `equip(slot, id)`
- `setFlag(name, on)`: only known flags; refused mid-run by the reducer.
- `snapshot()`: `metaSnapshot` plus `mode`, `features` and `save:{status, readOnly}`.
- `flush()`
- `dispose()`: ends an active run with reason `'dispose'`, keeping its rewards, then flushes, unsubscribes and removes the listeners.
- `model` and `inRun` are available for debugging.

Feature flags: `LIVE_FEATURES = {grind, grab, glide: true}` is the bridge default, because GameplayAgent ships these now. The Catalog `DEFAULT_FEATURES` stays all-off, so the pure tests and the catalog gating are unchanged. `obstacles`, `reverse` and `voyage` stay off.

The orchestrator patch is at `/var/folders/kf/cqw7c6bs04n20twj9_xwlt6w0000gn/T/opencode/r2-meta-orchestrator.patch`, made against the current `Pages/Journey/Journey.razor.js`. `patch -p1 --dry-run` from the repo root applies cleanly. It:
- imports `announce` and `{ createMetaBridge, createEventBus }` (`MetaBridge.js?v=40eb8462`);
- adds `state.events ??= createEventBus()` and `state.mode ??= 'libre'`;
- in `initialize`, creates the bridge: `onMeta` → `dotnet.invokeMethodAsync('OnMeta', snapshot)`, and `onNotice` → `announce(state, msg, 1)`, the milestone priority, so it never overrides a landing notice;
- in `start()`, calls `startRun(state.mode, level.id)`;
- in `endRun()`, calls `saveBest` only outside Zen and sets `state.metaReport = bridge.endRun('quit')` before `updateHud`;
- adds the exports `setMode(mode)` (ignored mid-run), `getMeta()`, `swapMission(id)` and `equipCosmetic(slot, id)`;
- in `dispose()`, calls `bridge.dispose()` first.

`summary.meta` needs a one-line change in `Hud.pushSummary` (UiAgent-owned): `meta: state.finished ? state.metaReport ?? null : null`. It is provided as `/var/folders/kf/cqw7c6bs04n20twj9_xwlt6w0000gn/T/opencode/r2-meta-hud.patch`, and its dry-run is clean too.

### Files modified
- `wwwroot/js/journey/runtime/MetaBridge.js` (new)
- `tests/journey-meta.test.mjs` (added a MetaBridge suite)
- this file
- the two patch files (outside the repo)

`meta/*` is unchanged.

`node tools/journey-versions.mjs` also rewrote `?v=` hashes that were stale because of other agents' changes happening at the same time. It changed only query strings, in:
- `Pages/Journey/Journey.razor.js`
- `Pages/Journey/Journey.razor`
- `runtime/{Audio,Render,Settings,Simulation}.js`

The patch was regenerated after that rewrite.

### Dependencies
- **GameDirector**: apply both patches (the Hud patch with UiAgent's agreement), then run the versions tool.
- **UiAgent / Blazor**:
  - add `[JSInvokable] OnMeta(JsonElement or DTO)` (it is safe until then, because the rejected invoke is caught);
  - add `JourneyRunSummary.Meta`;
  - wire the menu calls `setMode`, `getMeta`, `swapMission` and `equipCosmetic`;
  - the in-run tracker can read `state.metaBridge.snapshot()` (JS-side, no circuit).
- **GameplayAgent**:
  - emit the contract events with `t` and `x`;
  - optionally keep `state.runSeconds` (otherwise the seconds come from the events' `t`);
  - do not emit `run:start` or `run:end` from Simulation, except the Voyage arrival;
  - skip the milestone `saveBest` in Zen: the legacy key is merged by max on load, so a Zen best would leak into `libre.best`.

### Tests performed (strict budget: no browser, benchmarks or sweeps)
- `node --test tests/journey-meta.test.mjs`: **59/59**. The 6 new bridge tests use a fake bus, a counting storage, fake timers and a fake window. They cover:
  - lifecycle and report, idempotent `endRun`, the flags;
  - saves (≤ 1/s, none during a run without an important effect, `pagehide` flush);
  - notice spacing ≥ 4 s, queue and drop, `onMeta` throttled and pushed immediately at run end;
  - Zen inert with no notices and no best;
  - the commands, refusal mid-run and dispose (ends the run, flushes, unsubscribes);
  - an external `run:end`.
- `npm run test:journey`: **185/189**. The 4 failures are all in `journey-sfx.test.mjs` (Sfx.js work in progress by AudioAgent) and are unrelated to meta.
- `node tools/journey-versions.mjs`, then `--check`: up to date.
- The patched orchestrator passes `node --check` (syntax).
- Performance: not benchmarked, per the user rule. The hot path adds one `'*'` listener: `applyEvent` at about 153 ns per event (H2-008 measurement) plus an `effects.length` check, at ≤ 10 events/s. There is no storage I/O during a run except on important effects, at most 1/s.

### Potential regressions
- The in-run progression notices use priority 1, so they can delay a pending milestone notice (the milestone text is replaced).
- `dispose` mid-run now counts the run (XP and stats) with reason `'dispose'`.
- The first save is written on the first flush (`pagehide` or run end), even for a new player.
- Without the Hud patch, `summary.meta` is missing (no crash).
- The bridge defaults turn on the grind, grab and glide missions and achievements. If a mechanic slips, call `setFlag(name, false)`, or pass `features` to `createMetaBridge`.

### Remaining work
- UiAgent: `OnMeta` and `Meta` DTOs, the mission tracker and the menu screens.
- Voyage (R3): `setFlag('voyage', true)`, `state.chapterId` and the arrival `run:end` path.
- QA: an attainability pass on the grind, grab and glide missions once the mechanics ship.
- Drop the legacy mirror after two releases.

## H2-008 — pure, unwired meta foundation (2026-09-25)

Task: implement the pure progression foundation for Horizons 2.0 (`/journey`) in `wwwroot/js/journey/meta/`: event bus, progression reducer, catalog and save/migration. Nothing is wired into the runtime yet (R2). Scope and rules come from `vision.md` (director decisions), `research/progression-story.md` (H2-002 design), `research/mechanics.md` (widened trick definition and mechanic verbs) and `architecture.md` (H2-000 modules).

### Audit before adding anything (re-verified in `runtime/Simulation.js`, `runtime/Hud.js`, `Combo.js`)
- **Per-run score**: flips give `250 × turns` into the combo stake. Relics outside a chain score directly (50/100/150). The combo banks `pending × (1+floor(links/3))`, up to ×5. Score is inflated by the multiplier and is partly passive, so **no XP comes from raw score**.
- **Milestone bonus**: +300 every 500 m, awarded while riding passively (the auto-advance has a floor of 7.2 m/s). This is AFK-farmable, so distance XP is capped at 80 per run (1 XP per 25 m).
- **Coins (« éclats »)**: `state.coins++` on every pickup and never spent. They stay a count, not a currency. There is no shop.
- **Per-level distance best**: `localStorage["journey-best-<id>"]`, written at each milestone and at `endRun`. It is the only persisted gameplay datum. It is migrated into `libre.best` and mirrored back to the legacy key for rollback safety. `Hud.getBest` keeps working unchanged.
- **Mastery**: 3 flags per run (1, 2, 4). They are kept as the per-run layer and feed 20 XP each, in Libre only.
- Dead `state.achievement.flips`: to be replaced by bus events in R2. It is not extended.

### Changes
- `meta/Events.js` provides `createEventBus({onError})`, with these methods: `on`, `once`, `emit`, `clear` and `listenerCount`.
  - Copy-on-write listener arrays, so `emit` allocates nothing. Measured: 33 ns per emit and 0 heap growth over 2 M emits.
  - Fixed ordering: listeners of the event type run in subscription order, then `'*'` listeners.
  - Removing a listener during an emit takes effect immediately. A listener added during an emit is first called on the next emit.
  - Listeners are wrapped in try/catch. Re-entry is capped at 8 levels.
  - Also exports `EVENT` names, `EVENT_CONTRACT` (required fields and feature flag), `STEP_ORDER`, `validateEvent` (dev and test only) and `createEventRecorder(bus, 50)`, a ring buffer for `?debug`.
- `meta/Catalog.js` holds frozen data:
  - Feature flags: `grind`, `grab`, `glide`, `obstacles`, `reverse` and `voyage` are all **off**.
  - XP curve: `xpForLevel`, `xpToReachLevel`, `levelForXp`, `starsForXp` and `tierForLevel`.
  - 30 missions: 7 in tier I, 12 in tier II, 8 in tier III, 3 in tier IV. Each has a declarative goal, a French text and a hint.
  - 32 cosmetics (scarf, board, trail and outfit slots, with suggested tints) and 6 titles.
  - 20 achievements.
  - Biome unlock rules.
  - 5 chapters, the premise and the ending lines.
  - Goal evaluators: `count` (with `sum`), `max`, `distinct`, `cleanDistance` (with faults), `streak` (per `act:end`), `sequence` (steps within N seconds, strict) and `perBiome`.
- `meta/Progression.js` is the pure reducer. It mutates the model it owns, like `Combo.js`, and time is injected.
  - XP sources:
    - Distance: capped at 80 per run.
    - Mastery: 20 each, in Libre only.
    - Best bank: highest only (×2 = 10, ×3 = 20, ×4 = 35, ×5 = 50).
    - Missions: 60, 100, 160 or 250 by tier, committed at completion.
    - Chapter: 250 or 400, the first time only.
    - Memory: 30, the first time only.
    - Achievements: 50 or 100.
  - Levels are capped at 20. Beyond the cap, XP turns into stars (1 per 1000 XP).
  - Missions:
    - 3 active at a time. The draw is deterministic, from `hash(seed, draws)`.
    - Tier gating by level: 1, 3, 7 and 12.
    - Diversity: at most one biome-specific, one mechanic and one cumulative mission. At least one mission comes from the highest unlocked tier.
    - Swapping is free and never allowed mid-run. The swapped mission goes to the back of the queue.
    - Hints appear after 3 idle runs.
    - Once the pool is exhausted, completed missions come back as « échos » (50 % XP, no item).
    - New missions are drawn only after the run.
  - Achievements are idempotent, and hidden ones stay masked until unlocked.
  - Unlocks never go away:
    - Cosmetics are granted for level, mission, chapter, ending, memories or achievement. O3 falls back to level 10 while grind is off.
    - Biomes unlock through a chapter, 1200 m in one run in the previous biome, grandfathering, or `openAll`. The finale is story-exclusive.
  - **Zen is inert**: no XP, mission progress, achievement progress, best or runs count. Only `stats.zenSeconds` is tracked, which feeds A16 (0 XP, revealed afterwards).
  - `resetStory` keeps XP, cosmetics, biomes and the claimed first-time rewards.
- `meta/Save.js`:
  - A single `horizons-save` document, version 1.
  - `loadSave(storage, {levelIds, now, random})` returns a status: `new`, `migrated`, `loaded`, `recovered`, `readonly` or `unavailable`.
  - Legacy migration reads **only** `journey-best-<id>` for the manifest ids. Legacy bests are merged by max on every load.
  - A corrupt document (parse error or invalid shape) is copied to `horizons-save-backup` as `{at, reason, raw}`, keeping only the last one. The design said `-<ts>`; a fixed key keeps exactly one without scanning keys. A fresh save is then started, with legacy data re-applied.
  - A newer version gives a read-only in-memory session. `writeSave` refuses it (`readonly`), and also refuses when another tab wrote a newer version (`newer`).
  - `MIGRATIONS` map and `sanitizeSave` (clamps, unknown ids dropped, default equipment, level recomputed from xp).
  - The legacy best is mirrored on write.
  - Storage is injected; `createMemoryStorage` is provided for tests and private mode.

### API summary
```js
// Events.js
createEventBus({ onError }) -> { on(type, fn) -> off, once, emit(type, payload) -> delivered, clear, listenerCount(type?) }
createEventRecorder(bus, capacity) -> { entries(), total(), clear(), dispose() }
EVENT, EVENT_CONTRACT, COMMON_FIELDS ['t','x'], STEP_ORDER, validateEvent(type, payload) -> null | 'error'
// Progression.js
createModel(save?, { features, now, random }) -> model { save, features, run, dirty }
applyEvent(model, type, payload) -> effects[]   // single bus entry; handles run:start / run:end itself
beginRun(model, { mode:'libre'|'voyage'|'zen', levelId, chapterId, x, t }); finishRun(model, summary) -> report
drawMissions, swapMission(model, slot) -> { ok, previous, id }, missionCards(model)
equip(model, slot, id), markSeen, cosmeticList, achievementList, biomeList, unlockedBiomes, isBiomeUnlocked
setOption(model, 'showScoreInVoyage'|'quietNotices'|'openAll', value), openAllHorizons, setName, resetStory, setFeatures
metaSnapshot(model) -> UpdateMeta JSON payload; toSave(model); levelProgress(xp); xpForLevel/xpToReachLevel/levelForXp/starsForXp/tierForLevel
// Save.js
loadSave(storage, { levelIds, now, random }) -> { save, status, readOnly, backupKey, legacy, error }
writeSave(storage, save, { now, readOnly, mirrorLegacy }) -> { ok, status:'saved'|'readonly'|'newer'|'unavailable'|'error', bytes }
createDefaultSave, sanitizeSave, migrateSave(raw, migrations, target), readLegacyBests, resolveStorage, createMemoryStorage
```
The effects returned by `applyEvent` are one of:
- `missionProgress{slot,id,text,progress,target}`, sent only when the displayed integer changes.
- `missionComplete{slot,id,text,tier,xp,reward,echo}`, which should trigger a save and one quiet in-run notice.
- `achievement{id,name,xp,hidden}`
- `unlock{id}`
- `biome{levelId}`
- `memory{chapterId,index,xp,first}`
- `chapterComplete{chapterId,xp,first}`
- `runReport{report}`

The report contains `{mode, levelId, chapterId, reason, distance, seconds, score, coins, best, newBest, bestMultiplier, mastery, xp:{distance,mastery,combo,missions,chapter,memories,achievements,total}, xpBefore, xpAfter, levelBefore, levelAfter, levelUp, stars, missions[], completedMissions[], achievements[], memories[], unlocks[], biomes[], newMissions[], chapter}`.

### Event contract v1 (Simulation emits in R2; Hud/Audio/bridge consume)
Every payload also carries `t` (run seconds, simulation clock) and `x` (metres). Payloads are plain objects, read-only for listeners, and emitted only on discrete events, never per frame. The bus is created once as `state.events`.

| Event | Payload | When |
| --- | --- | --- |
| `run:start` | `mode, levelId, chapterId` | `start()` after reset |
| `run:pause` / `run:resume` | — | `togglePause()` |
| `run:end` | `reason:'quit'\|'arrival'\|'dispose', distance, score, coins, seconds, mastery (bitmask), bestBank:{multiplier, points}` | `endRun()` after the final bank |
| `landing` | `kind:'clean'\|'ordinary'\|'difficult'\|'wipeout', route:'ground'\|'skyway', turns, tricks, airTime, enteredSkyway` | every resolved ground/skyway landing (**not** a rail latch) |
| `trick` | `kind:'flip'\|'grab'\|'grind'\|'cadence'\|'reverse', turns (flip, else 0), route, inPassage (act-local x in [62,174]), points, multiplier` | one per scored trick: flip or grab on a clean landing, grind on an air-entered latch, cadence on a hop in the window |
| `wipeout` | `lost:{points, multiplier, links}` | `startWipeout` |
| `combo:bank` | `points, multiplier, links, tricks, final` | `tickCombo` bank, or the `endRun` bank (`final:true`) |
| `combo:lost` | `points, multiplier, links, cause:'difficult'\|'wipeout'\|'stumble'\|'lateGrab'` | chain loss |
| `pickup` | `kind:'guide'\|'low'\|'high'\|'level', route, points, inChain, act` | pickup loop |
| `route:enter` | `route:'skyway'\|'ground', act, via:'ramp'\|'landing'\|'keptLow'` | skyway entry, or fork passed low |
| `distance` | `meters` | every 100 m crossed |
| `act:end` | `index, skyway, skywayTricks, highTaken, highTotal, lowTaken, lowTotal, lowComplete` | before `act:enter`: summary of the finished act |
| `act:enter` | `index, name, variant` | act change |
| `milestone` | `meters, bonus` | every 500 m |
| `mastery:complete` | `flag, bonus` | `completeMastery` |
| `speed:peak` | `speed` | upward crossing of 16, 20 or 24 m/s |
| `grind:start` [grind] | `railId, surface, fromAir` | latch |
| `grind:joint` [grind] | `railId, index` | each 4 u joint (audio) |
| `grind:end` [grind] | `railId, surface, length, cadence, exit:'hop'\|'end'` | leaving the rail |
| `glide:start` / `glide:end` [glide] | `thermalId` / `seconds, distance` | wing open / fold or land |
| `obstacle:clear` / `obstacle:hit` [obstacles] | `kind, method:'jump'\|'grind'\|'glide'` / `kind` | pass / stumble |
| `memory:found` [voyage] | `chapterId, index, memoryId ('ch1:m0')` | memory pickup |
| `chapter:beat` / `chapter:end` [voyage] | `chapterId, beat` / `chapterId, memories[3], seconds` | beat crossing / arrival (before `run:end`) |

Order within one step (`STEP_ORDER`): `landing` → `grind:start` → `trick` → `wipeout` → `combo:lost` → `route:enter` → grind, glide and obstacle events → `pickup` → `memory:found` → `mastery:complete` → `combo:bank` → `speed:peak` → `distance` → `milestone` → `act:end` → `act:enter` → `chapter:*`.

### Files modified
Created, and no existing file was touched:
- `MudBlazorWebAppJeremyEtu.Client/wwwroot/js/journey/meta/{Events,Catalog,Progression,Save}.js`
- `MudBlazorWebAppJeremyEtu.Client/tests/journey-meta.test.mjs`
- this file

Intra-meta imports use `?v=1`. Import graph: `Events` (leaf); `Catalog` ← `Save` ← `Progression`.

### Dependencies
- GameDirector: add `tests/journey-meta.test.mjs` to the `test:journey` script, and validate the event contract (adds `act:end`, `inPassage`, `memoryId`, `tricks` and `final` to the H2-002 draft).
- R2 runtime owner: `state.events` in `State.js`, emits from `Simulation.js`, and a `ProgressionBridge` that:
  - subscribes `applyEvent` to `'*'`;
  - debounces `writeSave` (≥ 1 s) when `model.dirty` is set, at run end or mission completion, and flushes on `pagehide`;
  - rate-limits progression notices to 1 per 4 s;
  - sends `metaSnapshot` through `UpdateMeta`.
- UiAgent: screens and HUD tracker.
- Mechanics owners: flip the feature flags when grind, grab or glide ship.
- LevelDesign: memory placement.
- ArtDirection: review of the cosmetic tints.

### Tests performed
- `node --test tests/journey-meta.test.mjs`: **53/53 pass**, in 10 suites, about 120 ms. Coverage:
  - Bus: ordering, unsubscribe and subscribe during emit, nested emits, error isolation, depth cap, once, recorder, contract.
  - Catalog: integrity and flag gating.
  - XP: curve table, boundaries, level cap, stars, tiers.
  - XP sources: distance cap of 80, combo XP highest only, mastery XP in Libre only, Zen inert.
  - Achievements: idempotence, `cleanDistance`, sequence window, act streaks, retroactive A09, A10, A20 → T6, gated and hidden achievements.
  - Missions: deterministic draw, tier gating and top tier, diversity over 59 seeds, gated missions never drawn, commit on completion with no double reward and no mid-run redraw or swap, progress dedupe, biome restriction, swap and back of queue, hints, cumulative M30 across save round trips, echoes, M25 sequence.
  - Unlocks: 1200 m rule, Zen never unlocks, `openAll` (no XP), grandfathering, cosmetics, equip, O3 fallback.
  - Voyage: memories and chapters once, `resetStory` without double XP, ending → finale.
  - Determinism: bus integration.
  - Save: new, legacy migration (manifest keys only), round trip plus mirror plus rollback merge, 5 corruption shapes backed up, newer version refused (read-only and other tab), migration chain, throwing or missing storage, sanitize.
- `npm run test:journey`: **108/108 pass** (existing suites, unchanged).
- ESLint `recommended` (temporary config, since the repo has none) on the meta files and the test: 0 problems.
- Benchmark (Node, M-series, `--expose-gc`, temp script outside the repo):

| Operation | Time | Heap / size |
| --- | --- | --- |
| `bus.emit`, 2 + 1 listeners | 33 ns | ~0 KB over 2 M |
| `bus.emit`, no listeners | 21 ns | — |
| `applyEvent`, mixed steady state (3 missions, 20 achievements, all flags on) | 153 ns | ~0 KB over 600 k |
| `finishRun` + `beginRun` | 12.7 µs | — |
| `writeSave` | 2.5 µs | 1.6 KB |
| `loadSave` + `createModel` | 35 µs | — |

  At ≤ 10 events/s this is negligible. The in-suite guard asserts < 50 µs per event.

### Potential regressions
None at runtime yet, because nothing is wired. Once wired:
- New players only get the dunes biome until they ride 1200 m. Grandfathering and « Ouvrir tous les horizons » mitigate this.
- An emitted payload that misses a field silently gives no progress. Use `validateEvent` in `?debug` or in tests.
- `newBest` is false on the very first run of a level, because there is no previous record.
- A16 is recognition with 0 XP, by the Zen rule. This differs from the H2-002 draft (50 XP).

### Remaining work
- R2: bridge, `state.events`, Simulation emits (including `act:end` totals and `inPassage`), `UpdateMeta` and the HUD tracker. Zen HUD subtraction belongs to UiAgent.
- R3: Voyage chapters in Simulation (beats, arrival, memories placement), `aube-retrouvee` level JSON, Carnet and Atelier screens, cosmetics applied in Rider and Particles.
- Enable the flags as mechanics ship, then run a QA attainability pass for every mission in each biome. Tune chapter lengths after playtest.
- Mirror of legacy keys: drop after two releases.

---

## H2-002 — design log (copied from `research/progression-story.md` §8)
Task: H2-002 — design the progression/meta layer (missions, level, cosmetic unlocks, progressive biomes, achievements), the Voyage story mode with its ending and post-game, and Zen mode; event hooks and save schema.
Changes: created `.opencode/notes/research/progression-story.md`. No code changed.
Files modified: `.opencode/notes/research/progression-story.md` only.
Dependencies:
- GameDirector validation.
- `.opencode/notes/research/mechanics.md` (event names and flags for grind, glide, tricks and obstacles).
- H2-000 runtime split (`runtime/State.js` exists, so the bus goes in `state.events`).
- UiAgent and presentation.md for screens.
- Physics/WorldGen for the arrival envelope.
- Audio/Music for the bell and the Zen clamp.
- ArtDirection/Env for the finale and the tints.
- TechnicalQa for finale level parity.

Tests performed: none (docs only). Audit read:
- `Journey.razor`
- `Journey.razor.js` (step, endRun, saveBest, updateHud, pickups)
- `Combo.js`, `WorldSequence.js`, `Rider.js`
- level JSONs and the manifest
- `runtime/*`
- `.opencode/notes/{architecture,decisions,backlog}.md`
- `.opencode/notes/agents/{progression,gameplay}.md`

Potential regressions (once implemented): locked biomes for new players; notification clutter; XP/score confusion; save migration bugs; chapter arrival physics near seams.
Remaining work: GameDirector decision on finale option A or B and on chapter lengths (decided in `vision.md`: A, 5 chapters); freeze the event contract with mechanics.md (done in H2-008, above); phases P1–P7.

## GAME-015 (superseded by H2-002/H2-008)
Optional replay goals. Superseded: the missions and achievements above implement it.
