// Quartier 4 du Royaume des Sources : les Ruines de la Source (sud-est). Trois terrasses de pierre (12, 18, 24) autour
// du sanctuaire ; la Tour des Veilleurs (60), un labyrinthe, un aqueduc à poutre étroite, des dalles qui apparaissent au
// rythme au-dessus du vide, une crypte. Au sommet : l'énigme des quatre plaques ouvre la porte de l'enceinte, le
// Grondebois (gardien) garde l'arène, et l'arche de la Source termine le fil principal.
// Objectifs n° 36 à 44, l'énigme, le gardien, une escorte (docs/echo/royaume-sources.md).

import { SITES } from './KingdomRelief.ts';
import { spiral, type Kit, type P3 } from './KingdomKit.ts';

export const RUINS_DISTRICT = 'Les Ruines de la Source';

const S = SITES.sanctum;
/** L'arène du gardien (au nord du sommet) et l'arche de la Source (au sud). */
export const ARENA = { x: S.x, z: S.z - 10, radius: 13 } as const;
export const SOURCE = { x: S.x, z: S.z + 10 } as const;

function tower(k: Kit): void {
    const x = 150;
    const z = 200;
    const base = k.g(x, z);
    k.post(x, z, 8, 8, 60);
    spiral(k, { cx: x, cz: z, radius: 6.6, top: 60, rise: 2, a0: -Math.PI / 2 });
    k.add('tower', x, base, z, { h: 60 - base, w: 8, scale: 2 });
    k.drop(
        'ruines-tour',
        'Le sommet de la Tour des Veilleurs',
        'sommet',
        x,
        60,
        z,
        'La grande tour des Ruines : ses corniches en spirale.'
    );
}

/** Un labyrinthe de 7 × 7 cellules de 4 (murs de 4,5) tiré une fois pour toutes ; la Goutte au centre. */
function maze(k: Kit): void {
    const n = 7;
    const c = 4;
    const x0 = 104;
    const z0 = 244;
    const y = k.g(x0 + 14, z0 + 14);
    let seed = 11;
    const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
    const seen = new Uint8Array(n * n);
    // Murs encore debout : est (e) et sud (s) de chaque cellule.
    const east = new Uint8Array(n * n).fill(1);
    const south = new Uint8Array(n * n).fill(1);
    const stack = [0];
    seen[0] = 1;
    while (stack.length) {
        const cell = stack[stack.length - 1]!;
        const cx = cell % n;
        const cz = Math.floor(cell / n);
        const next = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
        ].filter(([dx, dz]) => {
            const nx = cx + dx!;
            const nz = cz + dz!;
            return nx >= 0 && nz >= 0 && nx < n && nz < n && !seen[nz * n + nx];
        });
        if (!next.length) {
            stack.pop();
            continue;
        }
        const [dx, dz] = next[Math.floor(rand() * next.length)]!;
        const to = (cz + dz!) * n + cx + dx!;
        if (dx === 1) east[cell] = 0;
        else if (dx === -1) east[to] = 0;
        else if (dz === 1) south[cell] = 0;
        else south[to] = 0;
        seen[to] = 1;
        stack.push(to);
    }
    const wall = (ax: number, az: number, bx: number, bz: number) => k.box(ax, bx, az, bz, y - 2, y + 4.5);
    wall(x0 - 0.4, z0 - 0.4, x0 + n * c + 0.4, z0);
    wall(x0 - 0.4, z0 + n * c, x0 + n * c + 0.4, z0 + n * c + 0.4);
    wall(x0 - 0.4, z0 + c, x0, z0 + n * c);
    wall(x0 + n * c, z0, x0 + n * c + 0.4, z0 + n * c - c);
    for (let i = 0; i < n * n; i += 1) {
        const cx = x0 + (i % n) * c;
        const cz = z0 + Math.floor(i / n) * c;
        if (east[i] && i % n < n - 1) wall(cx + c - 0.2, cz, cx + c + 0.2, cz + c);
        if (south[i] && Math.floor(i / n) < n - 1) wall(cx, cz + c - 0.2, cx + c, cz + c + 0.2);
    }
    const mid = x0 + 3.5 * c;
    k.drop(
        'ruines-labyrinthe',
        'Le cœur du labyrinthe',
        'secret',
        mid,
        y,
        z0 + 3.5 * c,
        'Le labyrinthe de murs à l’ouest des Ruines : entrer par le coin nord-ouest.'
    );
    k.add('ruin', mid, y, z0 + 3.5 * c, { w: n * c });
}

