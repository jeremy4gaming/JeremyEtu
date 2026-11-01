// Maps simulation events and the player's continuous state to particles. Pure: it only calls the
// particle system it is given (no DOM, no Three.js), so it runs in tests and never allocates per frame
// except for the few small option objects of an actual event.
//
//   fxForEvent(event, player, particles, { reduced, theme })  -> number of particles spawned (0 = event has no effect)
//   fxContinuous(player, state, particles, dt, { reduced, view })   run dust, wall-run streaks, glide trail, charge gather,
//                                                              pound streaks, speed lines, themed ambient motes
//   FX_EVENTS, THEME_FX                                        what is handled, and the per-world tints
//
// Rules of the look: every event has ONE focal piece (a star, a ring, a glow) and a few supporting
// particles; warm gold / cream mean reward and impact, mint means the player's own energy, coral means
// harm, cool white-blue means a deflection. Reduced motion: fewer, slower, no flicker or flutter, but
// the focal piece is always drawn so the feedback is never lost.

export type Rgb = readonly number[];
export interface ThemeFx {
    ambient: string;
    dust: Rgb;
    trail: string;
    ground: Rgb;
}
export interface SpawnOptions {
    scale?: number;
    size?: number;
    life?: number;
    grow?: number;
    rot?: number;
    spin?: number;
    color?: Rgb | null | undefined;
    alpha?: number;
    flatten?: number;
    sprite?: string;
    delay?: number;
    calm?: boolean;
}
// The part of the particle system this module drives.
export interface ParticleSink {
    readonly spawned: number;
    random(): number;
    spawn(name: string, x: number, y: number, vx: number, vy: number, o?: SpawnOptions | null): unknown;
    fan(
        name: string,
        x: number,
        y: number,
        o?: SpawnOptions & { count?: number; angle?: number; arc?: number; speed?: number; speedVar?: number }
    ): void;
    radial(
        name: string,
        x: number,
        y: number,
        o?: SpawnOptions & { count?: number; speed?: number; radius?: number; turn?: number }
    ): void;
    line(
        name: string,
        x: number,
        y: number,
        o?: SpawnOptions & { count?: number; reach?: number; speed?: number }
    ): void;
    ambient(x: number, y: number, name?: string, o?: SpawnOptions | null): unknown;
}
// Anchored simulation event handed to a handler.
export interface FxEvent {
    type: string;
    x: number;
    y: number;
    radius?: number;
    direction?: number;
    heavy?: boolean;
    perfect?: boolean;
}
// Simulation event; x / y are absent on player-anchored events.
export type FxEventInput = Omit<FxEvent, 'x' | 'y'> & {
    x?: number;
    y?: number;
    id?: string | number;
    count?: number;
    charge?: number;
    reason?: string;
    kind?: string;
    error?: number;
    hp?: number;
    max?: number;
};
export interface FxPlayer {
    x: number;
    y: number;
    vx: number;
    facing: number;
    wallDir: number;
    grounded: boolean;
    wallRun: boolean;
    gliding: boolean;
    charging: boolean;
    charge: number;
    pounding: boolean;
}
export interface FxView {
    x: number;
    y: number;
    w: number;
    h: number;
}

const GOLD: Rgb = [1, 0.84, 0.45];
const CREAM: Rgb = [1, 0.95, 0.8];
const MINT: Rgb = [0.55, 0.92, 0.78];
const CORAL: Rgb = [1, 0.5, 0.42];
const SKY: Rgb = [0.78, 0.92, 1];
const HOT: Rgb = [1, 0.9, 0.62];

