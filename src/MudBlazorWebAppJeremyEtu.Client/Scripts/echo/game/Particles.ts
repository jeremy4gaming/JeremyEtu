// Particles for impact, dust and ambience. Pure data: no DOM, no Three.js, a fixed capacity
// (everything is allocated once and recycled) and a seeded generator so a scene is repeatable.
// The view reads `items` each frame; FxRenderer turns them into two instanced draws.
//
//   createParticles({ capacity, seed }) -> { items, capacity, count, spawned, random,
//       spawn, burst, fan, radial, line, ambient, update, progress, clear }
//   PARTICLE_KINDS                      what each kind looks like (sprite, blend, colour, motion, fade)
//   particleLook(item, out)             size / rotation / colour / alpha of one item at its age (pure)
//
// Colours are authored in sRGB (0..1) and converted once, on the GPU. `sprites` name cells of the
// atlas painted by FxArt.js. `priority` decides who is recycled first when the pool is full:
// ambience (0) before debris (1) before the focal pieces of an event (2).

export type Rgb = readonly [number, number, number];
export type ParticleBlend = 'add' | 'normal';
export type ParticleCurve = 'lin' | 'out' | 'pop';
export interface ParticleKind {
    life: number;
    size: number;
    grow: number;
    color: Rgb;
    colorEnd: Rgb | null;
    palette: readonly Rgb[] | null;
    gravity: number;
    drag: number;
    sprites: readonly string[];
    blend: ParticleBlend;
    align: boolean;
    stretch: number;
    spin: number;
    flutter: readonly [number, number] | null;
    sway: readonly [number, number] | null;
    drift: readonly [number, number, number] | null;
    curve: ParticleCurve;
    fadeIn: number;
    hold: number;
    power: number;
    alpha: number;
    twinkle: number;
    flatten: number;
    priority: number;
    ambient: boolean;
}
export interface Particle {
    kind: string;
    x: number;
    y: number;
    vx: number;
    vy: number;
    age: number;
    life: number;
    size: number;
    grow: number;
    spin: number;
    phase: number;
    rot: number;
    alpha: number;
    flatten: number;
    calm: boolean;
    sprite: string;
    color: Rgb;
    base: Readonly<ParticleKind>;
}
export interface ParticleOptions {
    scale?: number;
    size?: number;
    life?: number;
    grow?: number;
    rot?: number;
    spin?: number;
    color?: Rgb;
    alpha?: number;
    flatten?: number;
    sprite?: string;
    delay?: number;
    calm?: boolean;
}
export interface ParticleLook {
    width: number;
    height: number;
    rot: number;
    alpha: number;
    r: number;
    g: number;
    b: number;
}

const DEFAULT_KIND: ParticleKind = {
    life: 0.5,
    size: 0.3,
    grow: 0,
    color: [1, 1, 1],
    colorEnd: null,
    palette: null,
    gravity: 0,
    drag: 1,
    sprites: ['dot'],
    blend: 'add',
    align: false,
    stretch: 0,
    spin: 0,
    flutter: null,
    sway: null,
    drift: null,
    curve: 'lin',
    fadeIn: 0.05,
    hold: 0,
    power: 1.3,
    alpha: 1,
    twinkle: 0,
    flatten: 1,
    priority: 1,
    ambient: false,
};
const DEFAULTS: Readonly<ParticleKind> = Object.freeze(DEFAULT_KIND);

const freezeDeep = <T>(value: T): T => {
    if (value && typeof value === 'object') {
        for (const item of Object.values(value)) freezeDeep(item);
        Object.freeze(value);
    }
    return value;
};
const kind = (spec: Partial<ParticleKind>): Readonly<ParticleKind> => freezeDeep({ ...DEFAULTS, ...spec });

const GOLD: Rgb = [1, 0.84, 0.45];
const CREAM: Rgb = [1, 0.95, 0.8];
const MINT: Rgb = [0.55, 0.92, 0.78];

