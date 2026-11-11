import type { FxPlayer, ParticleSink, Rgb, ThemeFx } from './Types.ts';
import { CREAM, HOT, THEME_FX } from './Palette.ts';
import { required } from '../../../shared/required.ts';

const DEFAULT_THEME_FX: Readonly<ThemeFx> = required(THEME_FX['jardins'], 'THEME_FX.jardins');
export const themeFxOf = (key: string): Readonly<ThemeFx> => THEME_FX[key] ?? DEFAULT_THEME_FX;

// Set by fxForEvent for the event being drawn: intensity (m), speed (v), reduced motion and the world's tint.
export const context: { m: number; v: number; calm: boolean; theme: Readonly<ThemeFx> } = {
    m: 1,
    v: 1,
    calm: false,
    theme: DEFAULT_THEME_FX,
};
export const count = (base: number) => Math.max(1, Math.round(base * context.m));
export const feetOf = (player: FxPlayer) => player.y + 0.05;

// A ring of dust puffs thrown to both sides of a point on the ground.
export function dustSides(
    particles: ParticleSink,
    x: number,
    y: number,
    {
        n = 2,
        speed = 3.4,
        up = 0.5,
        scale = 1,
        color = context.theme.dust,
        alpha = 1,
    }: { n?: number; speed?: number; up?: number; scale?: number; color?: Rgb; alpha?: number } = {}
) {
    for (let side = -1; side <= 1; side += 2) {
        for (let index = 0; index < n; index++) {
            particles.spawn(
                'dust',
                x + side * (0.1 + particles.random() * 0.3),
                y + 0.1,
                side * speed * context.v * (0.55 + particles.random() * 0.6),
                up * (0.4 + particles.random()),
                { scale, color, alpha, calm: context.calm }
            );
        }
    }
}
// A flat ring on the ground that spreads out to `radius`.
export function groundRing(
    particles: ParticleSink,
    x: number,
    y: number,
    radius: number,
    {
        kind = 'shock',
        color = null,
        delay = 0,
        alpha = 1,
        flatten = 0.3,
    }: { kind?: string; color?: Rgb | null; delay?: number; alpha?: number; flatten?: number } = {}
) {
    particles.spawn(kind, x, y, 0, 0, {
        size: 0.5,
        grow: (radius * 2) / 0.5 - 1,
        color: color ?? (kind === 'shock' ? context.theme.dust : undefined),
        delay,
        alpha,
        flatten,
        rot: 0,
        spin: 0,
        calm: context.calm,
        life: 0.9 + radius * 0.05,
    });
}
// A ring facing the camera that spreads out to `radius`.
export function ring(
    particles: ParticleSink,
    x: number,
    y: number,
    radius: number,
    {
        kind = 'ring',
        color = CREAM,
        delay = 0,
        alpha = 1,
    }: { kind?: string; color?: Rgb; delay?: number; alpha?: number } = {}
) {
    particles.spawn(kind, x, y, 0, 0, {
        size: 0.5,
        grow: (radius * 2) / 0.5 - 1,
        color,
        delay,
        alpha,
        rot: 0,
        spin: 0,
        calm: context.calm,
    });
}
export const glow = (particles: ParticleSink, x: number, y: number, size: number, color: Rgb, alpha = 1, delay = 0) =>
    particles.spawn('glow', x, y, 0, 0, { size, color, alpha, delay, calm: context.calm, grow: 0.5 });
export const flare = (particles: ParticleSink, x: number, y: number, size: number, color: Rgb = HOT, delay = 0) =>
    particles.spawn('flare', x, y, 0, 0, {
        size,
        color,
        delay,
        calm: context.calm,
        rot: (particles.random() - 0.5) * 0.5,
    });
export const star = (particles: ParticleSink, x: number, y: number, size: number, color: Rgb = HOT) =>
    particles.spawn('burst', x, y, 0, 0, {
        size,
        color,
        rot: (particles.random() - 0.5) * 0.7,
        spin: (particles.random() - 0.5) * 1.4,
        calm: context.calm,
    });
export const sparkleAt = (
    particles: ParticleSink,
    x: number,
    y: number,
    vx: number,
    vy: number,
    scale: number,
    color: Rgb
) => particles.spawn('sparkle', x, y, vx, vy, { scale, color, calm: context.calm });
