// What stands along a course, behind the runners: nobody can touch it. The same course always has the same.
import * as THREE from 'three/webgpu';
import { lerp } from '../../shared/math.ts';
import { rand, seedFromString } from '../../shared/random.ts';
import { required } from '../../shared/required.ts';
import type { LevelData, LevelObjectData } from '../course.ts';
import type { Theme, ThemeKind } from '../themes.ts';
import { jumping } from './paint.ts';
import { gradient, halo, plain, polygon, shade, tint } from './shapes.ts';
import type { Parts } from './shapes.ts';
import type { Palette } from './walls.ts';

/** At the back of the ground, which is seen a little from above. */
const BACK = -1.05;
/** Room that each thing takes on both sides, and over its surface. */
const REACH = 0.9;
const TALLEST = 3;
/** Units from one to the next. */
const GAP = [1.7, 4.6] as const;
/** On less than this, there is nothing. */
const NARROWEST = 3;

interface Brush {
    palette: Palette;
    /** The second colour of the theme. */
    second: THREE.Color;
    /** A number between these two. */
    between: (low: number, high: number) => number;
}

/** Draws something that stands on 0. `side` is -1 when it will hang. */
type Draw = (brush: Brush, side: number) => Partial<Parts>;

const box = (width: number, height: number, x: number, y = 0) =>
    new THREE.BoxGeometry(width, height, 0.12).translate(x, y + height / 2, 0);

/** A few blades that the wind has bent. */
const grass: Draw = ({ palette, between }) => ({
    solid: Array.from({ length: 6 }, (_, index) => {
        const x = (index - 2.5) * 0.17 + between(-0.05, 0.05);
        const height = between(0.22, 0.62);
        const blade = new THREE.ShapeGeometry(polygon([x - 0.05, 0], [x + 0.05, 0], [x + between(-0.2, 0.2), height]));
        return gradient(blade, palette.near, tint(palette.near, 0.22));
    }),
});

const flower: Draw = ({ palette, second, between }) => {
    const height = between(0.5, 1);
    const petals = [0, 1, 2, 3, 4].map((index) => {
        const angle = (index / 5) * Math.PI * 2;
        const petal = new THREE.CircleGeometry(0.1, 12);
        return plain(petal.translate(Math.cos(angle) * 0.13, height + Math.sin(angle) * 0.13, 0.08), second);
    });
    return {
        solid: [plain(box(0.05, height, 0), palette.near)],
        light: [...petals, plain(new THREE.CircleGeometry(0.08, 12).translate(0, height, 0.1), tint(second, 0.7))],
    };
};

const bush: Draw = ({ palette, between }) => ({
    solid: [-0.42, 0.45, 0].map((x, index) => {
        const radius = between(0.3, 0.42) + (index === 2 ? 0.16 : 0);
        const ball = new THREE.CircleGeometry(radius, 18).translate(x, radius * 0.6, index * 0.02);
        return gradient(ball, shade(palette.near, 0.55), tint(palette.near, 0.1));
    }),
});

/** Snow, sand or stone. */
const mound: Draw = ({ palette, between }) => ({
    solid: [-0.25, 0.4].map((x, index) => {
        const heap = new THREE.CircleGeometry(1, 20, 0, Math.PI);
        const [width, height] = [between(0.35, 0.6), between(0.2, 0.5)];
        return gradient(
            heap.scale(width, height, 1).translate(x, 0, index * 0.02),
            palette.near,
            tint(palette.edge, 0.2)
        );
    }),
});

const lamp: Draw = ({ palette, between }) => {
    const height = between(1.3, 2.3);
    return {
        solid: [plain(box(0.08, height, 0), palette.near), plain(box(0.4, 0.09, 0), palette.near)],
        light: [plain(box(0.26, 0.26, 0, height), tint(palette.edge, 0.4))],
        glow: [halo(0.95, palette.edge, 0.5).translate(0, height + 0.13, 0)],
    };
};

/** They jump on each beat. */
const bars: Draw = ({ palette, between }, side) => ({
    light: [-2, -1, 0, 1, 2].map((index) => {
        const bar = box(0.2, between(0.2, 0.7), index * 0.28);
        return jumping(gradient(bar, shade(palette.edge, 0.12), shade(palette.edge, 0.6)), side * between(0.3, 1.3));
    }),
});

const DRAWS: Readonly<Record<ThemeKind, readonly [Draw, ...Draw[]]>> = {
    neon: [bars, lamp],
    metro: [lamp, bars],
    circuit: [bars, lamp],
    storm: [grass, lamp],
    forest: [grass, bush, grass],
    garden: [grass, flower, bush],
    crystal: [mound, lamp],
    frost: [mound, lamp],
    sunrise: [grass, flower, bush],
    coast: [grass, mound],
    orbit: [lamp, mound],
    volcanic: [mound, lamp],
};

/** Nothing stands in front of what a runner has to see. */
function isFree(objects: readonly LevelObjectData[], x: number, surface: number, side: number) {
    const [low, high] = side === 1 ? [surface, surface + TALLEST] : [surface - TALLEST, surface];
    return !objects.some(
        ({ type, x: left, y, width, height }) =>
            type !== 'Coin' &&
            left < x + REACH &&
            left + width > x - REACH &&
            y < high - 0.01 &&
            y + height > low + 0.01
    );
}

export interface Standing {
    parts: Parts;
    x: number;
    /** 1 on the ground, -1 under a ceiling. */
    side: number;
}

export function decorate({ id, objects }: LevelData, theme: Theme, palette: Palette): Standing[] {
    const source = { seed: seedFromString(id) };
    const between = (low: number, high: number) => lerp(low, high, rand(source));
    const brush = { palette, second: new THREE.Color(theme.secondary), between };
    const draws = DRAWS[theme.kind];
    const standing: Standing[] = [];
    for (const { type, x: left, y, width, height } of objects) {
        if ((type !== 'Ground' && type !== 'Ceiling') || width < NARROWEST) continue;
        const side = type === 'Ground' ? 1 : -1;
        const surface = side === 1 ? y + height : y;
        const right = left + width - REACH;
        for (let x = left + REACH + between(0, 1); x < right; x += between(...GAP)) {
            if (!isFree(objects, x, surface, side)) continue;
            const draw = required(draws[Math.floor(rand(source) * draws.length)], 'something to draw');
            const { solid = [], light = [], glow = [] } = draw(brush, side);
            const put = (part: THREE.BufferGeometry) =>
                (side === 1 ? part : part.rotateZ(Math.PI)).translate(x, surface, BACK);
            standing.push({
                parts: { solid: solid.map(put), light: light.map(put), glow: glow.map(put) },
                x,
                side,
            });
        }
    }
    return standing;
}
