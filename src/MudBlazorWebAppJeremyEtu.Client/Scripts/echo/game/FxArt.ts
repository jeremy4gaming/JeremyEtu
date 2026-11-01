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

export type Ctx = CanvasRenderingContext2D;
export interface CellSize {
    w: number;
    h: number;
}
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
export type GradientStop = [number, number, number];

export const ATLAS_SIZE = 1024;
const TAU = Math.PI * 2;
const MARGIN = 14;
const grey = (value: number, alpha = 1) => {
    const channel = Math.round(Math.max(0, Math.min(1, value)) * 255);
    return `rgba(${channel},${channel},${channel},${alpha})`;
};
const rng = (seed: number) => {
    let value = seed >>> 0 || 1;
    return () => {
        value ^= value << 13;
        value ^= value >>> 17;
        value ^= value << 5;
        return (value >>> 0) / 4294967296;
    };
};

// Paints in unit space (the cell's inscribed circle has radius 1) around the centre of the cell.
function inUnits(ctx: Ctx, rect: CellSize, draw: (ctx: Ctx, radius: number) => void) {
    const radius = Math.min(rect.w, rect.h) / 2 - MARGIN;
    ctx.save();
    ctx.scale(radius, radius);
    draw(ctx, radius);
    ctx.restore();
}
const circle = (ctx: Ctx, x: number, y: number, r: number) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
};
function radialFill(ctx: Ctx, r: number, stops: GradientStop[]) {
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    for (const [at, value, alpha] of stops) gradient.addColorStop(at, grey(value, alpha));
    ctx.fillStyle = gradient;
    circle(ctx, 0, 0, r);
    ctx.fill();
}
// A gaussian-ish falloff as gradient stops: smooth, no visible rim.
const falloff = (sigma: number, steps = 14): GradientStop[] =>
    Array.from({ length: steps + 1 }, (_, index) => {
        const at = index / steps;
        return [at, 1, Math.max(0, Math.exp(-((at / sigma) ** 2)) - 0.004 * at)] as GradientStop;
    });
// A thin kite from the centre to a tip: the arm of a sparkle.
function spike(ctx: Ctx, angle: number, length: number, width: number) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    const px = -s;
    const py = c;
    ctx.moveTo(px * width, py * width);
    ctx.quadraticCurveTo(
        c * length * 0.16 + px * width * 0.28,
        s * length * 0.16 + py * width * 0.28,
        c * length,
        s * length
    );
    ctx.quadraticCurveTo(
        c * length * 0.16 - px * width * 0.28,
        s * length * 0.16 - py * width * 0.28,
        -px * width,
        -py * width
    );
    ctx.closePath();
}

