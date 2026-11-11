import type { FxHandler } from './Types.ts';
import { CORAL, CREAM, GOLD, HOT, MINT } from './Palette.ts';
import { context, count, flare, glow, groundRing, ring, star } from './Primitives.ts';

// Boss fight feedback: the slam, the hits it takes and its defeat.
export const BOSS_HANDLERS: Record<string, FxHandler> = {
    'boss-slam'(event, _p, particles) {
        const y = event.y + 0.1;
        groundRing(particles, event.x, y, 7, { alpha: 0.8 });
        groundRing(particles, event.x, y, 5, { kind: 'ring', color: CREAM, delay: 0.05, alpha: 0.8, flatten: 0.2 });
        particles.line('dust', event.x, y + 0.1, {
            count: count(14),
            reach: 9,
            speed: 9 * context.v,
            scale: 1.3,
            color: context.theme.dust,
            calm: context.calm,
        });
        particles.fan('chip', event.x, y + 0.2, {
            count: count(8),
            angle: Math.PI / 2,
            arc: 2.6,
            speed: 8 * context.v,
            color: context.theme.ground,
            scale: 1.3,
            calm: context.calm,
        });
        flare(particles, event.x, y + 0.4, 2.4, HOT);
    },
    'boss-hit'(event, _p, particles) {
        flare(particles, event.x, event.y, 3.4);
        star(particles, event.x, event.y, 2.9);
        ring(particles, event.x, event.y, 2.8, { color: GOLD, alpha: 0.85 });
        ring(particles, event.x, event.y, 4, { kind: 'ripple', color: CORAL, delay: 0.08, alpha: 0.45 });
        particles.radial('spark', event.x, event.y, {
            count: count(10),
            speed: 11 * context.v,
            radius: 0.4,
            scale: 1.1,
            calm: context.calm,
        });
        particles.fan('sparkle', event.x, event.y, {
            count: count(4),
            angle: Math.PI / 2,
            arc: 3,
            speed: 5 * context.v,
            scale: 0.8,
            calm: context.calm,
        });
    },
    'boss-defeated'(event, _p, particles) {
        glow(particles, event.x, event.y, 4.2, GOLD, 0.7);
        flare(particles, event.x, event.y, 3.6, [1, 0.94, 0.72]);
        ring(particles, event.x, event.y, 3, { color: GOLD, alpha: 0.85 });
        ring(particles, event.x, event.y, 4.6, { kind: 'ripple', color: [1, 0.9, 0.62], delay: 0.15, alpha: 0.5 });
        ring(particles, event.x, event.y, 6.2, { kind: 'ripple', color: MINT, delay: 0.3, alpha: 0.35 });
        particles.radial('sparkle', event.x, event.y, {
            count: count(14),
            speed: 8 * context.v,
            radius: 0.3,
            scale: 1.2,
            calm: context.calm,
        });
        particles.fan('petal', event.x, event.y, {
            count: count(8),
            angle: Math.PI / 2,
            arc: 2.6,
            speed: 5.5 * context.v,
            color: GOLD,
            calm: context.calm,
        });
    },
};
