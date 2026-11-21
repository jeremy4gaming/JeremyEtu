// Quartier 5 du Royaume des Sources : les Prés Venteux (sud-ouest). Collines rondes de 6 à 30 en fleurs, menhirs, la
// Grande Girouette sur la plus haute colline (28 + 20), un rocher perché qu'on atteint par des champignons, des
// fleurs-rebonds en chaîne, un courant d'air ; buissons et cosses en nombre. Objectifs n° 45 à 53 et une quête.

import { spiral, type Kit, type P3 } from './KingdomKit.ts';

export const MEADOW_DISTRICT = 'Les Prés Venteux';

/** La Grande Girouette : tour de bois sur la colline du sud (dessus à +20). */
function vane(k: Kit): void {
    const x = -60;
    const z = 262;
    const y = k.g(x, z);
    k.post(x, z, 4, 4, y + 20, 'hidden');
    k.add('tower', x, y, z, { h: 20, w: 4, scale: 1 });
    // Neuf paliers en spirale autour du mât (montée de 2).
    spiral(k, { cx: x, cz: z, radius: 3.7, top: y + 20, rise: 2, a0: -Math.PI / 2, kind: 'branch' });
    k.drop(
        'pres-girouette',
        'Le haut de la Grande Girouette',
        'sommet',
        x,
        y + 20,
        z,
        'La grande girouette, sur la colline du sud des Prés.'
    );
}

/** Le Rocher Perché : un champignon sur la colline, une dalle et son champignon, puis le rocher (dessus à 40). */
function perched(k: Kit): void {
    const x = -140;
    const z = 160;
    const y = k.g(x, z + 6);
    k.mushroom(x, z + 6, 9);
    k.slab(x, z + 11, 3, 3, y + 7.5);
    k.mushroom(x, z + 11, 7.5, y + 7.5, 1.8);
    k.post(x, z + 16, 4, 4, y + 14.5);
    k.drop(
        'pres-perche',
        'Le Rocher Perché',
        'passage',
        x,
        y + 14.5,
        z + 16,
        'Sur la colline de l’ouest : deux champignons jusqu’au rocher perché.'
    );
    k.arc([x, y + 3, z + 6], [x, y + 10, z + 11], 4, 3);
    k.p.updrafts.push({ x: x + 10, y: k.g(x + 10, z + 30), z: z + 30, radius: 4, height: 34 });
}

/** Le champ de fleurs : dix cosses, une seule dorée ; le terrier sous la grande dalle ; le défi des fleurs. */
function fields(k: Kit): void {
    for (let i = 0; i < 10; i += 1) {
        const x = -112 + (i % 5) * 5;
        const z = 136 + Math.floor(i / 5) * 6 + (i % 2) * 1.5;
        if (i === 7)
            k.golden(
                'pres-fleurs',
                'La cosse dorée du champ de fleurs',
                x,
                z,
                'Dix cosses dans le champ de fleurs du nord des Prés : une seule est dorée.'
            );
        else k.husk(x, z, 2);
    }
    // Le terrier : une grande dalle posée sur quatre pierres (1,6 de vide dessous).
    const tx = -176;
    const tz = 236;
    const ty = k.high(tx - 4, tx + 4, tz - 3, tz + 3);
    for (const [dx, dz] of [
        [-3.4, -2.4],
        [3.4, -2.4],
        [-3.4, 2.4],
        [3.4, 2.4],
    ] as const)
        k.post(tx + dx, tz + dz, 1.2, 1.2, ty + 1.7, 'stone');
    k.box(tx - 4, tx + 4, tz - 3, tz + 3, ty + 1.7, ty + 2.5);
    k.drop(
        'pres-terrier',
        'Le terrier sous la dalle',
        'secret',
        tx,
        k.g(tx, tz),
        tz,
        'Une grande dalle de pierre au sud-ouest : il y a un creux dessous.'
    );
    k.bush(tx + 5, tz, false);
    k.bush(tx - 5, tz + 1, false);
    // Le défi des fleurs : trois fleurs-rebonds en chaîne, la rosée au-dessus, 12 s.
    const bx = -100;
    const bz = 200;
    const dew: P3[] = [];
    for (let i = 0; i < 3; i += 1) {
        const x = bx + i * 6;
        const y = k.g(x, bz);
        k.p.blooms.push({ x, y: y + 0.5, z: bz });
        dew.push([x + 3, y + 3.5 + i * 1.2, bz]);
    }
    for (let i = 0; i < 5; i += 1) {
        const a = (i / 5) * Math.PI * 2;
        const x = bx + 20 + Math.cos(a) * 5;
        const z = bz + Math.sin(a) * 5;
        dew.push([x, k.g(x, z) + 0.8, z]);
    }
    k.trial(
        'pres-defi',
        'Le défi des fleurs',
        'defi',
        [bx - 5, k.g(bx - 5, bz), bz],
        12,
        dew,
        [bx + 20, k.g(bx + 20, bz) + 1.2, bz],
        'La fleur au milieu des Prés : rebondir sur les fleurs, puis le cercle de rosée.'
    );
}

