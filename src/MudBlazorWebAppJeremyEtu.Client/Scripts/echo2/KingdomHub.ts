// Quartier 0 du Royaume des Sources : le Gué des Lanternes (centre, altitude 3), point d'arrivée. Une prairie de part
// et d'autre de la rivière (eau à 0, large de ~16), deux ponts, le Grand Fanal (tour de 24 à gravir par ses
// corniches), le moulin et sa roue-ascenseur, le vieux saule et son nid, un tronc creux ; habitants qui accueillent
// Brin ; rubans d'éclats qui mènent vers chaque quartier. Objectifs n° 1 à 7 et deux quêtes (docs/echo/royaume-sources.md).

import { spiral, type Kit, type P3 } from './KingdomKit.ts';

export const HUB_DISTRICT = 'Le Gué des Lanternes';

/** Départ : sur la rive sud, face au nord (l'arbre géant et le Grand Fanal en vue). */
export const SPAWN = { x: -4, z: 30 } as const;

/** Le Grand Fanal : tour carrée de 5 × 5, dessus à 24. */
const FANAL = { x: 22, z: -28, top: 24 } as const;

function fanal(k: Kit): void {
    k.post(FANAL.x, FANAL.z, 5, 5, FANAL.top);
    const base = k.g(FANAL.x, FANAL.z);
    spiral(k, { cx: FANAL.x, cz: FANAL.z, radius: 4.1, top: FANAL.top, rise: 2, a0: Math.PI / 2 });
    k.add('tower', FANAL.x, base, FANAL.z, { h: FANAL.top - base, w: 5 });
    k.add('lantern', FANAL.x + 1.2, FANAL.top, FANAL.z + 1.2, { scale: 2 });
    k.drop(
        'gue-fanal',
        'Le sommet du Grand Fanal',
        'sommet',
        FANAL.x - 1,
        FANAL.top,
        FANAL.z - 1,
        'La tour aux corniches, au nord du pont.'
    );
}

/** Les deux ponts : le pont des Lanternes (selon z, en x = 10) et le long pont de rondins (selon x, en z = -20). */
function bridges(k: Kit): void {
    k.box(8.5, 11.5, -16, 19, 1.0, 1.6, 'branch');
    k.box(-52, -8, -21, -19, 0.4, 0.9, 'log');
    // Pierres de gué au pied du pont, vers la cosse dorée.
    const stones: P3[] = [
        [14, 0.4, 11],
        [15, 0.4, 6.5],
        [14.5, 0.4, 2],
    ];
    for (const [x, y, z] of stones) k.box(x - 1, x + 1, z - 1, z + 1, -3.5, y, 'stone');
    k.golden(
        'gue-pont',
        'La cosse dorée du pied du pont',
        14.5,
        2,
        'Sur une pierre de la rivière, au pied du pont des Lanternes.',
        0.4
    );
    k.arc([14, 1.1, 11], [14.5, 1.1, 2.6], 3, 0.6);
}

/** Le moulin (8 × 8, toit à deux étages : 7 puis 9) et sa roue : une plate-forme qui monte de la berge au toit. */
function mill(k: Kit): void {
    const x = -18;
    const z = -30;
    k.post(x, z, 8, 8, 7);
    k.box(x - 3, x + 3, z - 3, z + 3, 7, 9.2);
    const base = k.g(-11.6, z);
    k.live(
        { x: -12.6, y: base - 1, z: z - 1.2, w: 2.2, h: 1, d: 2.4, kind: 'raft' },
        { kind: 'ferry', dy: 9.3 - base, travel: 3, wait: 2.2 }
    );
    k.drop('gue-moulin', 'Le toit du moulin', 'passage', x, 9.2, z, 'La roue du moulin monte jusqu’au toit.');
    k.add('mill', x, k.g(x, z), z, { w: 8, h: 9 });
}

/** Le vieux saule mort et son nid (14), par deux champignons en chaîne. */
function willow(k: Kit): void {
    const x = -32;
    const z = 34;
    k.post(x, z, 2, 2, 12, 'hidden');
    k.add('tree', x, k.g(x, z), z, { scale: 2.2, rot: 0.6 });
    k.mushroom(-24, 26, 7.5);
    k.slab(-27.5, 29.5, 3, 3, 8.5);
    k.mushroom(-27.5, 29.5, 7.5, 8.5, 1.8);
    k.slab(-31, 33, 3.4, 3.4, 14.2, 'branch');
    k.arc([-24, 6, 26], [-27.5, 10, 29.5], 4, 2);
    k.arc([-27.5, 12, 29.5], [-31, 15.5, 33], 4, 2);
    k.drop(
        'gue-saule',
        'Le nid du vieux saule',
        'passage',
        -31,
        14.2,
        33,
        'Deux champignons mènent au nid du saule mort, au sud-ouest.'
    );
}

/** Le tronc creux de la berge : on y entre par un bout ; la Goutte est au milieu. */
function hollowLog(k: Kit): void {
    const x0 = 34;
    const x1 = 46;
    const z = 32;
    const y = k.g(40, z);
    k.box(x0, x1, z - 1.6, z - 1.2, y - 1, y + 2.2, 'log');
    k.box(x0, x1, z + 1.2, z + 1.6, y - 1, y + 2.2, 'log');
    k.box(x0, x1, z - 1.6, z + 1.6, y + 2.2, y + 2.7, 'log');
    k.drop(
        'gue-tronc',
        'Le tronc creux de la berge',
        'secret',
        40,
        y,
        z,
        'Un vieux tronc couché à l’est de la place : il est creux.'
    );
    k.shard(35, y + 0.7, z);
    k.shard(45, y + 0.7, z);
}

