// Quartier 2 du Royaume des Sources : le Haut-Bois et le village perché (nord). Un plateau forestier à 18 dominé par
// l'arbre géant : tronc de 16 × 16 jusqu'à la couronne (98), un escalier de branches en spirale (39 marches de 2), le
// village des habitants sur quatre terrasses (34, 50, 66, 82), un seau-ascenseur, un courant d'air, une tyrolienne.
// Objectifs n° 17 à 26 et une quête (docs/echo/royaume-sources.md).

import { SITES } from './KingdomRelief.ts';
import { type Kit, type P3 } from './KingdomKit.ts';

export const CANOPY_DISTRICT = 'Le Haut-Bois';

const T = { x: SITES.tree.x, z: SITES.tree.z, half: 8, crown: 98 } as const;
/** L'escalier : rayon, première marche, montée, angle de départ et pas angulaire (dalles de 4, 1,2 d'écart). */
const STAIR = { radius: 11.7, y0: 20, rise: 2, a0: Math.PI / 2, size: 4 } as const;
const DA = 2 * Math.asin((STAIR.size + 1.2) / (2 * STAIR.radius));
const STEPS = Math.round((T.crown - 2 - STAIR.y0) / STAIR.rise) + 1;

/** Le point (x, z) à `r` du centre de l'arbre, à l'angle de la marche n° `i`. */
const at = (i: number, r: number): [number, number] => {
    const a = STAIR.a0 + DA * i;
    return [T.x + Math.cos(a) * r, T.z + Math.sin(a) * r];
};
/** Marche dont le dessus est à `y`. */
const stepAt = (y: number) => Math.round((y - STAIR.y0) / STAIR.rise);

function tree(k: Kit): P3[] {
    const base = k.g(T.x, T.z);
    k.box(T.x - T.half, T.x + T.half, T.z - T.half, T.z + T.half, base - 3, T.crown, 'hidden');
    k.box(T.x - T.half, T.x + T.half, T.z - T.half, T.z + T.half, T.crown - 0.01, T.crown, 'crown');
    k.add('giantTree', T.x, base, T.z, { h: T.crown - base, w: T.half * 2 });
    const tops: P3[] = [];
    for (let i = 0; i < STEPS; i += 1) {
        const [x, z] = at(i, STAIR.radius);
        const y = STAIR.y0 + STAIR.rise * i;
        k.slab(x, z, STAIR.size, STAIR.size, y, 'branch');
        if (i % 3 === 1) k.shard(x, y + 0.7, z);
        tops.push([x, y, z]);
    }
    // Racines (troncs couchés) autour du pied, la cosse dorée dans un recoin.
    for (const [x0, x1, z0, z1] of [
        [T.x + 8, T.x + 16, T.z + 4, T.z + 5.4],
        [T.x - 16, T.x - 8, T.z - 3, T.z - 1.6],
        [T.x + 3, T.x + 4.4, T.z - 16, T.z - 8],
    ] as const)
        k.box(x0, x1, z0, z1, k.low(x0, x1, z0, z1) - 0.5, k.high(x0, x1, z0, z1) + 1.2, 'log');
    k.golden(
        'bois-racines',
        'La cosse dorée entre les racines',
        T.x - 12,
        T.z - 4.6,
        'Entre les racines de l’arbre géant, côté ouest.'
    );
    k.goal(
        'bois-couronne',
        'La Couronne de l’arbre géant',
        'grande',
        [T.x, T.crown + 1.2, T.z],
        'L’escalier de branches fait trois fois le tour de l’arbre.'
    );
    return tops;
}

