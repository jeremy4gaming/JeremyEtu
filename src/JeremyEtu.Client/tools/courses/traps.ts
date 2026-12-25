// What fills the room that the runs leave: as large as it fits, never closer to a run than it should. Each of these
// functions tells whether something fitted.
import { WORLD } from '../../Scripts/immersive/config.ts';
import type { Space, Span } from './space.ts';
import { widthOf } from './space.ts';
import type { Stage } from './stage.ts';
import { standOn } from './terrain.ts';
import type { Surface } from './terrain.ts';

/** Between a run and what it must not touch. */
export const GAP = 0.06;
/** A run holds on to the edge of a hole by this much at least. */
export const HOLD = 0.15;
const NARROWEST_HOLE = 0.6;
/** Spikes wait at the bottom of a hole. */
const DEPTH = 4;
/** Highest pile of blocks under a flight. */
const HIGHEST_PILE = 4;
/** Sides of the saws, the largest first. */
const SAWS = [3, 2.5, 2, 1.5, 1];

type Site = Pick<Stage, 'terrain'>;

export const spikeOn = ({ side }: Surface) => (side === 1 ? 'Spike' : 'Stalactite');

/** Holes where nobody needs the ground. A cube lands just before a pad, or before gravity turns over. */
export function dig({ terrain }: Site, span: Span, surface: Surface, space: Space) {
    const { side } = surface;
    let found = false;
    const landings = terrain.placed
        .filter(({ data }) => data.type === 'Pad' || data.type === 'GravityPortal')
        .map(({ bounds: { left, right } }) => ({ from: left - WORLD.cube, to: right }));
    for (const hole of space.unused(span, side, HOLD, landings)) {
        const width = widthOf(hole);
        if (width < NARROWEST_HOLE) continue;
        found = true;
        terrain.dig(side, hole.from, hole.to);
        terrain.add({ type: spikeOn(surface) }, { x: hole.from, width, ...standOn(surface, 1, -DEPTH) });
    }
    return found;
}

/** Saws half buried in the surface, side by side. */
export function addSaws({ terrain }: Site, span: Span, surface: Surface, space: Space) {
    for (const width of SAWS) {
        // A saw hurts on a square that is smaller than its blade.
        const half = width * 0.35 + GAP;
        const place = space.standing(span, surface, half).find((free) => widthOf(free) >= half * 2);
        if (!place) continue;
        const count = Math.floor((widthOf(place) - half * 2) / width) + 1;
        const x = (place.from + place.to - count * width) / 2;
        for (let index = 0; index < count; index += 1) {
            terrain.add({ type: 'Saw' }, { x: x + index * width, width, ...standOn(surface, width, -width / 2) });
        }
        return true;
    }
    return false;
}

interface Pile {
    /** Side of a block. */
    size: number;
    /** Spikes on the blocks. */
    spikes?: boolean;
    /** Most blocks side by side, from the start of the room. */
    most?: number;
}

/** Blocks that follow the runs from below. */
export function pile(
    { terrain }: Site,
    span: Span,
    surface: Surface,
    space: Space,
    { size, spikes = false, most }: Pile
) {
    // The sides of a spike do not hurt, nor does its tip.
    const inset = spikes ? 0.3 * size : 0;
    const lowest = (spikes ? 0.7 : 1) * size + GAP;
    let found = false;
    for (const place of space.standing(span, surface, lowest)) {
        const fits = Math.floor((widthOf(place) + 2 * (inset - GAP)) / size);
        const count = Math.min(fits, most ?? fits);
        if (count < 1) continue;
        found = true;
        const x = most === undefined ? (place.from + place.to - count * size) / 2 : place.from + GAP - inset;
        const heights = Array.from({ length: count }, (_, index) => {
            const left = x + index * size;
            const free = space.height({ from: left - GAP, to: left + size + GAP }, surface);
            const under = Math.floor((free - lowest) / size);
            return Math.min(HIGHEST_PILE, spikes ? Math.max(0, under) : Math.max(0, under) + 1);
        });
        for (const { first, length, value } of rowsOf(heights)) {
            const row = { x: x + first * size, width: length * size };
            if (value > 0) terrain.add({ type: 'Block' }, { ...row, ...standOn(surface, value * size) });
            if (spikes) terrain.add({ type: spikeOn(surface) }, { ...row, ...standOn(surface, size, value * size) });
        }
    }
    return found;
}

/** Equal neighbours, together. */
export function rowsOf(values: readonly number[]) {
    const rows: { first: number; length: number; value: number }[] = [];
    for (const [first, value] of values.entries()) {
        const last = rows.at(-1);
        if (last?.value === value) last.length += 1;
        else rows.push({ first, length: 1, value });
    }
    return rows;
}