/** Le défi de la Place et la course des deux ponts. */
function challenges(k: Kit): void {
    const dew: P3[] = [];
    const loop: [number, number][] = [
        [-4, 20],
        [2, 14],
        [10, 12],
        [10, 4],
        [10, -6],
        [10, -14],
        [4, -18],
        [-2, -24],
        [-8, -22],
    ];
    for (const [x, z] of loop)
        dew.push([x, Math.max(k.g(x, z), x > 8 && x < 12 && z > -16 && z < 19 ? 1.6 : -9) + 0.8, z]);
    k.trial(
        'gue-place',
        'Le défi de la Place',
        'defi',
        [-8, k.g(-8, 22), 22],
        16,
        dew,
        [-12, k.g(-12, -26) + 1.2, -26],
        'La fleur près du départ : suivre la rosée par le pont.'
    );
    k.race(
        'gue-course',
        'La course des deux ponts',
        [30, k.g(30, 22), 22],
        [-30, k.g(-30, 26), 26],
        22,
        'De la borne de l’est, passer les deux ponts et revenir au saule.'
    );
    k.add('raceGate', 30, k.g(30, 22), 22);
}

/** Les habitants : la doyenne (cinq graines de lanterne à rapporter), un moussin qui a perdu sa toupie, le lanternier. */
function dwellers(k: Kit): void {
    k.dweller(
        {
            id: 'galene',
            name: 'Mère Galène',
            species: 'galet',
            x: 4,
            y: k.g(4, 24),
            z: 24,
            yaw: Math.PI,
            lines: [
                'Bienvenue au Gué, petite feuille.',
                'La Source s’est tue : ses eaux dorment en Gouttes, partout dans le royaume.',
            ],
            quest: {
                kind: 'bring',
                item: 'graine',
                count: 5,
                what: 'cinq graines de lanterne',
                ask: ['Le vent a semé mes graines de lanterne dans la prairie.', 'Rapporte-m’en cinq, veux-tu ?'],
                wait: ['Elles brillent un peu, dans l’herbe.'],
                thanks: ['Merci ! Voici une Goutte : la Source s’en souviendra.'],
            },
        },
        'Les graines de Mère Galène',
        'Cinq graines de lanterne dans la prairie du Gué.'
    );
    for (const [x, z] of [
        [-40, 46],
        [26, 44],
        [48, 24],
        [-30, -40],
        [36, -44],
    ] as const)
        k.item('graine', x, k.g(x, z) + 0.6, z);
    k.dweller(
        {
            id: 'tourbe',
            name: 'Tourbe',
            species: 'moussin',
            x: -10,
            y: k.g(-10, 36),
            z: 36,
            yaw: 0.4,
            lines: ['Je suis tout petit, mais j’ai de bons yeux.'],
            quest: {
                kind: 'find',
                target: { x: 22, y: FANAL.top, z: -28 },
                what: 'la toupie de Tourbe, en haut du Grand Fanal',
                ask: [
                    'Ma toupie s’est envolée en haut du Grand Fanal !',
                    'Va voir si elle y est, puis reviens me le dire.',
                ],
                thanks: ['Elle y est restée coincée ? Tant pis, je la regarderai d’ici. Tiens !'],
            },
        },
        'La toupie de Tourbe',
        'Tourbe, près du départ, a perdu sa toupie en haut du Grand Fanal.'
    );
    k.dweller({
        id: 'lumet',
        name: 'Lumet',
        species: 'lanternier',
        x: 26,
        y: k.g(26, -22),
        z: -22,
        yaw: Math.PI * 0.8,
        lines: [
            'Chaque lanterne que tu allumes garde ta place.',
            'Ouvre la carte : d’une lanterne allumée à l’autre, le voyage est immédiat.',
        ],
    });
}

export function buildHub(k: Kit): void {
    k.p.districts.push({ name: HUB_DISTRICT, x: -60, z: -60, w: 120, d: 120 });
    k.add('biome:gue', 0, 3, 0, { w: 70 });
    fanal(k);
    bridges(k);
    mill(k);
    willow(k);
    hollowLog(k);
    challenges(k);
    dwellers(k);
    for (const [x, z] of [
        [12, 30],
        [-20, 14],
        [30, 12],
        [-34, -8],
    ] as const)
        k.husk(x, z, 3);
    for (const [x, z] of [
        [6, 36],
        [-16, 22],
        [20, 24],
        [-2, -26],
        [32, -10],
    ] as const)
        k.bush(x, z);
    k.foe(34, 46, 'x', 5);
    k.foe(-36, -36, 'z', 4);
    k.lantern('Le Gué', SPAWN.x + 3, SPAWN.z - 2, Math.PI);
    k.lantern('Le Gué, rive nord', -2, -32, Math.PI);
    k.add('sign', 2, k.g(2, 20), 20, { rot: 0.3 });
    k.trail([
        [-4, 26],
        [2, 18],
        [10, 16],
    ]);
}