/** Le cercle de menhirs (le grand se prend par son rebord), la Colline aux Échos, les coques des Ronceurs. */
function stones(k: Kit): void {
    const cx = -40;
    const cz = 200;
    for (let i = 0; i < 8; i += 1) {
        const a = (i / 8) * Math.PI * 2;
        const x = cx + Math.cos(a) * 7;
        const z = cz + Math.sin(a) * 7;
        k.post(x, z, 1.6, 1.6, k.g(x, z) + 2.6, 'stone');
        k.add('menhir', x, k.g(x, z), z, { h: 2.6 });
    }
    const gy = k.g(cx, cz);
    k.post(cx + 4.4, cz + 0.4, 2, 2, gy + 6.2, 'stone');
    k.add('menhir', cx + 4.4, gy, cz + 0.4, { h: 6.2, scale: 2 });
    k.drop(
        'pres-menhir',
        'Le grand menhir',
        'maitrise',
        cx + 4.4,
        gy + 6.2,
        cz + 0.4,
        'Le cercle de pierres des Prés : du petit menhir, s’accrocher au bord du grand.'
    );
    // La Colline aux Échos : un cairn au sommet.
    const ex = 10;
    const ez = 180;
    k.post(ex, ez, 2.4, 2.4, k.g(ex, ez) + 1.2, 'stone');
    k.add('cairn', ex, k.g(ex, ez), ez);
    k.drop(
        'pres-echos',
        'La Colline aux Échos',
        'sommet',
        ex,
        k.g(ex, ez) + 1.2,
        ez,
        'La colline ronde à l’est des Prés : son cairn.'
    );
    // Les coques gardées par des Ronceurs, à l'ouest.
    const sx = -200;
    const sz = 150;
    for (let i = 0; i < 5; i += 1) {
        const x = sx + (i - 2) * 3.2;
        const z = sz + (i % 2) * 2.4;
        if (i === 3)
            k.golden(
                'pres-ronceurs',
                'Les coques des Ronceurs',
                x,
                z,
                'Cinq coques gardées par des Ronceurs, à l’ouest des Prés.',
                k.g(x, z),
                'shell'
            );
        else k.shell(x, z, 3, { h: 1.3, w: 1.3 });
    }
    k.foe(sx, sz - 5, 'x', 6);
    k.foe(sx - 4, sz + 6, 'x', 5);
}

function people(k: Kit): void {
    k.race(
        'pres-course',
        'La course des collines',
        [-20, k.g(-20, 122), 122],
        [-56, k.g(-56, 252), 252],
        25,
        'De la borne au nord des Prés jusqu’au pied de la Girouette, par les collines.'
    );
    k.add('raceGate', -20, k.g(-20, 122), 122);
    k.dweller(
        {
            id: 'trefle',
            name: 'Trèfle',
            species: 'moussin',
            x: -84,
            y: k.g(-84, 176),
            z: 176,
            yaw: Math.PI * 1.2,
            lines: ['Ici le vent chante dans les herbes.', 'Monte sur la Girouette : on voit la mer d’herbe onduler.'],
            quest: {
                kind: 'bring',
                item: 'trefle',
                count: 4,
                what: 'quatre trèfles à quatre feuilles',
                ask: [
                    'Je collectionne les trèfles à quatre feuilles.',
                    'Il en pousse quatre sur les plus hautes collines : rapporte-les-moi !',
                ],
                wait: ['Regarde au sommet des collines.'],
                thanks: ['Quatre ! Quelle chance tu as. Voici pour toi.'],
            },
        },
        'Les trèfles de Trèfle',
        'Trèfle, au cœur des Prés, cherche quatre trèfles sur les collines.'
    );
    for (const [x, z] of [
        [-140, 150],
        [-70, 110],
        [-60, 240],
        [12, 172],
    ] as const)
        k.item('trefle', x, k.g(x, z) + 0.6, z);
}

export function buildMeadow(k: Kit): void {
    k.p.districts.push({ name: MEADOW_DISTRICT, x: -260, z: 90, w: 300, d: 210 });
    k.add('biome:pres', -90, 15, 190, { w: 130 });
    vane(k);
    perched(k);
    fields(k);
    stones(k);
    people(k);
    for (const [x, z] of [
        [-30, 130],
        [-90, 230],
        [-130, 260],
        [-10, 240],
        [-160, 200],
    ] as const)
        k.husk(x, z, 3);
    for (const [x, z] of [
        [-50, 150],
        [-120, 180],
        [-80, 270],
        [-150, 130],
        [-20, 270],
        [-110, 240],
    ] as const)
        k.bush(x, z);
    k.foe(-100, 160, 'z', 6);
    k.foe(-40, 240, 'x', 6);
    k.lantern('Le cœur des Prés', -90, 170, Math.PI);
    k.lantern('La Girouette', -52, 250, Math.PI);
    k.trail(
        [
            [-6, 36],
            [-30, 70],
            [-60, 110],
            [-90, 164],
        ],
        6
    );
}