/** L'aqueduc : des colonnes en marches jusqu'à une poutre de 1 de large, à 12 au-dessus de la terrasse. */
function aqueduct(k: Kit): void {
    const z = 170;
    const y = k.g(100, z);
    const top = y + 12;
    for (let i = 0; i < 5; i += 1) k.post(80 + i * 3.4, z + 3.4, 2.4, 2.4, y + 2.4 * (i + 1));
    for (let x = 96; x <= 136; x += 8) k.post(x, z, 1.6, 1.6, top - 1);
    k.box(94, 138, z - 0.5, z + 0.5, top - 1, top, 'stone');
    k.post(140, z, 3, 3, top);
    k.drop(
        'ruines-aqueduc',
        'Le bout de l’aqueduc',
        'maitrise',
        140,
        top,
        z,
        'Marcher sur la poutre de l’aqueduc, au nord des Ruines, sans tomber.'
    );
    for (let x = 100; x <= 132; x += 8) k.shard(x, top + 0.7, z);
}

/** Les dalles du gouffre : entre deux piliers de 10, six dalles qui apparaissent et disparaissent en vague. */
function chasm(k: Kit): void {
    const z = 212;
    const xa = 100;
    const xb = 130;
    const y = Math.max(k.g(xa, z), k.g(xb, z));
    k.post(xa, z, 4, 4, y + 10);
    k.post(xb, z, 4, 4, y + 10);
    // Colonnes pour monter sur le premier pilier.
    for (let i = 0; i < 4; i += 1) k.post(xa - 3.8, z - 3.6 - (3 - i) * 3.2, 2.4, 2.4, y + 2.4 * (i + 1));
    for (let i = 0; i < 6; i += 1) {
        const x = xa + 4.2 + i * 3.6;
        k.rhythm(
            { x: x - 1.2, y: y + 9.2, z: z - 1.2, w: 2.4, h: 0.8, d: 2.4, kind: 'stone' },
            { kind: 'blink', period: 3, on: 0.6, offset: i * 0.35 }
        );
    }
    k.drop(
        'ruines-gouffre',
        'Les dalles du gouffre',
        'passage',
        xb,
        y + 10,
        z,
        'Six dalles qui vont et viennent entre deux piliers, à l’ouest des Ruines.'
    );
}

/** Les colonnes brisées : de fût en fût, jusqu'au plus haut (dessus à +14). */
function brokenColumns(k: Kit): void {
    const y = k.g(260, 160);
    const path: [number, number, number][] = [
        [250, 2.2, 168],
        [253.4, 4.4, 166],
        [256.8, 3, 163],
        [260, 5.4, 160],
        [263.4, 7.6, 158],
        [266, 6, 155],
        [268.6, 8.4, 152],
        [271, 10.8, 149],
        [273, 13.2, 146],
    ];
    for (const [x, h, z] of path) k.post(x, z, 2.4, 2.4, y + h);
    k.drop(
        'ruines-colonnes',
        'Les colonnes brisées',
        'passage',
        273,
        y + 13.2,
        146,
        'De fût en fût, à l’est des Ruines, jusqu’à la plus haute colonne.'
    );
}

/** La crypte : une salle couverte, entrée au nord ; la cosse dorée au fond. Le temple et son toit. */
function crypt(k: Kit): void {
    const x = 272;
    const z = 204;
    const y = k.g(x, z);
    k.box(x - 6, x + 6, z + 5, z + 6, y - 1, y + 4);
    k.box(x - 6, x - 5, z - 6, z + 5, y - 1, y + 4);
    k.box(x + 5, x + 6, z - 6, z + 5, y - 1, y + 4);
    k.box(x - 5, x - 1.5, z - 6, z - 5, y - 1, y + 4);
    k.box(x + 1.5, x + 5, z - 6, z - 5, y - 1, y + 4);
    k.box(x - 6, x + 6, z - 6, z + 6, y + 4, y + 5);
    k.golden('ruines-crypte', 'La cosse dorée de la crypte', x, z + 3, 'La crypte couverte, à l’est des Ruines.', y);
    // Le temple de l'est du sommet : toit à +8, par trois colonnes.
    const tx = S.x + 26;
    const tz = S.z;
    const ty = k.g(tx, tz);
    k.post(tx, tz, 8, 10, ty + 8);
    for (let i = 0; i < 3; i += 1) k.post(tx - 6.4, tz + 5 - i * 3.4, 2.4, 2.4, ty + 2.6 * (i + 1));
    k.drop(
        'ruines-temple',
        'Le toit du temple',
        'sommet',
        tx,
        ty + 8,
        tz,
        'Le petit temple à l’est du sanctuaire : son toit.'
    );
}

