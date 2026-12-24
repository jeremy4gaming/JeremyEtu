// The part, drawn as SVG: the same text goes to the screen and to the exported file. It only holds numbers and names
// of points, never what someone typed.
import { required } from '../shared/required.ts';
import { boundsOf, corners, distance, measure, pointAt, pointName, sides } from './model.ts';
import type { Point, Side, Sketch } from './model.ts';

export interface View {
    /** Millimetres at the centre of the sheet. */
    x: number;
    y: number;
    /** Pixels per millimetre. */
    scale: number;
}

interface Marks {
    selected?: number | undefined;
    /** The next point, before it is placed. */
    draft?: Point | null;
}

const INK = '#17233c';
const DIMENSION = '#50607d';
const ACCENT = '#d93a3f';
const FONT = `font-family="Inter, 'Segoe UI', Arial, sans-serif"`;

const n = (value: number) => String(Math.round(value * 1000) / 1000);
export const formatNumber = (value: number) => String(Math.round(value * 10) / 10).replace('.', ',');
const along = (from: Point, angle: number, length: number): Point => ({
    x: from.x + Math.cos(angle) * length,
    y: from.y + Math.sin(angle) * length,
});
const line = (a: Point, b: Point) => `M${n(a.x)} ${n(a.y)}L${n(b.x)} ${n(b.y)}`;

interface Label {
    at: Point;
    content: string;
    size: number;
    color: string;
    degrees?: number;
}

function text({ at, content, size, color, degrees = 0 }: Label) {
    const turn = degrees === 0 ? '' : ` transform="rotate(${n(degrees)} ${n(at.x)} ${n(at.y)})"`;
    return (
        `<text x="${n(at.x)}" y="${n(at.y)}" font-size="${n(size)}" fill="${color}" text-anchor="middle" ` +
        `dominant-baseline="central" paint-order="stroke" stroke="#fbfcfd" stroke-width="${n(size * 0.35)}" ` +
        `stroke-linejoin="round"${turn}>${content}</text>`
    );
}

/** What a value must not cover: a line, a point, or a text seen as the line it is written on, with some room around. */
interface Mark {
    from: Point;
    to: Point;
    half: number;
    /** A circle that holds it. */
    middle: Point;
    reach: number;
}

function mark(from: Point, to: Point, half = 0): Mark {
    const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    return { from, to, half, middle, reach: distance(from, to) / 2 + half };
}

const halfWidth = ({ content, size }: Label) => content.length * 0.29 * size;

function markOf(label: Label): Mark {
    const half = 0.6 * label.size;
    const angle = ((label.degrees ?? 0) * Math.PI) / 180;
    const reach = Math.max(0, halfWidth(label) - half);
    return mark(along(label.at, angle, -reach), along(label.at, angle, reach), half);
}

/** From a point to the nearest place of a line. */
function gap(point: Point, { from, to }: Mark) {
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    const place = ((point.x - from.x) * dx + (point.y - from.y) * dy) / (dx * dx + dy * dy || 1);
    const t = Math.min(1, Math.max(0, place));
    return Math.hypot(point.x - from.x - t * dx, point.y - from.y - t * dy);
}

const turnOf = (a: Point, b: Point, c: Point) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
const crossing = (a: Mark, b: Mark) =>
    turnOf(a.from, a.to, b.from) !== turnOf(a.from, a.to, b.to) &&
    turnOf(b.from, b.to, a.from) !== turnOf(b.from, b.to, a.to);
/** Most of the marks are far apart: that is seen first, at no cost. */
const near = (a: Mark, b: Mark) =>
    Math.abs(a.middle.x - b.middle.x) < a.reach + b.reach && Math.abs(a.middle.y - b.middle.y) < a.reach + b.reach;
const touch = (a: Mark, b: Mark) =>
    near(a, b) &&
    (Math.min(gap(a.from, b), gap(a.to, b), gap(b.from, a), gap(b.to, a)) < a.half + b.half || crossing(a, b));

interface DrawnSide extends Side {
    angle: number;
    /** Direction of its extension lines: where nothing else of the part is drawn. */
    normal: number;
}