export const PARTICLE_KINDS = Object.freeze({
    // --- ground and body: normal blending, painted puffs and leaves -------------------------------------------------
    // Dust is tinted per world by FxEvents; this is the neutral version.
    dust: kind({
        life: 0.6,
        size: 0.55,
        grow: 1.1,
        color: [0.78, 0.74, 0.6],
        gravity: -0.5,
        drag: 3.2,
        sprites: ['puffA', 'puffB'],
        blend: 'normal',
        curve: 'out',
        fadeIn: 0.12,
        hold: 0.1,
        power: 1.5,
        alpha: 0.62,
        spin: 0.8,
    }),
    leaf: kind({
        life: 1.15,
        size: 0.44,
        grow: 0.05,
        color: [0.56, 0.84, 0.4],
        palette: [
            [0.56, 0.84, 0.4],
            [0.74, 0.9, 0.46],
            [0.4, 0.74, 0.46],
        ],
        gravity: 3.2,
        drag: 1.1,
        sprites: ['leafA', 'leafB', 'leafC'],
        blend: 'normal',
        spin: 3.4,
        flutter: [1.1, 5.5],
        hold: 0.6,
        power: 1.2,
    }),
    petal: kind({
        life: 1.4,
        size: 0.4,
        grow: 0,
        color: [1, 0.86, 0.8],
        palette: [
            [1, 0.88, 0.84],
            [1, 0.78, 0.7],
            [1, 0.93, 0.74],
        ],
        gravity: 1.7,
        drag: 1.5,
        sprites: ['petalA', 'petalB'],
        blend: 'normal',
        spin: 2.6,
        flutter: [0.9, 3.6],
        hold: 0.55,
        power: 1.2,
    }),
    chip: kind({
        life: 0.75,
        size: 0.24,
        grow: -0.2,
        color: [0.8, 0.7, 0.55],
        palette: [
            [0.86, 0.76, 0.58],
            [0.7, 0.64, 0.52],
            [0.6, 0.54, 0.44],
        ],
        gravity: 24,
        drag: 0.5,
        sprites: ['chip'],
        blend: 'normal',
        spin: 9,
        hold: 0.55,
    }),
    bubble: kind({
        life: 4.4,
        size: 0.3,
        color: [0.82, 0.95, 1],
        gravity: -0.3,
        drag: 0.2,
        sprites: ['bubble'],
        blend: 'normal',
        fadeIn: 0.15,
        hold: 0.7,
        power: 1,
        alpha: 0.7,
        sway: [0.28, 2.1],
        drift: [0.3, 0.45, 0.4],
        twinkle: 0,
        priority: 0,
        ambient: true,
    }),
    // --- light: additive, they glow --------------------------------------------------------------------------------
    spark: kind({
        life: 0.5,
        size: 0.5,
        grow: -0.7,
        color: GOLD,
        colorEnd: [1, 0.58, 0.32],
        gravity: 8,
        drag: 1.7,
        sprites: ['spark'],
        align: true,
        stretch: 0.045,
        fadeIn: 0.03,
        hold: 0.25,
        power: 1.1,
    }),
    guard: kind({
        life: 0.34,
        size: 0.34,
        grow: -0.6,
        color: [0.82, 0.94, 1],
        drag: 2.4,
        sprites: ['sparkle'],
        twinkle: 0.4,
        spin: 3,
        priority: 2,
    }),
    streak: kind({
        life: 0.32,
        size: 1.1,
        grow: -0.5,
        color: [0.65, 1, 0.84],
        drag: 0.4,
        sprites: ['streak'],
        align: true,
        stretch: 0.03,
        fadeIn: 0.08,
        power: 1.2,
        alpha: 0.9,
    }),
    sparkle: kind({
        life: 0.8,
        size: 0.46,
        grow: -0.85,
        color: GOLD,
        palette: [GOLD, CREAM, [1, 0.9, 0.62]],
        gravity: 3.2,
        drag: 1.6,
        sprites: ['sparkle', 'twinkle'],
        spin: 2.2,
        twinkle: 0.35,
        hold: 0.35,
        power: 1.1,
        priority: 2,
    }),
    glow: kind({
        life: 0.5,
        size: 1.4,
        grow: 0.5,
        color: GOLD,
        drag: 1,
        sprites: ['glow'],
        curve: 'out',
        fadeIn: 0.1,
        hold: 0,
        power: 1.6,
        alpha: 0.5,
        priority: 2,
    }),
    ring: kind({
        life: 0.5,
        size: 0.5,
        grow: 4,
        color: CREAM,
        sprites: ['ring'],
        curve: 'out',
        fadeIn: 0.06,
        hold: 0.1,
        power: 1.4,
        priority: 2,
    }),
    ripple: kind({
        life: 0.65,
        size: 0.5,
        grow: 4,
        color: MINT,
        sprites: ['ringSoft'],
        curve: 'out',
        fadeIn: 0.1,
        hold: 0.05,
        power: 1.4,
        alpha: 0.75,
        priority: 2,
    }),
    flare: kind({
        life: 0.3,
        size: 2.1,
        grow: -0.35,
        color: [1, 0.9, 0.62],
        sprites: ['flare'],
        curve: 'pop',
        fadeIn: 0.04,
        hold: 0.2,
        power: 1.3,
        alpha: 0.75,
        spin: 0.6,
        priority: 2,
    }),
    slash: kind({
        life: 0.2,
        size: 2,
        grow: 0.25,
        color: CREAM,
        sprites: ['slash'],
        curve: 'out',
        fadeIn: 0.1,
        hold: 0.15,
        power: 1.4,
        alpha: 0.85,
        priority: 2,
    }),
    // --- impact: outlined, normal blending so it reads like the toon outlines of the characters -------------------------
    burst: kind({
        life: 0.28,
        size: 1.5,
        grow: -0.7,
        color: [1, 0.9, 0.62],
        sprites: ['burst'],
        blend: 'normal',
        curve: 'pop',
        fadeIn: 0.05,
        hold: 0.6,
        power: 1,
        spin: 1.4,
        priority: 2,
    }),
    shock: kind({
        life: 0.55,
        size: 0.5,
        grow: 4,
        color: [0.8, 0.76, 0.62],
        sprites: ['ringSoft'],
        blend: 'normal',
        curve: 'out',
        fadeIn: 0.06,
        hold: 0.1,
        power: 1.5,
        alpha: 0.7,
        flatten: 0.3,
        priority: 2,
    }),
    // Motes converging on a point (a respawn, a charge): moves in a straight line, no drag.
    gather: kind({
        life: 0.4,
        size: 0.4,
        grow: -0.6,
        color: MINT,
        sprites: ['dot'],
        drag: 0,
        fadeIn: 0.2,
        hold: 0.45,
        power: 1,
    }),
    // --- ambience: few, dim, never crowd out the rest ---------------------------------------------------------------
    mote: kind({
        life: 4.2,
        size: 0.2,
        color: [0.95, 0.92, 0.7],
        sprites: ['glow'],
        drag: 0.3,
        fadeIn: 0.2,
        hold: 0.55,
        power: 1,
        alpha: 0.4,
        sway: [0.35, 1.6],
        drift: [0.5, 0.1, 0.3],
        twinkle: 0.35,
        priority: 0,
        ambient: true,
    }),
    pollen: kind({
        life: 5,
        size: 0.17,
        color: [1, 0.88, 0.5],
        sprites: ['dot'],
        drag: 0.3,
        fadeIn: 0.2,
        hold: 0.55,
        power: 1,
        alpha: 0.7,
        sway: [0.3, 1.4],
        drift: [0.35, 0.18, 0.3],
        twinkle: 0.3,
        priority: 0,
        ambient: true,
    }),
    stardust: kind({
        life: 3.6,
        size: 0.3,
        color: [0.82, 0.9, 1],
        sprites: ['twinkle'],
        drag: 0.3,
        fadeIn: 0.25,
        hold: 0.45,
        power: 1,
        alpha: 0.75,
        sway: [0.15, 1.1],
        drift: [0.3, 0, 0.12],
        twinkle: 0.7,
        spin: 0.3,
        priority: 0,
        ambient: true,
    }),
});

