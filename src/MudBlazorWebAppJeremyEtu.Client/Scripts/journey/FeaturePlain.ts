import { SKYWAY_END, SKYWAY_START } from './WorldSequence.ts';
import {
    buildDeck,
    freezeAct,
    makeThermal,
    parapetDue,
    placeEndRail,
    placeLower,
    placeParapet,
    placeZoneARail,
} from './FeatureParts.ts';
import type { ActContext } from './FeatureParts.ts';
import type { ActFeatures } from './FeatureTypes.ts';

// Historical path (a level without a plan): fixed windows, see Features.ts.
export function buildPlainAct(ctx: ActContext): ActFeatures {
    placeZoneA(ctx);
    placeLower(ctx, ctx.ground, 94, 144);
    if (parapetDue(ctx)) placeParapet(ctx, buildDeck(ctx, ctx.level, SKYWAY_START, SKYWAY_END), 100, 146);
    placeZoneB(ctx);
    ctx.rails.sort((a, b) => a.x0 - b.x0);
    ctx.thermals.sort((a, b) => a.x0 - b.x0);
    return freezeAct(ctx.rails, ctx.thermals);
}

function placeZoneA(ctx: ActContext): void {
    const { act, ruins, roll } = ctx;
    let placed = false;
    if ((ruins && roll(6) < 0.85) || (!ruins && act >= 4 && roll(6) < 0.3)) {
        placed = placeZoneARail(ctx, ctx.ground, 36) !== null;
    }
    if (!placed && act >= 6 && roll(7) < 0.3) ctx.thermals.push(makeThermal(ctx, 6, 20 + roll(8) * 10, roll(10)));
}

function placeZoneB(ctx: ActContext): void {
    const { act, ruins, roll, level } = ctx;
    if (act >= 3 && ((level.difficulty ?? 1) >= 3 || roll(4) < 0.6)) {
        ctx.thermals.push(makeThermal(ctx, 5, 192 + roll(5) * 24, roll(12)));
    } else if ((ruins && act >= 1) || (act >= 3 && roll(5) < 0.4)) {
        placeEndRail(ctx, ctx.ground, 184);
    }
}
