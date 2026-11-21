// Quartier 7 du Royaume des Sources : les Grottes Lumineuses, sous la Butte Creuse (sud). Une salle ronde de 52 de
// large (sol à 3) sous un toit de roche (dessous à 17), coupée par une faille d'eau que trois plateaux tournants
// franchissent ; une galerie bouchée par des coques, un pilier de cristal, un puits de lumière qui débouche sur le
// haut de la butte. Objectifs n° 62 à 67 (docs/echo/royaume-sources.md).

import { SITES } from './KingdomRelief.ts';
import { spiral, type Kit, type P3 } from './KingdomKit.ts';

export const CAVES_DISTRICT = 'Les Grottes Lumineuses';

const C = SITES.butte;
/** Le toit : dessous à 17, dessus à 20 ; le puits de lumière (x 43 → 51, z 119 → 125). */
const ROOF = { y0: 17, y1: 20, x0: C.x - 26, x1: C.x + 26, z0: C.z - 26, z1: C.z + 26 } as const;
const HOLE = { x0: 43, x1: 51, z0: 119, z1: 125 } as const;

function roof(k: Kit): void {
    const r = ROOF;
    k.box(r.x0, r.x1, r.z0, HOLE.z0, r.y0, r.y1);
    k.box(r.x0, r.x1, HOLE.z1, r.z1, r.y0, r.y1);
    k.box(r.x0, HOLE.x0, HOLE.z0, HOLE.z1, r.y0, r.y1);
    k.box(HOLE.x1, r.x1, HOLE.z0, HOLE.z1, r.y0, r.y1);
    for (const [x, z, s] of [
        [24, 100, 1.4],
        [52, 98, 1],
        [22, 128, 1.6],
        [56, 126, 1.2],
        [38, 130, 1],
        [30, 116, 0.8],
        [50, 116, 0.9],
    ] as const)
        k.add('crystal', x, k.g(x, z), z, { scale: s });
}

/** La faille : trois plateaux tournants au-dessus de l'eau ; la Goutte au-dessus de celui du milieu. */
function rift(k: Kit): void {
    const z = C.z - 4;
    for (const [i, x] of [26, 38, 50].entries())
        k.rhythm(
            { x: x - 1.7, y: 2.2, z: z - 1.7, w: 3.4, h: 0.8, d: 3.4, kind: 'stone' },
            { kind: 'turn', speed: i % 2 ? -0.12 : 0.12 }
        );
    k.goal(
        'grottes-faille',
        'La faille',
        'passage',
        [38, 4.2, z],
        'Les plateaux tournants au-dessus de l’eau de la grotte.'
    );
}

/** La galerie des coques : un couloir couvert, bouché par trois grosses coques ; la Goutte au fond. */
function gallery(k: Kit): void {
    const y = k.g(30, 95);
    k.box(26, 51, 92, 93, y - 1, y + 6);
    k.box(26, 51, 97, 98, y - 1, y + 6);
    k.box(50, 51, 93, 97, y - 1, y + 6);
    k.box(26, 51, 92, 98, y + 2.5, y + 3.1);
    for (const x of [32, 38, 44]) k.shell(x, 95, 2, { h: 2.5, w: 3.8, ring: 0.9 }, y);
    k.drop(
        'grottes-galerie',
        'La galerie des coques',
        'secret',
        48,
        y,
        95,
        'Une galerie basse au nord de la grotte, bouchée par de grosses coques.'
    );
}

/** Le pilier de cristal (11) et le puits de lumière : deux dalles sous l'ouverture, puis le toit (20). */
function pillar(k: Kit): void {
    const px = 40;
    const pz = 124;
    k.post(px, pz, 3, 3, 11);
    spiral(k, { cx: px, cz: pz, radius: 3.4, top: 11, rise: 2, a0: Math.PI, size: 2.6, turn: -1 });
    k.drop(
        'grottes-cristal',
        'Le cœur de cristal',
        'passage',
        px,
        11,
        pz,
        'Le grand pilier de cristal, au sud de la grotte.'
    );
    k.slab(44.6, 123.4, 2.4, 2.4, 13.6);
    k.slab(48.4, 121.2, 2.4, 2.4, 16.4);
    k.drop(
        'grottes-puits',
        'Le puits de lumière',
        'sommet',
        47,
        ROOF.y1,
        116.5,
        'Du pilier de cristal, deux dalles mènent au puits de lumière, et au-dessus de la butte.'
    );
}

/** La cosse dorée de l'alcôve et le défi des lueurs (14 s), dans la moitié sud. */
function south(k: Kit): void {
    const ax = 22;
    const az = 128;
    const y = k.g(ax, az);
    k.box(ax + 2, ax + 3, az - 4, az + 2, y - 1, y + 3.5);
    k.box(ax - 2, ax + 3, az - 5, az - 4, y - 1, y + 3.5);
    k.golden(
        'grottes-alcove',
        'La cosse dorée de l’alcôve',
        ax - 0.5,
        az - 1,
        'Derrière les cristaux, dans le coin sud-ouest de la grotte.',
        y
    );
    const dew: P3[] = [];
    for (let i = 0; i < 10; i += 1) {
        const a = (i / 10) * Math.PI * 2;
        const x = C.x + Math.cos(a) * 14;
        const z = C.z + 12 + Math.sin(a) * 6;
        dew.push([x, k.g(x, z) + 0.9, z]);
    }
    k.trial(
        'grottes-lueurs',
        'Le défi des lueurs',
        'defi',
        [30, k.g(30, 118), 118],
        14,
        dew,
        [C.x, k.g(C.x, C.z + 18) + 1.2, C.z + 18],
        'La fleur de la moitié sud de la grotte : la ronde des lueurs.'
    );
}

export function buildCaves(k: Kit): void {
    k.p.districts.push({ name: CAVES_DISTRICT, x: C.x - 56, z: C.z - 52, w: 108, d: 104 });
    k.add('biome:grottes', C.x, 3, C.z, { w: 30 });
    roof(k);
    rift(k);
    gallery(k);
    pillar(k);
    south(k);
    k.foe(30, 132, 'x', 4);
    k.husk(54, 100, 3);
    k.husk(26, 120, 3);
    k.lantern('Les Grottes', 20, 98, Math.PI * 0.25);
    k.trail(
        [
            [4, 36],
            [-8, 66],
            [6, 84],
            [20, 98],
        ],
        5
    );
}
