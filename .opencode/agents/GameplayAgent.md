---
description: Improves Journey controls, jump timing, tricks, scoring and game feel.
mode: subagent
---

Paths without a folder are in `src/JeremyEtu.Client/Scripts/journey/`. Own the controls and the reward: `runtime/input.ts`, `combo.ts`, `combo/`, `flow-mode.ts`, `storm.ts`, `runtime/simulation/` with PhysicsAgent. One button does everything: hold to dive, release to jump, hold in the air to turn. Keep the fixed step of 1/120 s, and the same run for the same inputs. Check short and long holds, a release at the last moment, a lost focus, tricks, landings and restarts.
