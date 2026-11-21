// Quartier 3 du Royaume des Sources : le Lac Miroir (est). Une nappe de 170 × 280 (eau à 0, fond à -8) semée d'îles ;
// au centre, l'Aiguille (46), colonne de roche à gravir par 19 corniches ; troncs et radeaux qui font la navette,
// nénuphars, un courant d'air au-dessus de l'eau, et la course en plané de l'Aiguille à l'île du sud.
// Objectifs n° 27 à 35 (docs/echo/royaume-sources.md).

import { ISLES, SITES } from './KingdomRelief.ts';
import { spiral, type Kit, type P3 } from './KingdomKit.ts';

export const LAKE_DISTRICT = 'Le Lac Miroir';

const NEEDLE = { x: SITES.needle.x, z: SITES.needle.z, top: 46, half: 5 } as const;

/** Un nénuphar qui s'enfonce, dessus à fleur d'eau (0,2). */
function pad(k: Kit, x: number, z: number): void {
    k.live({ x: x - 1.15, y: -0.4, z: z - 1.15, w: 2.3, h: 0.6, d: 2.3, kind: 'pad' }, { kind: 'sink' });
}

function needle(k: Kit): void {
    const base = k.g(NEEDLE.x, NEEDLE.z);
    k.post(NEEDLE.x, NEEDLE.z, NEEDLE.half * 2, NEEDLE.half * 2, NEEDLE.top);
    spiral(k, {
        cx: NEEDLE.x,
        cz: NEEDLE.z,
        radius: NEEDLE.half * Math.SQRT2 + 0.3,
        top: NEEDLE.top,
        rise: 2,
        a0: Math.PI,
    });
    k.add('needle', NEEDLE.x, base, NEEDLE.z, { h: NEEDLE.top - base, w: NEEDLE.half * 2 });
    k.goal(
        'lac-aiguille',
        'L’Aiguille',
        'grande',
        [NEEDLE.x, NEEDLE.top + 1.2, NEEDLE.z],
        'La colonne de roche au milieu du lac : ses corniches en spirale.'
    );
    // La course des îles : du sommet de l'Aiguille, planer jusqu'à l'île du sud (20 s).
    const [sx, sz] = ISLES[2]!;
    k.race(
        'lac-course',
        'La course des îles',
        [NEEDLE.x + 2.5, NEEDLE.top, NEEDLE.z + 2.5],
        [sx, k.g(sx, sz), sz],
        20,
        'Du sommet de l’Aiguille, planer jusqu’à l’île de l’arche.'
    );
    k.add('raceGate', NEEDLE.x + 2.5, NEEDLE.top, NEEDLE.z + 2.5);
    // Le Rocher aux Mouettes (8), loin à l'est : en planant depuis l'Aiguille.
    k.post(266, 30, 3.4, 3.4, 8);
    k.drop(
        'lac-mouettes',
        'Le Rocher aux Mouettes',
        'maitrise',
        266,
        8,
        30,
        'Planer du sommet de l’Aiguille vers le rocher isolé de l’est.'
    );
    k.p.updrafts.push({ x: 242, y: 0, z: 14, radius: 4.5, height: 34 });
}

/** Les navettes : du rivage ouest à l'île de l'Aiguille ; de l'Aiguille à l'île lointaine ; le radeau-ronde. */
function ferries(k: Kit): void {
    k.live(
        { x: 127, y: -1, z: -26.8, w: 5, h: 1, d: 1.6, kind: 'drift' },
        { kind: 'ferry', dx: 65, travel: 11, wait: 2.5 }
    );
    for (let i = 0; i < 11; i += 1) k.shard(136 + i * 5.6, 0.9, -26);
    const [fx, fz] = ISLES[4]!;
    k.live(
        { x: 220, y: -1, z: -26.7, w: 5, h: 1, d: 1.6, kind: 'drift' },
        { kind: 'ferry', dx: fx - 5.5 - 222.5, dz: fz + 6.8 + 25.9, travel: 11, wait: 2.5 }
    );
    k.drop(
        'lac-lointaine',
        'L’île lointaine',
        'passage',
        fx,
        k.g(fx, fz),
        fz,
        'Le tronc qui part de l’Aiguille vers l’île du nord-est.'
    );
    // Le radeau-ronde entre l'île de l'arche et l'île du sud-ouest ; la plate-forme flottante au milieu de sa route.
    const [ax, az] = ISLES[2]!;
    const [bx, bz] = ISLES[3]!;
    k.live(
        { x: bx + 8, y: -1, z: bz - 4, w: 2.8, h: 1, d: 2.6, kind: 'raft' },
        { kind: 'ferry', dx: ax - bx - 22, dz: az - bz, travel: 9, wait: 2 }
    );
    const mx = (ax + bx) / 2;
    const mz = (az + bz) / 2 - 7;
    k.post(mx, mz, 2.4, 2.4, 1.4, 'stone');
    k.drop(
        'lac-radeau',
        'La plate-forme du radeau',
        'passage',
        mx,
        1.4,
        mz,
        'Le radeau qui fait la ronde au sud du lac passe tout près d’une pierre.'
    );
}

