// Horizons 2.0 Voyage story layout (pure, deterministic, R2b; LevelDesign).
// No DOM, audio or Three.js. Given the chapter sequence (meta/Catalog.js
// CHAPTERS mapped onto the Sequence segments) and a world adapter, it returns
// frozen world-x positions for the chapter beats, the chapter ends and three
// optional « souvenirs » per chapter placed on risky lines:
//   skyway  — above the upper deck, one hop above its rest height (route-aware)
//   cadence — past a rail end, on the arc of a hop taken in the last-joint window
//   thermal — near the exit of a thermal column, on the rising line of an open wing
//   crest   — high over the ground after the passage: a charged jump
// Every placement is derived from the same pure world queries Simulation uses,
// so it is reachable by construction (tests/journey-story.test.mjs replays the
// canonical lines). Act 0 of each chapter (seam/transition, teaching) stays free.
// world adapter: { ground(x) -> height, deck(x) -> skyway surface | null,
//                  features(globalAct) -> { rails, thermals } (Features.actFeatures),
//                  fork?(globalAct) -> WorldSequence.forkOfAct (Flow V2: forks move
//                  per act; without it the historical act-local 62–174 is assumed) }
// The implementation is split under story/; this file keeps the entry point.
export type {
    BeatPosition,
    ChapterBeat,
    GroundFn,
    Memory,
    MemoryKind,
    PlacedMemory,
    Story,
    StoryChapter,
    StoryChapterSpec,
    StoryFork,
    StoryRail,
    StoryThermal,
    StoryWorld,
    VoyageEntry,
} from './story/types.ts';
export { MEMORY_REACH_X, MEMORY_REACH_Y } from './story/constants.ts';
export { CREST_MEMORY_LIFT, CREST_TAP_MARGIN, chargedReach, tapCeiling } from './story/crest.ts';
export { cadenceArc, rollOffArc, wingLine } from './story/lines.ts';
export { memoryReach } from './story/reach.ts';
export { MEMORY_PLANS, placeMemories } from './story/memories.ts';
export { beatPositions, buildStory, voyageChapters } from './story/voyage.ts';
