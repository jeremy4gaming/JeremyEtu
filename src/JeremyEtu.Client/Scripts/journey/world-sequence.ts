// Deterministic visual acts: each five-act phrase visits every mood once.
// Pure functions keep distant chunks identical regardless of loading order.
// The implementation is split under world-sequence/; this file keeps the entry point.
export type {
    BiomeKind,
    Chasm,
    DeckGap,
    Fork,
    Layout,
    LayoutSource,
    Obstacle,
    Relic,
    TerrainPhrase,
    TravelProfile,
} from './world-sequence/types.ts';
export {
    ACT_LENGTH,
    RIDER_FOOT,
    SKYWAY_END,
    SKYWAY_RAMP,
    SKYWAY_START,
    STEP,
    WIND_HEAD_MAX,
} from './world-sequence/constants.ts';
export { hash, seedFromString } from './world-sequence/noise.ts';
export { biomeKind, journeyRelief, rewardOffset, worldAct } from './world-sequence/biome.ts';
export { actLayout, authoredLayout, forkAt, forkOfAct, gapAt } from './world-sequence/layout.ts';
export { skywayHeight, skywayProfileHeight } from './world-sequence/deck.ts';
export { landingRoute, routeDecision } from './world-sequence/route.ts';
export {
    FLOW,
    GRAVITY,
    SPEED_CAP,
    VOYAGE_FLOW,
    ZEN_FLOW,
    airGravity,
    landingSpeed,
    nextTravelSpeed,
    speedCap,
    travelProfile,
} from './world-sequence/travel.ts';
export {
    CREST_EARLY,
    CREST_LATE,
    FACE_LOOKBACK,
    JUMP_LOOKAHEAD,
    PERFECT_SPEED,
    isCrestRelease,
    launchAheadSlope,
    launchSpeed,
    launchVelocity,
} from './world-sequence/launch.ts';
