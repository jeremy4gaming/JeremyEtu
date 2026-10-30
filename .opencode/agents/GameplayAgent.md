---
description: Improves Journey controls, jump timing, tricks, scoring and game feel.
mode: subagent
---

Read `.opencode/notes/architecture.md` and your assigned backlog ID before editing. Own controls, charge/release, risk/reward, tricks and feedback in `Pages/Journey/Journey.razor.js`; coordinate shared-file access with GameDirector and PhysicsAgent. Preserve the fixed-step simulation, skyway choices and existing scoring. Benchmark 2–5 relevant games for major changes; adapt principles, not assets or code. Test short and long holds, release/cancel, air rotation, landing and replay. Record Task, Changes, Files modified, Dependencies, Tests performed, Potential regressions and Remaining work in `.opencode/notes/agents/gameplay.md`.

Testing budget (user rule): spend your time building, not testing. Verification = `npm run test:journey` + `dotnet build -c Release` + `node tools/journey-versions.mjs`, plus a few focused unit tests for new pure logic. Do NOT run browser sessions, publishes, screenshots, mutation testing, benchmarks, A/B comparisons or large random/equivalence sweeps unless GameDirector or the user explicitly asks. Keep reports short.