function drawnSides(sketch: Sketch): DrawnSide[] {
    const { clockwise } = measure(sketch);
    const { left, top, width, height } = boundsOf(sketch.points);
    return sides(sketch).map((side) => {
        const { from, to } = side;
        const angle = Math.atan2(to.y - from.y, to.x - from.x);
        const cross = (to.x - from.x) * (top + height / 2 - from.y) - (to.y - from.y) * (left + width / 2 - from.x);
        const outside = (sketch.closed ? clockwise : cross > 0) ? -1 : 1;
        return { ...side, angle, normal: angle + (Math.PI / 2) * outside };
    });
}

interface Dimension {
    path: string;
    /** Its line and its two extension lines. */
    marks: Mark[];
    /** Its length, in the middle of its line first, then at every other place it may take. */
    places: Label[];
}

/** Dimension line, its two extension lines and its arrows. */
function dimension(side: DrawnSide, px: number): Dimension {
    const { from, to, length, angle, normal } = side;
    const [a, b] = [along(from, normal, 24 * px), along(to, normal, 24 * px)];
    const arrow = (tip: Point, back: number) =>
        line(along(tip, back - 0.35, 7 * px), tip) + line(tip, along(tip, back + 0.35, 7 * px));
    const extensions = [from, to].map((end) => mark(along(end, normal, 7 * px), along(end, normal, 29 * px)));
    const drawn = length > 34 * px;
    return {
        path:
            extensions.map((extension) => line(extension.from, extension.to)).join('') +
            (drawn ? line(a, b) + arrow(a, angle) + arrow(b, angle + Math.PI) : ''),
        marks: drawn ? [...extensions, mark(a, b)] : extensions,
        places: placesOf(side, px),
    };
}

/** Along the dimension line between its two arrows, the nearest to the middle first, then past one of its ends. */
function placesOf({ from, length, angle, normal }: DrawnSide, px: number): Label[] {
    const size = 12.5 * px;
    const content = formatNumber(length);
    let degrees = (angle * 180) / Math.PI;
    // Read from the bottom or from the right of the sheet, as on any technical drawing.
    if (degrees > 89.99) degrees -= 180;
    if (degrees < -90.01) degrees += 180;
    const middle = along(along(from, angle, length / 2), normal, 25 * px);
    const label = (shift: number) => ({ at: along(middle, angle, shift), content, size, color: DIMENSION, degrees });
    const half = halfWidth(label(0));
    const room = Math.max(0, length / 2 - half - 9 * px);
    const shifts = [0];
    for (let step = 1; step * 6 * px < room + 6 * px; step += 1) {
        const shift = Math.min(step * 6 * px, room);
        shifts.push(shift, -shift);
    }
    const past = length / 2 + half + 5 * px;
    return [...shifts, past, -past].map(label);
}

/** The first place where a length covers nothing; if there is none, the first one where it covers no other text. */
function placeLengths(dimensions: readonly Dimension[], outline: readonly Mark[], taken: readonly Mark[]): Label[] {
    const texts = [...taken];
    const lines = [...outline, ...dimensions.flatMap(({ marks }) => marks)];
    return dimensions.map(({ places, marks }) => {
        const isFree = (place: Label, among: readonly Mark[]) => {
            const own = markOf(place);
            return !among.some((other) => touch(own, other) && !marks.includes(other));
        };
        const chosen =
            places.find((place) => isFree(place, texts) && isFree(place, lines)) ??
            places.find((place) => isFree(place, texts)) ??
            required(places[0], 'places[0]');
        texts.push(markOf(chosen));
        return chosen;
    });
}

