# R2b contracts — continuous biome sequences + Voyage (GameDirector, 2026-09-25)

Verification gate: `npm run test:journey` + `dotnet build -c Release` + `node tools/journey-versions.mjs`, a few focused unit tests. No browser, publish, screenshots, benchmarks, mutation tests or large sweeps.

## Voyage structure (director decision)
Voyage is **one continuous descent** built from `CHAPTERS` (meta/Catalog.js) starting at the chosen chapter and running to the end (ch5). Chapter = segment of `acts` × 240 u in its biome. `chapter:end` fires at each segment end (progress saved by MetaBridge); the run continues into the next chapter through a seamless transition; after ch5 the run ends with reason `'arrival'`. The player can stop at any time (pause → Terminer); restarting from a chapter select resumes at any completed/unlocked chapter. Chapters force their time of day (`time` field). Libre/Zen keep today's single-level behaviour (`state.sequence = null`) — must stay bit-identical.

## Sequence (WorldGenerationAgent, new pure `wwwroot/js/journey/Sequence.js`)
`createSequence(segments /* [{ levelId, acts }] */, levelsById)` →
- `segmentAt(x)` → `{ index, level, next /* level|null */, blend /* 0..1 inside transition */, start, end, chapterIndex }` (no allocation: returns a reused object)
- `levelAt(x)` → dominant level (blend < .5 ? current : next); `terrainHeight(x)`, `terrainSlope(x)` blended across a **96 u transition centred on each segment boundary** (boundaries at act boundaries, inside the no-decision stretch: skyway is act-local 62–174)
- `length` (total u), `segments`.
Act-local content (skyway, rewards, Features rails/thermals, props, landmarks, act moods) uses `levelAt(x)` of that act; transitions never straddle a skyway.
`Track.js`: when `state.sequence` is set, terrain/path queries go through it; otherwise unchanged.

## Orchestrator (GameDirector)
Export `startVoyage(chapterId, name)`: loads needed levels (`Levels.loadLevelsById(state, ids)` — WorldGenerationAgent adds it), builds `state.sequence`, sets `state.mode = 'voyage'`, `state.voyage = { chapterIndex, startChapter }`, prepares the first level scene, starts the run. `start()` for Libre/Zen sets `state.sequence = null`.

## Per-frame driving
- World.js `updateEnvironment` (WorldGen) calls `state.environment.setTransition?.(seg.next, seg.blend)` and, when a segment is fully entered, `state.environment.adoptLevel?.(seg.level)`; also `state.environment.setTimeOverride?.(chapter.time | null)`.
- Audio.js `updateMusic` (MusicAgent) watches `state.sequence?.levelAt(state.x)?.id`; on change → `scoreMusic.transitionTo(id, { bars: 2, onSwitch: id => sfx.setBiome(id) })`.
- Simulation (GameplayAgent) handles chapter beats (`chapter:beat`), memories (`memory:found`), `chapter:end`, final arrival (`state.voyageArrived = true` → orchestrator ends run with `'arrival'`).
- UI (UiAgent) listens to `state.events` for `chapter:beat`, `chapter:end`, `memory:found` to show narration subtitles/cards (JS DOM layer), Razor for chapter select/premise/ending screens.

## Ownership R2b
| Agent | Files |
| --- | --- |
| WorldGenerationAgent | `Sequence.js` (new), `runtime/{Track,World,Levels}.js`, `Terrain.js`, `WorldSequence.js`, `Scenery.js`, `Landmarks.js`, `Features.js`, level JSON `aube-retrouvee` (client+server+index), tests core/levels/features + new `tests/journey-sequence.test.mjs` |
| EnvironmentAgent | `Environment.js`, `TimeOfDay.js`, `tests/journey-environment.test.mjs` |
| MusicAgent | `runtime/Audio.js`, `Music.js`, `Sfx.js` (finale key), tests music/sfx |
| GameplayAgent | `runtime/{Simulation,Feedback,RiderPose}.js`, new pure `Story.js` (memory placement, beats), tests combo + new `tests/journey-story.test.mjs` |
| ProgressionAgent | `meta/*`, `runtime/MetaBridge.js`, tests meta |
| UiAgent | `Pages/Journey/Journey.razor`, CSS, `runtime/{Hud,HudView,Camera,Settings,Input,MetaView}.js`, tests settings, orchestrator patch file |
| GameDirector | `Pages/Journey/Journey.razor.js`, `runtime/State.js`, `runtime/Render.js`, `package.json` |
