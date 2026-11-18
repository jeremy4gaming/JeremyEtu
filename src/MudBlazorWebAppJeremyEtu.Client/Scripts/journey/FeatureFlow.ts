import { ACT_LENGTH, actLayout } from './WorldSequence.ts';
import {
    EMPTY,
    buildDeck,
    createActContext,
    freezeAct,
    makeGapThermal,
    makeThermal,
    parapetDue,
    placeEndRail,
    placeLower,
    placeParapet,
    placeZoneARail,
} from './FeatureParts.ts';
import type { ActContext } from './FeatureParts.ts';
import type {
    ActFeatures,
    FeatureFork,
    FeatureGap,
    FeatureLayout,
    FeatureRock,
    FeatureSource,
    Rail,
    Thermal,
} from './FeatureTypes.ts';
import type { Level as JourneyLevel } from './Terrain.ts';
import { required } from '../shared/required.ts';

// Flow V2: demands of a generated act (see the header of Features.ts). Rolls use
// the same salts and slots as the historical path, so the variety stays per biome.
export function buildFlowAct(source: FeatureSource, globalAct: number, level: JourneyLevel, act: number): ActFeatures {
    const layout = actLayout(source, globalAct);
    if (!layout) return EMPTY;
    const ctx = createActContext(source, level, globalAct, act);
    const free = blockedGround(ctx, layout);
    const fork = layout.fork;
    const local = fork ? { start: fork.start - ctx.base, end: fork.end - ctx.base, ramp: fork.ramp } : null;
    const zoneAEnd = local ? Math.min(local.start - 44, 110) : 104;
    if (zoneAEnd - 12 >= 14 && zoneAChance(ctx)) placeZoneARail(ctx, free, zoneAEnd);
    if (local) placeFork(ctx, free, local);
    placeGapThermals(ctx, layout.gaps);
    placeFlowZoneB(ctx, free, layout.rocks, local ? local.end + 10 : 130);
    return keepSpaced(ctx.rails, ctx.thermals);
}

// Obstacles and voids are no place for a rail (NaN = rejected by fitRail).
function blockedGround(ctx: ActContext, layout: FeatureLayout): Float64Array {
    const free = Float64Array.from(ctx.ground);
    for (const rock of layout.rocks) blockSpan(free, ctx.base, rock.x0 - 3, rock.x1 + 3);
    for (const gap of layout.gaps) blockSpan(free, ctx.base, gap.x0 - 1, gap.x1 + 1);
    return free;
}

function blockSpan(free: Float64Array, base: number, x0: number, x1: number): void {
    for (let i = Math.max(0, Math.floor(x0 - base)); i <= Math.min(ACT_LENGTH, Math.ceil(x1 - base)); i++) {
        free[i] = Number.NaN;
    }
}

function zoneAChance(ctx: ActContext): boolean {
    const { act, ruins, roll } = ctx;
    return (ruins && roll(6) < 0.85) || (!ruins && act >= 3 && roll(6) < 0.35);
}

// The lower route under the deck, then the parapet above the skyway deck.
function placeFork(ctx: ActContext, free: Float64Array, fork: FeatureFork): void {
    const from = fork.start + fork.ramp + 8;
    const to = fork.end - fork.ramp - 2;
    if (to - from >= 12) placeLower(ctx, free, from, to);
    if (parapetDue(ctx)) {
        const d0 = fork.start + 38;
        const d1 = fork.end - 28;
        if (d1 - d0 >= 16) placeParapet(ctx, buildDeck(ctx, ctx.source, fork.start, fork.end), d0, d1);
    }
}

function placeGapThermals(ctx: ActContext, gaps: readonly FeatureGap[]): void {
    if (ctx.act < 2) return;
    for (let g = 0; g < gaps.length && g < 2; g++) {
        ctx.thermals.push(makeGapThermal(ctx, 6 + g, required(gaps[g], 'gaps[g]'), ctx.roll(12 + g)));
    }
}

// Zone B: a column over the act's open ground unless a rock sits under it, else a last rail.
function placeFlowZoneB(ctx: ActContext, free: Float64Array, rocks: readonly FeatureRock[], zoneB: number): void {
    const { act, ruins, roll, level } = ctx;
    const thermalB =
        ctx.thermals.length === 0 && act >= 3 && ((level.difficulty ?? 1) >= 3 || roll(4) < 0.6) && 222 - zoneB >= 12;
    if (thermalB) {
        const center = zoneB + 6 + roll(5) * (222 - zoneB - 12);
        if (!rocks.some((rock) => Math.abs(rock.x - ctx.base - center) < 8)) {
            ctx.thermals.push(makeThermal(ctx, 5, center, roll(12)));
        }
    } else if (228 - zoneB >= 14 && ((ruins && act >= 1) || (act >= 3 && roll(5) < 0.4))) {
        placeEndRail(ctx, free, zoneB);
    }
}

// Demands >= 40 u apart (the second rail of a lower phrase belongs to it).
function keepSpaced(rails: Rail[], thermals: Thermal[]): ActFeatures {
    const demands = [...rails.filter((rail) => rail.route === 'ground' && rail.id % 8 !== 1), ...thermals].toSorted(
        (a, b) => a.x0 - b.x0
    );
    const dropped = new Set<Rail | Thermal>();
    let last = -Infinity;
    for (const demand of demands) {
        if (demand.x0 - last < 40) dropped.add(demand);
        else last = demand.x0;
    }
    const keptRails = rails.filter(
        (rail) =>
            !dropped.has(rail) &&
            !(rail.id % 8 === 1 && rails.some((other) => other.id === rail.id - 1 && dropped.has(other)))
    );
    const keptThermals = thermals.filter((thermal) => !dropped.has(thermal));
    keptRails.sort((a, b) => a.x0 - b.x0);
    keptThermals.sort((a, b) => a.x0 - b.x0);
    return freezeAct(keptRails, keptThermals);
}
