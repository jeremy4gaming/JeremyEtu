import type { FxHandler } from './Types.ts';
import { CREAM } from './Palette.ts';
import { context, count, dustSides, feetOf, groundRing, sparkleAt } from './Primitives.ts';

// Footsteps, jumps, wall work: dust and foliage kicked up off the hero.
export const MOVEMENT_HANDLERS: Record<string, FxHandler> = {
    land(_event, p, particles) {
        const y = feetOf(p);
        dustSides(particles, p.x, y, { n: count(2), speed: 3.6, up: 0.55, scale: 1.25 });
        groundRing(particles, p.x, y + 0.02, 1.6, { alpha: 0.5 });
        particles.fan(context.theme.trail, p.x, y + 0.2, {
            count: count(3),
            angle: Math.PI / 2,
            arc: 1.7,
            speed: 3.6 * context.v,
            scale: 0.8,
            calm: context.calm,
        });
    },
    jump(_event, p, particles) {
        dustSides(particles, p.x, feetOf(p), { n: count(1), speed: 2.4, up: 0.7, scale: 0.7 });
    },
    'wall-jump'(_event, p, particles) {
        const x = p.x - p.facing * 0.3;
        const y = p.y + 1;
        particles.fan('dust', x, y, {
            count: count(2),
            angle: p.facing > 0 ? 0 : Math.PI,
            arc: 1.2,
            speed: 2.8 * context.v,
            scale: 0.8,
            color: context.theme.dust,
            calm: context.calm,
        });
        particles.fan(context.theme.trail, x, y, {
            count: count(2),
            angle: p.facing > 0 ? 0.5 : Math.PI - 0.5,
            arc: 1,
            speed: 4 * context.v,
            scale: 0.8,
            calm: context.calm,
        });
        sparkleAt(particles, x, y + 0.2, p.facing * 0.8, 0.6, 0.6, CREAM);
    },
    'wall-vault'(_event, p, particles) {
        dustSides(particles, p.x, feetOf(p), { n: count(1), speed: 3, up: 1.2, scale: 0.8 });
        particles.fan(context.theme.trail, p.x, feetOf(p) + 0.3, {
            count: count(2),
            angle: Math.PI / 2,
            arc: 1.4,
            speed: 4.4 * context.v,
            scale: 0.8,
            calm: context.calm,
        });
    },
    'wall-run'(_event, p, particles) {
        const x = p.x + p.wallDir * 0.35;
        particles.spawn('dust', x, p.y + 0.3, -p.wallDir * 0.4, 0.2, {
            scale: 0.7,
            color: context.theme.dust,
            calm: context.calm,
        });
        particles.spawn('streak', x, p.y + 0.6, 0, 0.8, { scale: 0.8, calm: context.calm });
    },
};
