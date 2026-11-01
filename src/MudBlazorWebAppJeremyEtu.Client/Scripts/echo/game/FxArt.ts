// The particle sprite atlas, painted procedurally on one canvas at start-up (no image file).
// Every sprite is a grey-scale shading plus an alpha mask; FxRenderer multiplies it by the particle's
// palette colour, so one cell serves every world. Shapes follow the look of the toon characters:
// a crisp, slightly darker outline, two-tone cel shading, soft glows only where a thing emits light.
//
//   SPRITES                  the cells (name, size, painter)
//   layoutAtlas(sprites, n)  pure shelf packing -> { size, rects: { name: { x, y, w, h, u0, v0, du, dv, ax, ay } } }
//   paintSprite(ctx, rect, painter)  paints one cell (also usable on a stand-in context in tests)
//   createAtlas({ size })    browser only: -> { texture, rects, size, dispose() }
import * as THREE from 'three';
import { required } from '../../shared/required.ts';
import { inUnits } from './fxart/Paint.ts';
import type { CellSize, Ctx } from './fxart/Paint.ts';
import { leaf, petal } from './fxart/Leaves.ts';
import { bubble, burst, chip, puff } from './fxart/Body.ts';
import { dot, flare, glow, ring, ringSoft, slash, sparkle, spark, streak, twinkle } from './fxart/Light.ts';

export type { Ctx, CellSize, GradientStop } from './fxart/Paint.ts';
export interface AtlasRect {
    x: number;
    y: number;
    w: number;
    h: number;
    u0: number;
    v0: number;
    du: number;
    dv: number;
    ax: number;
    ay: number;
}
export interface Sprite {
    name: string;
    w: number;
    h: number;
    draw: (ctx: Ctx, rect: CellSize) => void;
}

export const ATLAS_SIZE = 1024;

const square = 192;
export const SPRITES: readonly Sprite[] = Object.freeze([
    {
        name: 'leafA',
        w: square,
        h: square,
        draw: (ctx, rect) => inUnits(ctx, rect, (c, r) => leaf(c, r, { bulge: 0.6, lower: 0.34, seed: 11 })),
    },
    {
        name: 'leafB',
        w: square,
        h: square,
        draw: (ctx, rect) =>
            inUnits(ctx, rect, (c, r) => leaf(c, r, { bulge: 0.36, lower: 0.3, tip: -0.96, seed: 23 })),
    },
    {
        name: 'leafC',
        w: square,
        h: square,
        draw: (ctx, rect) =>
            inUnits(ctx, rect, (c, r) => leaf(c, r, { bulge: 0.86, lower: 0.52, tip: -0.8, seed: 37 })),
    },
    {
        name: 'petalA',
        w: square,
        h: square,
        draw: (ctx, rect) => inUnits(ctx, rect, (c, r) => petal(c, r, { wide: 0.5, notch: false })),
    },
    {
        name: 'petalB',
        w: square,
        h: square,
        draw: (ctx, rect) => inUnits(ctx, rect, (c, r) => petal(c, r, { wide: 0.62, notch: true })),
    },
    { name: 'sparkle', w: square, h: square, draw: (ctx, rect) => inUnits(ctx, rect, sparkle) },
    { name: 'twinkle', w: square, h: square, draw: (ctx, rect) => inUnits(ctx, rect, twinkle) },
    { name: 'glow', w: square, h: square, draw: (ctx, rect) => inUnits(ctx, rect, glow) },
    { name: 'dot', w: square, h: square, draw: (ctx, rect) => inUnits(ctx, rect, dot) },
    { name: 'puffA', w: square, h: square, draw: (ctx, rect) => inUnits(ctx, rect, (c, r) => puff(c, r, 5)) },
    { name: 'puffB', w: square, h: square, draw: (ctx, rect) => inUnits(ctx, rect, (c, r) => puff(c, r, 91)) },
    { name: 'ring', w: square, h: square, draw: (ctx, rect) => inUnits(ctx, rect, ring) },
    { name: 'ringSoft', w: square, h: square, draw: (ctx, rect) => inUnits(ctx, rect, ringSoft) },
    { name: 'burst', w: square, h: square, draw: (ctx, rect) => inUnits(ctx, rect, (c, r) => burst(c, r, 7)) },
    { name: 'flare', w: square, h: square, draw: (ctx, rect) => inUnits(ctx, rect, flare) },
    { name: 'bubble', w: square, h: square, draw: (ctx, rect) => inUnits(ctx, rect, bubble) },
    { name: 'slash', w: square, h: square, draw: (ctx, rect) => inUnits(ctx, rect, slash) },
    { name: 'chip', w: 96, h: 96, draw: (ctx, rect) => inUnits(ctx, rect, (c, r) => chip(c, r, 3)) },
    { name: 'streak', w: 384, h: 64, draw: (ctx, rect) => streak(ctx, rect) },
    { name: 'spark', w: 192, h: 64, draw: (ctx, rect) => spark(ctx, rect) },
]);

// Shelf packing, left to right. Pure, so it can be checked without a canvas. `v0` is measured from the
// bottom because the canvas texture is flipped when uploaded.
export function layoutAtlas(sprites: readonly Sprite[] = SPRITES, size = ATLAS_SIZE) {
    const rects: Record<string, AtlasRect> = {};
    let x = 0;
    let y = 0;
    let row = 0;
    for (const sprite of sprites) {
        if (x + sprite.w > size) {
            y += row;
            x = 0;
            row = 0;
        }
        if (y + sprite.h > size) throw new Error(`FxArt: ${sprite.name} does not fit in a ${size}px atlas`);
        rects[sprite.name] = {
            x,
            y,
            w: sprite.w,
            h: sprite.h,
            u0: x / size,
            v0: 1 - (y + sprite.h) / size,
            du: sprite.w / size,
            dv: sprite.h / size,
            ax: sprite.w >= sprite.h ? 1 : sprite.w / sprite.h,
            ay: sprite.h >= sprite.w ? 1 : sprite.h / sprite.w,
        };
        x += sprite.w;
        row = Math.max(row, sprite.h);
    }
    return { size, rects };
}

export function paintSprite(ctx: Ctx, rect: AtlasRect, sprite: Sprite) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.w, rect.h);
    ctx.clip();
    ctx.translate(rect.x + rect.w / 2, rect.y + rect.h / 2);
    sprite.draw(ctx, rect);
    ctx.restore();
}

export function createAtlas({ size = ATLAS_SIZE }: { size?: number } = {}) {
    const layout = layoutAtlas(SPRITES, size);
    const image = document.createElement('canvas');
    image.width = image.height = size;
    const ctx = image.getContext('2d');
    if (!ctx) throw new Error('FxArt: canvas 2D context unavailable');
    for (const sprite of SPRITES)
        paintSprite(ctx, required(layout.rects[sprite.name], `atlas rect ${sprite.name}`), sprite);
    const texture = new THREE.CanvasTexture(image);
    // Premultiplied so the soft edges never pick up a dark fringe; mipmapped so tiny motes stay smooth.
    texture.colorSpace = THREE.NoColorSpace;
    texture.premultiplyAlpha = true;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = 1;
    return {
        texture,
        image,
        rects: layout.rects,
        size,
        dispose() {
            texture.dispose();
        },
    };
}
