// What is laid down on a course while it is composed.
import { computeBounds } from '../../Scripts/immersive/bounds.ts';
import type { Bounds } from '../../Scripts/immersive/bounds.ts';
import type { LevelObjectData } from '../../Scripts/immersive/course.ts';
import type { ObjectData, RaceObject } from '../../Scripts/immersive/gameplay.ts';
import { hundredth } from '../../Scripts/shared/math.ts';

export interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** 1: the floor; -1: the ceiling. */
export type Side = 1 | -1;

export const opposite = (side: Side): Side => (side === 1 ? -1 : 1);

/** What a vehicle runs on. */
export interface Surface {
    side: Side;
    height: number;
}

/** Room between a surface and a vehicle over it. */
export const clearanceOf = ({ bottom, top }: Bounds, { side, height }: Surface) =>
    side === 1 ? bottom - height : height - top;

/** A box over a surface, this far from it. */
export const standOn = (surface: Surface, height: number, above = 0) => ({
    y: surface.side === 1 ? surface.height + above : surface.height - above - height,
    height,
});

/** The floor goes down to here, and the ceiling up to there: out of the screen. */
const BOTTOM = -12;
const TOP = 40;
/** Nobody lands on less than this. */
const THINNEST = 0.4;
/** Ground before the start line and after the finish line. */
export const RUNWAY = 40;

export const tidy = (value: number) => hundredth(value) || 0;

interface Placed extends RaceObject {
    data: LevelObjectData;
}

export class Terrain {
    readonly placed: Placed[] = [];
    /** Surfaces that still go on. */
    readonly #open = new Map<Side, Placed>();

    add(data: ObjectData, { x, y, width, height }: Box) {
        const object = { ...data, x: tidy(x), y: tidy(y), width: tidy(width), height: tidy(height) };
        const placed = { data: object, bounds: computeBounds(object) };
        this.placed.push(placed);
        return placed;
    }

    /** The surface that goes on, if there is one. */
    find(side: Side): Surface | undefined {
        const surface = this.#open.get(side);
        return surface && { side, height: heightOf(surface) };
    }

    surface(side: Side): Surface {
        const surface = this.find(side);
        if (!surface) throw new Error(side === 1 ? 'There is no floor here' : 'There is no ceiling here');
        return surface;
    }

    /** From here, or from the end of the one before, the surface goes on at this height. */
    lay(side: Side, x: number, height: number) {
        if (this.find(side)?.height === tidy(height)) return;
        this.close(side, x);
        const from = Math.max(x, ...this.pieces(side, x, x + 1).map(({ bounds }) => bounds.right));
        this.#open.set(side, this.build({ side, height }, from, 1e6));
    }

    /** The parts of a span where this surface is still at the same height. */
    level(surface: Surface, { from, to }: { from: number; to: number }) {
        return this.pieces(surface.side, from, to)
            .filter((piece) => heightOf(piece) === tidy(surface.height))
            .map(({ bounds: { left, right } }) => ({ from: Math.max(from, left), to: Math.min(to, right) }));
    }

    /** The pieces of the surfaces of a side that this span meets; those that only touch it do not. */
    pieces(side: Side, from: number, to: number) {
        const type = side === 1 ? 'Ground' : 'Ceiling';
        const [first, last] = [tidy(from), tidy(to)];
        return this.placed.filter(
            ({ data, bounds }) => data.type === type && bounds.left < last && bounds.right > first
        );
    }

    /** What is under a surface stops at this depth: it was ground, it is a block. */
    thin(piece: Placed, depth: number) {
        const { type, x, y, width, height } = piece.data;
        this.placed.splice(this.placed.indexOf(piece), 1);
        this.add({ type: 'Block' }, { x, y: type === 'Ground' ? y + height - depth : y, width, height: depth });
    }

    /** From here, what goes on at the same height is another piece. */
    split(side: Side, x: number) {
        const { height } = this.surface(side);
        this.close(side, x);
        this.lay(side, x, height);
    }

    /** A piece of ground, whatever goes on. */
    build({ side, height }: Surface, x: number, width: number) {
        const box = side === 1 ? { y: BOTTOM, height: height - BOTTOM } : { y: height, height: TOP - height };
        return this.add({ type: side === 1 ? 'Ground' : 'Ceiling' }, { x, width, ...box });
    }

    close(side: Side, x: number) {
        const surface = this.#open.get(side);
        if (!surface) return;
        this.#open.delete(side);
        cut(surface, x);
    }

    /** Opens a hole in the surface, whatever its steps; nothing thin is left at its edges. */
    dig(side: Side, from: number, to: number) {
        for (const piece of this.pieces(side, from, to)) {
            const { x, y, width, height } = piece.data;
            const right = x + width;
            cut(piece, from - x < THINNEST ? x : from);
            if (right - to < THINNEST) continue;
            const type = side === 1 ? 'Ground' : 'Ceiling';
            const rest = this.add({ type }, { x: to, y, width: right - to, height });
            if (this.#open.get(side) === piece) this.#open.set(side, rest);
        }
    }
}

/** The height of a piece of ground, or of ceiling. */
export const heightOf = ({ data: { type, y, height } }: Pick<Placed, 'data'>) =>
    tidy(type === 'Ground' ? y + height : y);

function cut({ data, bounds }: Placed, right: number) {
    data.width = tidy(right - data.x);
    bounds.right = data.x + data.width;
}
