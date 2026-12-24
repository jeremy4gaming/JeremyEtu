import type { TrackRoute } from '../run-mode.ts';
import { ACT_LENGTH, biomeKind, hash, skywayHeight } from '../world-sequence.ts';
import { terrainHeight } from '../terrain.ts';
import type { Level as JourneyLevel } from '../terrain.ts';
import { fitRail } from './fit.ts';
import {
    FEATURE_SALT,
    NOTE_CONTOUR,
    RAIL_JOINT,
    RAIL_PLINTH_LEAD,
    SURFACES,
    THERMAL_HEIGHT,
    THERMAL_TELEGRAPH_MIN,
} from './tuning.ts';
import type { ActFeatures, FeatureGap, FeatureSource, Rail, RailFit, Thermal } from './types.ts';
import { required } from '../../shared/required.ts';

export const EMPTY: ActFeatures = Object.freeze({ rails: Object.freeze([]), thermals: Object.freeze([]) });

// Everything one act's placement reads and fills. `source` feeds the terrain,
// `level` the difficulty and the act's own skyway, `ground` the unblocked profile.
export interface ActContext {
    source: FeatureSource;
    level: JourneyLevel;
    globalAct: number;
    act: number;
    base: number;
    ruins: boolean;
    surface: string;
    ground: Float64Array;
    roll: (slot: number) => number;
    rails: Rail[];
    thermals: Thermal[];
}

interface RailMeta {
    slot: number;
    route: TrackRoute;
    surface: string;
    phase: number;
}

export function createActContext(
    source: FeatureSource,
    level: JourneyLevel,
    globalAct: number,
    act: number
): ActContext {
    const kind = biomeKind(level.id);
    const salt = FEATURE_SALT[kind];
    const base = globalAct * ACT_LENGTH;
    const ground = new Float64Array(ACT_LENGTH + 1);
    for (let i = 0; i <= ACT_LENGTH; i++) ground[i] = terrainHeight(source, base + i);
    return {
        source,
        level,
        globalAct,
        act,
        base,
        ruins: kind === 'ruins',
        surface: SURFACES[kind],
        ground,
        roll: (slot: number) => hash(act * 16 + slot, salt),
        rails: [],
        thermals: [],
    };
}

export function freezeAct(rails: Rail[], thermals: Thermal[]): ActFeatures {
    return Object.freeze({ rails: Object.freeze(rails), thermals: Object.freeze(thermals) });
}

function pushRail(
    ctx: ActContext,
    fit: RailFit | null,
    slot: number,
    route: TrackRoute,
    surface: string
): RailFit | null {
    if (fit) ctx.rails.push(makeRail(ctx.globalAct, fit, { slot, route, surface, phase: ctx.roll(9 + slot) }));
    return fit;
}

function makeRail(act: number, fit: RailFit, meta: RailMeta): Rail {
    const base = act * ACT_LENGTH;
    const length = fit.x1 - fit.x0;
    const x0 = base + fit.x0;
    const x1 = base + fit.x1;
    return Object.freeze({
        id: act * 8 + meta.slot,
        act,
        kind: 'rail',
        route: meta.route,
        surface: meta.surface,
        x0,
        x1,
        y0: fit.y0,
        y1: fit.y0 + fit.slope * length,
        slope: fit.slope,
        length,
        joints: Math.max(1, Math.floor((length - 0.5) / RAIL_JOINT)),
        phase: Math.floor(meta.phase * NOTE_CONTOUR.length),
        plinth: x0 - RAIL_PLINTH_LEAD,
        telegraph: RAIL_PLINTH_LEAD,
    });
}

export function makeThermal(ctx: ActContext, slot: number, center: number, widthRoll: number): Thermal {
    const width = 8 + widthRoll * 4;
    const from = Math.max(0, Math.floor(center - width / 2));
    const to = Math.min(ACT_LENGTH, Math.ceil(center + width / 2));
    let low = Infinity;
    for (let i = from; i <= to; i++) low = Math.min(low, required(ctx.ground[i], 'ground[i]'));
    const middle = terrainHeight(ctx.source, ctx.base + center);
    return Object.freeze({
        id: ctx.globalAct * 8 + slot,
        act: ctx.globalAct,
        kind: 'thermal',
        x0: ctx.base + center - width / 2,
        x1: ctx.base + center + width / 2,
        center: ctx.base + center,
        width,
        base: low,
        top: middle + THERMAL_HEIGHT,
        telegraph: THERMAL_TELEGRAPH_MIN,
    });
}

