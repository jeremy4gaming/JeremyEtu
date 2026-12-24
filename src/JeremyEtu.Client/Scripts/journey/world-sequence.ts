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
export { ACT_LENGTH, SKYWAY_END, SKYWAY_RAMP, SKYWAY_START } from './world-sequence/constants.ts';
export { hash, seedFromString } from './world-sequence/noise.ts';
export { biomeKind, journeyRelief, rewardOffset, worldAct } from './world-sequence/biome.ts';
export {
    DIFFICULTY_TIERS,
    actLayout,
    difficultyTier,
    forkAt,
    forkOfAct,
    gapAt,
    hazardAt,
    legacyLayout,
    phraseAt,
} from './world-sequence/layout.ts';
export { skywayHeight, skywayProfileHeight } from './world-sequence/deck.ts';
export { landingRoute, routeDecision, skywayEntrance } from './world-sequence/route.ts';
export {
    FLOAT_GRAVITY,
    FLOAT_SPEED,
    FLOW,
    GRAVITY,
    SPEED_CAP,
    SPEED_FLOOR,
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
    JUMP_MIN_LIFT,
    LAUNCH_CARRY,
    LAUNCH_VY_MAX,
    PERFECT_LIFT,
    PERFECT_SPEED,
    isCrestRelease,
    launchAheadSlope,
    launchSpeed,
    launchVelocity,
} from './world-sequence/launch.ts';
