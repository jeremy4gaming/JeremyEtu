// Gameplay geometry is independent of Three.js and the render loop so the same
// profile drives collisions, chunk meshes, and deterministic playtests.
//
// Implémentation : ./terrain/ (types, constantes, hauteurs, garantie, phrases,
// gouffre, rochers, reliques, actes, plan). Ce fichier garde les points d'entrée publics.
import { TERRAIN_MODES } from './terrain/constants.ts';
import { createPlan } from './terrain/plan.ts';
import type { Level } from './terrain/types.ts';

export type {
    TerrainPoint,
    Knots,
    ChasmGap,
    Rock,
    Relic,
    Crest,
    ActRecord,
    TerrainPlan,
    Level,
    TerrainStyle,
    HeightFn,
    HeightSequence,
    Launch,
    HolderRun,
    RockSpot,
    RelicSpot,
} from './terrain/types.ts';
export {
    GAP_CLEAR_MARGIN,
    GAP_LAND_MARGIN,
    GAP_SAFETY,
    GAP_MIN,
    GAP_MAX,
    RELEASE_EARLY,
    ROCK_MAX_SLOPE,
} from './terrain/constants.ts';
export { terrainHeight, terrainSlope } from './terrain/heights.ts';

// ===========================================================================
// Horizons 3.0 « Flow » V2 (WorldGenerationAgent): seeded procedural terrain.
//
// seededLevel(level, seed, mode) returns a frozen copy of an authored level
// with a `plan`. Act 0 stays the authored JSON profile (the intro and the
// title preview; its lap seam is made C1). Every later act is generated from
// (seed, act index, biome, mode) only — order-independent, cached — as a chain
// of cubic Hermite knots (x, y, slope): C1 by construction, O(log knots) per
// query. Acts meet at a knot (seeded baseline height, slope 0; act 1 starts on
// the intro's own height and slope at x = 240), so act, chunk and Voyage
// seams are continuous with continuous slope.
//
// Phrase library (designed for the V1 pump: hold in the dips, release at crests):
//   roll     1–4 pump hills (rhythm), short steep up-face (40 %), long down-face;
//            relic on a crest, rocks just past crests ('rhythm' = gentle, under a fork)
//   kicker   dip, steep up-face to a lip (slope ≤ .95·max), crest, long landing face
//   descent  long speed build (a mid knot keeps the grade even)
//   step     terrace, drop, run-out (ruins/canyon terraces; cairns mark generated edges)
//   table    up-face, flat top, down-face (jump the top, land on the face)
//   recover  flat zone, always ≥ 3 % downhill (never a flat that pins a slow rider)
//   chasm    Libre only: dip, kick to a lip, sheer void (pit 7 u), far lip crest,
//            down-face run-out. Width = min(target(difficulty), 75 % of what the
//            guaranteed line clears): a rider holding from the travel floor through
//            the approach (worst headwind) and releasing .5 u before the lip clears
//            the far lip by ≥ .35 u, 1.2 u past it (holderRun / holderLaunch).
//   launch   every act ends with a last dip and one short steep climb that crests
//            on the act seam (the next act starts downhill from that crest).
// Steering: each act runs downhill from its baseline to a seeded low point
// (Libre 4.5–8 u below, Zen / Voyage 5.5–6.5) by act-local 206, then the launch
// climbs back to the next baseline (bounded, ±~4 u: shadows and parallax stay
// valid). A cone around that line keeps every phrase end reachable. Biomes keep
// their character through amplitude, max slope, wavelength and phrase weights
// (TERRAIN_STYLES): canyon steep with steps, oasis gentle and rolling, ruins terraced.
//
// Forks: position (act-local start 56–92, length 84–136, end ≤ 184, Voyage ≤ 174;
// Libre forks drift earlier and shorter with difficulty, leaving room for chasms),
// arch and skew vary per act; Libre skips about one act in five (never two in a
// row, never before act 2). The lower route under the deck is gentle rhythm; the
// upper deck gets 1–2 gaps in Libre from difficulty .2 (fall = the lower line).
// Hazards: Libre full (chasms, rocks, pillars from act 2), Voyage gentle (at
// most one small rock per act, no chasm, no deck gap), Zen none.
// Difficulty: Libre calm for the first 400 m, then linear to expert over 4.8 km,
// plateau at 1 (variety continues: every roll stays seeded). Level `difficulty`
// adds a start offset ((d − 1) · .07, ≤ .3). Voyage .12 + .06/act (≤ .4), Zen .1.
// ===========================================================================

// Authored level + seed + mode → frozen seeded level (same fields, plus base,
// seed, mode, plan). Re-seeding a seeded level starts from its base.
export function seededLevel(level: Level | null | undefined, seed = 0, mode = 'libre') {
    const base = level?.base ?? level;
    if (!base?.terrain) return base;
    const run = (TERRAIN_MODES as readonly string[]).includes(mode) ? mode : 'libre';
    const value = seed >>> 0;
    return Object.freeze({ ...base, base, seed: value, mode: run, plan: createPlan(base, value, run) });
}
