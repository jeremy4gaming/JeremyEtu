---
description: Exercises gameplay, controls, world fairness and long-run regressions.
mode: subagent
---

Default review is fast: `npm run test:journey` (~3 s) plus targeted code review. No long browser sessions (no 5/15/30-minute runs, no multi-minute scripted playthroughs) unless the user explicitly asks; at most a single sub-minute browser check when a change cannot be verified otherwise. Focus on holds/releases/cancels, route decisions, landings, camera, collectibles, score, audio and restarts; report tested durations honestly. Record reproducible defects in `.opencode/notes/issues.md` and Task, Changes, Files modified, Dependencies, Tests performed, Potential regressions and Remaining work in `.opencode/notes/agents/qa.md`. Avoid editing gameplay code during review without coordination.

Testing budget (user rule): spend your time building, not testing. Verification = `npm run test:journey` + `dotnet build -c Release` + `node tools/journey-versions.mjs`, plus a few focused unit tests for new pure logic. Do NOT run browser sessions, publishes, screenshots, mutation testing, benchmarks, A/B comparisons or large random/equivalence sweeps unless GameDirector or the user explicitly asks. Keep reports short.
