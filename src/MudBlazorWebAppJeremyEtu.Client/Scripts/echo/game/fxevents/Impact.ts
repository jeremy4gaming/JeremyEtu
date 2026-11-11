import type { FxHandler } from './Types.ts';
import { CREAM, GOLD, MINT, SKY } from './Palette.ts';
import { context, count, dustSides, feetOf, flare, groundRing, ring, star } from './Primitives.ts';

// Ground impacts and contact: the ground pound, hits on enemies and shots, guards, stumbles and crumbling ground.
export const IMPACT_HANDLERS: Record<string, FxHandler> = {
    pound(_event, p, particles) {
        particles.spawn('streak', p.x, p.y + 2.1, 0, -0.6, { scale: 1.3, color: [0.84, 1, 0.92], calm: context.calm });
        particles.spawn('streak', p.x - 0.35, p.y + 1.7, 0, -0.5, { scale: 1, calm: context.calm });
        particles.spawn('streak', p.x + 0.35, p.y + 1.8, 0, -0.5, { scale: 1, calm: context.calm });
    },
    'pound-land'(event, p, particles) {
        const x = event.x ?? p.x;
        const y = (event.y ?? feetOf(p)) + 0.05;
        groundRing(particles, x, y, 5.2);
        groundRing(particles, x, y, 3.2, { kind: 'ring', color: CREAM, delay: 0.04, alpha: 0.9, flatten: 0.22 });
        particles.line('dust', x, y + 0.1, {
            count: count(9),
            reach: 4.5,
            speed: 6.2 * context.v,
            scale: 0.95,
            color: context.theme.dust,
            calm: context.calm,
        });
        particles.fan('chip', x, y + 0.1, {
            count: count(5),
            angle: Math.PI / 2,
            arc: 2.2,
            speed: 6 * context.v,
            color: context.theme.ground,
            calm: context.calm,
        });
    },
    shockwave(event, _p, particles) {
        const y = event.y + 0.1;
        const radius = event.radius ?? 3.8;
        groundRing(particles, event.x, y, radius * 1.15);
        groundRing(particles, event.x, y, radius, {
            kind: 'ring',
            color: [0.85, 1, 0.92],
            delay: 0.03,
            alpha: 0.85,
            flatten: 0.24,
        });
        particles.line('dust', event.x, y + 0.1, {
            count: count(8),
            reach: radius,
            speed: 6 * context.v,
            scale: 0.9,
            color: context.theme.dust,
            calm: context.calm,
        });
        particles.fan('sparkle', event.x, y + 0.3, {
            count: count(3),
            angle: Math.PI / 2,
            arc: 2.6,
            speed: 3.6 * context.v,
            scale: 0.55,
            color: MINT,
            calm: context.calm,
        });
    },
    'enemy-hit'(event, _p, particles) {
        const dir = event.direction || 1;
        const heavy = !!event.heavy;
        const x = event.x;
        const y = event.y + 0.8;
        flare(particles, x, y, heavy ? 2.9 : 1.9);
        star(particles, x, y, heavy ? 2.3 : 1.5);
        particles.fan('spark', x, y, {
            count: count(heavy ? 9 : 5),
            angle: dir > 0 ? 0.25 : Math.PI - 0.25,
            arc: heavy ? 1.7 : 1.3,
            speed: (heavy ? 13 : 9.5) * context.v,
            speedVar: 0.5,
            scale: heavy ? 1.1 : 0.9,
            calm: context.calm,
        });
        if (heavy) {
            ring(particles, x, y, 2.2, { color: GOLD, delay: 0.03, alpha: 0.8 });
            dustSides(particles, x, event.y + 0.1, { n: count(1), speed: 3.4, up: 0.6, scale: 0.9 });
        }
    },
    'shot-hit'(event, _p, particles) {
        star(particles, event.x, event.y, 0.9, CREAM);
        particles.fan('chip', event.x, event.y, {
            count: count(3),
            angle: Math.PI / 2,
            arc: 3.4,
            speed: 3.6 * context.v,
            color: [0.56, 0.8, 0.46],
            scale: 0.7,
            calm: context.calm,
        });
        particles.spawn('dust', event.x, event.y, 0, 0.3, {
            scale: 0.55,
            color: context.theme.dust,
            calm: context.calm,
        });
    },
    guard(event, _p, particles) {
        const x = event.x;
        const y = event.y;
        particles.spawn('sparkle', x, y, 0, 0, {
            scale: 2,
            color: [0.9, 0.97, 1],
            spin: 0,
            rot: 0.3,
            calm: context.calm,
        });
        ring(particles, x, y, 1.7, { color: SKY });
        particles.radial('spark', x, y, {
            count: count(4),
            speed: 6.5 * context.v,
            radius: 0.3,
            scale: 0.8,
            color: SKY,
            calm: context.calm,
        });
    },
    stagger(event, _p, particles) {
        ring(particles, event.x, event.y, 1.8, { kind: 'ripple', color: [0.74, 0.86, 1] });
        particles.fan('sparkle', event.x, event.y + 0.2, {
            count: count(3),
            angle: Math.PI / 2,
            arc: 1.8,
            speed: 3.6 * context.v,
            scale: 0.65,
            color: SKY,
            calm: context.calm,
        });
    },
    spring(event, _p, particles) {
        groundRing(particles, event.x, event.y + 0.1, 1.8, { kind: 'ripple', color: [0.7, 0.95, 0.74], alpha: 0.8 });
        particles.fan('leaf', event.x, event.y + 0.4, {
            count: count(7),
            angle: Math.PI / 2,
            arc: 1.3,
            speed: 8 * context.v,
            speedVar: 0.5,
            scale: 0.95,
            calm: context.calm,
        });
        dustSides(particles, event.x, event.y, { n: count(1), speed: 2.6, up: 0.6, scale: 0.7 });
    },
    crumble(event, _p, particles) {
        particles.fan('chip', event.x, event.y, {
            count: count(8),
            angle: Math.PI / 2,
            arc: 2.8,
            speed: 4.4 * context.v,
            speedVar: 0.6,
            color: context.theme.ground,
            scale: 1.1,
            calm: context.calm,
        });
        dustSides(particles, event.x, event.y, {
            n: count(2),
            speed: 2.8,
            up: 0.7,
            scale: 1.1,
            color: context.theme.ground,
        });
    },
    'crumble-start'(event, _p, particles) {
        particles.fan('chip', event.x, event.y, {
            count: count(2),
            angle: Math.PI / 2,
            arc: 2.4,
            speed: 2,
            color: context.theme.ground,
            scale: 0.8,
            calm: context.calm,
        });
    },
};