/** Les quatre terrasses du village (34, 50, 66, 82), accrochées à l'escalier ; la maison du chef à 66. */
function village(k: Kit): void {
    for (const y of [34, 50, 66, 82]) {
        const [x, z] = at(stepAt(y), STAIR.radius + 5.2);
        k.slab(x, z, 8, 8, y, 'branch');
        k.add('hut', x, y, z, { scale: y === 66 ? 1.4 : 1 });
    }
    const [hx, hz] = at(stepAt(66), STAIR.radius + 6.6);
    k.box(hx - 1.8, hx + 1.8, hz - 1.8, hz + 1.8, 66, 69.4, 'hidden');
    k.drop(
        'bois-chef',
        'Le toit de la maison du chef',
        'passage',
        hx,
        69.4,
        hz,
        'La plus grande hutte du village, sur la terrasse de 66 : se hisser sur son toit.'
    );
    // Le seau-ascenseur : du plateau à la terrasse de 50.
    const [ex, ez] = at(stepAt(50), STAIR.radius + 10.6);
    const ey = k.g(ex, ez);
    k.live(
        { x: ex - 1.2, y: ey - 1, z: ez - 1.2, w: 2.4, h: 1, d: 2.4, kind: 'raft' },
        { kind: 'ferry', dy: 50 - ey, travel: 6, wait: 2.5 }
    );
    // Le nid suspendu : un champignon sur la terrasse de 50 lance vers un nid à 58.
    const [mx, mz] = at(stepAt(50) + 0.4, STAIR.radius + 7.4);
    k.mushroom(mx, mz, 9.5, 50, 1.8);
    const [nx, nz] = at(stepAt(50) + 0.9, STAIR.radius + 15);
    k.slab(nx, nz, 3.4, 3.4, 58, 'branch');
    k.drop(
        'bois-nid',
        'Le nid suspendu',
        'maitrise',
        nx,
        58,
        nz,
        'Le champignon de la terrasse de 50 lance vers un nid accroché dans le vide.'
    );
    k.arc([mx, 53, mz], [nx, 59, nz], 4, 3);
    // Le défi des branches : de la terrasse de 34 à celle de 50 par l'escalier, en 20 s.
    const dew: P3[] = [];
    for (let i = stepAt(34) + 1; i <= stepAt(50); i += 1) {
        const [x, z] = at(i, STAIR.radius);
        dew.push([x, STAIR.y0 + STAIR.rise * i + 0.8, z]);
    }
    const [fx, fz] = at(stepAt(34), STAIR.radius + 7);
    const [px, pz] = at(stepAt(50), STAIR.radius + 7);
    k.trial(
        'bois-branches',
        'Le défi des branches',
        'defi',
        [fx, 34, fz],
        20,
        dew,
        [px, 51.2, pz],
        'La fleur de la terrasse de 34 : monter jusqu’à celle de 50.'
    );
    // Le guetteur, sur la terrasse de 82, et la Plate-forme du Héron qu'il surveille.
    const [gx, gz] = at(stepAt(82), STAIR.radius + 6);
    // La Plate-forme du Héron : à 46 de la terrasse de 82, droit devant elle (vers l'extérieur de l'arbre).
    const [ux, uz] = at(stepAt(82), 1).map((v, i) => v - (i ? T.z : T.x));
    const heronX = gx + ux! * 46;
    const heronZ = gz + uz! * 46;
    k.post(heronX, heronZ, 4, 4, 50);
    k.drop(
        'bois-heron',
        'La Plate-forme du Héron',
        'maitrise',
        heronX,
        50,
        heronZ,
        'Planer depuis la terrasse de 82, droit devant, vers la haute plate-forme.'
    );
    k.dweller(
        {
            id: 'roselin',
            name: 'Roselin',
            species: 'flutiau',
            x: gx,
            y: 82,
            z: gz,
            yaw: 0,
            lines: [
                'D’ici, je vois tout le royaume.',
                'La couronne est encore plus haut : regarde vers la cascade, au couchant.',
            ],
            quest: {
                kind: 'find',
                target: { x: heronX, y: 50, z: heronZ },
                what: 'la plume de Roselin, sur la Plate-forme du Héron',
                ask: [
                    'Le vent a emporté ma plus belle plume sur la Plate-forme du Héron.',
                    'Plane jusque-là, et reviens me dire si elle y est.',
                ],
                thanks: ['Elle y est ? Je la laisse aux hérons, alors. Prends ceci, en remerciement.'],
            },
        },
        'La plume de Roselin',
        'Roselin, le guetteur de la terrasse de 82, a perdu une plume.'
    );
    const [zx, zz] = at(stepAt(66), STAIR.radius + 8);
    k.p.cables.push({ kind: 'zip', a: { x: zx, y: 68.4, z: zz }, b: { x: -24, y: k.g(-24, -118) + 2.2, z: -118 } });
}

