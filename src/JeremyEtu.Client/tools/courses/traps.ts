// What fills the room that the runs leave: as large as it fits, never closer to a run than it should. Each of these
// functions tells whether something fitted.
import { WORLD } from '../../Scripts/immersive/config.ts';
import type { ObjectType } from '../../Scripts/immersive/gameplay.ts';
import type { Space, Span } from './space.ts';
import { uncovered, widthOf } from './space.ts';
import type { Stage } from './stage.ts';
import { clearanceOf, heightOf, opposite, standOn } from './terrain.ts';
import type { Surface } from './terrain.ts';

/** Between a run and what it must not touch. */
export const GAP = 0.04;
/** A run holds on to the edge of a hole by this much at least. */
export const HOLD = 0.15;
const NARROWEST_HOLE = 0.6;
const DEPTH = 4;
/** Highest pile of blocks under a flight. */
const HIGHEST_PILE = 4;
/** Sides of the saws, the largest first. */
const SAWS = [3, 2.5, 2, 1.5, 1];
/** Room over a cube that runs under spikes, and most of them side by side. */
const HEADROOM = 0.45;
const MOST_HANGING = 3;
/** Share of a cube that a slab is thick. */
const SLAB = 0.5;

type Site = Pick<Stage, 'terrain'>;

export const spikeOn = ({ side }: Surface) => (side === 1 ? 'Spike' : 'Stalactite');

const LANDED_ON: readonly ObjectType[] = ['Pad', 'GravityPad', 'GravityPortal'];

/**
 * Holes where nobody needs the ground, with a floor of spikes unless they are `bare`. A cube lands just before a pad, or
 * before gravity turns over.
 */
export function dig({ terrain }: Site, span: Span, surface: Surface, space: Space, bare = false) {
    const { side } = surface;
    let found = false;
    const landings = terrain.placed
        .filter(({ data }) => LANDED_ON.includes(data.type))
        .map(({ bounds: { left, right } }) => ({ from: left - WORLD.cube, to: right }));
    for (const hole of space.unused(span, side, HOLD, landings)) {
        const width = widthOf(hole);
        if (width < NARROWEST_HOLE) continue;
        found = true;
        terrain.dig(side, hole.from, hole.to);
        if (bare) continue;
        terrain.build({ side, height: surface.height - side * DEPTH }, hole.from, width);
        terrain.add({ type: spikeOn(surface) }, { x: hole.from, width, ...standOn(surface, 1, -DEPTH) });
    }
    return found;
}

/** Spikes side by side on a surface, as many as there is room for. */
export function carpet({ terrain }: Site, { from, to }: Span, surface: Surface, size: number) {
    const width = Math.floor((to - from) / size) * size;
    if (width <= 0) return;
    terrain.add({ type: spikeOn(surface) }, { x: (from + to - width) / 2, width, ...standOn(surface, size) });
}

/**
 * What a cube lands on over the level of its part stands there as columns, or floats as slabs. The floor of this level
 * goes on under it, full of spikes.
 */
export function raise({ terrain }: Site, { from, to }: Span, floor: Surface, floats: boolean, size: number) {
    const level: Span[] = [];
    const columns: Span[] = [];
    const slab = SLAB * size;
    let tall = size;
    for (const piece of terrain.pieces(floor.side, from, to)) {
        const span = { from: piece.bounds.left, to: piece.bounds.right };
        const rise = (heightOf(piece) - floor.height) * floor.side;
        if (rise < 0) throw new Error('Columns and slabs never go under the level of their part');
        if (rise === 0) {
            level.push(span);
            continue;
        }
        if (!floats) columns.push(span);
        tall = Math.min(tall, floats ? rise - slab : rise);
        terrain.thin(piece, floats ? slab : rise);
    }
    for (const below of uncovered({ from, to }, level)) {
        terrain.build(floor, below.from, widthOf(below));
        for (const free of uncovered(below, columns)) carpet({ terrain }, free, floor, tall);
    }
}

/** Spikes under a block, or under the roof when it is that low, right over the head of whoever runs there. */
export function hang({ terrain }: Site, span: Span, surface: Surface, space: Space, size: number) {
    const lowest = size + HEADROOM;
    const [place] = space.below(span, surface, lowest).toSorted((a, b) => widthOf(b) - widthOf(a));
    const count = place ? Math.min(MOST_HANGING, Math.floor(widthOf(place))) : 0;
    if (!place || count < 1) return false;
    const box = { x: (place.from + place.to - count) / 2, width: count };
    // The tip of a spike does not hurt.
    const tip = lowest - 0.3;
    const over = opposite(surface.side);
    const roofs = terrain.pieces(over, box.x, box.x + count).map(({ bounds }) => clearanceOf(bounds, surface));
    terrain.add({ type: spikeOn({ ...surface, side: over }) }, { ...box, ...standOn(surface, 1, tip) });
    terrain.add(
        { type: 'Block' },
        { ...box, ...standOn(surface, Math.min(1, ...roofs.map((y) => y - tip - 1)), tip + 1) }
    );
    return true;
}

/** Where the runs leave this much room over a surface, this far at least from where its height changes. */
const roomOn = ({ terrain }: Site, span: Span, surface: Surface, space: Space, height: number, margin = 0) =>
    terrain
        .level(surface, span)
        .map(({ from, to }) => ({ from: from + margin, to: to - margin }))
        .flatMap((level) => space.standing(level, surface, height));

/** Saws half buried in the surface, side by side. */
export function addSaws(site: Site, span: Span, surface: Surface, space: Space) {
    for (const width of SAWS) {
        // A saw hurts on a square that is smaller than its blade.
        const half = width * 0.35 + GAP;
        const place = roomOn(site, span, surface, space, half).find((free) => widthOf(free) >= half * 2);
        if (!place) continue;
        const count = Math.floor((widthOf(place) - half * 2) / width) + 1;
        const x = (place.from + place.to - count * width) / 2;
        for (let index = 0; index < count; index += 1) {
            const box = { x: x + index * width, width, ...standOn(surface, width, -width / 2) };
            site.terrain.add({ type: 'Saw' }, box);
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
export function pile(site: Site, span: Span, surface: Surface, space: Space, { size, spikes = false, most }: Pile) {
    const { terrain } = site;
    // The sides of a spike do not hurt, nor does its tip.
    const inset = spikes ? 0.3 * size : 0;
    const lowest = (spikes ? 0.7 : 1) * size + GAP;
    let found = false;
    for (const place of roomOn(site, span, surface, space, lowest, inset)) {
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
