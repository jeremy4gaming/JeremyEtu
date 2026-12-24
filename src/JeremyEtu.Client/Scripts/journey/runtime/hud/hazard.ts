// The next chasm or rock on the way, announced at the right edge of the screen before it is in sight.
import { ACT_LENGTH, actLayout, forkAt, type LayoutSource } from '../../world-sequence.ts';
import type { JourneyState } from '../state.ts';
import { course } from '../track.ts';

const LABELS = { gap: 'Ravin', rock: 'Rocher', pillar: 'Colonne' };
type HazardKind = keyof typeof LABELS;

const LEAD_SECONDS = 2.2;
const REACH_MIN = 24;
const EDGE_MARGIN = 1.5;

/** The first one whose edge is after `from`, up to `to`. */
export function nextHazard(source: LayoutSource | null, from: number, to: number) {
    let first: { kind: HazardKind; x: number } | null = null;
    const consider = (kind: HazardKind, x: number) => {
        if (x > from && x <= (first?.x ?? to)) first = { kind, x };
    };
    for (let act = Math.floor(from / ACT_LENGTH); act * ACT_LENGTH <= to; act++) {
        const layout = actLayout(source, act);
        for (const gap of layout?.gaps ?? []) consider('gap', gap.x0);
        for (const rock of layout?.rocks ?? []) consider(rock.kind, rock.x0);
    }
    return first as { kind: HazardKind; x: number } | null;
}

/** World units in sight between the rider and the right edge. */
function sightAhead({ cameraFrame, size }: JourneyState) {
    const { x, pxPerUnit } = cameraFrame?.riderScreen ?? { x: 0, pxPerUnit: 0 };
    return pxPerUnit > 0 ? Math.max(0, (size.width - x) / pxPerUnit) : 0;
}

/** Where the lower way starts for the rider: on the upper way, its obstacles only count from the end of the deck. */
function lowerWayFrom({ grounded, route, lastLandingRoute, x }: JourneyState, source: LayoutSource | null) {
    if ((grounded ? route : lastLandingRoute) === 'ground') return x;
    const fork = forkAt(source, x);
    return fork && x >= fork.start && x < fork.end ? fork.end : x;
}

export function hazardView(state: JourneyState) {
    const sight = sightAhead(state);
    if (state.mode === 'zen' || sight === 0) return null;
    const source = course(state),
        hidden = state.x + Math.max(0, sight - EDGE_MARGIN),
        reach = state.x + Math.max(REACH_MIN, LEAD_SECONDS * state.speed);
    const hazard = nextHazard(source, Math.max(hidden, lowerWayFrom(state, source)), reach);
    if (!hazard) return null;
    return {
        kind: hazard.kind,
        label: LABELS[hazard.kind],
        distance: state.mode === 'libre' ? `${Math.max(1, Math.round(hazard.x - state.x))} m` : '',
        y: markerHeight(state),
    };
}

// A little above the board of the rider, clear of the header and of the touch button.
function markerHeight({ cameraFrame, size: { height } }: JourneyState) {
    const { y, pxPerUnit } = cameraFrame?.riderScreen ?? { y: height * 0.6, pxPerUnit: 0 };
    return Math.round(Math.max(height * 0.28, Math.min(height - 170, y - 1.4 * pxPerUnit)) / 4) * 4;
}
