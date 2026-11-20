// Premier niveau d'Echo v2 : « Le Bois des Sources », un monde de forêt et d'eau. Parcours d'environ 210 cases, de la
// clairière du départ à l'arche de la Source, en six zones qui enseignent puis combinent les mouvements validés :
//   1. La Clairière (x 0 → 30)     départ au calme, ruban d'éclats, premier champignon-tremplin vers un rocher bonus ;
//   2. Le Gué (30 → 58)            traverser la rivière de pierre en pierre puis sur des nénuphars ; un tronc tombé,
//                                  cassé au milieu, comme second chemin ; un Ronceur sur l'autre rive ;
//   3. La Cascade (58 → 84)        une falaise de 9 : corniches à attraper, ou champignon géant ; derrière la chute
//                                  d'eau, une grotte et le souvenir n° 1 ;
//   4. Le Haut-Bois (84 → 140)     l'arbre géant à gravir en spirale sur ses branches, souvenir n° 2 sur sa couronne ;
//   5. Le Grand Plané (140 → 186)  sauter de la falaise, planer sur le lac, rebondir sur l'îlot, replaner ; souvenir
//                                  n° 3 sur un îlot à l'écart ;
//   6. La Source (186 → 206)       l'île de l'arche : l'arrivée.
// Mesures (voir Room.ts) : saut 2,26 cases (2,73 en course), environ 5 de long en courant, rebord jusqu'à ~3,9 ;
// plané 6 c/s en avant pour 2,6 c/s de descente. Repère : y vers le haut ; l'eau affleure en y = -0,8.

import type { Checkpoint, Decor, Foe, Pickup, Room, Solid, Water } from './Room.ts';
import type { Look } from './Room.ts';

/** Surface de l'eau (rivière, bassin, lac). */
export const WATER_Y = -0.8;

const box = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, kind: Look, bounce?: number) => {
    const b: Solid = { x: x0, y: y0, z: z0, w: x1 - x0, h: y1 - y0, d: z1 - z0, kind };
    if (bounce) b.bounce = bounce;
    return b;
};

/** Masse de terre au dessus en `top`, qui plonge sous l'eau. */
const isle = (x0: number, x1: number, z0: number, z1: number, top: number, look: Look = 'isle') =>
    box(x0, x1, z0, z1, top - 8, top, look);

/** Générateur pseudo-aléatoire déterministe (le décor est le même à chaque partie). */
function rng(seed: number) {
    let a = seed >>> 0;
    return () => {
        a = (a * 1664525 + 1013904223) >>> 0;
        return a / 4294967296;
    };
}