// --- leaves and petals --------------------------------------------------------------------------------------------
function leaf(
    ctx: Ctx,
    radius: number,
    { bulge, lower, tip = -0.92, seed }: { bulge: number; lower: number; tip?: number; seed: number }
) {
    const random = rng(seed);
    const shape = () => {
        ctx.beginPath();
        ctx.moveTo(0, 0.82);
        ctx.bezierCurveTo(bulge * 1.15, lower, bulge * 0.9, tip * 0.5, 0, tip);
        ctx.bezierCurveTo(-bulge * 0.9, tip * 0.5, -bulge * 1.15, lower, 0, 0.82);
        ctx.closePath();
    };
    shape();
    ctx.fillStyle = grey(0.8);
    ctx.fill();
    ctx.save();
    shape();
    ctx.clip();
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
    ctx.restore();
    shape();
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
function petal(ctx: Ctx, radius: number, { wide, notch }: { wide: number; notch: boolean }) {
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

// --- light: sparkles, glows, rings --------------------------------------------------------------------------------
function sparkle(ctx: Ctx, radius: number) {
    radialFill(
        ctx,
        0.78,
        falloff(0.28).map(([at, value, alpha]) => [at, value, alpha * 0.55])
    );
    ctx.shadowColor = grey(1, 0.9);
    ctx.shadowBlur = radius * 0.07;
    ctx.fillStyle = grey(1);
    ctx.beginPath();
    for (let arm = 0; arm < 4; arm++) spike(ctx, (arm * TAU) / 4, 0.98, 0.2);
    ctx.fill();
    ctx.shadowBlur = 0;
    radialFill(ctx, 0.24, [
        [0, 1, 1],
        [0.6, 1, 0.9],
        [1, 1, 0],
    ]);
}
function twinkle(ctx: Ctx, radius: number) {
    radialFill(
        ctx,
        0.6,
        falloff(0.24).map(([at, value, alpha]) => [at, value, alpha * 0.5])
    );
    ctx.shadowColor = grey(1, 0.8);
    ctx.shadowBlur = radius * 0.05;
    ctx.fillStyle = grey(1);
    ctx.beginPath();
    for (let arm = 0; arm < 4; arm++) spike(ctx, (arm * TAU) / 4, 0.98, 0.075);
    for (let arm = 0; arm < 4; arm++) spike(ctx, (arm * TAU) / 4 + TAU / 8, 0.46, 0.06);
    ctx.fill();
    ctx.shadowBlur = 0;
    radialFill(ctx, 0.14, [
        [0, 1, 1],
        [1, 1, 0],
    ]);
}
function glow(ctx: Ctx) {
    radialFill(ctx, 1, falloff(0.36));
}
function dot(ctx: Ctx) {
    radialFill(
        ctx,
        1,
        falloff(0.5).map(([at, value, alpha]) => [at, value, alpha * 0.28])
    );
    radialFill(ctx, 0.5, [
        [0, 1, 1],
        [0.55, 1, 0.95],
        [0.82, 1, 0.45],
        [1, 1, 0],
    ]);
}
function ring(ctx: Ctx) {
    const halo = ctx.createRadialGradient(0, 0, 0.62, 0, 0, 1);
    halo.addColorStop(0, grey(1, 0));
    halo.addColorStop(0.45, grey(1, 0.34));
    halo.addColorStop(1, grey(1, 0));
    ctx.fillStyle = halo;
    circle(ctx, 0, 0, 1);
    ctx.fill();
    const inner = ctx.createRadialGradient(0, 0, 0.3, 0, 0, 0.86);
    inner.addColorStop(0, grey(1, 0));
    inner.addColorStop(1, grey(1, 0.26));
    ctx.fillStyle = inner;
    circle(ctx, 0, 0, 0.86);
    ctx.fill();
    ctx.strokeStyle = grey(1);
    ctx.lineWidth = 0.055;
    circle(ctx, 0, 0, 0.86);
    ctx.stroke();
    ctx.strokeStyle = grey(1, 0.42);
    ctx.lineWidth = 0.02;
    circle(ctx, 0, 0, 0.76);
    ctx.stroke();
}
function ringSoft(ctx: Ctx) {
    const band = ctx.createRadialGradient(0, 0, 0.45, 0, 0, 1);
    for (const [at, alpha] of [
        [0, 0],
        [0.35, 0.3],
        [0.62, 0.95],
        [0.8, 0.4],
        [1, 0],
    ])
        band.addColorStop(at, grey(1, alpha));
    ctx.fillStyle = band;
    circle(ctx, 0, 0, 1);
    ctx.fill();
    ctx.strokeStyle = grey(1, 0.75);
    ctx.lineWidth = 0.028;
    circle(ctx, 0, 0, 0.84);
    ctx.stroke();
}
function flare(ctx: Ctx, radius: number) {
    radialFill(
        ctx,
        0.62,
        falloff(0.3).map(([at, value, alpha]) => [at, value, alpha * 0.7])
    );
    ctx.shadowColor = grey(1, 0.8);
    ctx.shadowBlur = radius * 0.06;
    ctx.fillStyle = grey(1, 0.85);
    ctx.beginPath();
    for (let arm = 0; arm < 4; arm++) spike(ctx, (arm * TAU) / 4 + 0.2, 0.98, 0.1);
    for (let arm = 0; arm < 4; arm++) spike(ctx, (arm * TAU) / 4 + 0.2 + TAU / 8, 0.62, 0.075);
    ctx.fill();
    ctx.shadowBlur = 0;
    radialFill(ctx, 0.3, [
        [0, 1, 1],
        [0.5, 1, 0.8],
        [1, 1, 0],
    ]);
}
function slash(ctx: Ctx, radius: number) {
    ctx.translate(-0.3, 0);
    ctx.shadowColor = grey(1, 0.8);
    ctx.shadowBlur = radius * 0.08;
    const body = ctx.createLinearGradient(0, 0, 0.8, 0);
    body.addColorStop(0, grey(0.8, 0.5));
    body.addColorStop(0.7, grey(1, 1));
    body.addColorStop(1, grey(1, 1));
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(0, -0.95);
    ctx.quadraticCurveTo(1.5, 0, 0, 0.95);
    ctx.quadraticCurveTo(0.55, 0, 0, -0.95);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = grey(1, 0.5);
    ctx.lineWidth = 0.03;
    ctx.beginPath();
    ctx.moveTo(-0.02, -0.7);
    ctx.quadraticCurveTo(0.72, 0, -0.02, 0.7);
    ctx.stroke();
}

// --- body: puffs, impact star, chips, bubble ----------------------------------------------------------------------
function puff(ctx: Ctx, radius: number, seed: number) {
    const random = rng(seed);
    ctx.scale(0.86, 0.86);
    const lobes: { x: number; y: number; r: number }[] = [{ x: 0, y: 0.04, r: 0.56 }];
    for (let index = 0; index < 6; index++) {
        const a = (index / 6) * TAU + random() * 0.5;
        const d = 0.5 + random() * 0.1;
        lobes.push({ x: Math.cos(a) * d * 1.08, y: Math.sin(a) * d * 0.78 + 0.06, r: 0.34 + random() * 0.1 });
    }
    const union = (dx: number, dy: number, k: number) => {
        ctx.beginPath();
        for (const lobe of lobes) {
            ctx.moveTo(lobe.x + dx + lobe.r * k, lobe.y + dy);
            ctx.arc(lobe.x + dx, lobe.y + dy, lobe.r * k, 0, TAU);
        }
    };
    ctx.lineJoin = 'round';
    // painted edge: a darker outline around the whole cloud, then a flat shade, a lit side, a highlight
    ctx.strokeStyle = grey(0.48);
    ctx.lineWidth = 0.11;
    ctx.fillStyle = grey(0.48);
    union(0, 0, 1);
    ctx.stroke();
    ctx.fill();
    ctx.fillStyle = grey(0.74);
    union(0, 0, 1);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = grey(0.94);
    union(-0.08, -0.1, 0.93);
    ctx.fill();
    ctx.fillStyle = grey(1);
    union(-0.17, -0.22, 0.66);
    ctx.fill();
    ctx.strokeStyle = grey(0.66, 0.55);
    ctx.lineWidth = 0.03;
    ctx.lineCap = 'round';
    for (let index = 0; index < 3; index++) {
        const lobe = lobes[1 + index * 2];
        ctx.beginPath();
        ctx.arc(lobe.x * 0.6, lobe.y * 0.6 + 0.04, lobe.r * 0.72, 0.4 + index, 1.5 + index);
        ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
}
function burst(ctx: Ctx, radius: number, seed: number) {
    const points: [number, number][] = [];
    const random = rng(seed);
    const spikes = 10;
    for (let index = 0; index < spikes * 2; index++) {
        const a = (index * Math.PI) / spikes - Math.PI / 2 + (random() - 0.5) * 0.12;
        const r = index % 2 ? 0.5 + random() * 0.07 : 0.98 - random() * 0.2;
        points.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    const trace = (scale: number) => {
        ctx.beginPath();
        points.forEach(([x, y], index) =>
            index ? ctx.lineTo(x * scale, y * scale) : ctx.moveTo(x * scale, y * scale)
        );
        ctx.closePath();
    };
    ctx.lineJoin = 'round';
    ctx.strokeStyle = grey(0.36);
    ctx.lineWidth = 0.11;
    trace(0.94);
    ctx.stroke();
    ctx.fillStyle = grey(0.86);
    trace(0.94);
    ctx.fill();
    ctx.fillStyle = grey(1);
    trace(0.66);
    ctx.fill();
    ctx.fillStyle = grey(0.92);
    circle(ctx, 0, 0, 0.17);
    ctx.fill();
}
function chip(ctx: Ctx, radius: number, seed: number) {
    const points: [number, number][] = [];
    const random = rng(seed);
    for (let index = 0; index < 6; index++) {
        const a = (index / 6) * TAU + random() * 0.5;
        const r = 0.55 + random() * 0.4;
        points.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    const trace = () => {
        ctx.beginPath();
        points.forEach(([x, y], index) => (index ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
    };
    trace();
    ctx.fillStyle = grey(0.78);
    ctx.fill();
    ctx.fillStyle = grey(1);
    ctx.beginPath();
    ctx.moveTo(points[0][0] * 0.9, points[0][1] * 0.9);
    ctx.lineTo(points[1][0] * 0.9, points[1][1] * 0.9);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fill();
    trace();
    ctx.strokeStyle = grey(0.4);
    ctx.lineWidth = 0.13;
    ctx.lineJoin = 'round';
    ctx.stroke();
}
function bubble(ctx: Ctx) {
    const film = ctx.createRadialGradient(0, 0, 0.3, 0, 0, 0.9);
    film.addColorStop(0, grey(1, 0.04));
    film.addColorStop(0.75, grey(1, 0.2));
    film.addColorStop(1, grey(1, 0.42));
    ctx.fillStyle = film;
    circle(ctx, 0, 0, 0.9);
    ctx.fill();
    ctx.strokeStyle = grey(0.82, 0.95);
    ctx.lineWidth = 0.06;
    circle(ctx, 0, 0, 0.88);
    ctx.stroke();
    ctx.lineCap = 'round';
    ctx.strokeStyle = grey(1);
    ctx.lineWidth = 0.1;
    ctx.beginPath();
    ctx.arc(0, 0, 0.62, Math.PI * 1.08, Math.PI * 1.42);
    ctx.stroke();
    ctx.lineWidth = 0.06;
    ctx.strokeStyle = grey(1, 0.7);
    ctx.beginPath();
    ctx.arc(0, 0, 0.62, Math.PI * 1.5, Math.PI * 1.58);
    ctx.stroke();
    ctx.strokeStyle = grey(0.9, 0.5);
    ctx.lineWidth = 0.05;
    ctx.beginPath();
    ctx.arc(0, 0, 0.7, Math.PI * 0.12, Math.PI * 0.34);
    ctx.stroke();
}

// --- long thin sprites, drawn along +x with the head on the right --------------------------------------------------
function streak(ctx: Ctx, rect: CellSize) {
    const length = rect.w - MARGIN * 2;
    const half = (rect.h / 2 - MARGIN) * 0.8;
    ctx.translate(-rect.w / 2 + MARGIN, 0);
    const body = ctx.createLinearGradient(0, 0, length, 0);
    body.addColorStop(0, grey(1, 0));
    body.addColorStop(0.55, grey(1, 0.5));
    body.addColorStop(1, grey(1, 1));
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(length * 0.72, -half * 1.9, length, 0);
    ctx.quadraticCurveTo(length * 0.72, half * 1.9, 0, 0);
    ctx.fill();
    const core = ctx.createLinearGradient(length * 0.3, 0, length, 0);
    core.addColorStop(0, grey(1, 0));
    core.addColorStop(1, grey(1, 1));
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.moveTo(length * 0.3, 0);
    ctx.quadraticCurveTo(length * 0.78, -half * 0.7, length, 0);
    ctx.quadraticCurveTo(length * 0.78, half * 0.7, length * 0.3, 0);
    ctx.fill();
}
function spark(ctx: Ctx, rect: CellSize) {
    const length = rect.w - MARGIN * 2;
    const half = (rect.h / 2 - MARGIN) * 0.95;
    ctx.translate(-rect.w / 2 + MARGIN, 0);
    const body = ctx.createLinearGradient(0, 0, length, 0);
    body.addColorStop(0, grey(1, 0));
    body.addColorStop(0.5, grey(1, 0.55));
    body.addColorStop(1, grey(1, 1));
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(length * 0.35, -half * 0.9, length * 0.8, -half * 1.15, length, 0);
    ctx.bezierCurveTo(length * 0.8, half * 1.15, length * 0.35, half * 0.9, 0, 0);
    ctx.fill();
    ctx.fillStyle = grey(1);
    ctx.beginPath();
    ctx.ellipse(length * 0.86, 0, length * 0.1, half * 0.5, 0, 0, TAU);
    ctx.fill();
}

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
    for (const sprite of SPRITES) paintSprite(ctx, layout.rects[sprite.name], sprite);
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
