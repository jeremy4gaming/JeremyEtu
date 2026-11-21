// Tri grossier des collisions (« broad phase ») d'Echo v2 : dans un grand monde (des milliers de boîtes), seules les
// boîtes proches d'une requête sont testées. Les boîtes fixes sont rangées une fois dans une grille (Spatial.ts) ; celles
// qui bougent (plateformes vivantes, cosses cassées, portes, plateformes rythmées : `live`, ou cachettes) sont toujours
// testées. Une petite salle (moins de SMALL boîtes) est parcourue en entier. L'ordre des boîtes rendues est celui de
// `room.solids` : la simulation est la même avec ou sans grille. Pur, sans rendu.

import type { Room } from './Room.ts';
import { createGrid, queryGrid, type Grid } from './Spatial.ts';

/** En dessous, pas de grille : la liste entière (identique, et aussi rapide). */
const SMALL = 64;
/** Côté d'une case de la grille (cases de jeu). */
const CELL = 8;

interface Broad {
    solids: Room['solids'];
    count: number;
    grid: Grid | null;
    moving: number[];
}

const CACHE = new WeakMap<Room, Broad>();
let gridOn = true;

/** Essais : couper la grille (parcours complet) pour comparer les deux simulations. */
export function setBroadGrid(on: boolean): void {
    gridOn = on;
}

function build(room: Room): Broad {
    const solids = room.solids;
    const moving = new Set<number>();
    solids.forEach((b, i) => b.live && moving.add(i));
    for (const c of room.caches ?? []) if (c.solid !== undefined) moving.add(c.solid);
    const list = [...moving].sort((a, b) => a - b);
    const grid =
        solids.length < SMALL || !gridOn
            ? null
            : createGrid(
                  solids.length,
                  CELL,
                  (i, r) => {
                      const b = solids[i]!;
                      r.x0 = b.x;
                      r.z0 = b.z;
                      r.x1 = b.x + b.w;
                      r.z1 = b.z + b.d;
                  },
                  (i) => moving.has(i)
              );
    return { solids, count: solids.length, grid, moving: list };
}

/** La grille de la salle, reconstruite si la liste des boîtes a changé (niveau en construction). */
function broadOf(room: Room): Broad {
    let b = CACHE.get(room);
    if (!b || b.solids !== room.solids || b.count !== room.solids.length) {
        b = build(room);
        CACHE.set(room, b);
    }
    return b;
}

/** Oublie la grille de la salle (après avoir déplacé des boîtes fixes à la main). */
export function invalidateBroad(room: Room): void {
    CACHE.delete(room);
}

const OUT: number[] = [];

/**
 * Numéros des boîtes qui peuvent toucher le rectangle au sol (x0, z0)–(x1, z1), dans l'ordre de `room.solids`.
 * Tableau partagé : le lire avant toute autre requête.
 */
export function nearSolids(room: Room, x0: number, z0: number, x1: number, z1: number): readonly number[] {
    const b = broadOf(room);
    if (!b.grid) {
        OUT.length = b.count;
        for (let i = 0; i < b.count; i += 1) OUT[i] = i;
        return OUT;
    }
    return queryGrid(b.grid, x0, z0, x1, z1, OUT, b.moving);
}

/** Grille des objets à ramasser (fixes) : construite une fois par salle. */
const PICKUPS = new WeakMap<Room, { list: Room['pickups']; count: number; grid: Grid | null }>();
const NEAR_PICKUPS: number[] = [];

/** Numéros des objets à ramasser à moins de `r` (au sol) de (x, z), triés ; tableau partagé. */
export function nearPickups(room: Room, x: number, z: number, r: number): readonly number[] {
    const list = room.pickups ?? [];
    let p = PICKUPS.get(room);
    if (!p || p.list !== room.pickups || p.count !== list.length) {
        const grid =
            list.length < SMALL
                ? null
                : createGrid(list.length, CELL, (i, out) => {
                      const q = list[i]!;
                      out.x0 = out.x1 = q.x;
                      out.z0 = out.z1 = q.z;
                  });
        p = { list: room.pickups, count: list.length, grid };
        PICKUPS.set(room, p);
    }
    if (!p.grid) {
        NEAR_PICKUPS.length = list.length;
        for (let i = 0; i < list.length; i += 1) NEAR_PICKUPS[i] = i;
        return NEAR_PICKUPS;
    }
    return queryGrid(p.grid, x - r, z - r, x + r, z + r, NEAR_PICKUPS);
}
