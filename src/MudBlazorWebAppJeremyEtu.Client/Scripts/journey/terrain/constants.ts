// Constantes et tables du terrain à graine : modes, styles de biome et réglages.
import type { TerrainStyle } from './types.ts';

export const TERRAIN_MODES = Object.freeze(['libre', 'voyage', 'zen']);
export const CALM_DISTANCE = 400;
export const RAMP_DISTANCE = 4800;
export const PIT_DEPTH = 7;
export const GAP_CLEAR_MARGIN = 0.35; // u of feet above the far lip ...
export const GAP_LAND_MARGIN = 1.2; // ... this far past it, on the guaranteed line
export const GAP_SAFETY = 0.75; // gap width ≤ this share of the guaranteed reach
export const GAP_MIN = 3;
export const GAP_MAX = 14;
export const HOLD_WIND = 0.22; // worst headwind in the guarantee (= Simulation.WIND_HEAD_MAX)
export const RELEASE_EARLY = 0.5; // u before the lip where the guaranteed line releases
export const ROCK_MAX_SLOPE = 0.45;
export const RIDER_FOOT = 0.45;
export const SIM_DT = 1 / 120;
export const INTRO_SLOPE_H = 1e-4;
export const EMPTY = Object.freeze([] as never[]);
export const NO_FORK = 0.2;
export const LAUNCH_LENGTH = 34;
export const FORK_APPROACH = 34; // u of gentle ground before a fork (guides, camera look-ahead)
export const ROLL_UP_SHARE = 0.4; // share of a pump hill's wavelength on its up-face
export const RECOVER_GRADE = 0.03; // recover zones descend at least this (slope gravity > friction)

// amp: relief scale; maxSlope at difficulty .6 (× .85–1.1); wave: pump hill
// wavelength range (u); drift: baseline wander; arch: deck arch; w: phrase weights.
export const TERRAIN_STYLES: Readonly<Record<string, Readonly<TerrainStyle>>> = Object.freeze({
    desert: Object.freeze({
        amp: 1,
        maxSlope: 0.8,
        wave: Object.freeze([19, 27]),
        drift: 1,
        arch: 4,
        w: Object.freeze({ roll: 3, kicker: 1.6, descent: 1.3, step: 0.6, table: 1, recover: 1 }),
    }),
    canyon: Object.freeze({
        amp: 1.25,
        maxSlope: 0.95,
        wave: Object.freeze([18, 26]),
        drift: 1.3,
        arch: 5,
        w: Object.freeze({ roll: 1.6, kicker: 2, descent: 1.6, step: 1.6, table: 0.8, recover: 0.8 }),
    }),
    oasis: Object.freeze({
        amp: 0.8,
        maxSlope: 0.65,
        wave: Object.freeze([22, 32]),
        drift: 0.8,
        arch: 4,
        w: Object.freeze({ roll: 3.4, kicker: 1, descent: 1, step: 0.3, table: 1.2, recover: 1.4 }),
    }),
    ruins: Object.freeze({
        amp: 0.95,
        maxSlope: 0.85,
        wave: Object.freeze([19, 26]),
        drift: 1,
        arch: 4,
        w: Object.freeze({ roll: 1.4, kicker: 1.2, descent: 0.8, step: 2.2, table: 1.6, recover: 1.2 }),
    }),
});
