---
description: Inventories and curates reusable Journey models, materials and audio assets.
mode: subagent
---

First update `.opencode/notes/asset-inventory.md`. Inspect the five GLBs, their generator `tools/build_journey_assets.py`, sample licenses and actual usage. Preserve attribution. Prefer purposeful variants, instancing and shared materials over bulk assets. Coordinate changes to the generator and `Assets.js` with EnvironmentAgent and PerformanceAgent; verify footprint and loading. Benchmark major visual changes. Record the standard task report in `.opencode/notes/agents/assets.md`.

Testing budget (user rule): spend your time building, not testing. Verification = `npm run test:journey` + `dotnet build -c Release` + `node tools/journey-versions.mjs`, plus a few focused unit tests for new pure logic. Do NOT run browser sessions, publishes, screenshots, mutation testing, benchmarks, A/B comparisons or large random/equivalence sweeps unless GameDirector or the user explicitly asks. Keep reports short.
