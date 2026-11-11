import type { FxHandler } from './Types.ts';
import { CREAM, GOLD, MINT } from './Palette.ts';
import { context, count, dustSides, feetOf, flare, glow, ring, sparkleAt } from './Primitives.ts';

// Pick-ups, the memory shrine, the charged strike and the basic attacks.
export const COLLECT_HANDLERS: Record<string, FxHandler> = {
    pickup(_event, p, particles) {
        const x = p.x;
        const y = p.y + 1.1;
        glow(particles, x, y, 1.1, GOLD, 0.7);
        sparkleAt(particles, x, y, 0, 0.5, 0.95, GOLD);
        particles.fan('sparkle', x, y, {
            count: count(3),
            angle: Math.PI / 2,
            arc: 2.6,
            speed: 3.2 * context.v,
            scale: 0.5,
            color: CREAM,
            calm: context.calm,
        });
    },
    memory(_event, p, particles) {
        const x = p.x;
        const y = p.y + 1.2;
        glow(particles, x, y, 2.4, GOLD, 0.8);
        flare(particles, x, y, 1.9, [1, 0.92, 0.66]);
        ring(particles, x, y, 1.7, { color: GOLD });
        ring(particles, x, y, 2.5, { kind: 'ripple', color: [1, 0.9, 0.62], delay: 0.1, alpha: 0.6 });
        particles.fan('sparkle', x, y, {
            count: count(13),
            angle: Math.PI / 2,
            arc: 1.7,
            speed: 7.2 * context.v,
            speedVar: 0.55,
            scale: 1.05,
            calm: context.calm,
        });
        particles.fan('petal', x, y, {
            count: count(6),
            angle: Math.PI / 2,
            arc: 2.4,
            speed: 4.4 * context.v,
            color: GOLD,
            scale: 0.9,
            calm: context.calm,
        });
    },
    charged(_event, p, particles) {
        const x = p.x + p.facing * 0.2;
        const y = p.y + 1.1;
        glow(particles, x, y, 1.5, MINT, 0.6);
        ring(particles, x, y, 1.4, { kind: 'ripple', color: MINT, alpha: 0.8 });
        ring(particles, x, y, 2.1, { kind: 'ripple', color: [0.75, 1, 0.9], delay: 0.1, alpha: 0.5 });
        particles.radial('sparkle', x, y, {
            count: count(4),
            speed: 2.6 * context.v,
            radius: 0.5,
            scale: 0.55,
            color: MINT,
            calm: context.calm,
        });
    },
    attack(_event, p, particles) {
        particles.spawn('slash', p.x + p.facing * 1.15, p.y + 1.05, 0, 0, {
            size: 1.7,
            rot: p.facing > 0 ? 0 : Math.PI,
            alpha: 0.7,
            spin: 0,
            calm: context.calm,
        });
    },
    heavy(_event, p, particles) {
        const x = p.x + p.facing * 1.5;
        const y = p.y + 1.05;
        particles.spawn('slash', x, y, 0, 0, {
            size: 3,
            rot: p.facing > 0 ? 0 : Math.PI,
            spin: 0,
            color: [0.84, 1, 0.92],
            calm: context.calm,
        });
        particles.fan('streak', x, y, {
            count: count(4),
            angle: p.facing > 0 ? 0 : Math.PI,
            arc: 0.9,
            speed: 9 * context.v,
            scale: 1.1,
            calm: context.calm,
        });
        dustSides(particles, p.x, feetOf(p), { n: count(1), speed: 3.4, up: 0.5, scale: 0.9 });
    },
};
