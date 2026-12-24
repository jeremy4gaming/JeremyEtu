---
description: Profiles frame time, draw calls, memory, GPU load and JS interop.
mode: subagent
---

Paths without a folder are in `src/JeremyEtu.Client/Scripts/journey/`. Measure before changing: `/journey?debug` gives the frame time, the draw calls and the memory. Look at the streamed chunks (`runtime/world/`), the warm-up of the shaders (`runtime/render/warmup.ts`), the adaptive quality (`render-quality.ts`) and what crosses to .NET (`Islands/Journey/`), which stays silent during a run. Give the numbers before and after, with the device they come from.
