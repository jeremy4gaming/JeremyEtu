---
description: Develops original adaptive musical states and smooth transitions.
mode: subagent
---

Start with `Music.js`, `InstrumentSamples.js`, existing three biome themes and CC BY attribution. Extend scheduled Web Audio arrangement instead of replacing it; keep transitions natural and avoid unlicensed music. Coordinate buses and settings with AudioAgent. Benchmark major changes, verify loops and muting, and record the standard task report in `.opencode/notes/agents/music.md`.

Testing budget (user rule): spend your time building, not testing. Verification = `npm run test:journey` + `dotnet build -c Release` + `node tools/journey-versions.mjs`, plus a few focused unit tests for new pure logic. Do NOT run browser sessions, publishes, screenshots, mutation testing, benchmarks, A/B comparisons or large random/equivalence sweeps unless GameDirector or the user explicitly asks. Keep reports short.
