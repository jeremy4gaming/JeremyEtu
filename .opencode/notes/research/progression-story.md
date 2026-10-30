# H2-002 — Progression, méta, Voyage (histoire) et Zen — design doc

Author: ProgressionAgent · 2026-09-25 · Status: **proposal, awaiting GameDirector validation** (docs only, no code changed).
Scope: `/journey` (Horizons). Paths are relative to `src/MudBlazorWebAppJeremyEtu.Client/`.
Companion docs being written concurrently: `.opencode/notes/research/mechanics.md` (grind, glide, varied tricks, obstacles), `living-world.md`, `presentation.md`. Anything here that depends on them is marked **[H2-mech]** or **[H2-pres]** and is feature-flagged.

Loop to protect: **Play → Master → Take risks → Be rewarded → Unlock → Replay**. Nothing here adds a currency, a shop, a timer, a daily, a streak, or any gameplay power.

---

## 0. Audit of what already exists (read before adding anything)

Facts from `Pages/Journey/Journey.razor.js` (step l.851–1022, endRun l.395–418, saveBest l.435–440, updateHud l.1117–1147), `Pages/Journey/Journey.razor`, `Combo.js`, `WorldSequence.js`, level JSONs and the new `wwwroot/js/journey/runtime/{State,Input,Levels,Track,Diagnostics}.js`.

| System | Current behaviour | Persistence | Observation for progression |
| --- | --- | --- | --- |
| Score (per run) | Clean flip `250 × turns` into the combo stake; relics outside a chain score directly (guide 50, low 100, high/skyway 150, authored level pickups 100); combo banks `pending × (1+floor(links/3))`, cap ×5, 2 s grounded grace (+0.4 s × 2 support top-ups). | none | Score inflates with combos (×5) and is partly passive (relics, milestones). **Do not convert raw score to XP.** |
| Milestone bonus | +300 direct every 500 m (`Math.floor(x/500)`), also calls `saveBest()`. | best only | Earned by passive riding (the rider auto-advances, speed floor 7.2 m/s). AFK-farmable → any distance reward must be capped. |
| Mastery goals | 3 per-run flags (bitmask 1 clean flip +250, 2 flip landed on skyway +400, 4 two high shards in one act +450), once per run, reset each run. HUD `MAÎTRISE n/3` + hint, result chips. | none | Good seed for missions: already "mastery, not grind". Keep as the per-run layer; missions are the cross-run layer. |
| Coins « éclats » | `state.coins++` for every pickup of any kind; shown on HUD and result. Never spent. | none | Keep as a *count*, **not** a currency (no shop). In Voyage they become the diegetic "light gathered". |
| Best distance | `localStorage["journey-best-<levelId>"] = max(best, floor(x))` at each milestone and at `endRun`. Shown as `record : N m`. | per level | Only persisted gameplay datum. Must be migrated (grandfathering). No best score / best combo stored. |
| Combo result | `state.finalCombo` (banked at endRun) shown on result card. | none | Best banked multiplier per run is a clean **risk** signal for XP. |
| `state.achievement = { flips }` | Counter incremented on clean flips, otherwise unused (streak removed in GAME-021). | none | Dead state: replace by the event bus, do not extend. |
| Acts | 240 m acts, 5 moods per biome, deterministic permutation per 5-act phrase; `NOUVEL HORIZON · <mood>` notice; skyway fork every act (62–174). | — | A **5-act phrase = 1200 m** is a natural chapter unit. |
| Levels | 4 biomes, all selectable from start, ordered by `difficulty` 1–4 in `index.json`: dunes (dawn sky), falaises roses (day), jardins du ciel (dusk, "crépuscule"), arches de lune (night). | — | Already a dawn → day → dusk → night arc: story order is free. |
| Modes | One mode: infinite run, `start(name)`, ends only on TERMINER. | — | Needs a `mode` parameter and a finite end condition. |
| UI↔JS | `Update(...)` JSInvokable with **16 positional params**, deduplicated. Volumes are Razor-owned localStorage keys `journey-volume-*`. | — | Do not grow `Update`; add a separate low-frequency meta channel. |
| Multiplayer | Presence only (SignalR), accent colour per rider. | — | Cosmetics are local in v1 (not broadcast). |
| Run duration | Not tracked. | — | Needed for Zen/stats; add to run summary. |

Conclusion of audit: per-run layer (score, combo, mastery, milestones) is sound and should stay untouched. What's missing is (a) a cross-run layer that rewards **skill and risk**, not time, (b) a mode concept with a finite destination, (c) a single owner for persistent data.

---

## Game Design References

Principles only. No names, UI, art, text or systems are copied. "Fact" = observable/publicly documented behaviour (from general play knowledge, not re-verified this session); "Inference" = my reading of why it works. Uncertain numbers are flagged.

### Reference 1
Game: Alto's Adventure / Alto's Odyssey (Snowman)
Feature studied: sets of three goals driving player level, and the later-added Zen mode.
What works: Fact — the player always has exactly three goals; completing the set raises the level, and the next set appears (widely reported: 180 goals / 60 levels in the first game; exact figure uncertain). Goals mix skill ("backflip over a chasm") and route knowledge; a goal can be skipped using in-game coins (uncertain on exact cost rules). Zen mode removes score, coins and goals, keeps the same world and physics, and a wipeout simply continues. Inference — three is small enough to hold in mind during a run; Zen works because it is the *same* game with the pressure layer removed, not a separate game.
Relevant principle: a small, fixed number of visible goals turns a limitless run into a sequence of intentions; a pressure-free mode should subtract layers, not add content.

### Reference 2
Game: Journey (thatgamecompany)
Feature studied: wordless storytelling with a destination and chaptered areas.
What works: Fact — the destination (a mountain) is visible from the first seconds; each area has a distinct light/colour and emotional register; between areas short wordless mural scenes reveal backstory; collectible glyphs have a light, optional role; the finale and credits loop back to the start. Inference — a visible goal gives a finite shape to free movement; lighting and music carry the arc better than text; story beats sit *between* play segments, never on top of the controls.
Relevant principle: show the destination, let light and sound tell the arc, keep narration in the seams between play.