const KINDS_BY_NAME: Readonly<Record<string, Readonly<ParticleKind> | undefined>> = PARTICLE_KINDS;
const TYPES = Object.freeze(Object.keys(PARTICLE_KINDS));
export const AMBIENT_KINDS = Object.freeze(TYPES.filter((name) => KINDS_BY_NAME[name]?.ambient));
const AMBIENT_CAP = 26;

const blank = (): Particle => ({
    kind: '',
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    age: 0,
    life: 1,
    size: 1,
    grow: 0,
    spin: 0,
    phase: 0,
    rot: 0,
    alpha: 1,
    flatten: 1,
    calm: false,
    sprite: '',
    color: DEFAULTS.color,
    base: DEFAULTS,
});

export function createParticles({ capacity = 320, seed = 20261002 }: { capacity?: number; seed?: number } = {}) {
    let state = seed >>> 0 || 1;
    const random = () => {
        state ^= state << 13;
        state ^= state >>> 17;
        state ^= state << 5;
        return (state >>> 0) / 4294967296;
    };
    const items: Particle[] = [];
    const free = Array.from({ length: capacity }, blank);
    let ambientCount = 0;
    let spawned = 0;

    // The slot to recycle when the pool is full: the lowest priority first, then the furthest along its life.
    // Nothing of a higher priority is ever evicted, so ambience and debris never push out a focal effect.
    function victim(priority: number) {
        let best = -1;
        let bestPriority = 9;
        let bestProgress = -1;
        for (let index = 0; index < items.length; index++) {
            const item = items[index];
            const rank = item.base.priority;
            if (rank > priority) continue;
            const progress = item.age <= 0 ? 0 : item.age / item.life;
            if (rank < bestPriority || (rank === bestPriority && progress > bestProgress)) {
                best = index;
                bestPriority = rank;
                bestProgress = progress;
            }
        }
        return best;
    }

    // o: { scale, size, life, grow, rot, spin, color, alpha, flatten, sprite, delay, calm }, all optional.
    function spawn(
        name: string,
        x: number,
        y: number,
        vx: number,
        vy: number,
        o: ParticleOptions | null = null
    ): Particle | null {
        const base = KINDS_BY_NAME[name];
        if (!base) return null;
        let item = free.pop();
        const fresh = !!item;
        if (!item) {
            const slot = victim(base.priority);
            if (slot < 0) return null;
            item = items[slot];
            if (item.base.ambient) ambientCount--;
        }
        const calm = !!(o && o.calm);
        const palette = base.palette;
        item.kind = name;
        item.base = base;
        item.x = x;
        item.y = y;
        item.vx = vx;
        item.vy = vy;
        item.age = o && o.delay ? -o.delay : 0;
        item.life = base.life * (o && o.life ? o.life : 1) * (0.8 + random() * 0.4);
        item.size = (o && o.size ? o.size : base.size * (o && o.scale ? o.scale : 1)) * (0.85 + random() * 0.3);
        item.grow = o && o.grow !== undefined ? o.grow : base.grow;
        item.spin = base.spin * (random() * 2 - 1) * (calm ? 0.3 : 1) + (o && o.spin ? o.spin : 0);
        item.phase = random() * 6.2832;
        item.rot = o && o.rot !== undefined ? o.rot : random() * 6.2832;
        item.alpha = base.alpha * (o && o.alpha !== undefined ? o.alpha : 1);
        item.flatten = o && o.flatten ? o.flatten : base.flatten;
        item.calm = calm;
        item.sprite =
            o && o.sprite
                ? o.sprite
                : base.sprites[base.sprites.length > 1 ? Math.floor(random() * base.sprites.length) : 0];
        item.color = o && o.color ? o.color : palette ? palette[Math.floor(random() * palette.length)] : base.color;
        if (fresh) items.push(item);
        if (base.ambient) ambientCount++;
        spawned++;
        return item;
    }

    return {
        items,
        get capacity() {
            return capacity;
        },
        get count() {
            return items.length;
        },
        get spawned() {
            return spawned;
        },
        random,
        spawn,
        burst(
            name: string,
            x: number,
            y: number,
            {
                count = 6,
                spread = 3,
                up = 1.5,
                dir = 0,
                ...o
            }: ParticleOptions & { count?: number; spread?: number; up?: number; dir?: number } = {}
        ) {
            o.scale ??= 1;
            for (let index = 0; index < count; index++)
                spawn(
                    name,
                    x + (random() - 0.5) * 0.4,
                    y,
                    (random() - 0.5) * spread + dir * spread * 0.5,
                    up * (0.3 + random()),
                    o
                );
        },
        // A cone of particles: `angle` is the centre of the cone (radians, 0 = right, π/2 = up), `arc` its full width.
        fan(
            name: string,
            x: number,
            y: number,
            {
                count = 6,
                angle = Math.PI / 2,
                arc = 1,
                speed = 4,
                speedVar = 0.4,
                ...o
            }: ParticleOptions & {
                count?: number;
                angle?: number;
                arc?: number;
                speed?: number;
                speedVar?: number;
            } = {}
        ) {
            for (let index = 0; index < count; index++) {
                const a = angle + (random() - 0.5) * arc;
                const s = speed * (1 - speedVar * random());
                spawn(name, x, y, Math.cos(a) * s, Math.sin(a) * s, o);
            }
        },
        // Evenly spaced around a circle, moving outwards (or inwards with a negative speed, starting `radius` away).
        radial(
            name: string,
            x: number,
            y: number,
            {
                count = 6,
                speed = 3,
                radius = 0,
                turn = 0,
                ...o
            }: ParticleOptions & { count?: number; speed?: number; radius?: number; turn?: number } = {}
        ) {
            const start = turn + random() * 0.6;
            for (let index = 0; index < count; index++) {
                const a = start + (index / count) * 6.2832;
                const c = Math.cos(a);
                const s = Math.sin(a);
                spawn(name, x + c * radius, y + s * radius, c * speed, s * speed, o);
            }
        },
        // Dust thrown sideways along the ground, e.g. from a ground slam.
        line(
            name: string,
            x: number,
            y: number,
            {
                count = 12,
                reach = 4,
                speed = 5,
                ...o
            }: ParticleOptions & { count?: number; reach?: number; speed?: number } = {}
        ) {
            o.scale ??= 1;
            for (let index = 0; index < count; index++) {
                const side = index % 2 ? 1 : -1;
                spawn(
                    name,
                    x + side * random() * reach * 0.4,
                    y,
                    side * speed * (0.4 + random()),
                    0.4 + random() * 0.8,
                    o
                );
            }
        },
        // A slowly drifting light mote: ambient life that never crowds out gameplay effects.
        ambient(x: number, y: number, name = 'mote', o: ParticleOptions | null = null) {
            const base = KINDS_BY_NAME[name];
            if (!base || !base.ambient || ambientCount >= AMBIENT_CAP || items.length >= capacity * 0.8) return null;
            const drift = base.drift;
            if (!drift) return null;
            return spawn(name, x, y, (random() - 0.5) * drift[0], drift[1] + random() * drift[2], o);
        },
        update(dt: number) {
            let write = 0;
            for (let read = 0; read < items.length; read++) {
                const item = items[read];
                item.age += dt;
                if (item.age >= item.life) {
                    if (item.base.ambient) ambientCount--;
                    free.push(item);
                    continue;
                }
                items[write++] = item;
                if (item.age <= 0) continue;
                const base = item.base;
                const drag = Math.exp(-base.drag * dt);
                item.vx *= drag;
                item.vy = item.vy * drag - base.gravity * dt;
                item.x += item.vx * dt;
                item.y += item.vy * dt;
                const sway = base.sway ?? base.flutter;
                if (sway && !item.calm) item.x += Math.sin(item.age * sway[1] + item.phase) * sway[0] * dt;
            }
            items.length = write;
        },
        // 0 → 1 over a life; the view fades with it.
        progress: (item: Particle) => Math.max(0, Math.min(1, item.age / item.life)),
        clear() {
            for (const item of items) free.push(item);
            items.length = 0;
            ambientCount = 0;
        },
    };
}

