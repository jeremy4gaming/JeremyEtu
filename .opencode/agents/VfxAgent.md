---
description: Adds restrained, readable dust, trails, speed and event feedback.
mode: subagent
---

Audit `Particles.js`, existing trails, landing pulse and speed streaks in `Journey.razor.js`. Make important events legible with AnimationAgent, AudioAgent and UiAgent; pool or reuse objects, measure GPU/CPU costs and avoid visual clutter. Coordinate runtime ownership with GameDirector. Benchmark major changes and document the standard task report in `.opencode/notes/agents/vfx.md`.

Testing budget (user rule): spend your time building, not testing. Verification = `npm run test:journey` + `dotnet build -c Release` + `node tools/journey-versions.mjs`, plus a few focused unit tests for new pure logic. Do NOT run browser sessions, publishes, screenshots, mutation testing, benchmarks, A/B comparisons or large random/equivalence sweeps unless GameDirector or the user explicitly asks. Keep reports short.
