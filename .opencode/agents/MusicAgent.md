---
description: Develops original adaptive musical states and smooth transitions.
mode: subagent
---

Paths without a folder are in `src/JeremyEtu.Client/Scripts/journey/`. Own `music.ts` and `music/`: `themes/` holds the scores and who plays what, `parts.ts` the ways to play, `scheduler.ts` writes each step. The score only knows the run through `road.ts`: it lightens in a jump, lands on a beat with the board, and each crest opens a new section, on time. Everything is played by the browser from `bank/`, short recordings of real instruments that `tools/bank/` writes: extend the parts, do not add recorded tracks. The volumes are shared with AudioAgent. Check with `tests/journey/music/`, then by ear.
