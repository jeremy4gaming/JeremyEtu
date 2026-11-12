import type { Level, Pickup, Platform } from '../Simulation.ts';
import { arc, enemy, guide, snapToGround } from './Builders.ts';

// Les éclats dessinent la route : une ligne au sol, un arc au-dessus de chaque saut, une traînée par route haute.
export function tidesPickups(platforms: Platform[]): Pickup[] {
    const pickups: Pickup[] = [];
    for (const [from, to] of [
        [4, 33],
        [36, 62],
        [66, 79],
        [82, 93],
        [105, 126],
        [129, 141],
        [148, 167],
        [170, 199],
        [214, 243],
        [246, 259],
        [262, 267],
        [272, 292],
        [296, 304],
        [322, 328],
        [348, 354],
        [372, 389],
        [391, 399],
        [404, 412],
        [418, 425],
        [428, 433],
        [441, 459],
        [479, 499],
        [503, 516],
        [532, 543],
        [546, 555],
        [582, 590],
        [612, 628],
    ] satisfies [number, number][])
        guide(pickups, platforms, `t${from}`, from, to, { step: 1.3 });
    // Arcs des routes hautes et des sauts : [x, y, nombre, espacement, flèche].
    for (const [x, y, count, spacing, lift] of [
        [13.4, 2.8, 4, 0.9, 0.5],
        [20.8, 4.2, 8, 1.0, 0.6],
        [95.8, 3.1, 4, 0.9, 0.5],
        [99.6, 4.5, 3, 0.9, 0.4],
        [103.2, 3.5, 3, 0.9, 0.4],
        [180.6, 3.7, 6, 1.0, 0.4],
        [189.6, 5.1, 5, 1.0, 0.4],
        [197.6, 6.5, 6, 1.0, 0.4],
        [276.6, 9.5, 5, 1.0, 0.4],
        [380.6, 4.1, 6, 1.0, 0.4],
    ] satisfies [number, number, number, number, number][])
        arc(pickups, `a${x}`, x, y, count, spacing, lift);
    pickups.push(
        { id: 'heart-pontoon', x: 121, y: 2.0, kind: 'heart' },
        { id: 'heart-dike', x: 291, y: 7.2, kind: 'heart' },
        { id: 'heart-reef', x: 394, y: 2.0, kind: 'heart' },
        { id: 'heart-tide', x: 548, y: 2.0, kind: 'heart' },
        { id: 'tide-letter-s', x: 40, y: 2.1, kind: 'letter', letter: 'S' },
        { id: 'tide-letter-i', x: 152, y: 1.9, kind: 'letter', letter: 'I' },
        { id: 'tide-letter-l', x: 250, y: 1.9, kind: 'letter', letter: 'L' },
        { id: 'tide-letter-e', x: 408, y: 2.4, kind: 'letter', letter: 'E' },
        { id: 'pontoon-memory', x: 100.9, y: 5.0, kind: 'memory' },
        { id: 'wheel-memory', x: 200.5, y: 6.9, kind: 'memory' },
        { id: 'dike-memory', x: 279, y: 9.8, kind: 'memory' }
    );
    return pickups;
}

export function tidesEnemies(platforms: Platform[]) {
    const grounded = new Set(['ronceur', 'carapace', 'tireur', 'cage']);
    return [
        // Le port : un Ronceur à écraser, une cage à ouvrir, un feu follet à rattraper.
        enemy('t-r1', 12, 0),
        enemy('t-r2', 28, 0.5),
        enemy('t-r3', 48, 0.5),
        enemy('cage-t0', 56.5, 0, 'cage', { patrol: 0 }),
        enemy('wisp-t0', 59, 2.4, 'wisp', { patrol: 0 }),
        // Les pontons : une luciole au-dessus de l'eau, un Ronceur qui charge.
        enemy('t-f1', 99, 5.4, 'luciole', { bob: 0.35, patrol: 0 }),
        enemy('t-r4', 112, 0.7),
        enemy('t-c1', 134, 0.35, 'ronceur', { charger: true, patrol: 0, hp: 2 }),
        enemy('t-r5', 156, 0),
        // Les roues : deux Carapaces, un Tireur qui garde les jets.
        enemy('t-k1', 176, 0.35, 'carapace'),
        enemy('t-r6', 186, 0.35),
        enemy('t-k2', 220, 0.35, 'carapace'),
        enemy('t-r7', 248, 0),
        enemy('t-t0', 254, 0, 'tireur', { hp: 2 }),
        // La digue : une luciole garde le souvenir du sommet.
        enemy('t-f2', 284, 9.4, 'luciole', { bob: 0.35, patrol: 0 }),
        enemy('t-r8', 265, 0),
        // Le tuyau : la Carapace n'y tombe qu'au coup lourd. L'arène suit.
        enemy('t-k3', 309, 0.6, 'carapace', { patrol: 0 }),
        enemy('t-r9', 317, 0.6),
        enemy('gate-c1', 330.9, 0.6, 'ronceur', { patrol: 0 }),
        enemy('gate-r1', 331.0, 0.6, 'ronceur', { patrol: 0 }),
        // Le récif
        enemy('cage-t1', 350, 0.6, 'cage', { patrol: 0 }),
        enemy('t-t2', 386, 0.6, 'tireur', { hp: 2 }),
        enemy('t-f3', 409, 4.8, 'luciole', { bob: 0.35, patrol: 0 }),
        // La grande houle
        enemy('t-r10', 432, 0.6),
        enemy('t-k4', 446, 4.2, 'carapace'),
        enemy('t-t3', 455, 4.2, 'tireur', { hp: 2 }),
        // La marée montante : on ne s'arrête pas.
        enemy('t-r11', 586, 0.6),
    ].map((foe) => (grounded.has(foe.kind) && foe.y < 3 ? { ...foe, y: snapToGround(platforms, foe.x, foe.y) } : foe));
}

export function tidesEvents(): Level['events'] {
    return [
        { x: 0, text: 'Le port de cuivre.', hint: 'Courez, sautez. Tomber sur un Ronceur l’écrase et vous relance.' },
        {
            x: 80,
            text: 'Les pontons.',
            hint: 'Le geyser porte au-dessus de l’eau ; les pontons mobiles mènent au souvenir.',
        },
        {
            x: 168,
            text: 'Les roues de cuivre.',
            hint: 'Les jets de forge battent au tempo : passez quand ils s’éteignent.',
        },
        { x: 260, text: 'La digue.', hint: 'Courez contre la paroi marquée pour la gravir.' },
        { x: 296, text: 'Sous le tuyau.', hint: 'Pas de place pour sauter : un coup lourd chargé perce la garde.' },
        { x: 322, text: 'L’arène.', hint: 'Frappez les deux gardiens : la porte s’ouvre quand ils tombent.' },
        {
            x: 346,
            text: 'Le canon à marée.',
            hint: 'Marchez sur la fleur de cuivre : elle vous lance par-dessus l’eau.',
        },
        { x: 390, text: 'Les pontons mouillés.', hint: 'Le sol glisse : gardez votre élan.' },
        {
            x: 426,
            text: 'La grande houle.',
            hint: 'Sautez de la falaise et gardez le voile ouvert : le courant vous porte.',
        },
        { x: 503, text: 'La marée monte !', hint: 'Fuyez ! Ne vous arrêtez pas, les planches cèdent.' },
    ];
}
