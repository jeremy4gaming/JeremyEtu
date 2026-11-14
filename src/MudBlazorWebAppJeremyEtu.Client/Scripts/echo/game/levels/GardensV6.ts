import type { Hazard, Level, Pickup, Platform, Rope, Spring, Updraft } from '../Simulation.ts';
import { arc, enemy, flightPath, guide, ground, ledge, plank, snapToGround, track } from './Builders.ts';
import type { AuthoredLevel, TrackStep } from './Types.ts';

// Les jardins suspendus, version 6 (version grise) : l'élan végétal. Pentes, toboggans, lianes, tronc à gravir.
// Idée unique : la pente et la liane. Le chemin principal se joue sans nouveau verbe (le robot le finit) ;
// les lianes, glissades et accroches ouvrent des chemins plus rapides ou plus riches.
//  1 L'orée (0–95)         vraies collines, un premier vide, un Ronceur à écraser.
//  2 Les toboggans (95–140) une longue descente puis une remontée ; une glissade renverse les Ronceurs.
//  3 La ravine (140–200)    une ravine à parcourir ; au-dessus, trois lianes enchaînées mènent à une cage.
//  4 Le tronc (200–265)     deux parois marquées et un ressort ; une descente en pente.
//  5 La canopée (265–330)   route basse de collines, route haute de rebords.
//  6 La lanterne (330–370)  une lanterne ouvre la porte et arme les épines.
//  7 La fuite (370–470)     les ronces poursuivent, planches qui cèdent.
//  8 Le grand plané (470–520) du sommet à l'arène.
//  9 L'arène (520–620)      le Gardien-racine, puis l'arche.
const BEAT = 60 / 96;
const CRUMBLE = { crumble: { delay: 0.5 } };

const span = (steps: TrackStep[]) =>
    steps.reduce<number>((sum, step) => sum + (typeof step === 'number' ? step : step[0]), 0);

const at = (marks: Record<string, number>, name: string) => marks[name] ?? 0;

interface Route {
    platforms: Platform[];
    marks: Record<string, number>;
}

// Chaîne les sections du chemin principal : chacune commence où la précédente s'arrête.
function mainRoute(): Route {
    const platforms: Platform[] = [];
    const marks: Record<string, number> = {};
    let x = -8;
    const section = (name: string, prefix: string, steps: TrackStep[]) => {
        marks[name] = x;
        platforms.push(...track(prefix, x, steps));
        x += span(steps);
    };
    section('oree', 'a', [
        [20, 0],
        [10, 0, 2],
        [8, 2],
        [10, 2, 0],
        4,
        [12, 0],
        [8, 0, 1.5],
        [10, 1.5],
        [10, 1.5, 0],
        [10, 0],
    ]);
    section('toboggans', 'b', [
        [16, 0, -3.2],
        [8, -3.2],
        [14, -3.2, 0],
        [12, 0],
    ]);
    section('ravine', 'r', [
        [10, 0, -1],
        [10, -1, -5],
        [14, -5],
        [10, -5, -1],
        [10, -1, 0],
        [8, 0],
    ]);
    section('tronc', 't', [
        [8, 0],
        [12, 7, { runnable: true, face: 7 }],
        [8, 7],
        [12, 13, { runnable: true, face: 6 }],
        [10, 13],
        [20, 13, 3],
        [10, 3],
    ]);
    section('canopee', 'c', [[14, 3], [8, 3, 5], [10, 5], [8, 5, 3], 4, [14, 3], [10, 3]]);
    section('lanterne', 'l', [[40, 3]]);
    section('fuite', 'f', [[10, 3], [10, 3, 1.5], [12, 1.5], 3, [10, 1.5, 3], 3.5, [12, 3], 3, [10, 3, 2], [8, 2]]);
    marks['plane'] = x;
    // Le sommet puis la réception : le vide est franchi à la voile, porté par deux courants d'air.
    platforms.push(ground('summit', x, 14, 2));
    x += 14;
    marks['arene'] = x + 22;
    platforms.push(ground('landing', x + 22, 18, 0), ground('arena', x + 40, 62, 0), ground('finish', x + 102, 22, 0));
    marks['end'] = x + 124;
    return { platforms, marks };
}

