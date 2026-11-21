// Paysage sonore d'un niveau, tiré de sa description (eau, décor) : rivières qui coulent (et le ruisseau du plateau
// qui alimente la cascade), rideau de la cascade, lac, Source, lucioles, et perchoirs des oiseaux (cimes des arbres).
// Une source étendue (rivière, lac, rideau) s'entend depuis son point le plus proche de l'auditeur. Pur : testé
// sous Node.

import type { Box, Room } from './Room.ts';
import { roll, type Dice } from './SoundRules.ts';

export interface Soundscape {
    /** Eau qui coule (surface : boîtes plates). */
    rivers: Box[];
    /** Lac (eau calme qui clapote), ou null. */
    lake: Box | null;
    /** Rideaux des cascades (volumes verticaux). */
    falls: Box[];
    /** La Source (son cristallin près de l'arche), ou null. */
    source: { x: number; y: number; z: number } | null;
    /** Lucioles et perchoirs d'oiseaux : (x, y, z) à la suite. */
    fireflies: Float32Array;
    perches: Float32Array;
}

const TREES = new Set(['tree', 'pine', 'birch', 'deadTree', 'giantTree']);

export function soundscapeOf(room: Room): Soundscape {
    const decor = room.decor ?? [];
    const fallDecor = decor.filter((d) => d.type === 'waterfall');
    const falls: Box[] = fallDecor.map((d) => {
        const width = d.w ?? 6;
        return { x: d.x - 0.3, y: d.y, z: d.z - width / 2, w: 0.6, h: d.h ?? 10, d: width };
    });
    const rivers: Box[] = [];
    let lake: Box | null = null;
    for (const w of room.water ?? []) {
        const top = w.y + w.h;
        const surface: Box = { x: w.x, y: top, z: w.z, w: w.w, h: 0, d: w.d };
        const fed = fallDecor.some((d) => d.x > w.x && d.x < w.x + w.w + 1 && d.z > w.z && d.z < w.z + w.d);
        if (fed) continue; // le bassin : le pied de la cascade s'en charge
        if (w.d > w.w * 2) rivers.push(surface);
        else if (!lake || w.w * w.d > lake.w * lake.d) lake = surface;
    }
    // Le ruisseau du plateau qui alimente chaque cascade (Water.ts : 16 cases vers +x depuis le haut de la chute).
    for (const d of fallDecor) rivers.push({ x: d.x + 1.3, y: d.y + (d.h ?? 10), z: d.z - 1.5, w: 16, h: 0, d: 3 });
    const spring = decor.find((d) => d.type === 'spring');
    const points = (list: { x: number; y: number; z: number }[]) => {
        const out = new Float32Array(list.length * 3);
        list.forEach((p, i) => out.set([p.x, p.y, p.z], i * 3));
        return out;
    };
    const trees = decor.filter((d) => TREES.has(d.type));
    return {
        rivers,
        lake,
        falls,
        source: spring ? { x: spring.x, y: spring.y + 1, z: spring.z } : null,
        fireflies: points(decor.filter((d) => d.type === 'fireflies')),
        perches: points(
            trees.map((t) => ({ x: t.x, y: t.y + (t.type === 'giantTree' ? 14 : 4.5 + 2.5 * (t.scale ?? 1)), z: t.z }))
        ),
    };
}

/**
 * Un perchoir où faire chanter un oiseau : une cime entre `near` et `far` cases de (x, z), tirée au hasard ; à défaut,
 * un point dans les arbres à 18 cases dans une direction au hasard. Écrit dans `out`.
 */
export function pickPerch(
    perches: Float32Array,
    x: number,
    y: number,
    z: number,
    dice: Dice,
    out: { x: number; y: number; z: number },
    near = 6,
    far = 34
): typeof out {
    const count = perches.length / 3;
    for (let tries = 0; tries < (count > 0 ? 10 : 0); tries += 1) {
        const i = Math.floor(roll(dice) * count) * 3;
        const d = Math.hypot(perches[i]! - x, perches[i + 2]! - z);
        if (d < near || d > far) continue;
        out.x = perches[i]!;
        out.y = perches[i + 1]!;
        out.z = perches[i + 2]!;
        return out;
    }
    const a = roll(dice) * Math.PI * 2;
    out.x = x + Math.cos(a) * 18;
    out.y = y + 6 + roll(dice) * 4;
    out.z = z + Math.sin(a) * 18;
    return out;
}

/** La luciole la plus proche à moins de `range` cases (indice du point, -1 : aucune). */
export function nearestFirefly(fireflies: Float32Array, x: number, y: number, z: number, range = 10): number {
    let best = -1;
    let bestD = range;
    for (let i = 0; i < fireflies.length; i += 3) {
        const d = Math.hypot(fireflies[i]! - x, fireflies[i + 1]! - y, fireflies[i + 2]! - z);
        if (d < bestD) {
            bestD = d;
            best = i / 3;
        }
    }
    return best;
}

/** Rafales du vent : une somme lente de sinus (période de 20 à 50 s), de 0,55 à 1. */
export function gust(time: number): number {
    const g = Math.sin(time * 0.13) * 0.5 + Math.sin(time * 0.31 + 1.7) * 0.3 + Math.sin(time * 0.057 + 4) * 0.2;
    return 0.775 + 0.225 * g;
}
