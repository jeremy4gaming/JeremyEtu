// A course of Immersive, drawn like a section. One unit of the plan is one unit of the game; as in every SVG, y goes
// down.
import type { LevelData, LevelObjectData } from '../../immersive/course.ts';
import { parsePayload } from '../../immersive/util.ts';
import { n, shape } from './shapes.ts';
import type { Shape } from './shapes.ts';

/** A part of the course, seen from the ground to above the highest jump. */
export interface View {
    from: number;
    to: number;
}

export const TOP = 11;
export const HEIGHT = 12.4;
/** Room before the start line and after the finish line. */
const MARGIN = 4;
const BAND_WIDTH = 46;

export const wholeCourse = ({ metadata: { length } }: LevelData): View => ({ from: -MARGIN, to: length + MARGIN });

/** A course is far too long for one line: it is cut into bands, an even number of them to fill two columns. */
export function bandsOf(level: LevelData): View[] {
    const { from, to } = wholeCourse(level);
    const count = 2 * Math.max(1, Math.round((to - from) / BAND_WIDTH / 2));
    const width = (to - from) / count;
    return Array.from({ length: count }, (_, index) => ({
        from: from + index * width,
        to: from + (index + 1) * width,
    }));
}

export const viewBox = ({ from, to }: View) => `${n(from)} ${-TOP} ${n(to - from)} ${HEIGHT}`;

const box = ({ x, y, width, height }: LevelObjectData) =>
    `M${n(x)} ${n(-y - height)}h${n(width)}v${n(height)}h${n(-width)}z`;
const oval = (x: number, y: number, rx: number, ry = rx) =>
    `M${n(x - rx)} ${n(-y)}a${n(rx)} ${n(ry)} 0 1 0 ${n(2 * rx)} 0a${n(rx)} ${n(ry)} 0 1 0 ${n(-2 * rx)} 0z`;
const middleOf = ({ x, y, width, height }: LevelObjectData) => [x + width / 2, y + height / 2] as const;

const spike = ({ x, y, width, height }: LevelObjectData) =>
    `M${n(x)} ${n(-y)}l${n(width / 2)} ${n(-height)}l${n(width / 2)} ${n(height)}z`;

function saw(item: LevelObjectData) {
    const [x, y] = middleOf(item);
    const arm = item.width * 0.68;
    return `${oval(x, y, item.width / 2)}M${n(x - arm)} ${n(-y)}h${n(2 * arm)}M${n(x)} ${n(-y - arm)}v${n(2 * arm)}`;
}

/** A pad, and an arrow that says which way it throws. */
const pad = (item: LevelObjectData) =>
    `${box(item)}M${n(item.x + item.width * 0.22)} ${n(-item.y - item.height - 0.45)}l${n(item.width * 0.28)} -0.6l${n(item.width * 0.28)} 0.6`;

function ring(item: LevelObjectData) {
    const [x, y] = middleOf(item);
    return oval(x, y, item.width / 2) + oval(x, y, item.width * 0.28);
}

const PORTAL_SIGNS: Record<string, string> = {
    Speed: 'm-0.45 -0.45l0.45 0.45l-0.45 0.45m0.45 -0.9l0.45 0.45l-0.45 0.45',
    Size: 'm-0.3 -0.3h0.6v0.6h-0.6z',
};
const GRAVITY_SIGN = 'm-0.35 -0.35l0.35 -0.4l0.35 0.4m0 0.7l-0.35 0.4l-0.35 -0.4';

function portal(item: LevelObjectData) {
    const [x, y] = middleOf(item);
    const sign = PORTAL_SIGNS[String(parsePayload(item.payload)['portalType'])] ?? GRAVITY_SIGN;
    return `${oval(x, y, item.width / 2, item.height / 2)}M${n(x)} ${n(-y)}${sign}`;
}

/** Coins and decorations change nothing to a run: the plan leaves them out. */
const INKS: Record<string, (item: LevelObjectData) => string> = {
    ground: box,
    block: box,
    spike,
    saw,
    pad,
    ring,
    portal,
};

const kindOf = ({ type, y, height }: LevelObjectData) =>
    type === 'Block' && y + height <= 1 ? 'ground' : type.toLowerCase();

/** The slabs of the ground touch each other: drawn as one, they leave no line between them. */
function joinGround(objects: readonly LevelObjectData[]) {
    const joined: LevelObjectData[] = [];
    for (const slab of objects.filter((item) => kindOf(item) === 'ground').toSorted((a, b) => a.x - b.x)) {
        const last = joined.at(-1);
        if (last && slab.x - last.x - last.width < 0.01) last.width = slab.x + slab.width - last.x;
        else joined.push({ ...slab });
    }
    return joined;
}

export function drawCourse({ objects, metadata: { length } }: LevelData, { from, to }: View): Shape[] {
    const pieces = [...joinGround(objects), ...objects.filter((item) => kindOf(item) !== 'ground')];
    const shown = pieces.filter((item) => item.x + item.width > from && item.x < to);
    const inks = Object.entries(INKS).flatMap(([kind, draw]) => {
        const d = shown
            .filter((item) => kindOf(item) === kind)
            .map(draw)
            .join('');
        return d ? [shape('path', { class: `p-${kind}`, d })] : [];
    });
    if (length < to) inks.push(shape('path', { class: 'p-finish', d: `M${n(length)} -1V${-TOP}` }));
    return inks;
}
