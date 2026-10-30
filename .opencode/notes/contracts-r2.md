# R2 contracts (GameDirector, 2026-09-25)

Verification gate for every agent: `npm run test:journey` + `dotnet build -c Release` + `node tools/journey-versions.mjs`, plus a few focused unit tests. No browser sessions, publishes, screenshots, mutation tests, benchmarks or big sweeps (user rule).

## Run mode
`state.mode`: `'libre' | 'zen' | 'voyage'` (default `'libre'`), set before `start()` via orchestrator export `setMode(mode)`. Zen gameplay rules (GameplayAgent, Simulation): no score/combo/mastery/milestone points, wipeout keeps speed floor but loses nothing, headwind effects off; HUD hides numbers (UiAgent).

## Events (ProgressionAgent contract v1, `.opencode/notes/agents/progression.md`)
`state.events` = `createEventBus()` from `meta/Events.js`, created in `createState`/orchestrator. Simulation emits per contract via `state.events?.emit(type, payload)` (payload includes `t`, `x`). Mechanics events `grind:*`, `glide:*`, `trick{kind:'grab'|'grind'|'cadence'}` emitted by GameplayAgent.

## Meta bridge (ProgressionAgent → `runtime/MetaBridge.js`)
`createMetaBridge(state, { onMeta, onNotice, storage })` → `{ startRun(mode, levelId), endRun() → report, snapshot(), swapMission(id), equip(slot, id), setFlag(name, on), dispose() }`. Subscribes to `state.events`; saves throttled (≤1/s, and on pagehide); `onMeta(snapshot)` throttled.

Orchestrator exports (GameDirector applies ProgressionAgent's patch): `setMode(mode)`, `getMeta()` → snapshot, `swapMission(id)`, `equipCosmetic(slot, id)`. Blazor callbacks: `OnMeta(snapshot)` (JSON, low frequency) and `OnRunSummary(summary)` gains `summary.meta` (report) at run end.

## Mechanics hooks for other agents
- Sfx event names (AudioAgent adds to `Sfx.js`): `grindStart`, `grindJoint {index, noteIndex}`, `cadence`, `grab`, `glideOpen`, `glideLoop {lift}` (returns handle or is short), `glideClose`, `thermalNear`.
- Rider (AssetAgent, `Rider.js` + `rider.glb`): rider group `userData.setWing(open: boolean, amount 0..1)`, `userData.setGrab(amount 0..1)`; no-ops if nodes are missing.
- Feature placement (GameplayAgent, new pure `wwwroot/js/journey/Features.js`): `railsInRange(level, x0, x1)`, `thermalsInRange(level, x0, x1)` deterministic; rendered pooled/instanced in `runtime/World.js`.

## Ownership R2a
| Agent | Files |
| --- | --- |
| GameplayAgent | `runtime/{Simulation,Feedback,RiderPose,World}.js`, `WorldSequence.js`, `Features.js` (new), `Combo.js`, tests core/combo/features |
| AudioAgent | `Sfx.js`, `tests/journey-sfx.test.mjs` |
| AssetAgent | `Rider.js`, `tools/build_journey_assets.py`, `models/journey/rider.glb`, `Assets.js` (GLB `?v=` only) |
| ProgressionAgent | `runtime/MetaBridge.js` (new), `meta/*`, `tests/journey-meta.test.mjs`, orchestrator patch file |
| UiAgent | `Pages/Journey/Journey.razor`, CSS, `runtime/{Hud,HudView,Camera,Settings,Input}.js`, orchestrator patch file |
| GameDirector | `Pages/Journey/Journey.razor.js`, `runtime/State.js`, `package.json`, version tool |
