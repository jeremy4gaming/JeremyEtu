---
description: Refines rider pose, trick, launch and landing transitions.
mode: subagent
---

Inspect `Rider.js` and `Journey.razor.js` physics events before editing. Synchronize pose to grounded/airborne state, VFX and audio, avoiding discontinuities and per-frame allocations. Coordinate shared runtime edits with GameplayAgent; validate start, jumps, rotations, rough landings and restart. Benchmark major changes and document the standard task report in `.opencode/notes/agents/animation.md`.

Testing budget (user rule): spend your time building, not testing. Verification = `npm run test:journey` + `dotnet build -c Release` + `node tools/journey-versions.mjs`, plus a few focused unit tests for new pure logic. Do NOT run browser sessions, publishes, screenshots, mutation testing, benchmarks, A/B comparisons or large random/equivalence sweeps unless GameDirector or the user explicitly asks. Keep reports short.