const SCRATCH_LOOK: Readonly<ParticleLook> = Object.freeze({ width: 0, height: 0, rot: 0, alpha: 0, r: 0, g: 0, b: 0 });
// Size, rotation, colour and alpha of one particle right now. `out` is written, never allocated.
// width/height are the particle's bounding size in world units before the sprite's own aspect ratio.
export function particleLook(item: Particle, out: ParticleLook = { ...SCRATCH_LOOK }): ParticleLook {
    const base = item.base;
    const age = item.age;
    if (age < 0) {
        out.alpha = 0;
        out.width = out.height = 0;
        return out;
    }
    let p = age / item.life;
    p = p < 0 ? 0 : p > 1 ? 1 : p;
    let scale: number;
    if (base.curve === 'pop') {
        // Punches in with a small overshoot, then eases towards its end size.
        if (p < 0.18) {
            const q = p / 0.18;
            scale = 0.3 + 0.88 * (1 - (1 - q) * (1 - q));
        } else scale = 1.18 + item.grow * ((p - 0.18) / 0.82);
    } else {
        const e = base.curve === 'out' ? 1 - (1 - p) * (1 - p) * (1 - p) : p;
        scale = 1 + item.grow * e;
    }
    let alpha = item.alpha;
    if (base.fadeIn > 0 && p < base.fadeIn) alpha *= p / base.fadeIn;
    if (p > base.hold) {
        const q = (p - base.hold) / (1 - base.hold);
        alpha *= Math.pow(1 - q, base.power);
    }
    if (base.twinkle > 0 && !item.calm) {
        const wave = 0.5 + 0.5 * Math.sin(age * 17 + item.phase);
        alpha *= 1 - base.twinkle * wave;
        scale *= 1 - base.twinkle * 0.25 * wave;
    }
    let length = 1;
    let rot = item.rot + item.spin * age;
    if (base.align || base.stretch > 0) {
        const speed2 = item.vx * item.vx + item.vy * item.vy;
        if (base.stretch > 0) length += base.stretch * Math.sqrt(speed2);
        if (base.align) rot = speed2 > 0.0025 ? Math.atan2(item.vy, item.vx) : item.rot;
    } else if (base.flutter && !item.calm) rot += Math.sin(age * base.flutter[1] + item.phase) * 0.55;
    scale = scale < 0.03 ? 0.03 : scale;
    out.width = item.size * scale * length;
    out.height = item.size * scale * item.flatten;
    out.rot = rot;
    out.alpha = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
    const end = base.colorEnd;
    const color = item.color;
    if (end) {
        out.r = color[0] + (end[0] - color[0]) * p;
        out.g = color[1] + (end[1] - color[1]) * p;
        out.b = color[2] + (end[2] - color[2]) * p;
    } else {
        out.r = color[0];
        out.g = color[1];
        out.b = color[2];
    }
    return out;
}