export function buildForest(): Room {
    const solids: Solid[] = [];
    const water: Water[] = [];
    const pickups: Pickup[] = [];
    const decor: Decor[] = [];
    const foes: Foe[] = [];
    const shard = (x: number, y: number, z = 0) => pickups.push({ kind: 'shard', x, y, z });
    const memory = (x: number, y: number, z = 0) => pickups.push({ kind: 'memory', x, y, z });
    const add = (d: Decor) => decor.push(d);
    /** Une ligne d'éclats de (x0, y0, z0) à (x1, y1, z1), avec un arc de `lift` au milieu (trajectoire d'un saut). */
    const line = (a: [number, number, number], b: [number, number, number], n: number, lift = 0) => {
        for (let i = 0; i < n; i += 1) {
            const t = n === 1 ? 0.5 : i / (n - 1);
            shard(
                a[0] + (b[0] - a[0]) * t,
                a[1] + (b[1] - a[1]) * t + Math.sin(t * Math.PI) * lift,
                a[2] + (b[2] - a[2]) * t
            );
        }
    };

    // ——— 1. La Clairière ———
    solids.push(isle(-12, 30, -14, 12, 0));
    line([6, 0.6, 0], [26, 0.6, 0], 9); // le chemin, droit vers la rivière
    // Rocher bonus, atteint par le premier champignon.
    solids.push(box(16, 18, -7, -5, 0, 1, 'mushroom', 7));
    solids.push(box(18.5, 25, -12, -6, 0, 5.5, 'cliff'));
    line([17, 2.5, -6], [21.5, 6.2, -9], 4, 1.2);
    for (const [x, z] of [
        [20, -10],
        [22, -8],
        [23.5, -10.5],
    ] as const)
        shard(x, 6.2, z);
    add({ type: 'sign', x: 9, y: 0, z: 3.2, rot: -0.3 });

    // ——— 2. Le Gué ———
    water.push({ x: 30, y: WATER_Y - 6, z: -40, w: 28, h: 6, d: 80 });
    // Pierres de gué (dessus à 0,2), puis nénuphars (à fleur d'eau).
    const stones: [number, number][] = [
        [33, 0],
        [37, 0.9],
        [41.5, -0.3],
    ];
    for (const [x, z] of stones) solids.push(box(x - 1, x + 1, z - 1, z + 1, WATER_Y - 3, 0.2, 'stone'));
    const pads: [number, number][] = [
        [45.5, 0.7],
        [49.5, -0.6],
        [53.5, 0.4],
    ];
    for (const [x, z] of pads)
        solids.push(box(x - 1.15, x + 1.15, z - 1.15, z + 1.15, WATER_Y - 0.4, WATER_Y + 0.2, 'pad'));
    line([31.5, 1.2, 0], [53.5, 0.4, 0.6], 8, 0.8);
    // Le tronc tombé, cassé au milieu (vide de 4 à franchir en courant).
    solids.push(box(29, 42, -14.6, -13.2, -0.5, 0.35, 'log'), box(46, 59, -14.6, -13.2, -0.5, 0.35, 'log'));
    line([43, 1.6, -13.9], [45, 1.6, -13.9], 2);

    // ——— 3. La Cascade : rive, bassin au pied de la chute, falaise de 9 ———
    solids.push(isle(58, 72, -14, 12, 0));
    solids.push(isle(72, 80, -14, -6, 0), isle(72, 80, 4, 12, 0));
    water.push({ x: 72, y: WATER_Y - 6, z: -6, w: 8, h: 6, d: 10 });
    foes.push({ x: 66, y: 0, z: 7, axis: 'x', range: 4 });
    // Falaise (x 80 → 140), percée d'une grotte derrière la chute (x 80 → 84, z -3 → 1, y 0 → 3).
    solids.push(box(84, 140, -14, 12, -8, 9, 'cliff'));
    solids.push(box(80, 84, -14, -3, -8, 9, 'cliff'), box(80, 84, 1, 12, -8, 9, 'cliff'));
    solids.push(box(80, 84, -3, 1, 3, 9, 'cliff'), box(80, 84, -3, 1, -8, 0, 'cliff'));
    // Corniche étroite le long de la paroi, de la rive à la grotte, derrière le rideau d'eau.
    solids.push(box(78.9, 80, -3, 4, -8, 0, 'cliff'));
    add({ type: 'waterfall', x: 78.6, y: WATER_Y, z: -1, w: 6, h: 9 - WATER_Y });
    memory(82.5, 0.9, -1);
    // Montée par les corniches (rebords de 3,2 puis 6,2, puis le sommet à 9).
    solids.push(box(75.5, 80, 7, 11, 0, 3.2, 'cliff'), box(77.5, 80, 4.2, 7, 0, 6.2, 'cliff'));
    line([76.5, 4, 9], [78.7, 7.2, 5.6], 3, 0.5);
    // Ou le champignon géant, au pied de la falaise.
    solids.push(box(75, 77.4, -11.4, -9, 0, 1.2, 'mushroom', 10.5));
    line([76.2, 4, -10.2], [76.2, 10, -10.2], 4);

    // ——— 4. Le Haut-Bois : plateau à 9, l'arbre géant (tronc en x 113.5 → 116.5, z -3.5 → -0.5) ———
    foes.push({ x: 96, y: 9, z: -6, axis: 'z', range: 4 }, { x: 128, y: 9, z: 5, axis: 'x', range: 5 });
    line([86, 9.6, 0], [106, 9.6, 3], 7);
    solids.push(box(113.5, 116.5, -3.5, -0.5, 9, 21.8, 'hidden'));
    add({ type: 'giantTree', x: 115, y: 9, z: -2, h: 15 });
    // Branches en spirale, tous les 3 de haut ; chacune se prend par son rebord depuis la précédente, sans plafond
    // au-dessus. Épaisses (2,2) : leur face est un mur dont on attrape le rebord, pas un plafond sous lequel on passe.
    // La couronne à 24.
    solids.push(box(116.5, 120, -6.6, -0.5, 9.8, 12, 'branch')); // est
    solids.push(box(112, 116.5, -6.6, -3.5, 12.8, 15, 'branch')); // nord
    solids.push(box(110, 113.5, -3.5, 0.5, 15.8, 18, 'branch')); // ouest
    solids.push(box(113.5, 117, -0.5, 3, 18.8, 21, 'branch')); // sud
    solids.push(box(112.5, 117.5, -4.5, -0.5, 21.8, 24, 'crown'));
    shard(118.3, 12.7, -3.5);
    shard(114, 15.7, -5);
    shard(111.8, 18.7, -1.5);
    shard(115.2, 21.7, 1.3);
    memory(115, 25.1, -2.5);
    // Un champignon pour reprendre de la hauteur sur le plateau, et le chemin vers le bord.
    solids.push(box(124, 126, -8, -6, 9, 10, 'mushroom', 6));
    line([118, 9.6, 6], [136, 9.6, 0], 7);

    // ——— 5. Le Grand Plané : le lac, l'îlot au champignon, l'îlot du souvenir ———
    water.push({ x: 140, y: WATER_Y - 6, z: -60, w: 80, h: 6, d: 120 });
    solids.push(isle(158, 166, -4, 4, 3, 'cliff'));
    solids.push(box(161, 163.4, -1.2, 1.2, 3, 4, 'mushroom', 10));
    solids.push(isle(168, 172, 9, 13, 6, 'cliff'));
    memory(170, 7, 11);
    line([142, 10, 0], [157, 4.5, 0], 6);
    line([166.5, 12, 0], [183, 3, 0], 6);

    // ——— 6. La Source ———
    solids.push(isle(184, 208, -9, 9, 0.5));
    foes.push({ x: 191, y: 0.5, z: -5, axis: 'z', range: 3 });
    add({ type: 'arch', x: 200, y: 0.5, z: 0 });
    add({ type: 'spring', x: 200, y: 0.5, z: 0 });
    line([188, 1.1, 0], [196, 1.1, 0], 4);

    const checkpoints: Checkpoint[] = [
        { x: 61, y: 0, z: 0, yaw: Math.PI / 2 },
        { x: 88, y: 9, z: 0, yaw: Math.PI / 2 },
        { x: 136, y: 9, z: 0, yaw: Math.PI / 2 },
    ];
    for (const c of checkpoints) add({ type: 'lantern', x: c.x, y: c.y, z: c.z - 1.6 });

    dress(add, solids);
    return {
        solids,
        targets: [],
        pickups,
        water,
        foes,
        checkpoints,
        goal: { x: 200, y: 0.5, z: 0, radius: 1.6 },
        decor,
        corners: [{ title: 'Le Bois des Sources', hint: '', x: 2, y: 0, z: 0 }],
        marks: [],
        spawn: { x: 2, y: 0, z: 0 },
        killY: -12,
        theme: 'foret',
        title: 'Le Bois des Sources',
    };
}