/** Le plateau : cercle de tremplins, souche creuse, coques du sous-bois, course. */
function plateau(k: Kit): void {
    // Cinq champignons sur un cercle (5,1 d'écart), chacun sur une colonne plus haute, puis le rocher haut.
    const cx0 = 70;
    const cz0 = -140;
    const g0 = k.g(cx0 + 7, cz0);
    const spot = (i: number): [number, number] => [cx0 + Math.cos(i * 0.75) * 7, cz0 - Math.sin(i * 0.75) * 7];
    for (let i = 0; i < 5; i += 1) {
        const [x, z] = spot(i);
        if (i === 0) k.mushroom(x, z, 6.5);
        else {
            k.post(x, z, 2.6, 2.6, g0 + 4.6 * i);
            k.mushroom(x, z, 6.5, g0 + 4.6 * i, 1.8);
        }
    }
    const [rx, rz] = spot(5);
    k.post(rx, rz, 4, 4, g0 + 23.5);
    k.drop(
        'bois-tremplins',
        'Le cercle des tremplins',
        'passage',
        rx,
        g0 + 23.5,
        rz,
        'Cinq champignons de plus en plus hauts, à l’est du plateau.'
    );
    // La souche creuse : on se hisse sur son bord, la Goutte est dedans.
    const sx = -24;
    const sz = -156;
    const sy = k.g(sx, sz);
    for (const [a0, a1, b0, b1] of [
        [-3, 3, -3, -2],
        [-3, 3, 2, 3],
        [-3, -2, -2, 2],
        [2, 3, -2, 2],
    ] as const)
        k.box(sx + a0, sx + a1, sz + b0, sz + b1, sy - 1, sy + 3.4, 'log');
    k.drop(
        'bois-souche',
        'La souche creuse',
        'secret',
        sx,
        sy,
        sz,
        'Une grosse souche à l’ouest du plateau : elle est vide dedans.'
    );
    k.add('stump', sx, sy, sz, { scale: 3 });
    // Six coques sous les arbres, une seule dorée.
    const cx = -46;
    const cz = -124;
    for (let i = 0; i < 6; i += 1) {
        const a = (i / 6) * Math.PI * 2;
        const x = cx + Math.cos(a) * 5;
        const z = cz + Math.sin(a) * 5;
        if (i === 4)
            k.golden(
                'bois-coques',
                'Les coques du sous-bois',
                x,
                z,
                'Six coques au sud-ouest du plateau : une seule est dorée.',
                k.g(x, z),
                'shell'
            );
        else k.shell(x, z, 3, { h: 1.3, w: 1.3 });
    }
    k.race(
        'bois-course',
        'La course du plateau',
        [-40, k.g(-40, -236), -236],
        [104, k.g(104, -112), -112],
        31,
        'De la borne du nord-ouest du plateau jusqu’au belvédère du lac.'
    );
    k.add('raceGate', -40, k.g(-40, -236), -236);
}

export function buildCanopy(k: Kit): void {
    k.p.districts.push({ name: CANOPY_DISTRICT, x: -70, z: -300, w: 210, d: 230 });
    k.add('biome:hautbois', 30, 18, -180, { w: 110 });
    tree(k);
    village(k);
    plateau(k);
    k.p.updrafts.push({ x: 56, y: k.g(56, -204), z: -204, radius: 4, height: 52 });
    k.foe(0, -200, 'x', 6);
    k.foe(60, -150, 'z', 5);
    k.foe(-10, -240, 'x', 5);
    for (const [x, z] of [
        [10, -140],
        [50, -120],
        [-6, -180],
        [70, -200],
    ] as const)
        k.husk(x, z, 3);
    for (const [x, z] of [
        [16, -150],
        [44, -152],
        [-30, -200],
        [80, -170],
    ] as const)
        k.bush(x, z);
    k.lantern('La rampe du Haut-Bois', 22, -92, Math.PI);
    k.lantern('Le pied de l’arbre', 30, -158, Math.PI);
    const [vx, vz] = at(stepAt(50), STAIR.radius + 3.6);
    k.lantern('Le village perché', vx, vz, 0, 50);
    k.trail(
        [
            [-2, -36],
            [8, -60],
            [20, -96],
            [28, -130],
            [30, -160],
        ],
        6
    );
}
