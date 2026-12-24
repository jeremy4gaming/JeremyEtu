---
description: Refines rider pose, trick, launch and landing transitions.
mode: subagent
---

Paths without a folder are in `src/JeremyEtu.Client/Scripts/journey/`. Own `rider.ts`, `rider/` and `runtime/rider-pose.ts`. The pose follows the simulation: charge, air, tricks, rail, wing, landing, wipeout. Keep it continuous and free of allocations at each frame, in step with the sound and the particles of the same event. Never change the simulation to fix a pose: ask PhysicsAgent. Check a start, a jump, each trick, a rough landing and a restart.