function route(): { platforms: Platform[]; marks: Record<string, number> } {
    const main = mainRoute();
    const m = main.marks;
    const sway = (phase: number) => ({ motion: { amplitude: 0.5, period: 2 * BEAT, phase } });
    const high: Platform[] = [
        ledge('a-balcony', 18, 4.5, 6),
        // Les toboggans : un rebord haut sous un toit bas. On y entre en sautant, on le traverse en glissant (Bas en courant).
        ledge('slide-ledge', at(m, 'toboggans') + 2, 1.6, 15),
        { id: 'slide-roof', x: at(m, 'toboggans') + 5, y: 2.8, w: 9, h: 0.4, kind: 'plank' },
        // La canopée : route haute de rebords qui oscillent.
        ledge('n-1', at(m, 'canopee') + 4, 8, 7),
        ledge('n-sway-a', at(m, 'canopee') + 14, 9, 3, sway(0)),
        ledge('n-sway-b', at(m, 'canopee') + 21, 9.4, 3, sway(Math.PI)),
        ledge('n-2', at(m, 'canopee') + 28, 9, 8),
        ledge('z-1', at(m, 'plane') - 6, 7, 5),
    ];
    return { platforms: [...main.platforms, ...high], marks: m };
}

// Trois lianes au-dessus de la ravine : la voie rapide, qui mène à une cage.
function ropes(marks: Record<string, number>): Rope[] {
    const x = at(marks, 'ravine');
    return [
        { id: 'rope-1', x: x + 9, y: 8, length: 7 },
        { id: 'rope-2', x: x + 21, y: 8, length: 7 },
        { id: 'rope-3', x: x + 33, y: 8, length: 7 },
    ];
}

function springs(platforms: Platform[], marks: Record<string, number>): Spring[] {
    const tronc = at(marks, 'tronc');
    return [{ id: 'spring-trunk', x: tronc + 3, y: snapToGround(platforms, tronc + 3, 0), w: 1.4, power: 19 }];
}

function updrafts(marks: Record<string, number>): Updraft[] {
    const x = at(marks, 'plane') + 14;
    return [
        { id: 'draft-glide-a', x: x + 3, y: 0, w: 5, h: 10, lift: 26 },
        { id: 'draft-glide-b', x: x + 11, y: -2, w: 5, h: 8, lift: 26 },
    ];
}

function hazards(platforms: Platform[], marks: Record<string, number>): Hazard[] {
    const thorn = (id: string, x: number, extra: Partial<Hazard> = {}): Hazard => ({
        id,
        x,
        y: snapToGround(platforms, x + 0.7, 0),
        w: 1.4,
        h: 0.55,
        ...extra,
    });
    const lantern = at(marks, 'lanterne');
    const flee = at(marks, 'fuite');
    return [
        thorn('thorns-oree', 47),
        thorn('thorns-canopee', at(marks, 'canopee') + 20),
        thorn('trap-1', lantern + 22, { when: 'lamp' }),
        thorn('trap-2', lantern + 28, { when: 'lamp' }),
        thorn('trap-3', lantern + 34, { when: 'lamp' }),
        {
            id: 'jet-flee',
            x: flee + 23,
            y: snapToGround(platforms, flee + 23.6, 0),
            w: 1.2,
            h: 1,
            jet: { on: 2 * BEAT, off: 2 * BEAT, phase: 0 },
        },
    ];
}

function pickups(platforms: Platform[], marks: Record<string, number>, rope: Rope[]): Pickup[] {
    const out: Pickup[] = [];
    // Pas de ligne droite sur le plat : on guide seulement les passages qui bougent (collines, descentes, ravine).
    const guided: [number, number][] = [
        [20, 40],
        [50, 62],
        [at(marks, 'toboggans') + 2, at(marks, 'toboggans') + 38],
        [at(marks, 'ravine') + 2, at(marks, 'ravine') + 52],
        [at(marks, 'tronc') + 60, at(marks, 'tronc') + 78],
        [at(marks, 'canopee') + 2, at(marks, 'canopee') + 40],
    ];
    for (const [from, to] of guided) guide(out, platforms, `g${Math.round(from)}`, from, to, { step: 1.3 });
    // Le balancier : une trajectoire de saut vers chaque liane, puis l'arc du lâcher.
    for (const [index, item] of rope.entries())
        flightPath(out, `rope-${index}`, { x: item.x - 3, y: 6.2, vx: 6, vy: 2, step: 1.1, until: 3.5, limit: 5 });
    // Sous le toit bas : la récompense de la glissade.
    for (let index = 0; index < 9; index++)
        out.push({ id: `slide-${index}`, x: at(marks, 'toboggans') + 5 + index * 1.1, y: 2.4, kind: 'shard' });
    out.push({ id: 'heart-slide', x: at(marks, 'toboggans') + 15.5, y: 2.6, kind: 'heart' });
    arc(out, 'canopy-high', at(marks, 'canopee') + 6, 9.2, 8, 1.2, 0.8);
    const sum = at(marks, 'end');
    out.push(
        { id: 'heart-oree', x: 60, y: 3.6, kind: 'heart' },
        { id: 'heart-tronc', x: at(marks, 'tronc') + 52, y: 14.4, kind: 'heart' },
        { id: 'heart-lantern', x: at(marks, 'lanterne') + 6, y: 4.4, kind: 'heart' },
        { id: 'heart-arena', x: at(marks, 'arene') + 25, y: 1.6, kind: 'heart' },
        { id: 'letter-s', x: 30, y: 3, kind: 'letter', letter: 'S' },
        { id: 'letter-i', x: at(marks, 'ravine') + 22, y: 8, kind: 'letter', letter: 'I' },
        { id: 'letter-l', x: at(marks, 'lanterne') + 18, y: 4.6, kind: 'letter', letter: 'L' },
        { id: 'letter-e', x: sum - 70, y: 1.6, kind: 'letter', letter: 'E' },
        { id: 'memory-ravine', x: at(marks, 'ravine') + 33, y: 6, kind: 'memory' },
        { id: 'memory-canopy', x: at(marks, 'canopee') + 31, y: 10.4, kind: 'memory' },
        { id: 'memory-plane', x: at(marks, 'plane') - 3.5, y: 8.4, kind: 'memory' }
    );
    return out;
}

