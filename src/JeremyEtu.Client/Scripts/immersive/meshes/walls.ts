// The ground, the ceiling, the blocks and the spikes.
import * as THREE from 'three/webgpu';
import { smooth } from '../../shared/math.ts';
import type { LevelObjectData } from '../course.ts';
import type { Theme } from '../themes.ts';
import { INK, beam, faceted, gradient, painted, plain, shade, tint } from './shapes.ts';
import type { Parts } from './shapes.ts';

export interface Palette {
    /** The ground close to its surface, then far from it. */
    near: THREE.Color;
    far: THREE.Color;
    block: THREE.Color;
    edge: THREE.Color;
}

/** Everything that kills, on every course. */
export const DANGER = new THREE.Color('#ff3d68');

/** From front to back. */
const GROUND_DEPTH = 2.4;
const BLOCK_DEPTH = 1.8;
/** Thickness of a line of light. */
const LINE = 0.1;
/** How far the light of an edge goes down a wall, and where the wall is lost in the dark. */
const SHEEN = 1.5;
const DARK = 9;
/** Sides of the slabs of the ground: they tell the speed. */
const SLAB = 3;
/** How far a surface lights the air in front of it. */
const AIR = 1.6;

export function paletteOf(theme: Theme): Palette {
    const horizon = new THREE.Color(theme.horizon);
    const accent = new THREE.Color(theme.accent);
    return {
        near: horizon.clone().lerp(accent, 0.16),
        far: shade(horizon, 0.1),
        block: horizon.clone().lerp(accent, 0.32),
        edge: tint(accent, 0.12),
    };
}

const box = (width: number, height: number, depth: number, x: number, y: number, z = 0) =>
    new THREE.BoxGeometry(width, height, depth).translate(x, y, z);

/** The ground, or the ceiling: all the light is on the surface where one runs. */
export function drawGround({ type, x, y, width, height }: LevelObjectData, { near, far, edge }: Palette): Parts {
    const side = type === 'Ground' ? 1 : -1;
    const surface = side === 1 ? y + height : y;
    const middle = x + width / 2;
    const color = new THREE.Color();
    const sheen = near.clone().lerp(edge, 0.5);
    const at = (depth: number) =>
        depth < SHEEN
            ? color.lerpColors(sheen, near, depth / SHEEN)
            : color.lerpColors(near, far, smooth(depth / DARK));
    const paint = (geometry: THREE.BufferGeometry, light = 1) =>
        painted(geometry, (_x, y_) => at(Math.abs(surface - y_)).multiplyScalar(light));

    const rows = Math.ceil(height / SHEEN);
    const wall = new THREE.BoxGeometry(width, height, GROUND_DEPTH, 1, rows).translate(middle, y + height / 2, 0);
    const front = GROUND_DEPTH / 2 + 0.01;
    const first = Math.floor(x / SLAB) + 1;
    const joints = Array.from({ length: Math.ceil((x + width) / SLAB) - first }, (_, index) => {
        const joint = new THREE.PlaneGeometry(0.06, DARK, 1, 6);
        return paint(joint.translate((first + index) * SLAB, surface - (side * DARK) / 2, front), 1.5);
    });
    const ends = [x + LINE / 2, x + width - LINE / 2].map((end) => {
        const line = new THREE.PlaneGeometry(LINE, DARK / 2, 1, 4);
        return paint(line.translate(end, surface - (side * DARK) / 4, front), 2.2);
    });
    return {
        solid: [paint(wall), ...joints, ...ends],
        light: [plain(box(width, LINE, GROUND_DEPTH + 0.06, middle, surface - (side * LINE) / 2), edge)],
        glow: [beam(width, side * AIR, edge, 0.3).translate(middle, surface, 0)],
    };
}

/** A dark body in a frame of light. */
export function drawBlock({ x, y, width, height }: LevelObjectData, { block, edge }: Palette): Parts {
    const middle = x + width / 2;
    const center = y + height / 2;
    const line = LINE * 0.8;
    const bar = (w: number, h: number, dx: number, dy: number) =>
        plain(box(w, h, 0.04, middle + dx, center + dy, BLOCK_DEPTH / 2), edge);
    return {
        solid: [gradient(box(width, height, BLOCK_DEPTH, middle, center), shade(block, 0.3), block)],
        light: [
            bar(width, line, 0, (height - line) / 2),
            bar(width, line, 0, (line - height) / 2),
            bar(line, height, (line - width) / 2, 0),
            bar(line, height, (width - line) / 2, 0),
        ],
        glow: [],
    };
}

/** As many spikes as the width allows, side by side. The light behind each one draws its outline. */
export function drawSpikes({ type, x, y, width, height }: LevelObjectData): Parts {
    const count = Math.max(1, Math.round(width / height));
    const size = width / count;
    const side = type === 'Spike' ? 1 : -1;
    const cones = Array.from({ length: count }, (_, index) => {
        const cone = faceted(new THREE.ConeGeometry(size * 0.42, height * 0.86, 4, 3));
        return gradient(cone, INK, DANGER).translate((index + 0.5) * size - width / 2, -height * 0.07, 0);
    });
    const outlines = Array.from({ length: count }, (_, index) => {
        // A triangle in a circle is 1.5 high and √3 wide.
        const outline = new THREE.CircleGeometry(1, 3).rotateZ(Math.PI / 2).scale(size / Math.sqrt(3), height / 1.5, 1);
        return plain(outline, DANGER).translate((index + 0.5) * size - width / 2, -height / 6, -0.05);
    });
    const foot = plain(box(width, LINE * 0.6, 1, 0, -height / 2 + LINE * 0.3), DANGER);
    const put = (part: THREE.BufferGeometry) =>
        (side === 1 ? part : part.rotateZ(Math.PI)).translate(x + width / 2, y + height / 2, 0);
    return {
        solid: cones.map(put),
        light: [...outlines, foot].map(put),
        glow: [beam(width, AIR, DANGER, 0.3).translate(0, -height / 2, 0)].map(put),
    };
}