### Reference 3
Game: Hades (Supergiant Games)
Feature studied: narrative that advances on every attempt, and a post-ending epilogue.
What works: Fact — every run, including failures, yields new story; the first "ending" is reached early and a true epilogue requires further completions. Its meta-progression also includes permanent power upgrades. Inference — replay is justified by *new meaning*, not by stronger stats; an ending that opens onto more content keeps the story from feeling "used up".
Relevant principle: replays should reveal something (a memory, a line, a new place), and the ending should open a post-game rather than close the app. (We explicitly reject the power-upgrade half.)

### Reference 4
Game: GRIS (Nomada Studio)
Feature studied: chaptering by colour, no failure state, optional collectibles.
What works: Fact — no death or game over; each chapter restores a colour to the world and grants a traversal ability; optional hidden collectibles (reported 24 "mementos"; count uncertain) unlock an extra ending scene. Inference — the world visibly changing *is* the progress bar; optional collectibles give mastery players a reason to explore without blocking anyone.
Relevant principle: make progress visible in the world itself; attach optional depth to risk/exploration, never to completion.

### Reference 5
Game: OlliOlli World (Roll7)
Feature studied: per-level optional challenges and cosmetic unlocks.
What works: Fact — each level has a handful of optional challenges; clearing them and progressing unlocks clothes/boards; alternate routes within levels hold some challenges. Inference — the reward is visible before the challenge is attempted, so the player *chooses* a goal; cosmetics motivate without changing the skill ceiling.
Relevant principle: preview the reward on the goal; route-knowledge challenges reward replaying a level differently, not longer.

Counter-example considered (not a reference to copy): unlock-avalanche loops (e.g. Vampire Survivors style) are compelling but rely on constant discovery bursts and stat power; for a contemplative game this would fragment attention. We keep unlock cadence slow and cosmetic.

## Application to our game

Problem: Horizons has a good per-run risk/reward layer (combo, mastery, wipeout) but nothing carries across runs except a per-level distance best, which rewards *time spent* (auto-advancing rider, passive milestones). There is no destination, no ending, no pressure-free option, and all four biomes are open from the start so there is no sense of journey.

Principles identified:
1. Three visible intentions at a time (R1, R5), with the reward previewed (R5).
2. Destination always visible; light/sound carry the arc; text only in seams (R2, R4).
3. Replays reveal meaning (memories), ending opens a post-game (R3, R4).
4. Progress visible in the world (lit beacons on the horizon) (R4, R2).
5. Pressure-free mode = subtraction of layers (R1).
6. No power, no currency, no timers (explicit rejection of R3's upgrades and R1's coin-skip).

What we should implement:
- **Three modes**: Voyage (finite, narrated chapters over the biomes in dawn→day→dusk→night→new-dawn order), Libre (current endless game + missions), Zen (no numbers, no goals, no XP).
- **Player level 1–20** fed mostly by missions, chapters and skill signals; distance XP capped per run.
- **3 active missions** from a declarative pool of 30 (4 tiers), freely swappable, some with a previewed cosmetic reward.
- **~20 achievements**, cosmetic rewards only.
- **Progressive biome unlock** in Libre with two paths (story chapter *or* a skill/distance feat) plus grandfathering and an "open all" setting.
- **One persistent save** (versioned JSON) owned by a pure `Progression.js` fed by a gameplay event bus.

Why: it adds the missing "Unlock → Replay" half of the loop while every XP source requires intention (a goal, a trick, a risk line). Story gives the finite shape and an ending the user explicitly asked for; Zen serves players who only want to ride.

Expected player experience: first launch goes straight into Chapter I; within ~10 minutes the player has woken the first watcher, unlocked the canyon and seen three missions. In Libre they pick a mission because they want its scarf, try a risky line, sometimes fail softly, and come back. Zen is always one tap away. After the ending the finale biome opens in Libre/Zen and missing memories give a reason to replay chapters with better skill.

Technical impact: new pure modules (`Progression.js`, `ProgressionCatalog.js`, `SaveStore.js`, `Chapters.js`), one tiny `runtime/EventBus.js`, a `runtime/ProgressionBridge.js`; Simulation emits discrete events (no behaviour change); Razor gets menu/results/Carnet/Atelier screens through a new low-frequency `UpdateMeta` channel; one new level JSON (finale) with client/server parity; a chapter "arrival" envelope in terrain/speed (Physics/WorldGen owners).

Performance impact: negligible at runtime — ≤ ~10 discrete events/s, each a few predicate checks over ≤ 3 missions + ~20 achievements (µs); zero per-frame allocation; localStorage writes only at discrete moments (run end, mission/chapter completion, equip, pagehide), ~3–6 KB JSON. Cosmetics are material tints/one extra trail geometry chosen at rider creation (no extra draw calls). Menus are DOM overlays.

---

## 1. Modes and main-menu flow

### Modes
| Mode | Shape | HUD | Counts toward | Available |
| --- | --- | --- | --- | --- |
| **VOYAGE** (story) | Finite chapter (fixed number of acts), destination landmark, arrival, end card. Chapters in order; replayable from a chapter map once reached. | Destination thread, memory dots (0–3), combo pill, éclats. Score hidden by default (option "Afficher les points en Voyage"). | XP, missions (non-biome-restricted ones and matching biome), achievements, memories, chapter unlocks. | Always (Chapter I on first launch). |
| **LIBRE** (endless) | Current game: infinite, TERMINER to end, per-level best. | Current HUD + 1-line mission tracker. | XP, missions, achievements, per-level best, biome unlocks. | Always, dunes only for new players. |
| **ZEN** | Infinite, no end card numbers except optional time/distance. Wipeout = tumble without text. Music intensity clamped to exploration layer. | Nothing except an auto-hiding pause affordance and the fading act name. No notices, no combo pill, no mastery. | Nothing except `stats.zenSeconds` (one hidden achievement, revealed after the fact). | Always, on unlocked biomes. |