/** Le sommet : quatre plaques (l'énigme), l'enceinte et sa porte, l'arène du gardien, l'arche de la Source. */
function sanctum(k: Kit): void {
    const y = S.y;
    // L'enceinte : un carré de 36 de côté (murs de 5), la porte au nord.
    const h = 18;
    const wall = (x0: number, x1: number, z0: number, z1: number) => k.box(x0, x1, z0, z1, y - 2, y + 5);
    const zc = ARENA.z + 6;
    wall(S.x - h, S.x + h, zc + h - 1, zc + h);
    wall(S.x - h, S.x - h + 1, zc - h, zc + h);
    wall(S.x + h - 1, S.x + h, zc - h, zc + h);
    wall(S.x - h, S.x - 2.5, zc - h, zc - h + 1);
    wall(S.x + 2.5, S.x + h, zc - h, zc - h + 1);
    k.door({ x: S.x - 2.5, y: y - 0.5, z: zc - h, w: 5, h: 5.5, d: 1, kind: 'cliff' }, 1);
    const plates: [number, number][] = [
        [S.x - 26, S.z - 26],
        [S.x + 26, S.z - 26],
        [S.x - 28, S.z + 14],
        [S.x + 30, S.z + 20],
    ];
    for (const [px, pz] of plates) {
        k.p.switches.push({ kind: 'plate', x: px, y: k.g(px, pz), z: pz, group: 1 });
        k.add('vasque', px, k.g(px, pz), pz);
    }
    k.goal(
        'ruines-vasques',
        'L’énigme des quatre vasques',
        'enigme',
        [S.x, y + 1.2, zc - h - 3],
        'Enfoncer d’une attaque plongeante les quatre plaques des vasques autour du sanctuaire.',
        { after: 'group:1' }
    );
    k.p.guardians.push({ id: 'grondebois', name: 'Le Grondebois', x: ARENA.x, y, z: ARENA.z, radius: ARENA.radius });
    k.goal(
        'ruines-gardien',
        'Le Grondebois',
        'gardien',
        [ARENA.x, y + 1.2, ARENA.z],
        'Le gardien de l’arène, derrière la porte du sanctuaire.',
        { after: 'guardian:grondebois' }
    );
    k.add('arch', SOURCE.x, y, SOURCE.z);
    k.add('spring', SOURCE.x, y, SOURCE.z);
}

/** Le défi de l'Escalier, la course des terrasses, l'archiviste à escorter. */
function challenges(k: Kit): void {
    const dew: P3[] = [];
    for (let i = 0; i < 10; i += 1) {
        const d = 96 - i * 7.5;
        const a = -2.2 + i * 0.12;
        const x = S.x + Math.cos(a) * d;
        const z = S.z + Math.sin(a) * d;
        dew.push([x, k.g(x, z) + 0.9, z]);
    }
    const [fx, , fz] = dew[0]!;
    k.trial(
        'ruines-escalier',
        'Le défi de l’Escalier',
        'defi',
        [fx - 3, k.g(fx - 3, fz - 3), fz - 3],
        16,
        dew,
        [S.x - 18, S.y + 1.2, S.z - 30],
        'La fleur au pied des terrasses, au nord-ouest : monter jusqu’au sommet.'
    );
    k.race(
        'ruines-course',
        'La course des terrasses',
        [112, k.g(112, 150), 150],
        [196, k.g(196, 232), 232],
        19,
        'De l’entrée des Ruines jusqu’au sommet, par les talus.'
    );
    k.add('raceGate', 112, k.g(112, 150), 150);
    const path: P3[] = (
        [
            [118, 154],
            [150, 176],
            [176, 196],
            [200, 214],
        ] as const
    ).map(([x, z]): P3 => [x, k.g(x, z), z]);
    k.dweller(
        {
            id: 'pierrot',
            name: 'Vieux Pierrot',
            species: 'galet',
            x: 114,
            y: k.g(114, 152),
            z: 152,
            yaw: Math.PI * 0.75,
            lines: ['Ces pierres ont vu la Source chanter.'],
            quest: {
                kind: 'escort',
                path: path.map(([x, yy, z]) => ({ x, y: yy, z })),
                what: 'raccompagner Vieux Pierrot jusqu’au sanctuaire',
                ask: ['Mes vieilles jambes ne montent plus seules au sanctuaire.', 'Marche avec moi ? Pas trop vite.'],
                wait: ['Doucement, doucement…'],
                thanks: ['Nous y voilà. Merci, petite feuille : prends ceci.'],
            },
        },
        'Vieux Pierrot au sanctuaire',
        'Vieux Pierrot, à l’entrée des Ruines, voudrait monter au sanctuaire.'
    );
}

export function buildRuins(k: Kit): void {
    k.p.districts.push({ name: RUINS_DISTRICT, x: 70, z: 140, w: 240, d: 175 });
    k.add('biome:ruines', S.x - 20, 18, S.z - 20, { w: 110 });
    tower(k);
    maze(k);
    aqueduct(k);
    chasm(k);
    brokenColumns(k);
    crypt(k);
    sanctum(k);
    challenges(k);
    k.foe(180, 230, 'x', 6);
    k.foe(240, 200, 'z', 5);
    k.foe(200, 280, 'x', 5);
    for (const [x, z] of [
        [130, 190],
        [190, 180],
        [250, 280],
    ] as const)
        k.husk(x, z, 3);
    k.shell(160, 260, 4, { h: 1.6, w: 1.4 });
    k.lantern('L’entrée des Ruines', 108, 146, Math.PI * 0.75);
    k.lantern('Le Sanctuaire', S.x, ARENA.z - 26, 0);
    k.trail(
        [
            [40, 30],
            [90, 70],
            [108, 130],
            [150, 176],
            [200, 214],
        ],
        6
    );
}
