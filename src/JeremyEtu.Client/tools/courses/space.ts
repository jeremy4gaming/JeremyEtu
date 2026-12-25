// The room that the runs leave: what is put there never touches a run that is in time.
import type { Body } from './stage.ts';
import { clearanceOf } from './terrain.ts';
import type { Side, Surface } from './terrain.ts';

export interface Span {
    from: number;
    to: number;
}

export const widthOf = ({ from, to }: Span) => to - from;

/** Parts of a span that none of these covers. */
export function uncovered({ from, to }: Span, covers: readonly Span[]): Span[] {
    const free: Span[] = [];
    let start = from;
    for (const cover of covers.toSorted((a, b) => a.from - b.from)) {
        if (cover.to <= start) continue;
        if (cover.from >= to) break;
        if (cover.from > start) free.push({ from: start, to: cover.from });
        start = cover.to;
    }
    if (start < to) free.push({ from: start, to });
    return free;
}

/** The bodies are kept by stretches of this length. */
const STRETCH = 8;

export class Space {
    readonly #bodies = new Map<number, Body[]>();

    constructor(runs: readonly (readonly Body[])[]) {
        for (const body of runs.flat()) {
            const stretch = Math.floor(body.left / STRETCH);
            const near = this.#bodies.get(stretch);
            if (near) near.push(body);
            else this.#bodies.set(stretch, [body]);
        }
    }

    #within({ from, to }: Span) {
        const first = Math.floor(from / STRETCH) - 1;
        const count = Math.floor(to / STRETCH) - first + 1;
        return Array.from({ length: count }, (_, index) => this.#bodies.get(first + index) ?? [])
            .flat()
            .filter(({ left, right }) => right > from && left < to);
    }

    /** Where something of this height can stand. */
    standing(span: Span, surface: Surface, height: number): Span[] {
        const low = this.#within(span).filter((body) => clearanceOf(body, surface) < height);
        return uncovered(
            span,
            low.map(({ left, right }) => ({ from: left, to: right }))
        );
    }

    /** Where the runs never go higher than this. */
    below(span: Span, surface: Surface, height: number): Span[] {
        const high = this.#within(span).filter((body) => clearanceOf(body, surface) + body.top - body.bottom > height);
        return uncovered(
            span,
            high.map(({ left, right }) => ({ from: left, to: right }))
        );
    }

    /** Where nobody needs the ground of this side, `kept` aside. A run holds on to its edge by this much at least. */
    unused(span: Span, side: Side, hold: number, kept: readonly Span[]): Span[] {
        const standing = this.#within(span).filter(({ ground }) => ground === side);
        return uncovered(span, [
            ...kept,
            ...standing.map(({ left, right }) => ({ from: left + hold, to: right - hold })),
        ]);
    }

    /** Height that stays free over the surface. */
    height(span: Span, surface: Surface) {
        return Math.min(...this.#within(span).map((body) => clearanceOf(body, surface)));
    }

    /** Height over the surface that the runs reach. */
    reach(span: Span, surface: Surface) {
        return Math.max(...this.#within(span).map((body) => clearanceOf(body, surface) + body.top - body.bottom));
    }
}