### Flow
```
First launch (no save) ──► Title "Horizons" ──► [COMMENCER LE VOYAGE] ──► Chapter I intro card ──► ride
                                                                                       │
                                                             Chapter I end card ◄──────┘
                                                             [CONTINUER] [MENU]
Returning player ──► Title ──► MAIN MENU
    VOYAGE  « Chapitre III · Les sources »  (or « Voyage accompli » + chapter map)
    LIBRE   biome grid (locks + unlock hint), best distance, 3 mission cards
    ZEN     biome grid (unlocked only), nothing else
    CARNET  level/XP, achievements, memories, stats
    ATELIER outfit / board / scarf / trail + live preview (canvas behind the menu)
    ⚙       existing mix + name + new options
Run end ──► mode-specific result card ──► [REPARTIR]/[CONTINUER] [MENU]
```
Rules: first launch never shows a mode wall. Existing players (legacy bests present) land on the main menu with Libre pre-selected, so nothing they could do before is hidden. The name field moves from the start card to ⚙ (still `maxlength 24`).

---

## 2. Voyage — story structure

### Premise (original lore)
> Au village d'Ysé, le vent qui portait les caravanes de sable s'est tu la saison où sa grand-mère est partie. On raconte que la lumière s'est brisée en éclats le long des anciennes routes, et que les **Veilleurs** — des guetteurs de pierre qui éclairaient le chemin — se sont endormis.
> Ysé prend la vieille planche de sa grand-mère et une **clochette de laiton** qui ne sonne qu'auprès de la lumière. Elle part vers l'horizon.