// Per world: the ambient kind, the colour of kicked-up dust and the kind of foliage that drifts off the hero.
export const THEME_FX: Readonly<Record<string, Readonly<ThemeFx>>> = Object.freeze({
    jardins: Object.freeze({
        ambient: 'pollen',
        dust: Object.freeze([0.74, 0.82, 0.6]),
        trail: 'leaf',
        ground: Object.freeze([0.62, 0.58, 0.46]),
    }),
    galerie: Object.freeze({
        ambient: 'mote',
        dust: Object.freeze([0.84, 0.72, 0.52]),
        trail: 'petal',
        ground: Object.freeze([0.7, 0.58, 0.42]),
    }),
    marees: Object.freeze({
        ambient: 'bubble',
        dust: Object.freeze([0.88, 0.84, 0.7]),
        trail: 'petal',
        ground: Object.freeze([0.74, 0.64, 0.48]),
    }),
    orage: Object.freeze({
        ambient: 'stardust',
        dust: Object.freeze([0.66, 0.72, 0.88]),
        trail: 'leaf',
        ground: Object.freeze([0.5, 0.56, 0.7]),
    }),
});

const context: { m: number; v: number; calm: boolean; theme: Readonly<ThemeFx> } = {
    m: 1,
    v: 1,
    calm: false,
    theme: THEME_FX.jardins,
};
const count = (base: number) => Math.max(1, Math.round(base * context.m));
const feetOf = (player: FxPlayer) => player.y + 0.05;

