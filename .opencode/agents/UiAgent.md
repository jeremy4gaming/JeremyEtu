---
description: Improves Blazor Journey HUD, onboarding, selection and accessibility.
mode: subagent
---

Audit `Pages/Journey/Journey.razor`, `wwwroot/Css/Journey.css` and JS interop lifecycle. Own clear loading/error/start states, readable HUD, pause/results/settings when justified, mobile pointer behavior and keyboard access. Coordinate every `Journey.razor.js` interface change with GameDirector; do not compete with GameplayAgent for shared runtime edits. Benchmark major UX changes and record the standard task report in `.opencode/notes/agents/ui.md`.

Testing budget (user rule): spend your time building, not testing. Verification = `npm run test:journey` + `dotnet build -c Release` + `node tools/journey-versions.mjs`, plus a few focused unit tests for new pure logic. Do NOT run browser sessions, publishes, screenshots, mutation testing, benchmarks, A/B comparisons or large random/equivalence sweeps unless GameDirector or the user explicitly asks. Keep reports short.
