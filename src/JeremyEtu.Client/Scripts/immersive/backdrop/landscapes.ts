// Landscapes of the themes: each function paints a plane (far, middle, near) with its palette.
import * as THREE from 'three/webgpu';
import { PERIOD, waves } from './painter.ts';
import type { Painter, Point } from './painter.ts';

export interface LayerPalette {
    /** Colour at the foot of the layer, close to the haze. */
    low: THREE.Color;
    high: THREE.Color;
    accent: THREE.Color;
    secondary: THREE.Color;
}

export interface LayerFrame {
    paint: Painter;
    colors: LayerPalette;
    random: () => number;
    /** 0 = far, 1 = middle, 2 = near. */
    depth: number;
}

export type LayerPainter = (frame: LayerFrame) => void;

export const BASE = -16;
const WHITE = new THREE.Color('#ffffff');

function lighter(color: THREE.Color, amount: number) {
    return color.clone().lerp(WHITE, amount);
}

function darker(color: THREE.Color, amount: number) {
    return color.clone().multiplyScalar(1 - amount);
}

// Evenly spread positions with some disorder, kept away from the seam of the period.
function spread(random: () => number, count: number) {
    const cell = PERIOD / count;
    return Array.from({ length: count }, (_, index) => (index + 0.25 + random() * 0.5) * cell);
}

function hillCrest(depth: number) {
    return depth === 0
        ? waves(2.4, [2, 0.9, 0.4], [5, 0.35, 1.7])
        : depth === 1
          ? waves(0.9, [3, 0.7, 2.1], [7, 0.25, 0.3])
          : waves(-0.7, [2, 0.5, 4], [5, 0.3, 1.1]);
}

export function paintHills({ paint, colors, depth }: LayerFrame) {
    paint.ridge(hillCrest(depth), BASE, colors.low, colors.high);
}

export function paintConifers(frame: LayerFrame) {
    const { paint, colors, random, depth } = frame;
    paintHills(frame);
    const crest = hillCrest(depth);
    for (const x of spread(random, 26 - depth * 4)) {
        const size = (0.9 + random() * 0.8) * (0.8 + depth * 0.35);
        const foot = crest(x) - 0.15;
        paint.quad(x - 0.07 * size, foot, x + 0.07 * size, foot + 0.5 * size, darker(colors.high, 0.4));
        for (let stage = 0; stage < 3; stage += 1) {
            const y = foot + (0.35 + stage * 0.55) * size;
            const half = (0.62 - stage * 0.15) * size;
            const top: Point = [x, y + 0.95 * size];
            paint.triangle([x - half, y], [x, y], top, colors.high, colors.high, lighter(colors.high, 0.05));
            paint.triangle([x, y], [x + half, y], top, darker(colors.high, 0.22));
        }
    }
}

export function paintRoundTrees(frame: LayerFrame) {
    const { paint, colors, random, depth } = frame;
    paintHills(frame);
    const crest = hillCrest(depth);
    for (const x of spread(random, 15 - depth * 2)) {
        const size = (0.8 + random() * 0.6) * (0.9 + depth * 0.3);
        const foot = crest(x) - 0.15;
        const flowering = random() > 0.62;
        const leaf = flowering ? colors.high.clone().lerp(colors.secondary, 0.45) : colors.high;
        paint.quad(x - 0.09 * size, foot, x + 0.09 * size, foot + 1.3 * size, darker(colors.high, 0.45));
        const crown: [dx: number, dy: number, radius: number][] = [
            [-0.45, 1.4, 0.55],
            [0.45, 1.45, 0.55],
            [0, 1.85, 0.7],
        ];
        for (const [dx, dy, radius] of crown) {
            paint.disc([x + dx * size, foot + dy * size], radius * size, lighter(leaf, 0.04), leaf, 20);
        }
    }
}

