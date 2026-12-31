// What the drawing shows, as SVG path data. Pure functions: the browser moves the same shapes that
// tools/draw.ts writes into the page, so the sheet is complete before any script runs.
import { terrainHeight, terrainSlope } from '../../journey/terrain.ts';
import type { Level } from '../../journey/terrain.ts';
import { RIDER_FOOT } from '../../journey/world-sequence.ts';
import { hundredth, TURN } from '../../shared/math.ts';
import { at, n } from './figure.ts';
import type { Vec } from './figure.ts';
import type { Flight, Ride } from './ride.ts';

/** Pixels per metre, before the scale that the style sheet gives to small screens. */
export const PX = 20;
/** The relief is drawn by lengths of 40 metres, with a survey point every 10. */
export const LENGTH = 40;
const SURVEY = 10;
/** Under the sand, further than the bottom of any screen. */
const DEPTH = 1200;
/** Layer of loose sand, dotted as on a geological section. */
const LOOSE = 34;
/** Width after which the ridges repeat. */
export const RIDGE_PERIOD = 2400;

const format = (options: Intl.NumberFormatOptions) => new Intl.NumberFormat('fr-FR', options);
const one = format({ minimumFractionDigits: 1, maximumFractionDigits: 1 });
const two = format({ minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = format({ maximumFractionDigits: 0, signDisplay: 'exceptZero' });
const formatMetres = (value: number) => `${one.format(value)} m`;
export const formatSpeed = (value: number) => `${one.format(value)} m/s`;

const X = (metres: number) => metres * PX;
const Y = (metres: number) => -metres * PX;
/** Where the board is when the centre of the rider is at this point. */
export const board = ([x, y]: Vec): Vec => [X(x), Y(y - RIDER_FOOT)];
export const drawTrail = (points: readonly Vec[]) => `M${points.map((point) => at(board(point))).join('L')}`;

const fine = (value: number) => String(hundredth(value));
/** A smooth line through evenly spaced points: T bends it from one middle to the next, for one point a sample. */
function smooth(points: readonly Vec[]) {
    const [first, second, ...rest] = points as readonly [Vec, Vec, ...Vec[]];
    let previous = second;
    let path = `M${at(first)}Q${fine(second[0])} ${fine(second[1])}`;
    for (const [index, point] of rest.entries()) {
        path += `${index === 0 ? ' ' : 'T'}${fine((previous[0] + point[0]) / 2)} ${fine((previous[1] + point[1]) / 2)}`;
        previous = point;
    }
    return `${path}L${at(previous)}`;
}

export interface Survey {
    x: number;
    distance: string;
    altitude: string;
    slope: string;
}

export interface Stretch {
    sand: string;
    loose: string;
    mass: string;
    posts: string;
    surveys: Survey[];
}

/** One length of the relief: the line of the sand, what is under it and its survey points. */
export function drawStretch(level: Level, index: number): Stretch {
    const from = index * LENGTH;
    const line = Array.from({ length: LENGTH + 1 }, (_, step): Vec => [
        X(from + step),
        Y(terrainHeight(level, from + step)),
    ]);
    const under = line.filter((_, step) => step % 4 === 0).map(([x, y]): Vec => [x, y + LOOSE]);
    const surveys = Array.from({ length: LENGTH / SURVEY }, (_, post) => survey(level, from + post * SURVEY));
    const sand = smooth(line);
    return {
        sand,
        loose: `${sand}L${under.reverse().map(at).join('L')}Z`,
        mass: `${sand}V${DEPTH}H${X(from)}Z`,
        posts: surveys.map(({ x, y }) => `M${x} ${n(y)}V${DEPTH}`).join(''),
        surveys,
    };
}

function survey(level: Level, x: number) {
    const altitude = terrainHeight(level, x);
    return {
        x: X(x),
        y: Y(altitude),
        distance: String(x),
        altitude: two.format(altitude),
        slope: `${signed.format(terrainSlope(level, x) * 100)} %`,
    };
}

/** Closed arrow head, long and thin as on a workshop drawing. */
export function arrow([x, y]: Vec, angle: number, size = 11) {
    const wing = (turn: number) => at([x - Math.cos(angle + turn) * size, y - Math.sin(angle + turn) * size]);
    return `M${at([x, y])}L${wing(0.19)}L${wing(-0.19)}Z`;
}

export interface Label {
    x: number;
    y: number;
    text: string;
}

export interface JumpDrawing {
    arc: string;
    lines: string;
    arrows: string;
    length: Label;
    height: Label;
}

/** A jump and its dimensions: the length above it, and the height from the sand to the top. */
export function drawJump(level: Level, { points, top }: Flight): JumpDrawing {
    const start = points[0] ?? top;
    const end = points.at(-1) ?? top;
    const [x0, y0] = board(start);
    const [x1, y1] = board(end);
    const [xt, yt] = board(top);
    const sand = Y(terrainHeight(level, top[0]));
    const line = yt - 58;
    return {
        arc: drawTrail(points),
        lines:
            `M${at([x0, y0 - 8])}V${n(line - 8)}M${at([x1, y1 - 8])}V${n(line - 8)}` +
            `M${at([x0, line])}H${n(x1)}M${at([xt, yt])}V${n(sand)}`,
        arrows:
            arrow([x0, line], Math.PI) +
            arrow([x1, line], 0) +
            arrow([xt, yt], -TURN / 4) +
            arrow([xt, sand], TURN / 4),
        length: { x: (x0 + x1) / 2, y: line, text: formatMetres(end[0] - start[0]) },
        height: { x: xt, y: (yt + sand) / 2, text: formatMetres((sand - yt) / PX) },
    };
}

/** Speed as an arrow: its length and its direction are those of the ride. */
export function drawSpeed(ride: Ride) {
    const slope = ride.grounded ? terrainSlope(ride.level, ride.x) : ride.vy / Math.max(ride.speed, 1);
    const angle = -Math.atan(slope);
    const point = (length: number): Vec => [Math.cos(angle) * length, Math.sin(angle) * length];
    const length = 26 + ride.speed * 3;
    const [x, y] = point(length);
    // On the sand, the arrow lies along it: its value is written above the highest point under the text, which is up to
    // 140 units wide on a phone, where the drawing is smaller and the text is not.
    const [, foot] = board([ride.x, ride.y]);
    const sand = [0, 35, 70, 105, 140].map((ahead) => Y(terrainHeight(ride.level, ride.x + (x + ahead) / PX)) - foot);
    return {
        line: `M${at(point(24))}L${at(point(length - 6))}`,
        head: arrow([x, y], angle),
        text: [x, ride.grounded ? Math.min(...sand) - 14 : y] satisfies Vec,
    };
}

/** A ridge in the distance: slow waves that repeat, so that it can scroll for ever. */
export function drawRidge(height: number, seed: number) {
    const points: Vec[] = [];
    for (let x = -RIDGE_PERIOD; x <= RIDGE_PERIOD * 3; x += 60) {
        const turn = (x / RIDGE_PERIOD) * TURN;
        const wave =
            Math.sin(turn * 2 + seed) +
            Math.sin(turn * 5 + seed * 2.3) * 0.42 +
            Math.sin(turn * 11 + seed * 4.7) * 0.12;
        points.push([x, Math.round(-height * (0.6 + wave * 0.36))]);
    }
    return `${smooth(points)}V${DEPTH}H${-RIDGE_PERIOD}Z`;
}
