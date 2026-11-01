import { leaf, path } from './Canvas.ts';
import type { WorldPalette } from './Palettes.ts';

export function tree(
    ctx: CanvasRenderingContext2D,
    x: number,
    foot: number,
    height: number,
    width: number,
    p: WorldPalette,
    rng: () => number,
    near = false
) {
    const top = foot - height;
    const color = ctx.createLinearGradient(x - width, top, x + width, foot);
    color.addColorStop(0, p.dark);
    color.addColorStop(0.42, p.bark);
    color.addColorStop(0.69, p.green);
    color.addColorStop(1, p.dark);
    path(
        ctx,
        [
            [x - width * 1.8, foot + 20],
            [x - width * 0.6, foot - 35, x - width * 0.2, foot - 140, x - width * 0.7, foot - height * 0.42],
            [x - width * 1.4, foot - height * 0.7, x + width * 0.2, top + 70, x - width * 0.9, top],
            [x + width * 0.8, top],
            [x + width * 1.7, top + 135, x + width * 0.2, foot - height * 0.5, x + width * 0.6, foot - 130],
            [x + width * 0.7, foot - 65, x + width * 1.6, foot, x + width * 2.2, foot + 20],
        ],
        color
    );
    ctx.lineCap = 'round';
    for (let side = -1; side <= 1; side += 2) {
        ctx.strokeStyle = p.bark;
        ctx.lineWidth = width * 0.3;
        ctx.beginPath();
        ctx.moveTo(x, top + height * 0.3);
        ctx.bezierCurveTo(
            x + side * 95,
            top + height * 0.36,
            x + side * 185,
            top + height * 0.08,
            x + side * 260,
            top + height * 0.22
        );
        ctx.stroke();
        ctx.lineWidth = width * 0.12;
        ctx.strokeStyle = p.leaf;
        ctx.globalAlpha = 0.22;
        ctx.stroke();
        ctx.globalAlpha = 1;
    }
    for (let index = 0; index < 24; index++) {
        ctx.globalAlpha = index % 3 ? 0.12 : 0.24;
        ctx.strokeStyle = index % 3 ? p.light : p.dark;
        ctx.lineWidth = 1 + rng() * 3;
        const px = x + (rng() - 0.5) * width * 1.5;
        ctx.beginPath();
        ctx.moveTo(px, top);
        ctx.bezierCurveTo(px + 35, top + height * 0.3, px - 40, top + height * 0.6, px + 23, foot);
        ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (let index = 0; index < (near ? 120 : 85); index++) {
        const px = x + (rng() - 0.5) * 540;
        const py = top + rng() * 120 + 100;
        leaf(ctx, px, py, 45 + rng() * 85, (rng() - 0.5) * 3.4, index % 4 ? p.green : p.dark, p.leaf, 0.47);
    }
    for (let vine = 0; vine < 5; vine++) {
        const px = x + (vine - 2) * 62;
        const drop = 80 + rng() * 200;
        ctx.strokeStyle = p.green;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(px, top + 155);
        ctx.bezierCurveTo(px + 15, top + 220, px - 20, top + drop + 140, px + 12, top + drop + 155);
        ctx.stroke();
        for (let index = 0; index < 6; index++)
            leaf(ctx, px + 4, top + 160 + (drop * index) / 6, 17 + rng() * 12, index % 2 ? 1.1 : -1.1, p.green, p.leaf);
    }
}
