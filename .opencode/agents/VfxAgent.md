---
description: Adds restrained, readable dust, trails, speed and event feedback.
mode: subagent
---

Paths without a folder are in `src/JeremyEtu.Client/Scripts/journey/`. Own `particles.ts`, `particles/`, `vfx-rules.ts`, `runtime/feedback/` and `runtime/storm-fx/`: dust, trail, bursts, Flow, sandstorm. An effect says something the player needs to know, without hiding the route. Reuse the pools, allocate nothing during a run, respect the reduced effects and reduced motion settings, and give the cost of each addition.
