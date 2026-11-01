import { DEFAULTS, KINDS_BY_NAME } from './Kinds.ts';
import type { Particle, ParticleKind, ParticleOptions, Rgb } from './Types.ts';
import { required } from '../../../shared/required.ts';

type KindSpec = Readonly<ParticleKind>;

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

// L'ordre de tirage du générateur (vie, taille, rotation, phase, rot, sprite, couleur) est fixe : le changer réordonne chaque effet.
function spawnTiming(item: Particle, base: KindSpec, o: ParticleOptions | null, random: () => number) {
    item.age = o && o.delay ? -o.delay : 0;
    item.life = base.life * (o && o.life ? o.life : 1) * (0.8 + random() * 0.4);
}

function spawnSize(item: Particle, base: KindSpec, o: ParticleOptions | null, random: () => number) {
    item.size = (o && o.size ? o.size : base.size * (o && o.scale ? o.scale : 1)) * (0.85 + random() * 0.3);
    item.grow = o && o.grow !== undefined ? o.grow : base.grow;
}

function spawnMotion(item: Particle, base: KindSpec, o: ParticleOptions | null, calm: boolean, random: () => number) {
    item.spin = base.spin * (random() * 2 - 1) * (calm ? 0.3 : 1) + (o && o.spin ? o.spin : 0);
    item.phase = random() * 6.2832;
    item.rot = o && o.rot !== undefined ? o.rot : random() * 6.2832;
}

function spriteOf(base: KindSpec, o: ParticleOptions | null, random: () => number): string {
    if (o && o.sprite) return o.sprite;
    return required(
        base.sprites[base.sprites.length > 1 ? Math.floor(random() * base.sprites.length) : 0],
        'base.sprites'
    );
}

function colorOf(base: KindSpec, o: ParticleOptions | null, random: () => number): Rgb {
    if (o && o.color) return o.color;
    const palette = base.palette;
    return palette ? required(palette[Math.floor(random() * palette.length)], 'palette') : base.color;
}

function initParticle(
    item: Particle,
    name: string,
    base: KindSpec,
    x: number,
    y: number,
    vx: number,
    vy: number,
    o: ParticleOptions | null,
    random: () => number
) {
    const calm = !!(o && o.calm);
    item.kind = name;
    item.base = base;
    item.x = x;
    item.y = y;
    item.vx = vx;
    item.vy = vy;
    spawnTiming(item, base, o, random);
    spawnSize(item, base, o, random);
    spawnMotion(item, base, o, calm, random);
    item.alpha = base.alpha * (o && o.alpha !== undefined ? o.alpha : 1);
    item.flatten = o && o.flatten ? o.flatten : base.flatten;
    item.calm = calm;
    item.sprite = spriteOf(base, o, random);
    item.color = colorOf(base, o, random);
}

// Pool à capacité fixe : les particules sont recyclées, jamais allouées pendant la lecture. `items` contient les vivantes.
export function createPool({ capacity, seed }: { capacity: number; seed: number }) {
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
        for (const [index, item] of items.entries()) {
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
            item = required(items[slot], 'items[slot]');
            if (item.base.ambient) ambientCount--;
        }
        initParticle(item, name, base, x, y, vx, vy, o, random);
        if (fresh) items.push(item);
        if (base.ambient) ambientCount++;
        spawned++;
        return item;
    }

    function update(dt: number) {
        let write = 0;
        for (const item of items) {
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
    }

    function clear() {
        for (const item of items) free.push(item);
        items.length = 0;
        ambientCount = 0;
    }

    return {
        items,
        capacity,
        random,
        spawn,
        update,
        clear,
        get count() {
            return items.length;
        },
        get spawned() {
            return spawned;
        },
        get ambientCount() {
            return ambientCount;
        },
    };
}

export type ParticlePool = ReturnType<typeof createPool>;