/** An arc and its value, or the usual small square for a right angle. */
function corner(sketch: Sketch, index: number, degrees: number, px: number): { path: string; value?: Label } {
    const { points } = sketch;
    const at = pointAt(sketch, index);
    const before = pointAt(sketch, (index - 1 + points.length) % points.length);
    const after = pointAt(sketch, (index + 1) % points.length);
    if (degrees > 179.5 || Math.min(distance(at, before), distance(at, after)) < 26 * px) return { path: '' };
    const first = Math.atan2(before.y - at.y, before.x - at.x);
    const second = Math.atan2(after.y - at.y, after.x - at.x);
    const sweep = Math.sin(second - first) > 0 ? 1 : 0;
    const stroke = `fill="none" stroke="${ACCENT}" stroke-width="${n(1.3 * px)}"`;
    if (Math.abs(degrees - 90) < 0.05) {
        const [a, b] = [along(at, first, 11 * px), along(at, second, 11 * px)];
        const c = along(a, second, 11 * px);
        return { path: `<path d="${line(a, c)}L${n(b.x)} ${n(b.y)}" ${stroke}/>` };
    }
    const radius = 18 * px;
    const [a, b] = [along(at, first, radius), along(at, second, radius)];
    const middle = first + ((sweep === 1 ? 1 : -1) * degrees * Math.PI) / 360;
    const value = { at, content: `${formatNumber(degrees)}°`, size: 11.5 * px, color: ACCENT };
    // A value is wider than it is high: it stands further from the arc when it is beside it than above it.
    const half = Math.abs(Math.cos(middle)) * halfWidth(value) + Math.abs(Math.sin(middle)) * 0.5 * value.size;
    return {
        path: `<path d="M${n(a.x)} ${n(a.y)}A${n(radius)} ${n(radius)} 0 0 ${sweep} ${n(b.x)} ${n(b.y)}" ${stroke}/>`,
        value: { ...value, at: along(at, middle, radius + 6 * px + half) },
    };
}

function pointMarks(sketch: Sketch, px: number, selected: number | undefined) {
    return sketch.points
        .map((point, index) => {
            const chosen = index === selected;
            return (
                `<circle cx="${n(point.x)}" cy="${n(point.y)}" r="${n((chosen ? 7 : 4.5) * px)}" ` +
                `fill="${chosen ? ACCENT : '#ffffff'}" stroke="${chosen ? '#ffffff' : INK}" stroke-width="${n(2 * px)}"/>`
            );
        })
        .join('');
}

/** Names on the open side of each point, opposite to the angle: between the extension lines, or past their end. */
function pointNames({ points }: Sketch, all: readonly DrawnSide[], px: number): Label[] {
    return points.map((point, index) => {
        const around = all.filter(({ from, to }) => from === point || to === point);
        // Sum of the unit vectors towards the neighbours: the bisector of the angle.
        let [x, y] = [0, 0];
        for (const { from, to, length } of around) {
            const other = from === point ? to : from;
            x += (other.x - point.x) / (length || 1);
            y += (other.y - point.y) / (length || 1);
        }
        const away = Math.hypot(x, y) < 0.01 ? -Math.PI / 4 : Math.atan2(-y, -x);
        // Less than 25° from an extension line, the name would be written on it.
        const crowded = around.some(({ normal }) => Math.cos(away - normal) > 0.906);
        const at = along(point, away, (crowded ? 37 : 17) * px);
        return { at, content: pointName(index), size: 11 * px, color: INK };
    });
}

function draftMark(sketch: Sketch, draft: Point, px: number) {
    const last = sketch.points.at(-1);
    const cross = 6 * px;
    const target =
        `<path d="M${n(draft.x - cross)} ${n(draft.y)}h${n(2 * cross)}M${n(draft.x)} ${n(draft.y - cross)}v${n(2 * cross)}" ` +
        `stroke="${ACCENT}" stroke-width="${n(1.5 * px)}"/>`;
    if (!last || sketch.closed) return target;
    const length = distance(last, draft);
    const middle = { x: (last.x + draft.x) / 2, y: (last.y + draft.y) / 2 - 14 * px };
    return (
        `<path d="${line(last, draft)}" fill="none" stroke="${ACCENT}" stroke-width="${n(1.5 * px)}" ` +
        `stroke-dasharray="${n(6 * px)} ${n(5 * px)}"/>${target}` +
        (length > 0 ? text({ at: middle, content: `${formatNumber(length)} mm`, size: 12.5 * px, color: ACCENT }) : '')
    );
}

