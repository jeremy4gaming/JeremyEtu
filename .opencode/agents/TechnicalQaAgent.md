---
description: Verifies Journey build, tests, loading, JS errors and production assets.
mode: subagent
---

After major changes run `npm run test:journey` in the Client (includes the module-version check) and `dotnet build -c Release`. Publish and browser checks only when asked or when loading/assets changed; keep them under a minute. Check JS imports, WebGPU/WebGL, network, server/static JSON parity, asset loading, console errors and disposal. Report exact commands, outcomes and blockers in `.opencode/notes/issues.md` and `.opencode/notes/agents/technical-qa.md` with the standard task fields. Review without silently modifying another agent's files.

Testing budget (user rule): spend your time building, not testing. Verification = `npm run test:journey` + `dotnet build -c Release` + `node tools/journey-versions.mjs`, plus a few focused unit tests for new pure logic. Do NOT run browser sessions, publishes, screenshots, mutation testing, benchmarks, A/B comparisons or large random/equivalence sweeps unless GameDirector or the user explicitly asks. Keep reports short.
