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
import { createEmitters } from './particles/Emitters.ts';
import { createPool } from './particles/Pool.ts';
import type { Particle } from './particles/Types.ts';

export type {
    Rgb,
    ParticleBlend,
    ParticleCurve,
    ParticleKind,
    Particle,
    ParticleOptions,
    ParticleLook,
} from './particles/Types.ts';
export { PARTICLE_KINDS, AMBIENT_KINDS } from './particles/Kinds.ts';
export { particleLook } from './particles/Appearance.ts';

export function createParticles({ capacity = 320, seed = 20261002 }: { capacity?: number; seed?: number } = {}) {
    const pool = createPool({ capacity, seed });
    const emit = createEmitters(pool);
    return {
        items: pool.items,
        get capacity() {
            return capacity;
        },
        get count() {
            return pool.count;
        },
        get spawned() {
            return pool.spawned;
        },
        random: pool.random,
        spawn: pool.spawn,
        burst: emit.burst,
        fan: emit.fan,
        radial: emit.radial,
        line: emit.line,
        ambient: emit.ambient,
        update: pool.update,
        // 0 → 1 over a life; the view fades with it.
        progress: (item: Particle) => Math.max(0, Math.min(1, item.age / item.life)),
        clear: pool.clear,
    };
}