export function paintCity({ paint, colors, random, depth }: LayerFrame) {
    const ground = [1.4, 0.2, -1.2][depth] ?? 0;
    let x = 0;
    while (x < PERIOD - 1) {
        const width = Math.min(1.3 + random() * 1.9, PERIOD - x);
        const height = (1.6 + random() * random() * 5.2) * (1 - depth * 0.14);
        const top = ground + height;
        paint.quad(x, BASE, x + width, top, colors.low, colors.high);
        paint.quad(x, top - 0.08, x + width, top, colors.high.clone().lerp(colors.accent, 0.45));
        if (random() > 0.68) {
            paint.quad(x + width * 0.48, top, x + width * 0.48 + 0.06, top + 0.9, colors.high);
            paint.disc([x + width * 0.48 + 0.03, top + 0.95], 0.09, colors.secondary, colors.secondary, 10);
        }
        paintWindows({ paint, colors, random, depth }, { x, width, top, ground });
        x += width + (random() > 0.75 ? 0.5 : 0.06);
    }
}

function paintWindows(
    { paint, colors, random, depth }: LayerFrame,
    { x, width, top, ground }: { x: number; width: number; top: number; ground: number }
) {
    const lit = [colors.accent, colors.secondary, lighter(colors.secondary, 0.5)];
    const strength = 0.45 + depth * 0.2;
    for (let wy = top - 0.45; wy > ground - 1.5; wy -= 0.42) {
        for (let wx = x + 0.22; wx < x + width - 0.3; wx += 0.4) {
            if (random() < 0.32) {
                const light = lit[Math.floor(random() * lit.length)] ?? colors.accent;
                paint.quad(wx, wy, wx + 0.17, wy + 0.2, colors.high.clone().lerp(light, strength));
            }
        }
    }
}

function paintPeaks({ paint, colors, random, depth }: LayerFrame, count: number, height: number, slope: number) {
    const ground = [0.8, -0.4, -1.6][depth] ?? 0;
    const peaks = spread(random, count).map((x): { x: number; top: number } => ({
        x,
        top: ground + height * (0.55 + random() * 0.6) * (1 - depth * 0.18),
    }));
    for (const { x, top } of peaks) {
        const half = (top - BASE) * slope;
        const ridge: Point = [x - half * 0.08, BASE];
        paint.triangle([x - half, BASE], ridge, [x, top], colors.low, colors.low, lighter(colors.high, 0.14));
        paint.triangle(ridge, [x + half, BASE], [x, top], colors.low, colors.low, darker(colors.high, 0.18));
    }
    return peaks;
}

export function paintMountains(frame: LayerFrame) {
    const peaks = paintPeaks(frame, 7 + frame.depth * 2, 5.4, 0.3);
    if (frame.depth < 2) {
        const snow = lighter(frame.colors.high, 0.6);
        for (const { x, top } of peaks) {
            const cap = 1.1;
            paintSnow(frame.paint, x, top, cap, snow);
        }
    }
}

function paintSnow(paint: Painter, x: number, top: number, cap: number, snow: THREE.Color) {
    const half = cap * 0.3;
    paint.triangle([x - half, top - cap], [x - half * 0.1, top - cap * 0.7], [x, top], snow);
    paint.triangle([x - half * 0.1, top - cap * 0.7], [x + half, top - cap], [x, top], darker(snow, 0.18));
}

export function paintCrystals(frame: LayerFrame) {
    const { paint, colors, random, depth } = frame;
    paintHills(frame);
    const crest = hillCrest(depth);
    for (const x of spread(random, 13)) {
        const foot = crest(x) - 0.4;
        for (let index = 0; index < 3; index += 1) {
            const lean = (index - 1) * 0.55 + (random() - 0.5) * 0.3;
            const length = (index === 1 ? 2.6 : 1.5) * (0.7 + random() * 0.7) * (0.85 + depth * 0.2);
            const half = 0.24 + random() * 0.14;
            const root = x + (index - 1) * 0.45;
            const tip: Point = [root + lean, foot + length];
            const shoulder = 0.78;
            const left: Point = [root - half + lean * shoulder, foot + length * shoulder];
            const right: Point = [root + half + lean * shoulder, foot + length * shoulder];
            const middle: Point = [root + lean * shoulder, foot + length * shoulder * 0.94];
            const light = colors.high.clone().lerp(colors.accent, 0.42);
            const dark = darker(light, 0.35);
            paint.triangle([root - half, foot], [root, foot], middle, colors.high, colors.high, light);
            paint.triangle([root - half, foot], middle, left, colors.high, light, light);
            paint.triangle([root, foot], [root + half, foot], right, colors.high, colors.high, dark);
            paint.triangle([root, foot], right, middle, colors.high, dark, dark);
            paint.triangle(left, middle, tip, light, light, lighter(light, 0.5));
            paint.triangle(middle, right, tip, dark, dark, light);
        }
    }
}

