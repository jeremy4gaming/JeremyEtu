// Ce qui rend le Bois des Sources vivant, zone par zone (appelé par buildForest) : de quoi jouer toutes les 5 à 10
// secondes, sans brouiller le chemin principal. Cosses fragiles et coques dures à casser (dont une cosse dorée),
// buissons à frapper, deux défis de la fleur-interrupteur, tronc flottant qui fait la navette sur le Gué, radeau
// d'écorce que la cascade soulève, nénuphars qui s'enfoncent, et des éclats en lignes et en cercles autour des secrets.
// Placement : tout reste dans la bande du chemin (|z| < 4,5) ou dans les abords gardés libres par le décor
// (`onPath` de Forest.ts), pour ne jamais tomber sur un arbre ou un rocher.

import { living } from './Living.ts';
import type { Cache, Live, Pickup, Solid, Trial } from './Room.ts';

type P3 = [number, number, number];

export interface Play {
    solids: Solid[];
    pickups: Pickup[];
    caches: Cache[];
    trials: Trial[];
    lives: Live[];
}

/** Surface de l'eau (comme Forest.ts). */
const WATER = -0.8;

function kit(p: Play) {
    const shard = (x: number, y: number, z: number, extra: Partial<Pickup> = {}) =>
        p.pickups.push({ kind: 'shard', x, y, z, ...extra });
    /**
     * Une cosse (fragile, 1 × 0,9 × 1) ou une coque (dure, de hauteur `h`) ; ce qu'elle cache jaillit en cercle
     * autour d'elle, à `ring` cases (0 : en file le long de x, sur un tronc).
     */
    const pod = (kind: 'husk' | 'shell', x: number, y: number, z: number, count: number, o: PodOptions = {}) => {
        const h = o.h ?? 0.9;
        const w = o.w ?? 1;
        const b: Solid = { x: x - w / 2, y, z: z - w / 2, w, h, d: w, kind, live: true };
        p.solids.push(b);
        const inside = p.caches.length;
        p.caches.push({ kind, x, y, z, solid: p.solids.length - 1, golden: !!o.golden });
        const ring = o.ring ?? 1.25;
        for (let i = 0; i < count; i += 1) {
            const a = (i / count) * Math.PI * 2 + 0.4;
            const along = ring > 0 ? Math.cos(a) * ring : (i - (count - 1) / 2) * 1.1;
            shard(x + along, y + 0.6, z + (ring > 0 ? Math.sin(a) * ring : 0), { inside });
        }
        if (o.golden) p.pickups.push({ kind: 'memory', x, y: y + 1, z, inside });
    };
    /** Un buisson ; `loot` : il lâche un éclat, qui retombe à côté de lui (vers le chemin). */
    const bush = (x: number, y: number, z: number, loot = true) => {
        const inside = p.caches.length;
        p.caches.push({ kind: 'bush', x, y, z });
        if (loot) shard(x, y + 0.6, z - Math.sign(z || 1) * 1.2, { inside });
    };
    /** Un défi : la fleur, ses éclats de rosée (dans l'ordre du parcours), et le souvenir qu'il fait apparaître. */
    const trial = (flower: P3, time: number, dew: P3[], prize: P3) => {
        const k = p.trials.length;
        p.trials.push({ x: flower[0], y: flower[1], z: flower[2], time });
        for (const [x, y, z] of dew) p.pickups.push({ kind: 'dew', x, y, z, trial: k });
        p.pickups.push({ kind: 'memory', x: prize[0], y: prize[1], z: prize[2], prize: k });
    };
    /** Un cercle de `n` éclats autour d'un secret. */
    const ring = (x: number, y: number, z: number, r: number, n: number) => {
        for (let i = 0; i < n; i += 1) {
            const a = (i / n) * Math.PI * 2;
            shard(x + Math.cos(a) * r, y, z + Math.sin(a) * r);
        }
    };
    const live = (b: Solid, l: Omit<Live, 'solid' | 'home'>) => p.lives.push(living(p.solids, b, l));
    return { shard, husk: pod.bind(null, 'husk'), shell: pod.bind(null, 'shell'), bush, trial, ring, live };
}

interface PodOptions {
    golden?: boolean;
    ring?: number;
    h?: number;
    w?: number;
}

type Kit = ReturnType<typeof kit>;

/** 1. La Clairière : premiers buissons et cosses au bord du chemin, une coque à gravir, un premier défi doux (12 s). */
function clearing(k: Kit): void {
    k.bush(5, 0, 3.3);
    k.bush(12, 0, -3.4, false);
    k.bush(22, 0, 3.4);
    k.bush(27.5, 0, -3.6);
    k.husk(14, 0, 2.6, 3);
    k.husk(25, 0, -2.8, 3);
    // Deux coques en marches (1 puis 1,8) : on y monte ; au-dessus de la plus haute, un cercle d'éclats.
    k.shell(18.5, 0, 3.2, 0, { h: 1, w: 1.2 });
    k.shell(20, 0, 3.4, 2, { h: 1.8, w: 1.2, ring: 0.9 });
    k.ring(20, 3.4, 3.4, 0.7, 4);
    // Sur le rocher bonus (au bout du premier champignon), une cosse pour les curieux.
    k.husk(24, 5.5, -7.2, 4, { ring: 1 });
    // Fleur-interrupteur près du départ : un slalom d'éclats de rosée de part et d'autre du chemin, jusqu'à la rivière.
    const dew: P3[] = [];
    for (let i = 0; i < 9; i += 1) dew.push([7 + i * 2.4, i % 3 === 2 ? 2.1 : 0.7, i % 2 ? 2 : -2]);
    k.trial([4, 0, -3], 12, dew, [28, 1.3, 1.5]);
}

