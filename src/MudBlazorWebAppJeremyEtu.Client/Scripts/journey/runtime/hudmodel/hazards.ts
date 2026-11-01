// Horizons 3.0 « Flow » V4 (UiAgent) : requêtes de télégraphe des obstacles pour le HUD, découpées de
// HudModel.ts (réexportées depuis là). Pures, sans allocation, sans DOM.
import { ACT_LENGTH, actLayout, type Layout, type LayoutSource } from '../../WorldSequence.ts';
import type { HazardHit, HazardKind, HazardView, PlayFrame } from '../HudModel.ts';

// ---------------------------------------------------------------- hazard telegraph
// Next lower-line hazard (chasm or rock / pillar) whose near edge is ahead of x,
// within `reach` u. Pure queries on the act layouts (WorldSequence.actLayout,
// the data behind gapAt / hazardAt), allocation-free.
const HAZARD_LABELS: Readonly<Record<HazardKind, string>> = Object.freeze({
    gap: 'Ravin',
    rock: 'Rocher',
    pillar: 'Colonne',
});

export function nextHazard(
    source: LayoutSource | null | undefined,
    x: number,
    reach: number,
    out: HazardHit = {} as HazardHit
): HazardHit {
    out.kind = null;
    out.ahead = Infinity;
    out.id = -1;
    if (!source || !(x >= 0) || !(reach > 0)) return out;
    const first = Math.floor(x / ACT_LENGTH),
        last = Math.floor((x + reach) / ACT_LENGTH);
    for (let act = first; act <= last && out.kind === null; act++) {
        const layout = actLayout(source, act);
        if (layout) nearestInLayout(layout, x, reach, out);
    }
    return out;
}

function nearestInLayout(layout: Layout, x: number, reach: number, out: HazardHit) {
    const gaps = layout.gaps ?? [],
        rocks = layout.rocks ?? [];
    let best = Infinity,
        id = -1;
    let kind: HazardKind | null = null;
    for (let i = 0; i < gaps.length; i++) {
        const ahead = gaps[i].x0 - x;
        if (ahead > 0 && ahead <= reach && ahead < best) {
            best = ahead;
            kind = 'gap';
            id = gaps[i].id;
        }
    }
    for (let i = 0; i < rocks.length; i++) {
        const ahead = rocks[i].x0 - x;
        if (ahead > 0 && ahead <= reach && ahead < best) {
            best = ahead;
            kind = rocks[i].kind === 'pillar' ? 'pillar' : 'rock';
            id = rocks[i].id;
        }
    }
    if (kind !== null) {
        out.kind = kind;
        out.ahead = best;
        out.id = id;
    }
}

// Edge marker: only while the hazard is still beyond the visible look-ahead
// (`visibleSpan` u from the rider to the right edge, minus a small margin),
// within HAZARD_LEAD_S of travel (at least HAZARD_REACH_MIN u), on the lower
// line, never in Zen. Libre adds the distance in metres; Voyage words only.
const HAZARD_LEAD_S = 2.2;
const HAZARD_REACH_MIN = 24;
const HAZARD_EDGE_MARGIN = 1.5;

export function hazardView(
    source: LayoutSource | null | undefined,
    x: number,
    speed: number,
    visibleSpan: number,
    route: string,
    mode: string,
    out: HazardView = {} as HazardView
): HazardView {
    out.on = false;
    out.kind = '';
    out.label = '';
    out.distance = '';
    const hazard = (out.hazard ??= {} as HazardHit);
    if (mode === 'zen' || route !== 'ground' || !(visibleSpan > 0)) return out;
    const reach = Math.max(HAZARD_REACH_MIN, HAZARD_LEAD_S * Math.max(0, speed || 0));
    nextHazard(source, x, reach, hazard);
    if (hazard.kind === null || hazard.ahead <= visibleSpan - HAZARD_EDGE_MARGIN) return out;
    out.on = true;
    out.kind = hazard.kind;
    out.label = HAZARD_LABELS[hazard.kind];
    out.distance = mode === 'libre' ? `${Math.max(1, Math.round(hazard.ahead))} m` : '';
    return out;
}

// World units visible from the rider to the right edge (Camera play frame).
export function visibleAhead(frame: PlayFrame | null | undefined, width: number) {
    const rider = frame?.riderScreen;
    if (!rider || !(rider.pxPerUnit > 0) || !(width > 0)) return 0;
    return Math.max(0, (width - rider.x) / rider.pxPerUnit);
}