export function paintVolcanoes(frame: LayerFrame) {
    const { paint, colors, random, depth } = frame;
    if (depth === 2) {
        paintPeaks(frame, 15, 2.6, 0.2);
        return;
    }
    const lava = colors.accent;
    for (const x of spread(random, 4 + depth)) {
        const top = 3.2 + random() * 1.8 - depth * 1.6;
        const half = (top - BASE) * 0.42;
        const crater = 0.65;
        paint.triangle([x - half, BASE], [x, BASE], [x - crater, top], colors.low, colors.low, colors.high);
        paint.triangle([x, BASE], [x + crater, top], [x - crater, top], colors.low, colors.high, colors.high);
        paint.triangle(
            [x, BASE],
            [x + half, BASE],
            [x + crater, top],
            colors.low,
            colors.low,
            darker(colors.high, 0.25)
        );
        paint.quad(x - crater, top - 0.12, x + crater, top + 0.05, lava, lighter(lava, 0.4));
        let y = top - 0.1;
        let drift = x - 0.1;
        for (let index = 0; index < 5; index += 1) {
            const next = drift + (random() - 0.55) * 0.5;
            const width = 0.15 - index * 0.022;
            const color = lava.clone().lerp(colors.low, index * 0.18);
            paint.triangle([drift - width, y], [drift + width, y], [next + width, y - 0.6], color);
            paint.triangle([drift - width, y], [next + width, y - 0.6], [next - width, y - 0.6], color);
            y -= 0.6;
            drift = next;
        }
    }
    paint.ridge(waves(-0.4 - depth, [4, 0.4, 0], [9, 0.16, 1]), BASE, colors.low, darker(colors.high, 0.15));
}

export function paintIslands(frame: LayerFrame) {
    const { paint, colors, random, depth } = frame;
    const level = [0.9, -0.3, -1.5][depth] ?? 0;
    if (depth < 2) {
        for (const x of spread(random, 4)) {
            const width = 2.2 + random() * 2.4;
            paint.triangle(
                [x - width, level - 0.4],
                [x + width, level - 0.4],
                [x - width * 0.2, level + 1.7],
                colors.high
            );
            paint.triangle(
                [x, level - 0.4],
                [x + width * 1.5, level - 0.4],
                [x + width * 0.6, level + 1],
                darker(colors.high, 0.15)
            );
        }
    }
    const sea = colors.high.clone().lerp(colors.accent, 0.12);
    paint.ridge(waves(level, [8, 0.1, depth], [13, 0.06, 2]), BASE, colors.low, sea);
    for (let row = 0; row < 7; row += 1) {
        for (const x of spread(random, 9)) {
            const y = level - 0.35 - row * 0.42;
            paint.quad(x, y, x + 0.6 + random() * 1.4, y + 0.05, sea.clone().lerp(colors.secondary, 0.35 - row * 0.03));
        }
    }
}

export function paintPlanets(frame: LayerFrame) {
    const { paint, colors, random, depth } = frame;
    if (depth === 0) {
        const planets: [x: number, y: number, radius: number][] = [
            [12, 6.2, 1.5],
            [33, 4.4, 0.8],
            [51, 7.2, 2.1],
        ];
        for (const [index, [x, y, radius]] of planets.entries()) {
            const tone = index % 2 === 0 ? colors.accent : colors.secondary;
            const body = colors.high.clone().lerp(tone, 0.4);
            paint.disc([x, y], radius, lighter(body, 0.12), darker(body, 0.35));
            paint.ellipseRing([x, y], [radius * 1.5, radius * 0.38], radius * 0.2, 0.32, lighter(body, 0.3));
        }
    }
    const crest = waves([1.6, 0.4, -1.1][depth] ?? 0, [3, 0.5, 1], [8, 0.18, 0]);
    paint.ridge(crest, BASE, colors.low, colors.high);
    for (const x of spread(random, 9)) {
        const radius = 0.35 + random() * 0.5;
        const y = crest(x) - 0.6 - random() * 1.2;
        paint.ellipseRing([x, y], [radius, radius * 0.3], 0.09, 0, lighter(colors.high, 0.1));
    }
}
