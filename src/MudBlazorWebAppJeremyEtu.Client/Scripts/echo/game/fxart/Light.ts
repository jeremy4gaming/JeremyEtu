// Sprites de lumière : étincelles, lueurs et anneaux, éclats et entailles, et les longues traînées fines tracées le long de +x.
import { circle, falloff, grey, MARGIN, radialFill, spike, TAU } from './Paint.ts';
import type { CellSize, Ctx } from './Paint.ts';

export function sparkle(ctx: Ctx, radius: number) {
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
export function twinkle(ctx: Ctx, radius: number) {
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
export function glow(ctx: Ctx) {
    radialFill(ctx, 1, falloff(0.36));
}
export function dot(ctx: Ctx) {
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
export function ring(ctx: Ctx) {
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
export function ringSoft(ctx: Ctx) {
    const band = ctx.createRadialGradient(0, 0, 0.45, 0, 0, 1);
    const stops: [number, number][] = [
        [0, 0],
        [0.35, 0.3],
        [0.62, 0.95],
        [0.8, 0.4],
        [1, 0],
    ];
    for (const [at, alpha] of stops) band.addColorStop(at, grey(1, alpha));
    ctx.fillStyle = band;
    circle(ctx, 0, 0, 1);
    ctx.fill();
    ctx.strokeStyle = grey(1, 0.75);
    ctx.lineWidth = 0.028;
    circle(ctx, 0, 0, 0.84);
    ctx.stroke();
}
export function flare(ctx: Ctx, radius: number) {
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
export function slash(ctx: Ctx, radius: number) {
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

// --- long thin sprites, drawn along +x with the head on the right --------------------------------------------------
export function streak(ctx: Ctx, rect: CellSize) {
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
export function spark(ctx: Ctx, rect: CellSize) {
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