/** Ce qui pousse sur une terre, par tirage : arbres (loin du bord), buissons, fougères, rochers, fleurs, champignons. */
const PLANTS: [number, string, number, number, number][] = [
    // [probabilité cumulée, type, marge au bord, taille min, écart de taille]
    [0.32, 'tree', 1.6, 0.85, 0.6],
    [0.42, 'pine', 1.2, 0.8, 0.5],
    [0.58, 'bush', 0, 0.7, 0.6],
    [0.7, 'fern', 0, 0.8, 0.5],
    [0.8, 'rock', 0, 0.5, 0.9],
    [0.9, 'flowers', 0, 1, 0],
    [1, 'shroom', 0, 0.7, 0.6],
];

/** Sème la végétation sur le dessus d'une terre (une plante pour 9 cases²), hors du chemin. */
function scatter(add: (d: Decor) => void, b: Solid, random: () => number, onPath: (x: number, z: number) => boolean) {
    if (b.kind !== 'isle' && b.kind !== 'cliff') return;
    const top = b.y + b.h;
    const area = b.w * b.d;
    if (area < 30) return;
    for (let i = 0; i < Math.round(area / 9); i += 1) {
        const x = b.x + 0.8 + random() * (b.w - 1.6);
        const z = b.z + 0.8 + random() * (b.d - 1.6);
        if (onPath(x, z)) continue;
        const edge = Math.min(x - b.x, b.x + b.w - x, z - b.z, b.z + b.d - z);
        const r = random();
        const plant = PLANTS.find(([p]) => r < p) ?? PLANTS[PLANTS.length - 1]!;
        const [, type, margin, size, spread] = plant;
        if (edge < margin) continue;
        // Les arbres encadrent le chemin sans le boucher : à 7 cases au moins de sa ligne.
        if ((type === 'tree' || type === 'pine') && Math.abs(z) < 7) continue;
        add({ type, x, y: top, z, scale: size + random() * spread, rot: random() * Math.PI * 2 });
    }
}

