// Deterministic visual acts: each five-act phrase visits every mood once.
// Pure functions keep distant chunks identical regardless of loading order.
// The implementation is split under worldsequence/; this file keeps the entry point.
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
} from './worldsequence/types.ts';
export { ACT_LENGTH, SKYWAY_END, SKYWAY_RAMP, SKYWAY_START } from './worldsequence/constants.ts';
export { hash, seedFromString } from './worldsequence/noise.ts';
export { biomeKind, journeyRelief, rewardOffset, worldAct } from './worldsequence/biome.ts';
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
} from './worldsequence/layout.ts';
export { skywayHeight, skywayProfileHeight } from './worldsequence/deck.ts';
export { landingRoute, routeDecision, skywayEntrance } from './worldsequence/route.ts';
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
} from './worldsequence/travel.ts';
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
} from './worldsequence/launch.ts';
