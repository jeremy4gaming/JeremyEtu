// Primitives de dessin partagées par les peintres de sprites : peinture en espace unitaire, dégradés, halos
// et générateur déterministe derrière chaque détail tracé à la main.
export type Ctx = CanvasRenderingContext2D;
export interface CellSize {
    w: number;
    h: number;
}
export type GradientStop = [number, number, number];

export const TAU = Math.PI * 2;
export const MARGIN = 14;
export const grey = (value: number, alpha = 1) => {
    const channel = Math.round(Math.max(0, Math.min(1, value)) * 255);
    return `rgba(${channel},${channel},${channel},${alpha})`;
};
export const rng = (seed: number) => {
    let value = seed >>> 0 || 1;
    return () => {
        value ^= value << 13;
        value ^= value >>> 17;
        value ^= value << 5;
        return (value >>> 0) / 4294967296;
    };
};

// Paints in unit space (the cell's inscribed circle has radius 1) around the centre of the cell.
export function inUnits(ctx: Ctx, rect: CellSize, draw: (ctx: Ctx, radius: number) => void) {
    const radius = Math.min(rect.w, rect.h) / 2 - MARGIN;
    ctx.save();
    ctx.scale(radius, radius);
    draw(ctx, radius);
    ctx.restore();
}
export const circle = (ctx: Ctx, x: number, y: number, r: number) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
};
export function radialFill(ctx: Ctx, r: number, stops: GradientStop[]) {
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    for (const [at, value, alpha] of stops) gradient.addColorStop(at, grey(value, alpha));
    ctx.fillStyle = gradient;
    circle(ctx, 0, 0, r);
    ctx.fill();
}
// A gaussian-ish falloff as gradient stops: smooth, no visible rim.
export const falloff = (sigma: number, steps = 14): GradientStop[] =>
    Array.from({ length: steps + 1 }, (_, index) => {
        const at = index / steps;
        return [at, 1, Math.max(0, Math.exp(-((at / sigma) ** 2)) - 0.004 * at)] as GradientStop;
    });
// A thin kite from the centre to a tip: the arm of a sparkle.
export function spike(ctx: Ctx, angle: number, length: number, width: number) {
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
