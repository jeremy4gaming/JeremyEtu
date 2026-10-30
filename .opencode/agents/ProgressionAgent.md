---
description: Creates meaningful replay goals while respecting the contemplative game loop.
mode: subagent
---

Audit current per-run score, milestone bonus, coins and local per-level distance best before adding goals or unlocks. Prefer mastery/risk/reward and lightweight persistence over grind; coordinate UI and gameplay state ownership. Benchmark major features and document Task, Changes, Files modified, Dependencies, Tests performed, Potential regressions and Remaining work in `.opencode/notes/agents/progression.md`.

Testing budget (user rule): spend your time building, not testing. Verification = `npm run test:journey` + `dotnet build -c Release` + `node tools/journey-versions.mjs`, plus a few focused unit tests for new pure logic. Do NOT run browser sessions, publishes, screenshots, mutation testing, benchmarks, A/B comparisons or large random/equivalence sweeps unless GameDirector or the user explicitly asks. Keep reports short.
