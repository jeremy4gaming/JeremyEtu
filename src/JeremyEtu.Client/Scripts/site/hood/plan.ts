// A course of Immersive, drawn like a section. One unit of the plan is one unit of the game; as in every SVG, y goes
// down.
import { hangs } from '../../immersive/course.ts';
import type { LevelData, LevelObjectData } from '../../immersive/course.ts';
import { MODES } from '../../immersive/gameplay.ts';
import type { Mode, ObjectType } from '../../immersive/gameplay.ts';
import { OUTLINES } from '../../immersive/outlines.ts';
import { n, shape } from './shapes.ts';
import type { Shape } from './shapes.ts';

/** A part of the course, as wide and as high as a drawing shows it. */
export interface View {
    from: number;
    to: number;
    bottom: number;
    top: number;
}

/** Room before the start line and after the finish line. */
const MARGIN = 4;
const BAND_WIDTH = 62;
/** Room under the lowest surface and above the highest one. */
const BELOW = 1.4;
const ABOVE = 1.8;

/** What a runner lands on, or crashes on. */
const SOLID: readonly ObjectType[] = [
    'Ground',
    'Ceiling',
    'Block',
    'Spike',
    'Stalactite',
    'Saw',
    'Ring',
    'GravityRing',
];

/** Lowest and highest surfaces of a part of the course. */
function heightsOf(objects: readonly LevelObjectData[], from: number, to: number) {
    const seen = objects.filter(({ type, x, width }) => SOLID.includes(type) && x + width > from && x < to);
    return {
        bottom: Math.min(...seen.map(({ type, y, height }) => (type === 'Ground' ? y + height : y))),
        top: Math.max(...seen.map(({ type, y, height }) => (type === 'Ceiling' ? y : y + height))),
    };
}

export function wholeCourse({ objects, length }: LevelData): View {
    const [from, to] = [-MARGIN, length + MARGIN];
    const { bottom, top } = heightsOf(objects, from, to);
    return { from, to, bottom: bottom - BELOW, top: top + ABOVE };
}

/** A course is far too long for one line: it is cut into bands, an even number of them to fill two columns. */
export function bandsOf(level: LevelData): View[] {
    const { from, to } = wholeCourse(level);
    const count = 2 * Math.max(1, Math.round((to - from) / BAND_WIDTH / 2));
    const width = (to - from) / count;
    const parts = Array.from({ length: count }, (_, index) => {
        const [left, right] = [from + index * width, from + (index + 1) * width];
        return { from: left, to: right, ...heightsOf(level.objects, left, right) };
    });
    // All of the same height: the course goes up and down, each band follows it.
    const height = Math.max(...parts.map(({ bottom, top }) => top - bottom)) + BELOW + ABOVE;
    return parts.map(({ bottom, ...part }) => ({ ...part, bottom: bottom - BELOW, top: bottom - BELOW + height }));
}

export const viewBox = ({ from, to, bottom, top }: View) => `${n(from)} ${n(-top)} ${n(to - from)} ${n(top - bottom)}`;

/** The side of a vehicle around this point. */
export const outlineOf = (mode: Mode, size: number, x = 0, y = 0) =>
    `M${OUTLINES[mode].map(([dx, dy]) => `${n(x + dx * size)} ${n(-y - dy * size)}`).join('L')}z`;

const box = ({ x, y, width, height }: LevelObjectData) =>
    `M${n(x)} ${n(-y - height)}h${n(width)}v${n(height)}h${n(-width)}z`;
const oval = (x: number, y: number, rx: number, ry = rx) =>
    `M${n(x - rx)} ${n(-y)}a${n(rx)} ${n(ry)} 0 1 0 ${n(2 * rx)} 0a${n(rx)} ${n(ry)} 0 1 0 ${n(-2 * rx)} 0z`;
const middleOf = ({ x, y, width, height }: LevelObjectData) => [x + width / 2, y + height / 2] as const;

/** A row of spikes is as wide as it has spikes. */
function spikes({ type, x, y, width, height }: LevelObjectData) {
    const count = Math.max(1, Math.round(width / height));
    const half = n(width / count / 2);
    const [foot, tip] = type === 'Spike' ? [y, height] : [y + height, -height];
    return `M${n(x)} ${n(-foot)}${`l${half} ${n(-tip)}l${half} ${n(tip)}`.repeat(count)}z`;
}

