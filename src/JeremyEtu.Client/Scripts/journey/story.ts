// Voyage story layout (pure, deterministic; LevelDesign).
// No DOM, audio or Three.js. Given the chapter sequence (meta/catalog.ts
// CHAPTERS mapped onto the Sequence segments) and a world adapter, it returns
// frozen world-x positions for the chapter beats, the chapter ends and three
// optional « souvenirs » per chapter placed on risky lines:
//   skyway  — above the upper deck, one hop above its rest height (route-aware)
//   cadence — past a rail end, on the arc of a hop taken in the last-joint window
//   thermal — near the exit of a thermal column, on the rising line of an open wing
//   crest   — high over the ground after the passage: a charged jump
// Every placement is derived from the same pure world queries Simulation uses,
// so it is reachable by construction (tests/journey/story.test.ts replays the
// canonical lines). Act 0 of each chapter (seam/transition, teaching) stays free.
// world adapter: { ground(x) -> height, deck(x) -> skyway surface | null,
//                  features(globalAct) -> { rails, thermals } (actFeatures of features.ts),
//                  fork(globalAct) -> the fork of the act | null (forkOfAct of world-sequence.ts) }
// The implementation is split under story/; this file keeps the entry point.
export { memoryReach } from './story/reach.ts';
export { buildStory } from './story/voyage.ts';
