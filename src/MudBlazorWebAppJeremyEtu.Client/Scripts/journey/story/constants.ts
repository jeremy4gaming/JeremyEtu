// Collection window around a memory (rider origin = surface + RIDER_FOOT).
// Slightly wider than a shard (0.7 × 1.25): a memory is a destination, not a test of pixels.
export const MEMORY_REACH_X = 0.9;
export const MEMORY_REACH_Y = 1.3;
export const MEMORIES_PER_CHAPTER = 3;
export const SKYWAY_MEMORY_LOCAL = 152; // after the deck's high shards, before the ramp down
export const SKYWAY_MEMORY_LIFT = 2.3; // above the deck rest: riding misses, any hop takes it
export const CADENCE_MEMORY_AFTER = 3; // u past the rail end
export const THERMAL_MEMORY_MIN_LIFT = 4; // above the ground rest
export const CANONICAL_SPEED = 11; // m/s of the reference lines
export const SIM_STEP = 1 / 120;
export const MIN_LOCAL = 12,
    MAX_LOCAL = 228; // keep clear of act seams
export const LAST_ACT_MAX_LOCAL = 188; // ... and of the chapter transition / arrival
