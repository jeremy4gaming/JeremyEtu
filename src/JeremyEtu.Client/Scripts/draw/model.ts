// Geometry of the workshop: a part is a list of points in millimetres (y goes down), open or closed. Pure functions:
// each operation returns a new part.
import { required } from '../shared/required.ts';
import { TURN } from '../shared/math.ts';

export interface Point {
    readonly x: number;
    readonly y: number;
}

export interface Sketch {
    readonly points: readonly Point[];
    readonly closed: boolean;
}

export interface Side {
    index: number;
    from: Point;
    to: Point;
    length: number;
    /** False for the side that closes the part: its length follows from the others. */
    editable: boolean;
}

interface Corner {
    /** Index of the point. */
    index: number;
    /** Between the two sides, from 0 to 180 degrees. */
    degrees: number;
}

export const EMPTY: Sketch = { points: [], closed: false };
export const MAX_POINTS = 200;
/** Two points closer than this are the same point. */
const SAME_POINT = 0.05;
const MAX_COORDINATE = 100_000;

export const pointAt = (sketch: Sketch, index: number) => required(sketch.points[index], `points[${index}]`);
export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const direction = (a: Point, b: Point) => Math.atan2(b.y - a.y, b.x - a.x);
const round = (value: number) => Math.round(value * 1000) / 1000;
const at = (x: number, y: number): Point => ({ x: round(x), y: round(y) });

/** A, B, … Z, A1, B1… */
export function pointName(index: number) {
    const turn = Math.floor(index / 26);
    return String.fromCharCode(65 + (index % 26)) + (turn > 0 ? String(turn) : '');
}

export function snap(point: Point, step: number): Point {
    return step > 0 ? at(Math.round(point.x / step) * step, Math.round(point.y / step) * step) : at(point.x, point.y);
}

/** The point on the nearest multiple of 45° around `from`, its length rounded to the step. */
export function alignTo(from: Point, point: Point, step: number): Point {
    const angle = (Math.round(direction(from, point) / (Math.PI / 4)) * Math.PI) / 4;
    const length = distance(from, point);
    const rounded = step > 0 ? Math.round(length / step) * step : length;
    return at(from.x + Math.cos(angle) * rounded, from.y + Math.sin(angle) * rounded);
}

export function addPoint(sketch: Sketch, point: Point): Sketch {
    const last = sketch.points.at(-1);
    if (sketch.closed || sketch.points.length >= MAX_POINTS || (last && distance(last, point) < SAME_POINT)) {
        return sketch;
    }
    return { ...sketch, points: [...sketch.points, at(point.x, point.y)] };
}

export const canClose = (sketch: Sketch) => !sketch.closed && sketch.points.length >= 3;

export function setClosed(sketch: Sketch, closed: boolean): Sketch {
    return closed === sketch.closed || (closed && !canClose(sketch)) ? sketch : { ...sketch, closed };
}

export function removePoint(sketch: Sketch, index: number): Sketch {
    const points = sketch.points.filter((_, other) => other !== index);
    return points.length === sketch.points.length ? sketch : { points, closed: sketch.closed && points.length >= 3 };
}

/** Moves the points after `index` by a rotation around the point `index`, then a translation to `to`. */
function moveTail(sketch: Sketch, index: number, to: Point, turn: number): Sketch {
    const pivot = pointAt(sketch, index);
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const points = sketch.points.map((point, other) => {
        if (other < index) return point;
        const dx = point.x - pivot.x;
        const dy = point.y - pivot.y;
        return at(to.x + dx * cos - dy * sin, to.y + dx * sin + dy * cos);
    });
    return { ...sketch, points };
}

/**
 * Moves a point. With `keepShape`, the rest of an open part follows as one block: its lengths and its angles do not
 * change. The points of a closed part move alone.
 */
export function movePoint(sketch: Sketch, index: number, to: Point, keepShape: boolean): Sketch {
    const from = pointAt(sketch, index);
    if (!keepShape || sketch.closed) {
        return { ...sketch, points: sketch.points.map((point, other) => (other === index ? at(to.x, to.y) : point)) };
    }
    const neighbour = sketch.points[index === 0 ? 1 : index - 1];
    if (!neighbour || distance(neighbour, to) < SAME_POINT) return sketch;
    return moveTail(sketch, index, to, direction(neighbour, to) - direction(neighbour, from));
}