/** `px`: size of a pixel in millimetres; the texts and the marks keep their size on screen at every zoom. */
export function sketchMarkup(sketch: Sketch, px: number, marks: Marks = {}) {
    const { points, closed } = sketch;
    const outline = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${n(point.x)} ${n(point.y)}`).join('');
    const shape =
        points.length > 1
            ? `<path d="${outline}${closed ? 'Z' : ''}" fill="${closed ? 'rgb(89 140 200 / 0.14)' : 'none'}" ` +
              `stroke="${INK}" stroke-width="${n(2.4 * px)}" stroke-linejoin="round" stroke-linecap="round"/>`
            : '';
    const all = drawnSides(sketch);
    const angles = corners(sketch).map(({ index, degrees }) => corner(sketch, index, degrees, px));
    // The names and the angles have a single place. Then come the lengths, the shortest first: it has the least room.
    const fixed = [...pointNames(sketch, all, px), ...angles.flatMap(({ value }) => value ?? [])];
    const dimensions = all
        .filter(({ length }) => length >= 16 * px)
        .toSorted((a, b) => a.length - b.length)
        .map((side) => dimension(side, px));
    const dots = points.map((point) => mark(point, point, 5 * px));
    const lengths = placeLengths(
        dimensions,
        all.map(({ from, to }) => mark(from, to)),
        [...fixed.map(markOf), ...dots]
    );
    return (
        `<g ${FONT}>${shape}` +
        dimensions
            .map(({ path }) => `<path d="${path}" fill="none" stroke="${DIMENSION}" stroke-width="${n(px)}"/>`)
            .join('') +
        angles.map(({ path }) => path).join('') +
        [...lengths, ...fixed].map(text).join('') +
        pointMarks(sketch, px, marks.selected) +
        (marks.draft ? draftMark(sketch, marks.draft, px) : '') +
        '</g>'
    );
}

const GRID_STEPS = [1, 5, 10, 50, 100, 500, 1000, 5000];

interface Area {
    left: number;
    top: number;
    width: number;
    height: number;
}

/** Graph paper: the smallest step that stays readable, with a stronger line now and then */
export function gridMarkup({ left, top, width, height }: Area, px: number) {
    const step = GRID_STEPS.find((candidate) => candidate >= 9 * px) ?? 10_000;
    const lines = (spacing: number) => {
        let path = '';
        for (let x = Math.ceil(left / spacing) * spacing; x <= left + width; x += spacing)
            path += `M${n(x)} ${n(top)}v${n(height)}`;
        for (let y = Math.ceil(top / spacing) * spacing; y <= top + height; y += spacing)
            path += `M${n(left)} ${n(y)}h${n(width)}`;
        return path;
    };
    const strong = String(step).startsWith('5') ? step * 10 : step * 5;
    return (
        `<path d="${lines(step)}" stroke="#e6ebf2" stroke-width="${n(px)}"/>` +
        `<path d="${lines(strong)}" stroke="#cfd8e4" stroke-width="${n(px)}"/>`
    );
}

/** A complete file, at its real size: printed at 100 %, 10 mm are 10 mm. */
export function sketchFile(sketch: Sketch) {
    const { left, top, width, height } = boundsOf(sketch.points);
    const px = Math.max(width, height, 20) / 700;
    const margin = 48 * px;
    const [w, h] = [width + 2 * margin, height + 2 * margin];
    const markup =
        `<svg xmlns="http://www.w3.org/2000/svg" width="${n(w)}mm" height="${n(h)}mm" ` +
        `viewBox="${n(left - margin)} ${n(top - margin)} ${n(w)} ${n(h)}">` +
        `<rect x="${n(left - margin)}" y="${n(top - margin)}" width="${n(w)}" height="${n(h)}" fill="#fbfcfd"/>` +
        `${sketchMarkup(sketch, px)}</svg>`;
    return { markup, ratio: w / h };
}

const MIN_SCALE = 0.05;
const MAX_SCALE = 60;

/** Zoom around a point of the sheet, which stays under the pointer. */
export function zoomView(view: View, factor: number, around: Point): View {
    const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, view.scale * factor));
    const kept = view.scale / scale;
    return { x: around.x + (view.x - around.x) * kept, y: around.y + (view.y - around.y) * kept, scale };
}

/** The whole part, with room for its dimensions; an empty sheet shows 2 pixels per millimetre. */
export function fitView(sketch: Sketch, width: number, height: number, unit = 1): View {
    if (sketch.points.length === 0) return { x: 0, y: 0, scale: 2 };
    // On a small sheet, only the room that the dimensions need.
    const margin = Math.min(65 * unit, Math.max(44 * unit, 0.15 * Math.min(width, height)));
    const bounds = boundsOf(sketch.points);
    const scale = Math.min(
        Math.max(40, width - 2 * margin) / Math.max(bounds.width, 1),
        Math.max(40, height - 2 * margin) / Math.max(bounds.height, 1)
    );
    return {
        x: bounds.left + bounds.width / 2,
        y: bounds.top + bounds.height / 2,
        scale: Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale)),
    };
}
