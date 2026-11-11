// Feuilles et pétales : contour net, ombrage cel à deux tons et quelques traits de pinceau.
import { grey, rng, TAU } from './Paint.ts';
import type { Ctx } from './Paint.ts';

function leafShape(ctx: Ctx, bulge: number, lower: number, tip: number) {
    ctx.beginPath();
    ctx.moveTo(0, 0.82);
    ctx.bezierCurveTo(bulge * 1.15, lower, bulge * 0.9, tip * 0.5, 0, tip);
    ctx.bezierCurveTo(-bulge * 0.9, tip * 0.5, -bulge * 1.15, lower, 0, 0.82);
    ctx.closePath();
}

// Inside the leaf's clip: two-tone halves, brush strokes, the midrib and side veins.
function leafShading(ctx: Ctx, bulge: number, tip: number, random: () => number) {
    ctx.fillStyle = grey(1);
    ctx.fillRect(-1.2, -1.2, 1.2, 2.4);
    ctx.fillStyle = grey(0.7);
    ctx.fillRect(0, -1.2, 1.2, 2.4);
    // a few brush strokes so the flat halves do not look vector-clean
    ctx.lineCap = 'round';
    for (let index = 0; index < 5; index++) {
        const x = (random() - 0.5) * bulge * 1.6;
        ctx.strokeStyle = grey(x < 0 ? 1 : 0.9, 0.18);
        ctx.lineWidth = 0.05 + random() * 0.05;
        ctx.beginPath();
        ctx.moveTo(x * 0.6, 0.6);
        ctx.quadraticCurveTo(x * 1.2, 0, x * 0.5, tip * 0.8);
        ctx.stroke();
    }
    ctx.strokeStyle = grey(0.5);
    ctx.lineWidth = 0.045;
    ctx.beginPath();
    ctx.moveTo(0, 0.85);
    ctx.lineTo(0, tip * 0.88);
    ctx.stroke();
    ctx.strokeStyle = grey(0.56, 0.85);
    ctx.lineWidth = 0.028;
    for (let index = 0; index < 3; index++) {
        const y = 0.42 - index * 0.32;
        const reach = bulge * (0.82 - index * 0.14);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(reach, y - 0.3);
        ctx.moveTo(0, y);
        ctx.lineTo(-reach, y - 0.3);
        ctx.stroke();
    }
}

export function leaf(
    ctx: Ctx,
    _radius: number,
    { bulge, lower, tip = -0.92, seed }: { bulge: number; lower: number; tip?: number; seed: number }
) {
    const random = rng(seed);
    leafShape(ctx, bulge, lower, tip);
    ctx.fillStyle = grey(0.8);
    ctx.fill();
    ctx.save();
    leafShape(ctx, bulge, lower, tip);
    ctx.clip();
    leafShading(ctx, bulge, tip, random);
    ctx.restore();
    leafShape(ctx, bulge, lower, tip);
    ctx.strokeStyle = grey(0.36);
    ctx.lineWidth = 0.075;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, 0.8);
    ctx.lineTo(0.03, 0.98);
    ctx.lineCap = 'round';
    ctx.lineWidth = 0.075;
    ctx.stroke();
}

export function petal(ctx: Ctx, _radius: number, { wide, notch }: { wide: number; notch: boolean }) {
    const shape = () => {
        ctx.beginPath();
        ctx.moveTo(0, 0.86);
        ctx.bezierCurveTo(wide * 1.25, 0.5, wide * 1.1, -0.7, notch ? 0.12 : 0, -0.92);
        if (notch) {
            ctx.lineTo(0, -0.74);
            ctx.lineTo(-0.12, -0.92);
        }
        ctx.bezierCurveTo(-wide * 1.1, -0.7, -wide * 1.25, 0.5, 0, 0.86);
        ctx.closePath();
    };
    const body = ctx.createRadialGradient(-0.1, -0.35, 0.05, 0, 0, 1.05);
    body.addColorStop(0, grey(1));
    body.addColorStop(0.65, grey(0.94));
    body.addColorStop(1, grey(0.74));
    shape();
    ctx.fillStyle = body;
    ctx.fill();
    ctx.save();
    shape();
    ctx.clip();
    ctx.strokeStyle = grey(0.7, 0.55);
    ctx.lineWidth = 0.025;
    ctx.lineCap = 'round';
    for (const lean of [-0.38, 0, 0.38]) {
        ctx.beginPath();
        ctx.moveTo(0, 0.82);
        ctx.quadraticCurveTo(lean * 0.5, 0.1, lean, -0.62);
        ctx.stroke();
    }
    ctx.fillStyle = grey(0.6, 0.4);
    ctx.beginPath();
    ctx.ellipse(0.1, 0.78, 0.5, 0.26, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    shape();
    ctx.strokeStyle = grey(0.58);
    ctx.lineWidth = 0.05;
    ctx.lineJoin = 'round';
    ctx.stroke();
}