function enemies(platforms: Platform[], marks: Record<string, number>) {
    const grounded = new Set(['ronceur', 'carapace', 'tireur', 'cage', 'gardien']);
    const t = at(marks, 'toboggans');
    const r = at(marks, 'ravine');
    const k = at(marks, 'tronc');
    const c = at(marks, 'canopee');
    const l = at(marks, 'lanterne');
    const f = at(marks, 'fuite');
    const fly = (id: string, x: number, y: number) => enemy(id, x, y, 'luciole', { bob: 0.35, patrol: 0 });
    return [
        enemy('cage-oree', 84, 0, 'cage', { patrol: 0 }),
        enemy('cage-trunk', k + 52, 0, 'cage', { patrol: 0 }),
        enemy('r1', 38, 0),
        enemy('r2', 76, 0),
        // Les toboggans : des Ronceurs sur la pente, que la glissade renverse.
        enemy('r3', t + 6, 0),
        enemy('r4', t + 30, 0),
        // La ravine : une cage au bout des lianes, une luciole au-dessus.
        fly('f1', r + 15, 5),
        enemy('cage-ravine', r + 36, 4, 'cage', { patrol: 0 }),
        enemy('r5', r + 24, 0),
        enemy('c1', r + 56, 0, 'ronceur', { charger: true, patrol: 0, hp: 2 }),
        // Le tronc
        enemy('k1', k + 34, 0, 'carapace'),
        // La canopée : cage sur la route haute, tireur au sol.
        enemy('cage-canopy', c + 31, 9, 'cage', { patrol: 0 }),
        enemy('t1', c + 36, 0, 'tireur', { hp: 2 }),
        enemy('r6', c + 12, 0),
        // La lanterne
        enemy('r7', l + 36, 0),
        // La fuite : rien qui arrête
        enemy('r8', f + 6, 0),
        fly('f2', f + 30, 6),
        // L'arène
        enemy('g-boss', at(marks, 'arene') + 54, 0, 'gardien', {
            hp: 7,
            script: 'gardien-v6',
            arena: { from: at(marks, 'arene') + 44, to: at(marks, 'arene') + 66 },
        }),
    ].map((foe) => (grounded.has(foe.kind) ? { ...foe, y: snapToGround(platforms, foe.x, foe.y) } : foe));
}

function events(marks: Record<string, number>): Level['events'] {
    return [
        { x: 0, text: 'Les jardins suspendus.', hint: 'Courez : les pentes rendent de la vitesse.' },
        {
            x: at(marks, 'toboggans'),
            text: 'Les toboggans.',
            hint: 'Bas pendant la course : glissez sous les racines.',
        },
        {
            x: at(marks, 'ravine'),
            text: 'La ravine.',
            hint: 'Sautez vers une liane, poussez dans le sens du balancier, lâchez. Une porte lumineuse mène sous la ravine : pressez Haut.',
        },
        { x: at(marks, 'tronc'), text: 'Le tronc creux.', hint: 'Courez contre la paroi marquée pour la gravir.' },
        { x: at(marks, 'canopee'), text: 'La canopée.', hint: 'Route haute de rebords, route basse de collines.' },
        {
            x: at(marks, 'lanterne'),
            text: 'La lanterne.',
            hint: 'Frappez-la : elle ouvre la porte, mais arme les épines.',
        },
        { x: at(marks, 'fuite'), text: 'Les ronces se réveillent.', hint: 'Fuyez ! Les planches cèdent.' },
        {
            x: at(marks, 'plane'),
            text: 'Le grand plané.',
            hint: 'Sautez et gardez le voile ouvert dans les courants d’air.',
        },
        {
            x: at(marks, 'arene') + 18,
            text: 'Le Gardien-racine.',
            hint: 'Sautez ses ondes. Frappez-le quand il vacille.',
        },
    ];
}

