// The ground, the ceiling, the blocks and the spikes.
import * as THREE from 'three/webgpu';
import { lerp, smooth } from '../../shared/math.ts';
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
/** How far the light of an edge goes down a wall, where the wall is at its darkest, and where it ends: off any screen. */
const SHEEN = 1.5;
const DARK = 9;
const DEEP = 24;
/** Side of the tiles of the ground: they tell the speed. */
const TILE = 3;
/** How far a surface lights the air in front of it. */
const AIR = 1.6;

export function paletteOf(theme: Theme): Palette {
    const horizon = new THREE.Color(theme.horizon);
    const accent = new THREE.Color(theme.accent);
    const near = horizon.clone().lerp(accent, 0.16);
    return {
        near,
        // Not black: a phone held upright shows more of the walls than of the course.
        far: shade(near, 0.3),
        block: horizon.clone().lerp(accent, 0.32),
        edge: tint(accent, 0.12),
    };
}

const box = (width: number, height: number, depth: number, x: number, y: number, z = 0) =>
    new THREE.BoxGeometry(width, height, depth).translate(x, y, z);

/** The joints of the tiles between these two places: the same ones for the whole course. */
function jointsBetween(from: number, to: number) {
    const first = Math.floor(from / TILE) + 1;
    return Array.from({ length: Math.max(0, Math.ceil(to / TILE) - first) }, (_, index) => (first + index) * TILE);
}

/**
 * The ground, or the ceiling: all the light is on the surface where one runs. `edges`: where it stops, instead of going
 * on at the same height.
 */
export function drawGround(
    { type, x, y, width, height }: LevelObjectData,
    { near, far, edge }: Palette,
    edges: readonly number[]
): Parts {
    const side = type === 'Ground' ? 1 : -1;
    const surface = side === 1 ? y + height : y;
    const depth = Math.max(height, DEEP);
    const middle = x + width / 2;
    const color = new THREE.Color();
    const sheen = near.clone().lerp(edge, 0.5);
    const at = (below: number) =>
        below < SHEEN
            ? color.lerpColors(sheen, near, below / SHEEN)
            : color.lerpColors(near, far, smooth(below / DARK));
    const paint = (geometry: THREE.BufferGeometry, lightAt: (below: number) => number) =>
        painted(geometry, (_x, height_) => {
            const below = Math.abs(surface - height_);
            return at(below).multiplyScalar(lightAt(below));
        });

    const rows = Math.ceil(depth / SHEEN);
    const wall = new THREE.BoxGeometry(width, depth, GROUND_DEPTH, 1, rows);
    wall.translate(middle, surface - (side * depth) / 2, 0);
    const front = GROUND_DEPTH / 2 + 0.01;
    const [low, high] = side === 1 ? [surface - DEEP, surface] : [surface, surface + DEEP];
    const joints = [
        ...jointsBetween(x, x + width).map((place) =>
            new THREE.PlaneGeometry(0.06, DEEP, 1, DEEP / SHEEN).translate(place, (low + high) / 2, front)
        ),
        ...jointsBetween(low, high).map((place) =>
            new THREE.PlaneGeometry(width, 0.06).translate(middle, place, front)
        ),
    ].map((joint) => paint(joint, () => 1.5));
    const ends = edges.map((end) => {
        const line = new THREE.PlaneGeometry(LINE, DARK / 2, 1, 4);
        line.translate(end + (Math.sign(middle - end) * LINE) / 2, surface - (side * DARK) / 4, front);
        return paint(line, (below) => lerp(2.2, 1, (2 * below) / DARK));
    });
    // Behind the surface, so that both show. No lamp of the scene lights a ceiling.
    const shine = plain(box(width, LINE, GROUND_DEPTH + 0.06, middle, surface - side * (LINE / 2 + 0.01)), edge);
    const underside = plain(box(width, 0.01, GROUND_DEPTH, middle, surface), sheen);
    return {
        solid: [paint(wall, () => 1), ...joints, ...ends],
        light: side === 1 ? [shine] : [shine, underside],
        glow: [beam(width, side * AIR, edge, 0.3).translate(middle, surface, 0)],
    };
}

/** What holds a block in the air: posts down to this height, or chains up to it. */
export type Holder = { kind: 'posts' | 'chains'; to: number } | null;

/** Units between two posts, or two chains. */
const HOLDERS = 2.6;

function drawHolder({ x, y, width, height }: LevelObjectData, holder: Holder, color: THREE.Color) {
    if (!holder) return [];
    const [low, high] = holder.kind === 'posts' ? [holder.to, y] : [y + height, holder.to];
    const count = Math.max(1, Math.round(width / HOLDERS));
    const places = Array.from({ length: count }, (_, index) => x + ((index + 0.5) * width) / count);
    if (holder.kind === 'posts')
        return places.map((at) => plain(box(0.16, high - low, 0.1, at, (low + high) / 2, -1), color));
    const links = Math.ceil((high - low) / 0.5);
    return places.flatMap((at) =>
        Array.from({ length: links }, (_, index) =>
            plain(box(index % 2 === 0 ? 0.2 : 0.08, 0.42, 0.1, at, low + (index + 0.5) * 0.5, -1), color)
        )
    );
}

/** A dark body in a frame of light, and a faint line at each unit. */
export function drawBlock(object: LevelObjectData, { block, edge }: Palette, holder: Holder): Parts {
    const { x, y, width, height } = object;
    const middle = x + width / 2;
    const center = y + height / 2;
    const line = LINE * 0.8;
    const bar = (w: number, h: number, dx: number, dy: number) =>
        plain(box(w, h, 0.04, middle + dx, center + dy, BLOCK_DEPTH / 2), edge);
    const faint = shade(edge, 0.3);
    const grid = [
        ...unitsIn(width).map((at) => box(0.04, height, 0.02, x + at, center, BLOCK_DEPTH / 2)),
        ...unitsIn(height).map((at) => box(width, 0.04, 0.02, middle, y + at, BLOCK_DEPTH / 2)),
    ].map((part) => plain(part, faint));
    return {
        solid: [
            gradient(box(width, height, BLOCK_DEPTH, middle, center), shade(block, 0.3), block),
            ...grid,
            ...drawHolder(object, holder, shade(block, 0.45)),
        ],
        light: [
            bar(width, line, 0, (height - line) / 2),
            bar(width, line, 0, (line - height) / 2),
            bar(line, height, (line - width) / 2, 0),
            bar(line, height, (width - line) / 2, 0),
        ],
        glow: [],
    };
}

/** The whole units strictly inside a length. */
const unitsIn = (length: number) => Array.from({ length: Math.max(0, Math.ceil(length) - 1) }, (_, index) => index + 1);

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
