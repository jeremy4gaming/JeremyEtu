// Sprites de corps : nuages peints, étoile d'impact, éclats et bulle.
import { circle, grey, rng, TAU } from './Paint.ts';
import type { Ctx } from './Paint.ts';
import { required } from '../../../shared/required.ts';

export function puff(ctx: Ctx, _radius: number, seed: number) {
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
        const lobe = required(lobes[1 + index * 2], 'lobes[1 + index * 2]');
        ctx.beginPath();
        ctx.arc(lobe.x * 0.6, lobe.y * 0.6 + 0.04, lobe.r * 0.72, 0.4 + index, 1.5 + index);
        ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
}
export function burst(ctx: Ctx, _radius: number, seed: number) {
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
export function chip(ctx: Ctx, _radius: number, seed: number) {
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
    const tip = required(points[0], 'chip points[0]');
    const next = required(points[1], 'chip points[1]');
    ctx.beginPath();
    ctx.moveTo(tip[0] * 0.9, tip[1] * 0.9);
    ctx.lineTo(next[0] * 0.9, next[1] * 0.9);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fill();
    trace();
    ctx.strokeStyle = grey(0.4);
    ctx.lineWidth = 0.13;
    ctx.lineJoin = 'round';
    ctx.stroke();
}
export function bubble(ctx: Ctx) {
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