/** 2. Le Gué : le tronc qui fait la navette (une autre traversée), des éclats au-dessus du courant. */
function ford(k: Kit): void {
    // Tronc flottant : dessus à fleur des rives (0), de la rive ouest (x 30) à la rive est (x 58), en 8 s.
    k.live(
        { x: 30, y: -1, z: 5.3, w: 5, h: 1, d: 1.4, kind: 'drift' },
        { kind: 'ferry', dx: 23, travel: 8, wait: 2.5 }
    );
    for (let i = 0; i < 8; i += 1) k.shard(34 + i * 3, 0.9, 6);
    // Une cosse au bout du tronc tombé (le second chemin).
    k.husk(55.5, 0.35, -13.9, 3, { ring: 0 });
    k.bush(60, 0, -3.6);
}

/** 3. La Cascade : une cosse ; la cosse dorée (souvenir) dans le recoin derrière le champignon géant ; le radeau. */
function cascade(k: Kit): void {
    k.husk(64.5, 0, 2.8, 3);
    k.bush(69, 0, 3.6);
    k.husk(73.4, 0, -12.6, 0, { golden: true });
    k.ring(73.4, 0.7, -12.6, 1.4, 6);
    // Autour du souvenir de la grotte, derrière la chute.
    k.ring(82.5, 0.9, -1, 1, 4);
    // Radeau d'écorce dans le bassin, le long de la chute : il monte jusqu'au sommet de la falaise (9) et redescend.
    // Hauteurs exactes en binaire (dessus à -0,75 puis à 9 pile), pour qu'on passe de plain-pied sur le plateau.
    k.live(
        { x: 76.6, y: -1.25, z: -5.8, w: 2.8, h: 0.5, d: 2.6, kind: 'raft' },
        { kind: 'ferry', dy: 9.75, travel: 5, wait: 2.5 }
    );
    k.shard(78, 4, -4.5);
    k.shard(78, 6.5, -4.5);
}

/** 4. Le Haut-Bois : cosses, coques et buissons sur le plateau ; second défi (14 s) par un champignon. */
function highWood(k: Kit, solids: Solid[]): void {
    k.husk(87.5, 9, 3.2, 3);
    k.husk(132, 9, -3, 3);
    k.husk(137.5, 9, 3, 3);
    k.bush(93, 9, 3.6);
    k.bush(106, 9, -3.8);
    k.bush(124, 9, 3.8, false);
    k.bush(130, 9, -3.8);
    // Trois coques géantes en escalier (1, 1,8 puis 2,6) au pied de l'arbre ; au sommet, une cosse et ses éclats.
    k.shell(119, 9, 2.6, 0, { h: 1, w: 1.3 });
    k.shell(120.6, 9, 3.2, 0, { h: 1.8, w: 1.3 });
    k.shell(122.2, 9, 2.4, 3, { h: 2.6, w: 1.3, ring: 1.1 });
    k.ring(122.2, 12.6, 2.4, 0.6, 3);
    solids.push({ x: 101, y: 9, z: -4.5, w: 2, h: 1, d: 2, kind: 'mushroom', bounce: 6.5 });
    k.trial(
        [89.5, 9, -3.2],
        14,
        [
            [92, 9.7, -2.4],
            [94.5, 9.7, -0.8],
            [97, 11, 0.8],
            [99.4, 9.7, -1.4],
            [102, 12.5, -3.5],
            [102, 15, -3.5],
            [105, 10.6, -3],
            [108, 9.7, -2.4],
        ],
        [110.5, 10.4, 2.6]
    );
}

/** 5. Le Grand Plané : une cosse sur l'îlot ; une chaîne de nénuphars de l'îlot à l'île, pour qui ne plane pas. */
function lake(k: Kit): void {
    k.husk(159.6, 3, 2.9, 3);
    k.ring(170, 6.7, 11, 1.3, 6); // autour du souvenir de l'îlot à l'écart
    const pads: [number, number][] = [
        [168.6, 1.2],
        [172.2, -0.8],
        [175.8, 1],
        [179.4, -1],
        [182.6, 0.4],
    ];
    for (const [x, z] of pads) {
        k.live({ x: x - 1.15, y: WATER - 0.4, z: z - 1.15, w: 2.3, h: 0.6, d: 2.3, kind: 'pad' }, { kind: 'sink' });
        k.shard(x, 0.1, z);
    }
}

/** 6. La Source : cosses, coque et buissons autour du chemin de l'arche. */
function source(k: Kit): void {
    k.husk(188, 0.5, 3.2, 3);
    k.husk(194.5, 0.5, 3.4, 3);
    k.shell(186.5, 0.5, -3, 4, { h: 1.2, w: 1.2, ring: 1.2 });
    k.bush(186, 0.5, 3.8);
    k.bush(196.5, 0.5, -3.4);
    k.bush(191, 0.5, 3.9, false);
}

export function furnish(p: Play): void {
    const k = kit(p);
    clearing(k);
    ford(k);
    cascade(k);
    highWood(k, p.solids);
    lake(k);
    source(k);
}