// A column over a chasm: from the pit up to the higher lip + THERMAL_HEIGHT.
export function makeGapThermal(ctx: ActContext, slot: number, gap: FeatureGap, widthRoll: number): Thermal {
    const width = 8 + widthRoll * 4;
    const center = (gap.x0 + gap.x1) / 2;
    let low = Infinity;
    for (
        let i = Math.max(0, Math.floor(center - width / 2 - ctx.base));
        i <= Math.min(ACT_LENGTH, Math.ceil(center + width / 2 - ctx.base));
        i++
    ) {
        low = Math.min(low, required(ctx.ground[i], 'ground[i]'));
    }
    return Object.freeze({
        id: ctx.globalAct * 8 + slot,
        act: ctx.globalAct,
        kind: 'thermal',
        x0: center - width / 2,
        x1: center + width / 2,
        center,
        width,
        base: low,
        top: Math.max(gap.lipY0, gap.lipY1) + THERMAL_HEIGHT,
        telegraph: THERMAL_TELEGRAPH_MIN,
        gap: true,
    });
}

export function buildDeck(ctx: ActContext, sky: FeatureSource, from: number, to: number): Float64Array {
    const deck = new Float64Array(ACT_LENGTH + 1).fill(Number.NaN);
    for (let i = from; i < to; i++) {
        deck[i] = skywayHeight(sky, ctx.base + i, required(ctx.ground[i], 'ground[i]')) ?? Number.NaN;
    }
    return deck;
}

export function parapetDue(ctx: ActContext): boolean {
    return ctx.act >= 2 && ctx.roll(3) < (ctx.ruins ? 0.85 : 0.45);
}

export function placeParapet(ctx: ActContext, deck: Float64Array, from: number, to: number): void {
    const lengths = ctx.ruins ? [44, 40, 36, 32, 28, 24, 20] : [32, 28, 24, 20, 16];
    pushRail(
        ctx,
        fitRail(deck, { from, to, maxStart: to, lengths, clearance: 1.1, maxHeight: 2.6, maxSlope: 0.3 }),
        2,
        'skyway',
        'parapet'
    );
}

export function placeZoneARail(ctx: ActContext, samples: ArrayLike<number>, to: number): RailFit | null {
    const spec = {
        from: 12,
        to,
        maxStart: to,
        lengths: [24, 20, 16, 14, 12],
        clearance: 0.9,
        maxHeight: 3.2,
        maxSlope: 0.45,
    };
    return pushRail(ctx, fitRail(samples, spec), 4, 'ground', ctx.surface);
}

// A single rail toward the act's end (zone B), from `from` to 228.
export function placeEndRail(ctx: ActContext, samples: ArrayLike<number>, from: number): void {
    const spec = {
        from,
        to: 228,
        maxStart: 228,
        lengths: [28, 24, 20, 16, 14, 12],
        clearance: 0.9,
        maxHeight: 3.2,
        maxSlope: 0.45,
    };
    pushRail(ctx, fitRail(samples, spec), 3, 'ground', ctx.surface);
}

// The lower route under the passage; at act >= 5 a second rail (the phrase)
// follows the first one after a 5 u gap.
export function placeLower(ctx: ActContext, samples: ArrayLike<number>, from: number, to: number): void {
    const { act, roll } = ctx;
    const longest = act === 1 ? 28 : required([20, 24, 28][Math.floor(roll(1) * 3)], 'longest rail length');
    const lengths = [28, 24, 20, 16, 14, 12].filter((length) => length <= longest);
    const clearance = act === 1 ? 0.8 : 0.8 + roll(11) * 0.4;
    const lower = pushRail(
        ctx,
        fitRail(samples, { from, to, maxStart: to, lengths, clearance, maxHeight: 2.2, maxSlope: 0.45 }),
        0,
        'ground',
        ctx.surface
    );
    if (lower && act >= 5 && roll(2) < 0.3) {
        const next = lower.x1 + 5;
        const spec = {
            from: next,
            to: Math.min(to + 2, next + 18),
            maxStart: next + 2,
            lengths: [16, 14, 12],
            clearance,
            maxHeight: 2.2,
            maxSlope: 0.45,
        };
        pushRail(ctx, fitRail(samples, spec), 1, 'ground', ctx.surface);
    }
}