- **Character**: Ysé, young sandboarder (existing rider rig; default outfit "Manteau de route"). Never speaks.
- **Motif 1 — the bell** (sound): a single original bell timbre in `Sfx.js` (AudioAgent). Silent at the start of Chapter I; rings faintly when light is gathered in a chain; rings fully at each arrival. The bell *is* the narrator.
- **Motif 2 — beacons** (light): each woken Veilleur lights a beacon that stays visible on the far horizon layer in later chapters (1, 2, 3, 4 points of warm light). Progress is visible in the world (R4).
- **Motif 3 — memories** (image): 3 optional « souvenirs » per chapter on risky lines; each shows, for ~4 s, a distant wordless silhouette tableau (the grandmother's caravan crossing the same place) using existing far-layer assets, then lives in the Carnet as a small silhouette. Together they tell the grandmother's last crossing.
- Éclats keep their gameplay role; in Voyage the HUD shows them as "light gathered".

### Chapters (biome order = time of day)
Chapter length is in whole acts (240 m). At the typical 12–15 m/s, 1 act ≈ 16–20 s. First playthrough ≈ 29 acts ≈ 7 km ≈ 8–10 min of riding + cards ≈ **12–15 min**; memory completion adds replays. Tunable in `Chapters.js`.

| # | Title (UI) | Level / time | Acts (m) | Introduces | Beats (B0 departure · B1 mid · B2 arrival) | Arrival line (only text) |
| --- | --- | --- | --- | --- | --- | --- |
| I | **Le départ** | `aube-des-dunes`, dawn | 5 (1200) | hold/release jump, flip, skyway fork (existing act-0 teaching line kept) | B0 village silhouette behind, bell silent · B1 first chain with an éclat → first faint bell · B2 a Veilleur on a dune crest; bell rings; first beacon rises | « Le premier feu répond. » |
| II | **Le vent** | `les-falaises-roses`, day | 6 (1440) | glide **[H2-mech]** (fallback: longer skyway airs) | B0 beacon I on horizon · B1 gusts: sand ribbons / birds cross overhead, the wind "returns" · B2 stone gate Veilleur | « Le vent se souvient de la route. » |
| III | **Les sources** | `jardins-du-ciel`, dusk | 6 (1440) | varied tricks / obstacles **[H2-mech]** (fallback: double flips) | B0 two beacons · B1 fireflies follow the rider while in a chain · B2 spring temple Veilleur | « L'eau garde les reflets. » |
| IV | **La veille** | `arches-de-lune`, night | 8 (1920) | grind on aqueduct edges **[H2-mech]** (fallback: skyway = aqueduct) | B0 three beacons, stars · B1 lanterns light as she passes (lit line behind = progress) · B2 existing moon gate is the Veilleur | « La nuit laisse passer. » |
| V | **Le retour** (finale) | new `aube-retrouvee` (dunes, pre-dawn → sunrise palette) | 4 (960) + arrival | everything, gentle, fewer shards, long airs | B0 four beacons along the horizon · B1 the wind rises: music at full layer, bell rings with every clean landing · B2 the village crest | (see Ending) |

**Finale choice**: option A (recommended) reuses the desert biome kind with a new level JSON + palette (cheap: data, one landmark, sky colours) — the circle *dawn → night → new dawn* matches "Horizons". Option B (a new sky/cloud biome) is deferred: new materials and art risk, see decision on biome novelty (2026-09-25).

### A chapter as a finite run
- Destination = chapter landmark, placed at `chapter.acts × 240 + 30` and visible on the far layer from B0 (R2). HUD "destination thread": thin line with a rider dot and a destination glyph (no metres).
- Beats are data: `{ at: {act, local}, kind, once: true }`; Simulation checks `x` crossing (like act changes today) and emits `chapter:beat`. Presentation of a beat = Hud card / Sfx / Music sting / particle cue — never a camera takeover, never input lock except arrival.
- **Arrival**: last 40 m of the chapter flatten (relief envelope → 0 and a gentle rise), a mode-specific brake below the 7.2 m/s floor down to 0 over ~30 m, input released, camera holds, bell, beacon, line, then end card. Requires PhysicsAgent/WorldGen (terrain envelope must stay deterministic; act seams already zero relief).
- No failure: wipeouts behave as in Libre; the chapter is always completable; memories missed can be retaken on replay.
- Memories: 3 per chapter, authored `{act, local, route, heightOffset}` on (1) a skyway high line, (2) the lower route reward (honours the "keep low" decision), (3) a spot needing a clean flip / [H2] grind or glide. Reachability tested like existing pickup reachability.

### Ending and post-game
- **Ending** (after Chapter V arrival): Ysé stops on the crest above the village; the grandmother's board stands planted upright as the fifth Veilleur (wordless — ambiguous, gentle). Bell rings; gathered éclats rise from the rider into the sky and become first sunlight (existing particle pool + environment sunrise). Wordless credits over the scene (skippable after first view). Last line: « Il y aura d'autres horizons. » Return to menu.
- **Post-game**: chapter map (replay any chapter, memories x/3 shown), `aube-retrouvee` unlocked in Libre and Zen, Voyage button shows « Voyage accompli ». All 15 memories → short epilogue tableau (the caravan crossing at sunrise, 10 s) + trail "Souvenirs". "Nouveau voyage" in ⚙ resets story progress only (keeps level/cosmetics/achievements).

---

## 3. Meta-progression

### 3.1 XP and player level
Level L → L+1 costs `200 + 50·(L−1)` XP; cumulative to reach level n = `200(n−1) + 25(n−1)(n−2)`. Cap **20**; beyond, every 1000 XP adds an « étoile » (Carnet counter, no reward, no FOMO).

| Level | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Cumulative XP | 200 | 450 | 750 | 1100 | 1500 | 1950 | 2450 | 3000 | 3600 | 4250 | 4950 | 5700 | 6500 | 7350 | 8250 | 9200 | 10200 | 11250 | 12350 |

XP sources (none from raw score):
| Source | XP | Rule |
| --- | --- | --- |
| Distance (Libre, Voyage) | 1 / 25 m | **cap 80 per run** (= 2000 m); anti-AFK |
| Per-run mastery goal | 20 each | existing 3 goals, Libre only |
| Best banked combo of the run | ×2 = 10, ×3 = 20, ×4 = 35, ×5 = 50 | highest only, once per run (risk signal) |
| Mission | I 60 · II 100 · III 160 · IV 250 | on completion |
| Chapter first completion | 250 (I–IV), 400 (V) | once |
| Memory (first time) | 30 each | 15 total |
| Achievement | 50 (standard) / 100 (hard) | once |
| Zen | 0 | by design |

Pacing estimate: typical 5-min Libre run ≈ 80 + 40 + 20 + ~0.7 mission ≈ **200–230 XP**. First Voyage ≈ 1400 (chapters) + ~240 (memories) + ~300 (distance) + missions ≈ 2000–2400 → level 6–7. Level 15 ≈ story + ~25 Libre runs; level 20 ≈ story + achievements (~1300) + ~40 runs (~3.5 h). Every unlock except level 17–20 items is reachable in ≈ 2 h of intentional play.

### 3.2 Missions (3 active)
- Always 3 active. Each card: text, scope label (« EN UNE DESCENTE » = single run, resets each run / « AU FIL DES VOYAGES » = cumulative, persists), progress, XP, reward preview icon if ★.
- Tier gating by player level: I from 1, II from 3, III from 7, IV from 12. Biome-restricted missions only for unlocked biomes; **[H2-mech]** missions only when the feature flag is on.
- **Draw** (pure, deterministic): filter pool → prefer diversity (≤ 1 biome-specific, ≤ 1 H2-mechanic, ≤ 1 cumulative, at least one of the highest unlocked tier) → pick with `hash(save.seed, save.missions.draws++)`. New missions are drawn only on the result card/menu, never mid-run.
- **Swap**: free and unlimited from the menu/result card (not mid-run); swapped mission goes to the back of its tier. No cost, no cooldown.
- Hints: after 3 runs with no progress on a mission, its card shows where/how (« Au passage haut, avant le deuxième éclat »).
- Pool exhausted → completed tier II–IV missions come back as « échos » (XP only, 50 %, no items). Optional.

Mission pool (30). Mechanic keys refer to bus events in §4.
| ID | Tier | Scope | Mission (UI text) | Biome | Needs | Reward |
| --- | --- | --- | --- | --- | --- | --- |
| M01 | I | run | Réussir 3 figures propres | any | — | |
| M02 | I | run | Emprunter le passage haut 2 fois | any | — | |
| M03 | I | run | Ramasser 20 éclats | any | — | |
| M04 | I | run | Encaisser un combo ×2 | any | — | |
| M05 | I | run | Garder la voie basse (sauter avant la rampe) 2 fois | any | — | |
| M06 | I | run | Atteindre 20 m/s | any | — | |
| M07 | I | run | Parcourir 1000 m dans L'aube des dunes | dunes | — | |
| M08 | II | run | Réussir les 3 défis de maîtrise en une descente | any | — | ★ scarf « Lanterne » |
| M09 | II | run | Réussir un double tour propre | any | — | |
| M10 | II | run | Ramasser les 5 éclats hauts d'un même passage | any | — | |
| M11 | II | run | Encaisser un combo ×3 | any | — | |
| M12 | II | run | Les falaises roses : 3 figures propres sur la voie haute | canyon | — | |
| M13 | II | run | Les jardins du ciel : ramasser 8 éclats de la voie basse | oasis | — | |
| M14 | II | run | Les arches de lune : 1500 m sans chute | ruins | — | ★ board « Laiton » |
| M15 | II | cumul | Voyage : trouver 4 souvenirs | any | Voyage | |
| M16 | II | run | Glisser sur 3 rebords différents | any | grind | |
| M17 | II | run | Planer 6 s au total | any | glide | |
| M18 | II | run | Franchir 6 obstacles sans les toucher | any | obstacles | |
| M19 | II | run | Réussir 3 figures de types différents | any | tricks | |
| M20 | III | run | Encaisser un combo ×4 | any | — | ★ trail « Braises » |
| M21 | III | run | Réussir un double tour qui se pose sur la voie haute | any | — | |
| M22 | III | run | 2500 m sans réception difficile ni chute | any | — | |
| M23 | III | run | Voie haute dans 4 actes de suite, avec une figure propre à chaque fois | any | — | |
| M24 | III | run | Se relever d'une chute puis réussir une figure propre en moins de 5 s | any | — | |
| M25 | III | run | Enchaîner glisse → figure → réception propre | any | grind | ★ outfit « Cartographe » |
| M26 | III | run | Planer par-dessus un obstacle | any | glide+obstacles | |
| M27 | III | run | Les jardins du ciel : encaisser ×3 deux fois | oasis | — | |
| M28 | IV | run | Encaisser un combo ×5 | any | — | ★ board « Nacre » |
| M29 | IV | run | Réussir un triple tour propre | any | — | ★ scarf « Encre de nuit » |
| M30 | IV | cumul | Encaisser ×3 dans chaque biome débloqué | per biome | — | ★ trail « Poussière d'étoiles » |

Declarative shape (evaluators: `count`, `max`, `streak`, `distinct`, `sequence`, `perBiome`):
```js
{ id: 'M11', tier: 2, scope: 'run', text: 'Encaisser un combo ×3',
  on: 'combo:bank', where: e => e.multiplier >= 3, eval: 'count', target: 1,
  biome: null, requires: [], reward: null, hint: 'Deux figures et deux éclats sans rester au sol.' }
```
Attainability notes (from Combo.js numbers): ×2 = 1 flip + 2 relics; ×3 ≈ 2 flips; ×5 needs ~6 flips each ≤ 2.8 s grounded → correctly tier IV. M06 20 m/s is reachable on long downhills (cap 28). All need QA playtest in each biome (Phase 7).

### 3.3 Unlockables (cosmetic only)
Existing rig parts: `Fitted travel coat`, `Sandboard` + `upper deck`, `Scarf` (currently tinted by level accent), trail pool (tetrahedra, level accent). v1 = tints/materials on these + trail colour/geometry. Named "outfits" are palette + optional small accessory (accessories need AssetAgent; palette-only first).

| Slot | Item | Source |
| --- | --- | --- |
| Scarf | S0 « Couleur du biome » (default, current behaviour) | default |
| | S1 « Fil d'aube » | Story: Chapter I |
| | S2 « Rose des falaises » | Level 2 |
| | S3 « Vert des sources » | Level 4 |
| | S4 « Indigo » | Level 6 |
| | S5 « Lanterne » | Mission ★ M08 |
| | S6 « Ivoire » | Level 9 |
| | S7 « Aurore » | Story: Chapter V |
| | S8 « Encre de nuit » | Mission ★ M29 |
| | S9 « Cuivre » | Level 13 |
| | S10 « Soie de lune » | Level 17 |
| Board | B0 « Planche du village » | default |
| | B1 « Grès » | Story: Chapter II |
| | B2 « Cèdre clair » | Level 3 |
| | B3 « Laiton » | Mission ★ M14 |
| | B4 « Obsidienne » | Level 11 |
| | B5 « Nacre » | Mission ★ M28 |
| | B6 « Sablier » | Level 19 |
| Trail | T0 « Sable » (current) | default |
| | T1 « Lucioles » | Story: Chapter III |
| | T2 « Pétales » | Level 7 |
| | T3 « Braises » | Mission ★ M20 |
| | T4 « Poussière d'étoiles » | Mission ★ M30 |
| | T5 « Souvenirs » | Story: all 15 memories |
| | T6 « Aube nouvelle » | Achievement « Voyageur accompli » (level 20) |
| Outfit | O0 « Manteau de route » | default |
| | O1 « Veilleuse » | Story: Chapter IV |
| | O2 « Caravanière » | Level 5 |
| | O3 « Cartographe » | Mission ★ M25 [H2] (fallback: Level 10 if grind is not shipped) |
| | O4 « Ysé — la clochette » | Story: ending |
| | O5 « Enfant du vent » | Level 15 |
| | O6 « Répertoire » | Achievement « Répertoire » [H2] |
| Titles | Carnet titles (text under the name): « Guetteur », « Passeur », « Pisteur », « Veilleur », « Horizon » | Levels 8, 12, 14, 16, 18 (Level 10 = « Cartographe » title if O3 is earned by M25) |

Rules: every slot has a default equal to today's look; rewards are previewed; nothing is exclusive to time, luck or multiplayer. Achievement rewards: « Sans une chute » → none extra (XP only) or palette variant later; kept deliberately few so achievements feel like recognition, not a checklist.

### 3.4 Achievements (20)
| ID | Name | Condition | XP | Hidden |
| --- | --- | --- | --- | --- |
| A01 | Premier envol | First clean flip | 50 | |
| A02 | Deux fois le ciel | Clean double flip | 50 | |
| A03 | Vertige tranquille | Clean triple flip | 100 | |
| A04 | Fil tendu | Bank ×3 | 50 | |
| A05 | Constellation | Bank ×5 | 100 | |
| A06 | Sans une chute | 1500 m in one run without difficult landing or wipeout | 100 | |
| A07 | Chemin des crêtes | Skyway in 5 consecutive acts of one run | 50 | |
| A08 | Chemin des creux | Lower route in 5 consecutive acts, all low éclats taken | 50 | |
| A09 | Quatre horizons | Best ≥ 2000 m in each of the 4 original biomes (retroactive from legacy bests) | 100 | |
| A10 | Maîtrise des mondes | All 3 mastery goals in one run, in each of the 4 biomes | 100 | |
| A11 | Relevé | Wipeout then clean flip within 5 s | 50 | |
| A12 | Pas de côté | Keep the lower route and land a clean flip inside the lower passage | 50 | |
| A13 | Le vent se lève | Finish Chapter I | 50 | |
| A14 | Voyage accompli | See the ending | 100 | |
| A15 | Mémoire entière | All 15 memories | 100 | |
| A16 | Silence | 10 min cumulative in Zen | 50 | ✓ (revealed after) |
| A17 | Fil d'argent | Grind 40 m continuously | 50 | [H2] |
| A18 | Porté par le vent | One glide ≥ 8 s | 50 | [H2] |
| A19 | Répertoire | Land every trick type at least once | 100 | [H2] |
| A20 | Voyageur accompli | Reach level 20 | 0 | |

Achievements and level-ups are **shown on the result card**, never interrupting a run (mission completion alone gets a quiet in-run notice).

### 3.5 Biome unlock rules (Libre / Zen)
| Biome | Unlocked by (any) |
| --- | --- |
| L'aube des dunes | always |
| Les falaises roses | Voyage Chapter I **or** 1200 m in one run in L'aube des dunes |
| Les jardins du ciel | Chapter II **or** 1200 m in one run in Les falaises roses |
| Les arches de lune | Chapter III **or** 1200 m in one run in Les jardins du ciel |
| L'aube retrouvée | Seeing the ending (story-exclusive; spoiler) |

- **Grandfathering**: any legacy `journey-best-<id>` > 0 unlocks that biome and all earlier ones.
- ⚙ « Ouvrir tous les horizons » (confirm dialog): unlocks the four original biomes in Libre/Zen immediately; does not grant items, XP or chapters. Accessibility/respect first.
- Locked card shows the two paths in one line; never a padlock without a reason.
- Level JSON `difficulty` keeps ordering; unlock data lives in the catalog, not in level JSON (server contract unchanged).

### 3.6 Save data (localStorage, versioned)
Single key **`horizons-save`** (JSON, ~3–6 KB). Volumes stay on existing `journey-volume-*` keys (Razor-owned, untouched).
```json
{
  "v": 1,
  "seed": 2654435761,
  "createdAt": "2026-09-25T20:00:00.000Z",
  "updatedAt": "2026-09-25T20:12:00.000Z",
  "profile": { "name": "Voyageur", "xp": 0, "level": 1, "stars": 0 },
  "unlocks": { "biomes": ["aube-des-dunes"], "openAll": false },
  "story": {
    "chapters": { "ch1": { "done": false, "memories": [false, false, false], "runs": 0 } },
    "endingSeen": false, "epilogueSeen": false
  },
  "libre": {
    "best": { "aube-des-dunes": 0 },
    "bestCombo": { "aube-des-dunes": 0 },
    "masteryAll": { "aube-des-dunes": false }
  },
  "missions": {
    "active": [ { "id": "M01", "progress": 0, "idleRuns": 0 } ],
    "done": [], "echoes": [], "draws": 0, "backOfQueue": []
  },
  "achievements": { "A01": 1727294400000 },
  "cosmetics": {
    "owned": ["S0", "B0", "T0", "O0"],
    "equipped": { "outfit": "O0", "board": "B0", "scarf": "S0", "trail": "T0" },
    "unseen": []
  },
  "stats": { "runs": 0, "distance": 0, "playSeconds": 0, "zenSeconds": 0, "flips": 0,
             "wipeouts": 0, "bestComboMultiplier": 0, "memories": 0 },
  "options": { "showScoreInVoyage": false, "quietNotices": false }
}
```
Migration & safety (`SaveStore.js`, storage injected for tests):
1. **v0 → v1** (no `horizons-save`): for each id in the level **manifest** (never scan all keys), read `journey-best-<id>` → `libre.best`; grandfather unlocks; evaluate retroactive achievements (A09); `seed` from `crypto.getRandomValues`. Status `migrated`.
2. **Mirror** `libre.best[id]` back to `journey-best-<id>` for two releases (rollback safety), then drop.
3. `migrations = { 1: s => to2(s), ... }` applied while `save.v < CURRENT`. A **newer** `v` than known (downgrade) → read-only in-memory session, never overwrite; UI shows « progression en lecture seule ».
4. Parse error / invalid shape → copy raw string to `horizons-save-backup-<ts>` (keep last 1), start fresh + legacy migration, status `recovered`.
5. `sanitize()` on load: clamp numbers, drop unknown ids, ensure defaults owned/equipped, recompute `level` from `xp` (xp is truth).
6. Storage unavailable (private mode / disabled) → in-memory, status `unavailable`, discreet notice in Carnet.
7. Writes: debounced (≥ 1 s) at run end, mission/chapter/memory/achievement completion, equip, swap, option change; flush on `pagehide`/`visibilitychange:hidden`. Never per frame.

### 3.7 Anti-frustration and anti-predatory rules (acceptance criteria)
1. No failure state in any mode; chapters always completable; memories optional and re-attemptable.
2. No timers, dailies, streaks, expiring or missable content; no currency, no shop, no randomised rewards.
3. Rewards are cosmetic and previewed; skill ceiling identical for all players.
4. Missions: free unlimited swap, hints after 3 idle runs, scope clearly labelled, completed progress never lost (commit+save on completion).
5. Distance XP capped (80/run); XP not derived from raw score; Zen grants nothing and tracks nothing visible.
6. Biomes: two unlock paths + grandfathering + « Ouvrir tous les horizons ».
7. In-run interruptions: only mission completion, as a priority-0 notice, max one progression notice per 4 s, never over landing/combo notices. Level-ups/achievements/unlocks → result card.
8. XP/levels/items never removed; "Nouveau voyage" resets only story.
9. No mission requires more than one good run, or 3 runs for cumulative ones (M30 is the explicit exception, per biome).
10. Timing demands never stricter than existing Combo/landing windows.

---

## 4. Hooks and state ownership

### 4.1 Ownership
| Concern | Owner | Notes |
| --- | --- | --- |
| Run state (x, speed, score, combo, mastery, wipeout) | Simulation (runtime, `state`) | Unchanged. Progression never mutates it. |
| Chapter definitions (acts, beats, memories, destination) | `Chapters.js` (pure data) consumed by Simulation | Simulation decides beats/arrival; Progression only hears `chapter:*`. |
| Meta state + persistence | `Progression.js` (pure) + `SaveStore.js`, driven by `runtime/ProgressionBridge.js` | **Single source of truth, in JS.** |
| Meta UI | Razor (`Journey.razor` + future components) | View + commands only; receives snapshots via `UpdateMeta(json)`; never writes `horizons-save`. |
| Volumes | Razor (unchanged) | |
| Cosmetic rendering | `Rider.js` / `Particles.js` via bridge-provided equipped ids at rider creation | |

### 4.2 Event bus (`wwwroot/js/journey/runtime/EventBus.js`)
Fits the runtime split pattern (modules receive `state` explicitly): create once in `State.js` as `state.events`.
```js
export const EVENTS_VERSION = 1;
export function createEventBus() {
  const map = new Map();                     // type -> Set<fn>
  return {
    on(type, fn) { (map.get(type) ?? map.set(type, new Set()).get(type)).add(fn); return () => map.get(type)?.delete(fn); },
    emit(type, payload) {                    // synchronous, after the simulation mutation
      for (const key of [type, '*']) for (const fn of map.get(key) ?? []) {
        try { fn(payload, type); } catch (error) { console.error(error); }   // a listener can never break step()
      }
    },
    clear() { map.clear(); }
  };
}
```
Contract: emitted only on **discrete** events (never per frame); payloads are small plain objects, treated read-only by listeners; listeners must not call back into Simulation; order within one step is fixed (below). `'*'` is for the debug recorder (`?debug` → last 50 events in the snapshot) and tests.

### 4.3 Events Simulation must emit (all carry `t` run seconds and `x`)
| Event | Payload | Emitted at (today's code) |
| --- | --- | --- |
| `run:start` | `{mode, levelId, chapterId?}` | `start()` after reset |
| `run:pause` / `run:resume` | `{}` | `togglePause()` |
| `run:end` | `{reason:'quit'|'arrival'|'dispose', distance, score, coins, seconds, mastery, bestBank:{multiplier, points}}` | `endRun()` after final bank / chapter arrival |
| `landing` | `{kind:'clean'|'ordinary'|'difficult'|'wipeout', route, turns, airTime, enteredSkyway}` | every resolved landing (l.880–923) — emitted **first** |
| `trick` | `{kind:'flip'|… [H2], turns, route, multiplier}` | clean trick landing, after `extendCombo` |
| `wipeout` | `{lost:{points, multiplier, links}}` | `startWipeout()` |
| `combo:bank` | `{points, multiplier, links, tricks}` | `tickCombo` bank (l.996) and `endRun` bank |
| `combo:lost` | `{points, multiplier, links, cause:'difficult'|'wipeout'}` | difficult branch / wipeout |
| `pickup` | `{kind:'guide'|'low'|'high'|'level'|'memory', route, points, inChain}` | pickup loop (l.955–992) |
| `route:enter` | `{route:'skyway'|'ground', act, via:'ramp'|'landing'|'keptLow'}` | routeDecision / skyway landing / fork passed low |
| `distance` | `{meters}` every 100 m | step, integer crossing (cheap) |
| `act:enter` | `{index, name, variant}` | act change (l.1011) |
| `milestone` | `{meters, bonus}` | l.1003 |
| `mastery:complete` | `{flag, bonus}` | `completeMastery` |
| `speed:peak` | `{speed}` when crossing 16/20/24 m/s upward | step (for M06, cheap threshold) |
| `grind:start` / `grind:end` | `{surface, length, clean}` | [H2-mech] |
| `glide:start` / `glide:end` | `{seconds, distance}` | [H2-mech] |
| `obstacle:clear` / `obstacle:hit` | `{kind, method}` | [H2-mech] |
| `chapter:beat` | `{chapterId, beat}` | beat crossing |
| `chapter:end` | `{chapterId, memories:[bool×3], seconds}` | arrival complete (before `run:end`) |

Order inside one step: `landing` → `trick`|`wipeout`|`combo:lost` → `route:enter` → `pickup`* → `combo:bank` → `distance`/`milestone`/`act:enter`/`chapter:*`.

Progression → UI (emitted by the bridge, not by Simulation): `progression:mission` (quiet notice text), and at run end a report consumed by Razor.

### 4.4 `Progression.js` (pure, Node-testable, mutating like `Combo.js`)
```js
export function xpForLevel(level); export function levelForXp(xp);
export function createModel(save, catalog);                 // sanitized save -> model
export function beginRun(model, { mode, levelId, chapterId });   // resets run accumulators; mode 'zen' => inert
export function applyEvent(model, type, payload);           // -> effects[] ({kind:'missionProgress'|'missionComplete'|'achievement'|'memory', ...})
export function finishRun(model, summary);                  // -> { effects, report: { xp:{distance,mastery,combo,missions,chapter,memories,achievements}, levelBefore, levelAfter, unlocks[], newMissions[] } }
export function drawMissions(model); export function swapMission(model, slot);
export function equip(model, slot, id);                     // validates ownership
export function unlockedBiomes(model); export function setOption(model, key, value);
export function toSave(model);                              // plain JSON for SaveStore
```
`ProgressionCatalog.js`: frozen data (XP curve constants, missions, achievements, cosmetics, unlock rules, chapter reward map). `ProgressionBridge.js` (runtime): subscribes to `state.events`, calls the pure functions, schedules `SaveStore` writes, pushes `UpdateMeta` snapshots, exposes module exports for Razor commands: `getMeta()`, `startRun({mode, levelId, chapterId})` (wraps existing `start(name)`, which stays backward-compatible), `swapMission(slot)`, `equip(slot,id)`, `setOption(key,value)`, `resetStory()`.

---

## 5. UI needs (handoff to UiAgent, coordinate with presentation.md [H2-pres])

Screens: title; main menu (5 entries + ⚙); Voyage chapter map (5 nodes on a horizon line, beacons lit, memories x/3); chapter intro card (numeral + title, fades in ≤ 1.5 s, no button); chapter end card (arrival line, memory silhouettes, XP, unlock reveal, CONTINUER / REJOUER / MENU); ending + credits (skippable after first view); Libre biome grid with lock hints + best + 3 mission cards (swap button, ★ preview, hint); Zen biome grid; results card per mode (Libre: distance/record/score/combo/mastery + XP breakdown bar + missions progress + new draws + unlocks; Zen: optional « N min · M m »); Carnet (level ring, étoiles, achievements with hidden placeholders, memories gallery, stats); Atelier (4 slots, owned/locked with source text, live canvas preview); ⚙ additions (name, « Ouvrir tous les horizons », « Afficher les points en Voyage », « Notifications discrètes », « Nouveau voyage »).

HUD: Libre — existing + one-line mission tracker (last progressed mission, fades after 3 s; all three on pause card). Voyage — destination thread, beacon glyphs, memory dots, combo pill, éclats; no metres/score by default. Zen — none (auto-hiding pause on pointer move/touch; Escape still pauses). Quiet in-run notice: `◇ MISSION · <text>` priority 0.

Interop: new `[JSInvokable] UpdateMeta(string json)` (menu snapshot, result report); in-run tracker via `UpdateMission(string text, int progress, int target)` only on change. Do **not** extend the 16-param `Update`.

---

## 6. Implementation phases and file ownership

| Phase | Content | Owner(s) | Files | Depends |
| --- | --- | --- | --- | --- |
| P0 | This doc + mechanics.md event names aligned; GameDirector validation → `vision.md`/`decisions.md` | ProgressionAgent, GameDirector | `.opencode/notes/research/*` | — |
| P1 | `EventBus.js`; Simulation emits §4.3 (existing mechanics only), behaviour identical; debug recorder | runtime owner (H2-000) | `runtime/EventBus.js`, `runtime/State.js`, Simulation module | H2-000 split |
| P1.5 | **Zen mode** (mode param, HUD subtraction, music clamp, no notices) — smallest, highest value | runtime owner + UiAgent + MusicAgent | Simulation/Hud modules, `Journey.razor`, CSS, `Music.js` (clamp API) | P1 |
| P2 | `Progression.js`, `ProgressionCatalog.js`, `SaveStore.js` + `tests/journey-progression.test.mjs`, `tests/journey-save.test.mjs` | ProgressionAgent (new files only; parallel-safe) | new files | event contract frozen |
| P3 | `ProgressionBridge.js`; menus, Libre locks, missions, results report, Carnet, migration live | ProgressionAgent (bridge) + UiAgent (Razor/CSS) | `runtime/ProgressionBridge.js`, `Journey.razor` (+ components), CSS; `package.json` test script by GameDirector | P2 |
| P4 | Voyage: `Chapters.js` + tests; arrival envelope + brake; beats presentation; memories placement; finale JSON (client+server parity); bell SFX; beacons; ending | WorldGen + Physics (envelope, brake), LevelDesign (memories), Env/Art (finale palette, beacons), AudioAgent/MusicAgent (bell, stings), UiAgent (cards), VfxAgent (éclats to sun) | `Chapters.js`, `WorldSequence.js`, Simulation, `Landmarks.js`, `Environment.js`, `Sfx.js`, `Music.js`, `journey-levels/aube-retrouvee.json` ×2, `BIOME_KINDS` | P1, P3 |
| P5 | Cosmetics applied (coat/board/scarf tints, trail colour/geometry), Atelier preview | AnimationAgent/AssetAgent + ArtDirection | `Rider.js` (options param), `Particles.js`, bridge | P3 |
| P6 | [H2-mech] missions/achievements enabled per feature flag as mechanics ship | ProgressionAgent | catalog only | mechanics.md |
| P7 | QA: every mission attainable in each biome, migration with real legacy keys, corrupted/private storage, Zen inertness, chapter timing on mobile | QaAgent, TechnicalQaAgent, PerformanceAgent | `.opencode/notes/*` | each phase |

Serialization: Simulation/runtime edits (P1, P1.5, P4 envelope/brake) stay single-owner; `Journey.razor` single-owner UiAgent; catalog/pure modules parallel-safe.

Tests to write (P2/P4): XP curve table and level boundaries; distance cap; combo XP highest-only; Zen inert (no XP, no mission progress, only zenSeconds); mission evaluators (count/max/streak/distinct/sequence/perBiome) from recorded event sequences; draw determinism and diversity constraints; swap; idempotency (duplicate events after completion don't double-reward); retroactive achievement from legacy bests; unlock rules incl. grandfathering/openAll; migration v0→v1, unknown future version read-only, corrupted JSON backup, storage throwing; sanitize; chapter beats fire once, arrival position, memory reachability; client/server parity for the finale JSON (existing levels test).

---

## 7. Risks
| Risk | Mitigation |
| --- | --- |
| Existing players find biomes locked | Grandfather from legacy bests; Libre pre-selected; « Ouvrir tous les horizons ». |
| Dual state Razor/JS drifts | JS single owner; Razor view-only via `UpdateMeta`; no second storage writer. |
| `Update` 16-param signature grows further | Separate channels; reject new positional params. |
| XP inflation / AFK distance | No raw-score XP; 80 XP distance cap; combo XP highest-only. |
| Missions impossible or unclear (esp. H2 mechanics) | Feature flags, tier gating, hints, free swap, P7 attainability QA per biome. |
| Notification clutter harms contemplation | One quiet in-run notice type, rate-limited, lowest priority; rest on result card; « Notifications discrètes » option. |
| Finite chapter needs terrain/speed changes near deterministic seams | Envelope applied only in the last 40 m of the final act (seam relief already 0); brake is mode-specific; pure tests. |
| Story tone/spoilers | Max one line per chapter; finale biome story-exclusive; Libre never shows chapter text. |
| Save corruption / private mode / downgrade | Backup, sanitize, read-only on unknown version, in-memory fallback, legacy mirror for rollback. |
| Cosmetic scope creep (new GLBs) | v1 palettes/tints only; accessories as a later AssetAgent task. |
| Scarf override breaks biome palette cohesion / screenshot review | Default scarf = biome accent; ArtDirection review of every tint in all biomes. |
| Players expect others to see cosmetics | State "local only" in Atelier; presence payload change is a later server task. |
| Chapter length feels short/long | Acts per chapter are data; tune after playtest. |
| Event emission accidentally changes gameplay | Emit after mutations, listeners try/caught, no re-entry; debug recorder + existing test suites must stay green. |

---

## 8. Agent log (mirror for `.opencode/notes/agents/progression.md`; not written there per task instruction "write only this file")

Task: H2-002 — design progression/meta (missions, level, cosmetic unlocks, progressive biomes, achievements), Voyage story mode with ending and post-game, Zen mode; event hooks and save schema.
Changes: created `.opencode/notes/research/progression-story.md` (this doc). No code changed.
Files modified: `.opencode/notes/research/progression-story.md` only.
Dependencies: GameDirector validation; `.opencode/notes/research/mechanics.md` (event names/flags for grind, glide, tricks, obstacles); H2-000 runtime split (`runtime/State.js` exists — bus goes in `state.events`); UiAgent/presentation.md for screens; Physics/WorldGen for arrival envelope; Audio/Music for bell and Zen clamp; ArtDirection/Env for finale and tints; TechnicalQa for finale level parity.
Tests performed: none (docs only). Audit read: `Journey.razor`, `Journey.razor.js` (step/endRun/saveBest/updateHud/pickups), `Combo.js`, `WorldSequence.js`, `Rider.js`, level JSONs + manifest, `runtime/*`, `.opencode/notes/{architecture,decisions,backlog}.md`, `.opencode/notes/agents/{progression,gameplay}.md`.
Potential regressions (once implemented): locked biomes for new players; notification clutter; XP/score confusion; save migration bugs; chapter arrival physics near seams.
Remaining work: GameDirector decision on finale option A/B and chapter lengths; freeze event contract with mechanics.md; phases P1–P7; update `.opencode/notes/agents/progression.md` and backlog statuses.
