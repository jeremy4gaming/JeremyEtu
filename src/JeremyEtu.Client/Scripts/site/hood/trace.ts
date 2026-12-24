// The way of a cube, drawn with a few exact curves instead of thousands of points. Between two events its acceleration
// does not change: it follows a straight line or a parabola, which is what a quadratic curve draws.
import type { Point } from '../../immersive/search.ts';
import { required } from '../../shared/required.ts';
import { n } from './shapes.ts';

const SAME = 1e-6;
const at = (way: readonly Point[], index: number) => required(way[index], 'point');

/** Change of speed around a point, on both axes. */
function bend(way: readonly Point[], index: number): Point {
    const [[x0, y0], [x1, y1], [x2, y2]] = [at(way, index - 1), at(way, index), at(way, index + 1)];
    return [x2 - 2 * x1 + x0, y2 - 2 * y1 + y0];
}

/** Points where something happens: a jump, a landing, a pad… The first and the last are among them. */
export function cut(way: readonly Point[]): number[] {
    const last = way.length - 1;
    const nodes = [0];
    let current: Point | null = null;
    for (let index = 1; index < last; index += 1) {
        const next = bend(way, index);
        if (current && (Math.abs(next[0] - current[0]) > SAME || Math.abs(next[1] - current[1]) > SAME)) {
            nodes.push(index);
            current = null;
        } else {
            current = next;
        }
    }
    if (last > 0) nodes.push(last);
    return nodes;
}

function piece(way: readonly Point[], from: number, to: number) {
    const [[x0, y0], [x1, y1]] = [at(way, from), at(way, to)];
    const fall = to - from > 1 ? bend(way, from + 1)[1] : 0;
    if (Math.abs(fall) < SAME) return `L${n(x1)} ${n(-y1)}`;
    const climb = at(way, from + 1)[1] - y0 - fall / 2;
    return `Q${n((x0 + x1) / 2)} ${n(-(y0 + (climb * (to - from)) / 2))} ${n(x1)} ${n(-y1)}`;
}

interface Extract {
    /** Last point to draw. */
    until?: number;
    /** Only what crosses this part of the course. */
    from?: number;
    to?: number;
}

/** SVG path of a way, whose events are in `nodes`. The heights go up, as on the screen of the game. */
export function trace(
    way: readonly Point[],
    nodes: readonly number[] = cut(way),
    { until = way.length - 1, from = Number.NEGATIVE_INFINITY, to = Number.POSITIVE_INFINITY }: Extract = {}
) {
    let path = '';
    for (const [index, start] of nodes.entries()) {
        const end = Math.min(nodes[index + 1] ?? 0, until);
        if (end <= start || at(way, end)[0] < from) continue;
        const [x, y] = at(way, start);
        if (x > to) break;
        path += path ? piece(way, start, end) : `M${n(x)} ${n(-y)}${piece(way, start, end)}`;
    }
    return path;
}