/** The sides, in order; the last one of a closed part returns to the first point. */
export function sides(sketch: Sketch): Side[] {
    const { points, closed } = sketch;
    const count = closed ? points.length : points.length - 1;
    return Array.from({ length: Math.max(0, count) }, (_, index) => {
        const from = pointAt(sketch, index);
        const to = pointAt(sketch, (index + 1) % points.length);
        return { index, from, to, length: distance(from, to), editable: index < points.length - 1 };
    });
}

export function corners(sketch: Sketch): Corner[] {
    const { points, closed } = sketch;
    const list: Corner[] = [];
    for (let index = closed ? 0 : 1; index < points.length - (closed ? 0 : 1); index += 1) {
        const point = pointAt(sketch, index);
        const before = pointAt(sketch, (index - 1 + points.length) % points.length);
        const after = pointAt(sketch, (index + 1) % points.length);
        const turn = Math.abs(direction(point, after) - direction(point, before));
        list.push({ index, degrees: ((turn > Math.PI ? TURN - turn : turn) * 180) / Math.PI });
    }
    return list;
}

/** Gives a side its exact length; the rest of the part follows. */
export function setLength(sketch: Sketch, side: number, length: number): Sketch {
    if (side < 0 || side >= sketch.points.length - 1 || !(length >= 0.1 && length <= MAX_COORDINATE)) return sketch;
    const from = pointAt(sketch, side);
    const to = pointAt(sketch, side + 1);
    const ratio = length / distance(from, to);
    return moveTail(sketch, side + 1, at(from.x + (to.x - from.x) * ratio, from.y + (to.y - from.y) * ratio), 0);
}

/** Gives a corner its exact angle, on the side where it already opens; the rest of the part follows. */
export function setAngle(sketch: Sketch, index: number, degrees: number): Sketch {
    if (index < 1 || index >= sketch.points.length - 1 || !(degrees >= 1 && degrees <= 180)) return sketch;
    const point = pointAt(sketch, index);
    const before = direction(point, pointAt(sketch, index - 1));
    const after = direction(point, pointAt(sketch, index + 1));
    const opening = Math.sin(after - before) < 0 ? -1 : 1;
    return moveTail(sketch, index, point, before + (opening * degrees * Math.PI) / 180 - after);
}

export function measure(sketch: Sketch) {
    const total = sides(sketch).reduce((sum, side) => sum + side.length, 0);
    const doubled = sketch.closed
        ? sides(sketch).reduce((sum, { from, to }) => sum + from.x * to.y - to.x * from.y, 0)
        : 0;
    return { length: total, area: Math.abs(doubled) / 2, clockwise: doubled > 0 };
}

export function boundsOf(points: readonly Point[]) {
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}

/** Reads a stored part; anything unexpected gives null. */
export function parseSketch(json: string | null): Sketch | null {
    if (!json) return null;
    try {
        const { points, closed } = JSON.parse(json) as { points?: unknown; closed?: unknown };
        if (!Array.isArray(points) || points.length > MAX_POINTS) return null;
        const valid = points.every(
            (point: Partial<Point> | null) =>
                Math.abs(point?.x ?? Infinity) <= MAX_COORDINATE && Math.abs(point?.y ?? Infinity) <= MAX_COORDINATE
        );
        return valid
            ? {
                  points: points.map((point: Point) => at(point.x, point.y)),
                  closed: closed === true && points.length >= 3,
              }
            : null;
    } catch {
        return null;
    }
}

/** A bracket with a sloped side, to show what the workshop does. */
export const EXAMPLE: Sketch = {
    points: [
        [-90, -60],
        [90, -60],
        [90, -10],
        [40, 60],
        [-40, 60],
        [-40, 0],
        [-90, 0],
    ].map(([x = 0, y = 0]) => ({ x, y })),
    closed: true,
};