/** L'île du nord (cosse dorée, défi des nénuphars) et l'îlot aux nénuphars. */
function isles(k: Kit): void {
    const [nx, nz] = ISLES[0]!;
    k.golden('lac-nord', 'La cosse dorée de l’île du nord', nx + 3, nz - 3, 'Sur l’île du nord du lac.');
    const dew: P3[] = [];
    const ring = 19;
    for (let i = 0; i < 24; i += 1) {
        const a = (i / 24) * Math.PI * 2 + 0.3;
        const x = nx + Math.cos(a) * ring;
        const z = nz + Math.sin(a) * ring;
        pad(k, x, z);
        if (i % 2 === 1) dew.push([x, 1, z]);
    }
    k.trial(
        'lac-nenuphars',
        'Le défi des nénuphars',
        'defi',
        [nx - 4, k.g(nx - 4, nz + 4), nz + 4],
        16,
        dew,
        [nx, k.g(nx, nz) + 1.2, nz],
        'La fleur de l’île du nord : le tour de l’île sur les nénuphars.'
    );
    // Chemin de nénuphars du rivage nord-ouest à l'île du nord.
    for (const [x, z] of [
        [140, -78],
        [144, -74],
        [148, -70],
    ] as const)
        pad(k, x, z);
    // L'îlot aux nénuphars, près du rivage ouest.
    const [ix, iz] = ISLES[5]!;
    for (const [x, z] of [
        [133, 54],
        [137, 58],
        [141, 55.5],
    ] as const)
        pad(k, x, z);
    k.drop(
        'lac-ilot',
        'L’îlot aux nénuphars',
        'passage',
        ix,
        k.g(ix, iz),
        iz,
        'Trois nénuphars mènent à l’îlot du rivage ouest.'
    );
    // L'île de l'arche : deux piliers, un linteau à 14, des colonnes pour y monter.
    const [ax, az] = ISLES[2]!;
    const ay = k.g(ax, az);
    k.post(ax - 6, az, 3, 3, ay + 12);
    k.post(ax + 6, az, 3, 3, ay + 12);
    k.box(ax - 7.5, ax + 7.5, az - 1.5, az + 1.5, ay + 12, ay + 14);
    // Six colonnes en marches, de l'herbe de l'île jusqu'au coin du linteau.
    const from: [number, number] = [ax + 2, az + 8.5];
    const to: [number, number] = [ax - 9.6, az + 3];
    const t0 = k.g(from[0], from[1]) + 2.1;
    for (let i = 0; i < 6; i += 1) {
        const x = from[0] + ((to[0] - from[0]) * i) / 5;
        const z = from[1] + ((to[1] - from[1]) * i) / 5;
        k.post(x, z, 2.4, 2.4, t0 + ((ay + 12 - t0) * i) / 5);
    }
    k.drop('lac-arche', 'L’arche de pierre', 'sommet', ax, ay + 14, az, 'Grimper sur l’arche de l’île du sud.');
}

export function buildLake(k: Kit): void {
    k.p.districts.push({ name: LAKE_DISTRICT, x: 120, z: -160, w: 190, d: 290 });
    k.add('biome:lac', 215, 0, -10, { w: 140 });
    needle(k);
    ferries(k);
    isles(k);
    k.foe(206, -28, 'x', 4, k.g(206, -28));
    k.husk(220, 2, 3);
    k.husk(200, -24, 3);
    k.bush(258, 64);
    k.bush(176, 80);
    k.lantern('La rive du lac', 124, 22, Math.PI / 2);
    k.lantern('L’île de l’Aiguille', 198, -20, Math.PI / 2);
    k.trail(
        [
            [36, 20],
            [70, 14],
            [100, 6],
            [122, -2],
        ],
        6
    );
}
