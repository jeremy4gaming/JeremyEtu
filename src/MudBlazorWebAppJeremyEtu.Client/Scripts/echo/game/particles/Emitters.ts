import { KINDS_BY_NAME } from './Kinds.ts';
import type { ParticlePool } from './Pool.ts';
import type { ParticleOptions } from './Types.ts';

// Les petites particules ambiantes cessent d'être ajoutées au-delà de ce nombre, pour que la scène ne se remplisse pas de poussière.
const AMBIENT_CAP = 26;

export interface BurstOptions extends ParticleOptions {
    count?: number;
    spread?: number;
    up?: number;
    dir?: number;
}

export interface FanOptions extends ParticleOptions {
    count?: number;
    angle?: number;
    arc?: number;
    speed?: number;
    speedVar?: number;
}

export interface RadialOptions extends ParticleOptions {
    count?: number;
    speed?: number;
    radius?: number;
    turn?: number;
}

export interface LineOptions extends ParticleOptions {
    count?: number;
    reach?: number;
    speed?: number;
}

// Émetteurs : chacun crée une forme de particules à partir d'un pool, et puise dans son générateur sur place.
export function createEmitters(pool: ParticlePool) {
    const { random, spawn } = pool;

    function burst(
        name: string,
        x: number,
        y: number,
        { count = 6, spread = 3, up = 1.5, dir = 0, ...o }: BurstOptions = {}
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
    }

    // Un cône de particules : `angle` est le centre du cône (radians, 0 = droite, π/2 = haut), `arc` sa largeur totale.
    function fan(
        name: string,
        x: number,
        y: number,
        { count = 6, angle = Math.PI / 2, arc = 1, speed = 4, speedVar = 0.4, ...o }: FanOptions = {}
    ) {
        for (let index = 0; index < count; index++) {
            const a = angle + (random() - 0.5) * arc;
            const s = speed * (1 - speedVar * random());
            spawn(name, x, y, Math.cos(a) * s, Math.sin(a) * s, o);
        }
    }

    // Réparties régulièrement sur un cercle, elles s'éloignent (ou convergent avec une vitesse négative, à `radius` du centre).
    function radial(
        name: string,
        x: number,
        y: number,
        { count = 6, speed = 3, radius = 0, turn = 0, ...o }: RadialOptions = {}
    ) {
        const start = turn + random() * 0.6;
        for (let index = 0; index < count; index++) {
            const a = start + (index / count) * 6.2832;
            const c = Math.cos(a);
            const s = Math.sin(a);
            spawn(name, x + c * radius, y + s * radius, c * speed, s * speed, o);
        }
    }

    // Poussière projetée de côté le long du sol, par exemple lors d'un écrasement au sol.
    function line(name: string, x: number, y: number, { count = 12, reach = 4, speed = 5, ...o }: LineOptions = {}) {
        o.scale ??= 1;
        for (let index = 0; index < count; index++) {
            const side = index % 2 ? 1 : -1;
            spawn(name, x + side * random() * reach * 0.4, y, side * speed * (0.4 + random()), 0.4 + random() * 0.8, o);
        }
    }

    // Une petite particule lumineuse qui dérive lentement : une vie ambiante qui ne chasse jamais les effets de jeu.
    function ambient(x: number, y: number, name = 'mote', o: ParticleOptions | null = null) {
        const base = KINDS_BY_NAME[name];
        if (!base || !base.ambient || pool.ambientCount >= AMBIENT_CAP || pool.items.length >= pool.capacity * 0.8)
            return null;
        const drift = base.drift;
        if (!drift) return null;
        return spawn(name, x, y, (random() - 0.5) * drift[0], drift[1] + random() * drift[2], o);
    }

    return { burst, fan, radial, line, ambient };
}