// A ring of dust puffs thrown to both sides of a point on the ground.
function dustSides(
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
function groundRing(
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
function ring(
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
const glow = (particles: ParticleSink, x: number, y: number, size: number, color: Rgb, alpha = 1, delay = 0) =>
    particles.spawn('glow', x, y, 0, 0, { size, color, alpha, delay, calm: context.calm, grow: 0.5 });
const flare = (particles: ParticleSink, x: number, y: number, size: number, color: Rgb = HOT, delay = 0) =>
    particles.spawn('flare', x, y, 0, 0, {
        size,
        color,
        delay,
        calm: context.calm,
        rot: (particles.random() - 0.5) * 0.5,
    });
const star = (particles: ParticleSink, x: number, y: number, size: number, color: Rgb = HOT) =>
    particles.spawn('burst', x, y, 0, 0, {
        size,
        color,
        rot: (particles.random() - 0.5) * 0.7,
        spin: (particles.random() - 0.5) * 1.4,
        calm: context.calm,
    });
const sparkleAt = (particles: ParticleSink, x: number, y: number, vx: number, vy: number, scale: number, color: Rgb) =>
    particles.spawn('sparkle', x, y, vx, vy, { scale, color, calm: context.calm });

const HANDLERS: Record<string, (event: FxEvent, p: FxPlayer, particles: ParticleSink) => void> = {
    land(event, p, particles) {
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
    jump(event, p, particles) {
        dustSides(particles, p.x, feetOf(p), { n: count(1), speed: 2.4, up: 0.7, scale: 0.7 });
    },
    'wall-jump'(event, p, particles) {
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
    'wall-vault'(event, p, particles) {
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
    'wall-run'(event, p, particles) {
        const x = p.x + p.wallDir * 0.35;
        particles.spawn('dust', x, p.y + 0.3, -p.wallDir * 0.4, 0.2, {
            scale: 0.7,
            color: context.theme.dust,
            calm: context.calm,
        });
        particles.spawn('streak', x, p.y + 0.6, 0, 0.8, { scale: 0.8, calm: context.calm });
    },
    pickup(event, p, particles) {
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
    memory(event, p, particles) {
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
    charged(event, p, particles) {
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
    attack(event, p, particles) {
        particles.spawn('slash', p.x + p.facing * 1.15, p.y + 1.05, 0, 0, {
            size: 1.7,
            rot: p.facing > 0 ? 0 : Math.PI,
            alpha: 0.7,
            spin: 0,
            calm: context.calm,
        });
    },
    heavy(event, p, particles) {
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
    pound(event, p, particles) {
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
    shockwave(event, p, particles) {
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
    'enemy-hit'(event, p, particles) {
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
    'shot-hit'(event, p, particles) {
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
    guard(event, p, particles) {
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
    stagger(event, p, particles) {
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
    spring(event, p, particles) {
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
    crumble(event, p, particles) {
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
    'crumble-start'(event, p, particles) {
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
    'boss-slam'(event, p, particles) {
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
    'boss-hit'(event, p, particles) {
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
    'boss-defeated'(event, p, particles) {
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
    'gate-open'(event, p, particles) {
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
    dash(event, p, particles) {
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
    wisp(event, p, particles) {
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
    hurt(event, p, particles) {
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
    checkpoint(event, p, particles) {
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
    respawn(event, p, particles) {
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
    portal(event, p, particles) {
        ring(particles, p.x, p.y + 1, 2.4, { kind: 'ripple', color: MINT });
        particles.radial('gather', p.x, p.y + 1, {
            count: count(6),
            radius: 1.6,
            speed: -4 * context.v,
            color: CREAM,
            calm: context.calm,
        });
    },
    finish(event, p, particles) {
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

export const FX_EVENTS = Object.freeze(Object.keys(HANDLERS));
// Events that only matter when they sit on the player: they need the player's position.
const NEEDS_PLAYER = new Set([
    'land',
    'jump',
    'wall-jump',
    'wall-vault',
    'wall-run',
    'pickup',
    'memory',
    'charged',
    'attack',
    'heavy',
    'pound',
    'hurt',
    'checkpoint',
    'respawn',
    'timing',
    'portal',
    'finish',
]);

export function fxForEvent(
    event: FxEventInput | null | undefined,
    player: FxPlayer | null | undefined,
    particles: ParticleSink,
    { reduced = false, theme = 'jardins' }: { reduced?: boolean; theme?: string | undefined } = {}
): number {
    const handler = event && HANDLERS[event.type];
    if (
        !handler ||
        (!player && (NEEDS_PLAYER.has(event.type) || (event.type === 'pound-land' && event.x === undefined)))
    )
        return 0;
    context.m = reduced ? 0.4 : 1;
    context.v = reduced ? 0.7 : 1;
    context.calm = reduced;
    context.theme = THEME_FX[theme] ?? THEME_FX.jardins;
    const before = particles.spawned;
    // Events without x / y are player-anchored (NEEDS_PLAYER, pound-land): their handlers read the player or fall back to it.
    handler(event as FxEvent, player as FxPlayer, particles);
    return particles.spawned - before;
}

// --- continuous effects ----------------------------------------------------------------------------------------
const REDUCED_AMBIENT = Object.freeze({ calm: true, alpha: 0.7 });
interface Timers {
    run: number;
    wall: number;
    wallPuff: number;
    glide: number;
    glideStar: number;
    charge: number;
    pound: number;
    speed: number;
    mote: number;
}

const TIMERS = new WeakMap<ParticleSink, Timers>();
const timersOf = (particles: ParticleSink) => {
    let timers = TIMERS.get(particles);
    if (!timers) {
        timers = { run: 0, wall: 0, wallPuff: 0, glide: 0, glideStar: 0, charge: 0, pound: 0, speed: 0, mote: 0 };
        TIMERS.set(particles, timers);
    }
    return timers;
};

export function fxContinuous(
    player: FxPlayer,
    state: { level?: { theme?: string } | null } | null | undefined,
    particles: ParticleSink,
    dt: number,
    options: { reduced?: boolean; view?: FxView | null } | null = null
) {
    const reduced = !!(options && options.reduced);
    const view = options ? options.view : null;
    const t = timersOf(particles);
    const theme = THEME_FX[state?.level?.theme ?? ''] ?? THEME_FX.jardins;
    const random = particles.random.bind(particles);
    t.run -= dt;
    t.wall -= dt;
    t.wallPuff -= dt;
    t.glide -= dt;
    t.glideStar -= dt;
    t.charge -= dt;
    t.pound -= dt;
    t.speed -= dt;
    t.mote -= dt;
    const speed = Math.abs(player.vx);
    // Dust kicked up behind a running hero.
    if (player.grounded && speed > 6 && t.run <= 0) {
        t.run = (reduced ? 0.32 : 0.1) - Math.min(0.03, (speed - 6) * 0.006);
        const side = player.vx > 0 ? -1 : 1;
        particles.spawn(
            'dust',
            player.x + side * 0.3,
            player.y + 0.08,
            side * (0.5 + random() * 1.1),
            0.3 + random() * 0.5,
            { scale: 0.62, color: theme.dust, alpha: reduced ? 0.7 : 1, calm: reduced }
        );
    }
    // Wall run: mint streaks trail below the hero, a little dust is scraped off the wall.
    if (player.wallRun) {
        if (t.wall <= 0) {
            t.wall = reduced ? 0.14 : 0.055;
            particles.spawn('streak', player.x + player.wallDir * 0.35, player.y + 0.3 + random() * 0.9, 0, 0.8, {
                scale: 0.75,
                alpha: 0.85,
                calm: reduced,
            });
        }
        if (t.wallPuff <= 0) {
            t.wallPuff = reduced ? 0.4 : 0.16;
            particles.spawn(
                'dust',
                player.x + player.wallDir * 0.4,
                player.y + 0.2 + random() * 0.8,
                -player.wallDir * 0.5,
                -0.4,
                { scale: 0.5, color: theme.dust, alpha: 0.8, calm: reduced }
            );
        }
    }
    // A glide sheds leaves (and the odd glint) behind it.
    if (player.gliding) {
        if (t.glide <= 0) {
            t.glide = reduced ? 0.3 : 0.11;
            particles.spawn(
                theme.trail,
                player.x - player.facing * 0.45,
                player.y + 1.1 + random() * 0.4,
                -player.facing * (0.5 + random()),
                -0.2,
                { scale: 0.62, calm: reduced }
            );
        }
        if (!reduced && t.glideStar <= 0) {
            t.glideStar = 0.3;
            particles.spawn(
                'sparkle',
                player.x - player.facing * 0.7,
                player.y + 1 + random() * 0.6,
                -player.facing * 0.6,
                0.1,
                { scale: 0.32, color: CREAM }
            );
        }
    }
    // Charging: motes of the hero's own mint energy gather on the chest.
    if (player.charging && player.charge > 0.1 && t.charge <= 0) {
        t.charge = reduced ? 0.22 : 0.075;
        const angle = random() * 6.2832;
        const c = Math.cos(angle);
        const s = Math.sin(angle);
        const cx = player.x + player.facing * 0.3;
        const cy = player.y + 1.1;
        particles.spawn('gather', cx + c * 1.35, cy + s * 1.35, -c * 3.3, -s * 3.3, {
            scale: 0.7,
            color: MINT,
            calm: reduced,
        });
    }
    // Pound: speed streaks above the falling hero, head down.
    if (player.pounding && t.pound <= 0) {
        t.pound = reduced ? 0.14 : 0.05;
        particles.spawn('streak', player.x + (random() - 0.5) * 0.9, player.y + 1.7 + random() * 1.1, 0, -0.5, {
            scale: 1.1,
            color: [0.84, 1, 0.92],
            alpha: 0.8,
            calm: reduced,
        });
    }
    // Speed lines, only at full tilt and only when motion is welcome: faint, sparse, left where they appeared.
    if (!reduced && speed > 9.8 && !player.wallRun && t.speed <= 0) {
        t.speed = 0.24;
        particles.spawn('streak', player.x + (random() - 0.35) * 11, player.y + 0.2 + random() * 3.2, 0, 0, {
            scale: 2.1,
            alpha: 0.28,
            color: CREAM,
            rot: 0,
            calm: false,
            life: 1.1,
        });
    }
    // Ambient motes of the world, scattered over the visible area.
    if (t.mote <= 0) {
        t.mote = reduced ? 0.8 : 0.3;
        const x = view ? view.x + (random() - 0.5) * view.w : player.x + (random() - 0.4) * 28;
        const y = view ? view.y + (random() - 0.5) * view.h * 0.8 : player.y + 1 + (random() - 0.5) * 10;
        particles.ambient(x, y, theme.ambient, reduced ? REDUCED_AMBIENT : null);
    }
}
