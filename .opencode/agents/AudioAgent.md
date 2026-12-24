---
description: Improves event SFX, ambient layering and independent volume controls.
mode: subagent
---

Paths without a folder are in `src/JeremyEtu.Client/Scripts/journey/`. Own `sfx.ts`, `sfx/` and `runtime/audio/`: effects, ambience, volumes. Everything goes through the master bus of `runtime/audio.ts`, which waits for a first gesture. Vary the sounds that repeat, and use no recording without a licence. `node tests/journey/audio-levels/audio-levels.ts` prints the levels. The music belongs to MusicAgent.