/**
 * Végétation et rochers semés sur les terres, à l'écart du chemin : arbres (plus serrés vers les bords), buissons,
 * fougères, fleurs, champignons, roseaux au bord de l'eau ; et la forêt lointaine tout autour.
 */
function dress(add: (d: Decor) => void, solids: Solid[]): void {
    const random = rng(7);
    /** Le chemin (à garder libre) : une bande autour de z = 0, et les abords des montées. */
    const onPath = (x: number, z: number) =>
        Math.abs(z) < 4.5 ||
        (x > 15 && x < 26 && z < -4 && z > -13) ||
        (x > 72 && x < 80) ||
        (x > 108 && x < 122 && z > -8 && z < 4);
    for (const b of solids) scatter(add, b, random, onPath);
    // Fleurs et touffes au bord du chemin de la clairière.
    for (let x = 3; x < 28; x += 2.2) {
        add({ type: 'flowers', x, y: 0, z: 3.6 + random() * 1.5, rot: random() * 6 });
        add({ type: 'flowers', x: x + 1, y: 0, z: -3.6 - random() * 1.5, rot: random() * 6 });
    }
    // Roseaux au bord de la rivière, du bassin et du lac.
    // (Jamais devant le passage : |z| > 3.)
    for (let z = -13; z < 12; z += 1.7) {
        if (Math.abs(z) < 3.5) continue;
        add({ type: 'reeds', x: 29.6, y: 0, z: z + random(), rot: random() * 6 });
        add({ type: 'reeds', x: 58.4, y: 0, z: z + random(), rot: random() * 6 });
    }
    for (let z = -8; z <= 8; z += 2)
        if (Math.abs(z) > 3) add({ type: 'reeds', x: 184.4, y: 0.5, z: z + random(), rot: random() * 6 });
    // La rive lointaine qui ferme le lac, sous la forêt.
    add({ type: 'farBank', x: 100, y: WATER_Y, z: 0, w: 140, d: 88 });
    // Forêt lointaine : un anneau d'arbres sombres, au-delà du niveau, dans la brume.
    for (let i = 0; i < 140; i += 1) {
        const a = (i / 140) * Math.PI * 2;
        const rx = 150 + random() * 30;
        const rz = 95 + random() * 25;
        add({
            type: 'farTree',
            x: 100 + Math.cos(a) * rx,
            y: -1,
            z: Math.sin(a) * rz,
            scale: 2.4 + random() * 2.4,
            rot: random() * 6,
        });
    }
    // Lucioles et rayons de lumière : dans les sous-bois.
    for (const [x, y, z] of [
        [12, 3, -8],
        [64, 2.5, -8],
        [100, 11.5, 8],
        [118, 13, -6],
        [195, 3, 5],
    ] as const)
        add({ type: 'fireflies', x, y, z });
    for (const [x, z] of [
        [8, -6],
        [50, 6],
        [95, 4],
        [130, -6],
        [196, -4],
    ] as const)
        add({ type: 'sunbeam', x, y: 0, z });
}
