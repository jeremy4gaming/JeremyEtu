// Seeded plan of a level: a cached generator of acts, whatever the order in which they are read.
import type { RunMode } from '../run-mode.ts';
import { ACT_LENGTH, biomeKind, hash, legacyLayout, travelProfile } from '../world-sequence.ts';
import { required } from '../../shared/required.ts';
import { INTRO_SLOPE_H, TERRAIN_STYLES } from './constants.ts';
import { buildAct, difficultyOf } from './acts.ts';
import { evalKnots, introHeight } from './heights.ts';
import { clamp } from './math.ts';
import type { ActRecord, Level, PlanContext, TerrainPlan } from './types.ts';

// Original level + seed + mode → plan. An act only depends on the seed, its index, the biome and the mode; 64 of them
// are kept in a ring.
export function createPlan(base: Level, seed: number, mode: RunMode): TerrainPlan {
    const kind = biomeKind(base.id);
    const style = TERRAIN_STYLES[kind] ?? required(TERRAIN_STYLES['desert'], 'TERRAIN_STYLES.desert');
    const profile = travelProfile(mode);
    const offset = clamp(((base.difficulty ?? 1) - 1) * 0.07, 0, 0.3);
    const phaseA = hash(7, seed) * Math.PI * 2,
        phaseB = hash(11, seed) * Math.PI * 2;
    const introEnd = introHeight(base, ACT_LENGTH);
    const introSlope =
        (introHeight(base, ACT_LENGTH + INTRO_SLOPE_H) - introHeight(base, ACT_LENGTH - INTRO_SLOPE_H)) /
        (2 * INTRO_SLOPE_H);
    const ctx: PlanContext = {
        base,
        seed,
        mode,
        kind,
        style,
        profile,
        zen: mode === 'zen',
        libre: mode === 'libre',
        voyage: mode === 'voyage',
        offset,
        phaseA,
        phaseB,
        introEnd,
        introSlope,
    };
    const records: (ActRecord | undefined)[] = Array.from({ length: 64 });

    function record(act: number): ActRecord {
        const slot = act & 63;
        const hit = records[slot];
        if (hit !== undefined && hit.act === act) return hit;
        const built: ActRecord =
            act === 0
                ? { act, layout: legacyLayout(base, 0, difficultyOf(ctx, 0)), knots: null, count: 0 }
                : buildAct(ctx, act);
        records[slot] = built;
        return built;
    }
    function actPlan(act: number) {
        return record(Math.max(0, Math.floor(act))).layout;
    }
    function height(x: number) {
        if (x < ACT_LENGTH) return introHeight(base, x);
        const built = record(Math.floor(x / ACT_LENGTH));
        return evalKnots(built.knots as Float64Array, built.count, x);
    }
    // Knots of a generated act (tests, tools): [x, y, slope] × n, read-only by contract.
    function knots(act: number) {
        return act >= 1 ? record(Math.floor(act)).knots : null;
    }
    return Object.freeze({
        seed,
        mode,
        kind,
        actPlan,
        height,
        difficulty: (act: number) => difficultyOf(ctx, act),
        knots,
    });
}