// Éclats des salles : une guirlande sur le plancher.
function roomPickups(platforms: Platform[]): Pickup[] {
    const out: Pickup[] = [];
    for (const { id, from } of ROOMS) guide(out, platforms, `${id}-shards`, from + 4, from + 46, { step: 1.5 });
    return out;
}

const snapAll = (platforms: Platform[], foes: ReturnType<typeof enemy>[]) =>
    foes.map((foe) => ({ ...foe, y: snapToGround(platforms, foe.x, foe.y) }));

// Deux salles secrètes loin à droite de la fin du niveau : trois cages chacune, gardées par des Ronceurs.
// Une porte dans la ravine mène à la grotte ; une porte au bout de la lanterne mène à la serre.
const ROOMS = [
    { id: 'grotte', from: 715, to: 765, floor: 712 },
    { id: 'serre', from: 795, to: 845, floor: 792 },
];

function secretRooms(marks: Record<string, number>) {
    const door = (id: string, x: number, y: number, to: string) => ({ id, x, y, w: 1.2, h: 2, to });
    return {
        rooms: ROOMS.map(({ id, from, to }) => ({ id, from, to })),
        floors: ROOMS.map(({ id, floor }) => ground(`${id}-floor`, floor, 56, 0)),
        doors: [
            door('door-grotte', at(marks, 'ravine') + 27, -5, 'door-grotte-in'),
            door('door-grotte-in', 718, 0, 'door-grotte'),
            door('door-serre', at(marks, 'lanterne') + 37, 3, 'door-serre-in'),
            door('door-serre-in', 798, 0, 'door-serre'),
        ],
        foes: ROOMS.flatMap(({ id, from }) => [
            enemy(`cage-${id}-1`, from + 14, 0, 'cage', { patrol: 0 }),
            enemy(`cage-${id}-2`, from + 24, 0, 'cage', { patrol: 0 }),
            enemy(`cage-${id}-3`, from + 36, 0, 'cage', { patrol: 0 }),
            enemy(`r-${id}-1`, from + 19, 0),
            enemy(`r-${id}-2`, from + 30, 0),
        ]),
    };
}

export function gardensV6(): AuthoredLevel {
    const { platforms, marks } = route();
    const secret = secretRooms(marks);
    platforms.push(...secret.floors);
    const rope = ropes(marks);
    const lantern = at(marks, 'lanterne');
    const flee = at(marks, 'fuite');
    // Planches de la fuite : elles ne repoussent jamais, le jalon les restaure.
    platforms.push(plank('fall-a', flee + 56, 3, 2.2, CRUMBLE), plank('fall-b', flee + 58.2, 3, 2.2, CRUMBLE));
    const checkpointXs = [3, 66, at(marks, 'toboggans') + 4, at(marks, 'ravine') + 4, at(marks, 'tronc') + 2];
    checkpointXs.push(
        at(marks, 'tronc') + 40,
        at(marks, 'canopee') + 2,
        lantern + 2,
        lantern + 38,
        flee + 2,
        flee + 40,
        at(marks, 'plane') + 2,
        at(marks, 'arene') + 4,
        at(marks, 'arene') + 24
    );
    const checkpoints = checkpointXs.map((x) => ({ x, y: snapToGround(platforms, x, 0) }));
    const end = marks['end'] ?? 600;
    return {
        platforms,
        pickups: [...pickups(platforms, marks, rope), ...roomPickups(platforms)],
        enemies: [...enemies(platforms, marks), ...snapAll(platforms, secret.foes)],
        hazards: hazards(platforms, marks),
        springs: springs(platforms, marks),
        updrafts: updrafts(marks),
        ropes: rope,
        switches: [{ id: 'lamp', x: lantern + 4, y: 3, w: 1.2, h: 1.2 }],
        gates: [{ id: 'door', x: lantern + 18, y: 3, w: 0.6, h: 6, foes: [], switch: 'lamp' }],
        chases: [{ id: 'brambles', from: flee + 2, to: flee + 56, speed: 8.2, lead: 8, rubber: true, breaks: true }],
        checkpoints,
        rooms: secret.rooms,
        doors: secret.doors,
        cameras: [
            { from: flee, to: flee + 60, zoom: 1.15 },
            { from: at(marks, 'tronc'), to: at(marks, 'tronc') + 40, zoom: 1.25, lift: 2 },
        ],
        length: end - 10,
        gateX: at(marks, 'arene') + 74,
        events: events(marks),
    };
}
