import { ACT_LENGTH, actLayout, type Layout } from '../../WorldSequence.ts';
import { LOOK_AHEAD_SECONDS } from './Tuning.ts';
import type { CameraFrame, CameraState, CourseSource, HazardAhead } from './Types.ts';

// Next hazard on the rider's line whose start lies in (x, x + reach]: chasms
// and obstacles on the lower line; on the skyway its deck gaps, then the lower
// line past the deck's end (where the rider comes back down). Writes { x
// (start), kind, distance } (Infinity when none). Pure, allocation-free (reads
// the cached act layouts).
export function nextHazard(
    source: CourseSource,
    x: number,
    reach: number,
    route: string = 'ground',
    out: HazardAhead = { x: Infinity, kind: null, distance: Infinity }
) {
    out.x = Infinity;
    out.kind = null;
    out.distance = Infinity;
    if (!source || !(x >= 0)) return out;
    const first = Math.floor(x / ACT_LENGTH),
        last = Math.floor((x + reach) / ACT_LENGTH);
    for (let act = first; act <= last; act++) {
        const layout = actLayout(source, act);
        if (layout) considerAct(out, layout, x, reach, route);
    }
    return out;
}

function considerAct(out: HazardAhead, layout: Layout, x: number, reach: number, route: string) {
    let from = -Infinity;
    if (route === 'skyway' && layout.fork) {
        const deck = layout.fork.gaps ?? [];
        for (let i = 0; i < deck.length; i++) consider(out, deck[i].x0, x, reach, 'deck');
        from = layout.fork.end;
    }
    const gaps = layout.gaps ?? [],
        rocks = layout.rocks ?? [];
    for (let i = 0; i < gaps.length; i++) if (gaps[i].x0 >= from) consider(out, gaps[i].x0, x, reach, 'chasm');
    for (let i = 0; i < rocks.length; i++)
        if (rocks[i].x0 >= from) consider(out, rocks[i].x0, x, reach, rocks[i].kind ?? 'rock');
}

function consider(out: HazardAhead, start: number, x: number, reach: number, kind: string) {
    const distance = start - x;
    if (distance > 0 && distance <= reach && distance < out.distance) {
        out.distance = distance;
        out.x = start;
        out.kind = kind;
    }
}

// Telegraph for the HUD (UiAgent: edge chevron). frame.hazard = { x, kind,
// distance, seconds, inView } for the nearest hazard ahead, and { cue, cueX,
// cueKind, cueSeconds } for the first one still beyond the right edge: cue is
// true while that one is ≤ LOOK_AHEAD_SECONDS away (+ 2 frames of margin).
// Portrait cannot show 1.2 s of route at Flow speeds (≈ 8 u ahead at max
// zoom): the cue covers the difference. Allocation-free.
export function updateHazardCue(state: CameraState, frame: CameraFrame, source: CourseSource, rightEdge: number) {
    const hazard = frame.hazard,
        beyond = frame.hazardBeyond;
    const speed = Math.max(1, state.speed);
    const reach = speed * LOOK_AHEAD_SECONDS * 1.5 + 4;
    nextHazard(source, state.x, reach, state.route, hazard);
    hazard.seconds = hazard.distance / speed;
    hazard.inView = hazard.x <= rightEdge;
    nextHazard(source, Math.max(state.x, rightEdge), reach, state.route, beyond);
    hazard.cueX = beyond.x;
    hazard.cueKind = beyond.kind;
    hazard.cueSeconds = (beyond.x - state.x) / speed;
    hazard.cue = state.playing && beyond.kind !== null && hazard.cueSeconds <= LOOK_AHEAD_SECONDS + 0.035;
}