function saw(item: LevelObjectData) {
    const [x, y] = middleOf(item);
    const arm = item.width * 0.68;
    return `${oval(x, y, item.width / 2)}M${n(x - arm)} ${n(-y)}h${n(2 * arm)}M${n(x)} ${n(-y - arm)}v${n(2 * arm)}`;
}

/** A pad, and an arrow that says which way it throws. */
function pad(item: LevelObjectData, objects: readonly LevelObjectData[]) {
    const { x, y, width, height } = item;
    const [foot, side] = hangs(item, objects) ? [y - 0.45, -1] : [y + height + 0.45, 1];
    const arm = n(width * 0.28);
    return `${box(item)}M${n(x + width * 0.22)} ${n(-foot)}l${arm} ${n(-0.6 * side)}l${arm} ${n(0.6 * side)}`;
}

function ring(item: LevelObjectData) {
    const [x, y] = middleOf(item);
    return oval(x, y, item.width / 2) + oval(x, y, item.width * 0.28);
}

const PORTAL_SIGNS: Partial<Record<ObjectType, string>> = {
    SpeedPortal: 'm-0.45 -0.45l0.45 0.45l-0.45 0.45m0.45 -0.9l0.45 0.45l-0.45 0.45',
    SizePortal: 'm-0.3 -0.3h0.6v0.6h-0.6z',
    GravityPortal: 'm-0.35 -0.35l0.35 -0.4l0.35 0.4m0 0.7l-0.35 0.4l-0.35 -0.4',
};

/** What a portal changes is drawn in it: the speed, the size, the way down, or the vehicle. */
function portal(item: LevelObjectData) {
    const [x, y] = middleOf(item);
    const sign = PORTAL_SIGNS[item.type];
    const inside = sign ? `M${n(x)} ${n(-y)}${sign}` : outlineOf(MODES[item.type as keyof typeof MODES], 0.8, x, y);
    return oval(x, y, item.width / 2, item.height / 2) + inside;
}

/** The slabs of the ground touch each other: drawn as one, they leave no line between them. So does a ceiling. */
function drawWalls(objects: readonly LevelObjectData[], type: 'Ground' | 'Ceiling') {
    const slabs = objects.filter((item) => item.type === type).toSorted((a, b) => a.x - b.x);
    let d = '';
    let close = '';
    let end = Number.NEGATIVE_INFINITY;
    for (const { x, y, width, height } of slabs) {
        const [surface, far] = type === 'Ground' ? [y + height, y] : [y, y + height];
        if (x - end > 0.01) d += `${close}M${n(x)} ${n(-far)}`;
        d += `V${n(-surface)}H${n(x + width)}`;
        close = `V${n(-far)}z`;
        end = x + width;
    }
    return d + close;
}

/** Coins change nothing to a run: the plan leaves them out. */
const INKS: readonly [kind: string, types: readonly ObjectType[], draw: typeof pad][] = [
    ['block', ['Block'], box],
    ['spike', ['Spike', 'Stalactite'], spikes],
    ['saw', ['Saw'], saw],
    ['pad', ['Pad', 'GravityPad'], pad],
    ['ring', ['Ring', 'GravityRing'], ring],
    [
        'portal',
        ['SpeedPortal', 'SizePortal', 'GravityPortal', ...(Object.keys(MODES) as (keyof typeof MODES)[])],
        portal,
    ],
];

export function drawCourse({ objects, length }: LevelData, { from, to, bottom, top }: View): Shape[] {
    const shown = objects.filter(({ x, width }) => x + width > from && x < to);
    const drawings = [
        ['ground', drawWalls(shown, 'Ground') + drawWalls(shown, 'Ceiling')],
        ...INKS.map(([kind, types, draw]) => [
            kind,
            shown
                .filter(({ type }) => types.includes(type))
                .map((item) => draw(item, objects))
                .join(''),
        ]),
    ];
    const inks = drawings.flatMap(([kind, d]) => (d ? [shape('path', { class: `p-${kind}`, d })] : []));
    if (length < to) inks.push(shape('path', { class: 'p-finish', d: `M${n(length)} ${n(-bottom)}V${n(-top)}` }));
    return inks;
}
