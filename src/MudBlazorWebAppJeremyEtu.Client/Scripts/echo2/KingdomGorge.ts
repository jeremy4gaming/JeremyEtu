// Quartier 1 du Royaume des Sources : la Gorge de la Cascade (nord-ouest). Une fente de 40 de haut dans le plateau des
// Hauts (44), la rivière au fond (eau à 0, berges à ~2,5), la grande cascade (42 de chute) qui tombe du bassin haut.
// On y monte par le Pilier du Seuil (21 corniches en spirale) puis une passerelle ; un courant d'air dans les embruns
// porte qui plane jusqu'aux Hauts. Objectifs n° 8 à 16 (docs/echo/royaume-sources.md).

import { HIGH_WATER, SITES } from './KingdomRelief.ts';
import { spiral, type Kit, type P3 } from './KingdomKit.ts';

export const GORGE_DISTRICT = 'La Gorge de la Cascade';

/** Le Pilier du Seuil (6 × 6, dessus à 44,5), au pied de la paroi ouest, près de la chute. */
const PILLAR = { x: -198, z: -210, top: 44.5 } as const;

function seuil(k: Kit): void {
    // Passerelle du pilier à la lèvre ouest (44) ; le pilier arrive à sa hauteur.
    const top = k.deck(-220, PILLAR.x - 3, PILLAR.z - 1, PILLAR.z + 1, PILLAR.top);
    k.post(PILLAR.x, PILLAR.z, 6, 6, top);
    spiral(k, { cx: PILLAR.x, cz: PILLAR.z, radius: 5.2, top, rise: 2, a0: Math.PI / 2 });
    // Six pierres en travers du bassin haut, de la rive sud-ouest à la lèvre de la chute ; le courant pousse vers
    // la chute (tomber à l'eau : retour à la lanterne du Seuil).
    const from: [number, number] = [-221, -223];
    const lip: [number, number] = [-194, -236.5];
    for (let i = 1; i <= 6; i += 1) {
        const x = from[0] + ((lip[0] - from[0]) * i) / 7;
        const z = from[1] + ((lip[1] - from[1]) * i) / 7;
        k.post(x, z, 2.2, 2.2, HIGH_WATER + 0.6, 'stone');
    }
    k.post(lip[0], lip[1], 3, 3, HIGH_WATER + 1.2, 'stone');
    k.p.currents.push({ x: -216, y: HIGH_WATER - 4, z: -242, w: 28, h: 4.4, d: 8.5, flowX: 1.6, flowZ: 1.2 });
    k.goal(
        'gorge-seuil',
        'Le Seuil de la cascade',
        'grande',
        [lip[0], HIGH_WATER + 2.3, lip[1]],
        'Le Pilier du Seuil, la passerelle, puis les pierres du bassin jusqu’à la lèvre de la chute.'
    );

    // Derrière la chute : une alcôve au pied de la paroi, sous le rideau d'eau.
    const fz = -230;
    const floor = k.g(-192, fz + 2);
    k.box(-200, -197, fz - 2, fz + 4, floor - 2, floor + 7);
    k.box(-187, -184, fz - 2, fz + 4, floor - 2, floor + 7);
    k.box(-200, -184, fz - 2, fz + 4, floor + 4.5, floor + 7);
    k.add('waterfall', -188, 0, -233, { w: 22, h: HIGH_WATER, rot: Math.PI });
    k.drop(
        'gorge-derriere',
        'Derrière la grande cascade',
        'secret',
        -192,
        k.g(-192, fz + 1),
        fz + 1,
        'Passer sous le rideau de la grande cascade.'
    );
    // Le courant d'air des embruns : planer dedans monte jusqu'aux Hauts.
    k.p.updrafts.push({ x: -176, y: k.g(-176, -208), z: -208, radius: 4, height: 50 });
}

/** Le pont rompu en travers de la gorge, devant la chute (44) : deux brèches de 4, la Goutte au milieu. */
function brokenBridge(k: Kit): void {
    const z0 = -222;
    let top = 44.2;
    for (const [x0, x1] of [
        [-220, -194],
        [-178, -148],
    ] as const)
        top = Math.max(top, k.high(x0, x1, z0, z0 + 2.6) + 0.05);
    for (const [x0, x1] of [
        [-220, -194],
        [-190, -182],
        [-178, -148],
    ] as const)
        k.box(x0, x1, z0, z0 + 2.6, top - 0.8, top, 'branch');
    k.drop(
        'gorge-pont',
        'Le Pont Rompu',
        'maitrise',
        -186,
        top,
        z0 + 1.3,
        'Le pont brisé qui enjambe la gorge devant la cascade : deux brèches à sauter en courant.'
    );
    k.arc([-196, top + 0.6, z0 + 1.3], [-188, top + 0.6, z0 + 1.3], 3, 1);
}

/** Colonnes de basalte qui montent en marches (dessus de chacune donné). */
function columns(k: Kit, list: P3[], size = 2.6): void {
    for (const [x, top, z] of list) k.post(x, z, size, size, top);
}

