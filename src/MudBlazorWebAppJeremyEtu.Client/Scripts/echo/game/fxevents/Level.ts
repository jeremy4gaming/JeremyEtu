import type { FxHandler } from './Types.ts';
import { CORAL, CREAM, GOLD, MINT } from './Palette.ts';
import { context, count, flare, glow, ring, sparkleAt, star } from './Primitives.ts';

// Level beats: cages and gates, dashes and wisps, being hurt, checkpoints, respawn, portals and the finish.
export const LEVEL_HANDLERS: Record<string, FxHandler> = {
    'cage-open'(event, p, particles) {
        const x = event.x ?? p.x;
        const y = (event.y ?? p.y + 1) + 0.8;
        glow(particles, x, y, 2.6, GOLD, 0.8);
        flare(particles, x, y, 2.1, [1, 0.94, 0.72]);
        ring(particles, x, y, 2, { color: GOLD, alpha: 0.85 });
        ring(particles, x, y, 3.2, { kind: 'ripple', color: MINT, delay: 0.12, alpha: 0.5 });
        particles.fan('sparkle', x, y, {
            count: count(12),
            angle: Math.PI / 2,
            arc: 2.4,
            speed: 6 * context.v,
            speedVar: 0.5,
            scale: 1,
            calm: context.calm,
        });
        particles.fan('petal', x, y, {
            count: count(5),
            angle: Math.PI / 2,
            arc: 2.8,
            speed: 4 * context.v,
            color: GOLD,
            calm: context.calm,
        });
    },
    'gate-open'(event, _p, particles) {
        glow(particles, event.x, event.y + 2.5, 3, GOLD, 0.7);
        ring(particles, event.x, event.y + 2.5, 2.6, { color: GOLD, alpha: 0.8 });
        particles.fan('leaf', event.x, event.y + 1, {
            count: count(10),
            angle: Math.PI / 2,
            arc: 2.8,
            speed: 6 * context.v,
            scale: 1.1,
            calm: context.calm,
        });
        particles.fan('sparkle', event.x, event.y + 2, {
            count: count(6),
            angle: Math.PI / 2,
            arc: 2,
            speed: 5 * context.v,
            scale: 0.9,
            calm: context.calm,
        });
    },
    dash(event, _p, particles) {
        const x = event.x;
        const y = event.y + 0.4;
        particles.fan('dust', x, y, {
            count: count(4),
            angle: (event.direction ?? 0) > 0 ? 0 : Math.PI,
            arc: 1,
            speed: 5 * context.v,
            scale: 0.9,
            color: context.theme.dust,
            calm: context.calm,
        });
        particles.spawn('streak', x, y + 0.5, 0, 0, { scale: 1.1, calm: context.calm });
    },
    wisp(event, _p, particles) {
        glow(particles, event.x, event.y, 1.4, MINT, 0.7);
        particles.fan('sparkle', event.x, event.y, {
            count: count(5),
            angle: Math.PI / 2,
            arc: 2.6,
            speed: 4 * context.v,
            scale: 0.7,
            color: MINT,
            calm: context.calm,
        });
    },
    hurt(_event, p, particles) {
        const x = p.x;
        const y = p.y + 1.1;
        glow(particles, x, y, 1.8, CORAL, 0.6);
        star(particles, x, y, 1.6, [1, 0.62, 0.52]);
        particles.radial('spark', x, y, {
            count: count(6),
            speed: 7 * context.v,
            radius: 0.3,
            scale: 0.9,
            color: CORAL,
            calm: context.calm,
        });
    },
    checkpoint(_event, p, particles) {
        const x = p.x;
        const y = p.y + 1;
        glow(particles, x, y, 2.2, GOLD, 0.6);
        ring(particles, x, y, 1.8, { color: GOLD, alpha: 0.85 });
        particles.fan('petal', x, y, {
            count: count(7),
            angle: Math.PI / 2,
            arc: 2.2,
            speed: 4.8 * context.v,
            color: GOLD,
            scale: 0.9,
            calm: context.calm,
        });
        particles.fan('sparkle', x, y, {
            count: count(5),
            angle: Math.PI / 2,
            arc: 1.5,
            speed: 5.4 * context.v,
            scale: 0.85,
            calm: context.calm,
        });
    },
    respawn(_event, p, particles) {
        const x = p.x;
        const y = p.y + 1;
        particles.radial('gather', x, y, {
            count: count(8),
            radius: 1.9,
            speed: -4.8 * context.v,
            scale: 1,
            color: MINT,
            calm: context.calm,
        });
        glow(particles, x, y, 1.8, MINT, 0.6, 0.3);
        ring(particles, x, y, 2, { kind: 'ripple', color: [0.75, 1, 0.9], delay: 0.34, alpha: 0.6 });
        particles.fan('sparkle', x, y, {
            count: count(4),
            angle: Math.PI / 2,
            arc: 2.6,
            speed: 3.6 * context.v,
            scale: 0.7,
            color: CREAM,
            delay: 0.34,
            calm: context.calm,
        });
    },
    timing(event, p, particles) {
        if (!event.perfect) return;
        ring(particles, p.x, p.y + 0.8, 1.5, { color: GOLD, alpha: 0.9 });
        sparkleAt(particles, p.x, p.y + 1.7, 0, 0.6, 0.7, GOLD);
    },
    portal(_event, p, particles) {
        ring(particles, p.x, p.y + 1, 2.4, { kind: 'ripple', color: MINT });
        particles.radial('gather', p.x, p.y + 1, {
            count: count(6),
            radius: 1.6,
            speed: -4 * context.v,
            color: CREAM,
            calm: context.calm,
        });
    },
    finish(_event, p, particles) {
        const x = p.x;
        const y = p.y + 1.3;
        glow(particles, x, y, 3.4, GOLD, 0.7);
        flare(particles, x, y, 2.8, [1, 0.94, 0.72]);
        ring(particles, x, y, 2.6, { color: GOLD, alpha: 0.85 });
        ring(particles, x, y, 4, { kind: 'ripple', color: MINT, delay: 0.12, alpha: 0.45 });
        particles.fan('sparkle', x, y, {
            count: count(16),
            angle: Math.PI / 2,
            arc: 2.2,
            speed: 8 * context.v,
            speedVar: 0.6,
            scale: 1.1,
            calm: context.calm,
        });
        particles.fan('petal', x, y, {
            count: count(10),
            angle: Math.PI / 2,
            arc: 2.8,
            speed: 5 * context.v,
            color: GOLD,
            calm: context.calm,
        });
    },
};