function walls(k: Kit): void {
    // Le Rocher du Guetteur (30), au milieu de la gorge : en planant depuis la lèvre ouest.
    k.post(-176, -150, 4, 4, 30);
    k.drop(
        'gorge-guetteur',
        'Le Rocher du Guetteur',
        'maitrise',
        -176,
        30,
        -150,
        'Planer depuis la lèvre ouest des Hauts jusqu’au grand rocher de la gorge.'
    );
    k.arc([-194, 46, -150], [-178, 31.5, -150], 5, 0.5);
    // La niche : trois colonnes (5,6 ; 8,6 ; 11,6) au pied de la paroi, la cosse dorée sur la dernière.
    const b = k.g(-196, -176);
    columns(k, [
        [-194, b + 3, -170],
        [-196.5, b + 6, -173.6],
        [-199, b + 9, -177.2],
    ]);
    k.golden(
        'gorge-niche',
        'La niche de la paroi',
        -199,
        -177.2,
        'Les colonnes de basalte au pied de la paroi ouest.',
        b + 9
    );
    // La cheminée : deux murs à 3 d'écart, 12 de haut ; palier au sommet du second.
    const cx = -160;
    const cz = -196;
    const y = k.g(cx, cz);
    k.box(cx - 2.5, cx - 1.5, cz - 2, cz + 2, y - 1, y + 12);
    k.box(cx + 1.5, cx + 2.5, cz - 2, cz + 2, y - 1, y + 12);
    k.box(cx + 2.5, cx + 7.5, cz - 2, cz + 2, y + 11, y + 12);
    for (const h of [3, 6, 9]) k.shard(cx, y + h, cz);
    k.drop(
        'gorge-cheminee',
        'La cheminée de la gorge',
        'maitrise',
        cx + 5,
        y + 12,
        cz,
        'Deux parois face à face : sauter de l’une à l’autre.'
    );
    // Le radeau de la paroi est : il monte du fond jusqu'à une colonne de 30.
    const fx = -132;
    const fz = -182;
    const fy = k.g(fx, fz);
    k.live(
        { x: fx - 1.4, y: fy - 1, z: fz - 1.3, w: 2.8, h: 1, d: 2.6, kind: 'raft' },
        { kind: 'ferry', dy: 30.2 - fy, travel: 7, wait: 2.5 }
    );
    k.post(fx - 3.6, fz, 2.6, 2.6, 30);
    k.drop(
        'gorge-radeau',
        'Le radeau de la paroi',
        'passage',
        fx - 3.6,
        30,
        fz,
        'Le radeau qui monte le long de la paroi est.'
    );
}

/** Le défi des Rapides : six pierres en travers de la rivière, aller-retour (14 s). */
function rapids(k: Kit): void {
    const cx = -114;
    const cz = -114;
    const px = 0.75;
    const pz = -0.66;
    const dew: P3[] = [];
    for (let i = 0; i < 6; i += 1) {
        const t = -9 + i * 3.6;
        const x = cx + px * t;
        const z = cz + pz * t;
        k.box(x - 1, x + 1, z - 1, z + 1, -3.5, 0.4, 'stone');
        dew.push([x, 1.2, z]);
    }
    const back = dew
        .slice()
        .reverse()
        .map(([x, y, z]): P3 => [x - 0.6, y + 0.8, z - 0.6]);
    k.trial(
        'gorge-rapides',
        'Le défi des Rapides',
        'defi',
        [cx - px * 13, k.g(cx - px * 13, cz - pz * 13), cz - pz * 13],
        14,
        [...dew, ...back],
        [cx + px * 13, k.g(cx + px * 13, cz + pz * 13) + 1.2, cz + pz * 13],
        'La fleur au bord de la rivière : traverser sur les pierres, et revenir.'
    );
}

/** Le bassin haut : nénuphars jusqu'à l'îlot. */
function basin(k: Kit): void {
    const pads: [number, number][] = [
        [-231, -246],
        [-227, -249],
        [-223, -251.5],
        [-219, -253.5],
    ];
    for (const [x, z] of pads)
        k.live(
            { x: x - 1.15, y: HIGH_WATER - 0.4, z: z - 1.15, w: 2.3, h: 0.6, d: 2.3, kind: 'pad' },
            { kind: 'sink' }
        );
    k.post(SITES.basin.x - 4, SITES.basin.z - 6, 4, 4, HIGH_WATER + 1);
    k.drop(
        'gorge-ilot',
        'L’îlot du bassin haut',
        'passage',
        SITES.basin.x - 4,
        HIGH_WATER + 1,
        SITES.basin.z - 6,
        'Les nénuphars du bassin, au-dessus de la cascade.'
    );
}

export function buildGorge(k: Kit): void {
    k.p.districts.push({ name: GORGE_DISTRICT, x: -280, z: -290, w: 200, d: 230 });
    // Le bassin haut (eau à 42), en deux boîtes pour ne pas déborder sur la gorge.
    k.p.water.push({ x: -231, y: HIGH_WATER - 8, z: -268, w: 22, h: 8, d: 44 });
    k.p.water.push({ x: -209, y: HIGH_WATER - 8, z: -268, w: 26, h: 8, d: 30.5 });
    k.add('biome:gorge', -150, 2, -160, { w: 110 });
    seuil(k);
    brokenBridge(k);
    walls(k);
    rapids(k);
    basin(k);
    k.p.cables.push({ kind: 'zip', a: { x: -216, y: 47, z: -205 }, b: { x: -168, y: k.g(-168, -176) + 2.2, z: -176 } });
    k.foe(-150, -186, 'z', 5);
    k.foe(-104, -84, 'x', 4);
    k.husk(-170, -200, 3);
    k.husk(-140, -140, 3);
    k.shell(-186, -170, 3, { h: 1.6, w: 1.3 });
    k.bush(-182, -150);
    k.bush(-120, -104);
    k.lantern('Le pied de la gorge', -78, -50, Math.PI * 1.25);
    k.lantern('Le fond de la gorge', -190, -186, Math.PI);
    k.lantern('Le Seuil', -224, -214, Math.PI / 2);
    // Le ruban de la rive ouest, du Gué au fond de la gorge.
    k.trail(
        [
            [-4, 24],
            [-30, 8],
            [-50, -10],
            [-74, -49],
            [-106, -87],
            [-138, -123],
            [-170, -159],
            [-186, -186],
        ],
        6
    );
}
