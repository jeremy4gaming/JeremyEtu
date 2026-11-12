import type { Level, Pickup, Platform } from '../Simulation.ts';
import { arc, enemy, guide, snapToGround } from './Builders.ts';

// Les éclats dessinent la route : une ligne au sol, un arc au-dessus de chaque saut, une traînée par route haute.
export function stormPickups(platforms: Platform[]): Pickup[] {
    const pickups: Pickup[] = [];
    for (const [from, to] of [
        [4, 27],
        [32, 56],
        [61, 73],
        [102, 117],
        [134, 159],
        [162, 192],
        [200, 232],
        [240, 253],
        [256, 277],
        [281, 296],
        [302, 321],
        [332, 343],
        [363, 384],
        [387, 394],
        [441, 469],
        [472, 483],
        [499, 520],
        [525, 536],
        [549, 563],
        [570, 625],
    ] satisfies [number, number][])
        guide(pickups, platforms, `s${from}`, from, to, { step: 1.3 });
    // Arcs des routes hautes et des sauts : [x, y, nombre, espacement, flèche].
    for (const [x, y, count, spacing, lift] of [
        [4.4, 2.6, 3, 0.9, 0.4],
        [8.4, 3.0, 3, 0.9, 0.4],
        [14.6, 4.5, 8, 1.0, 0.5],
        [29.4, 3.5, 3, 0.9, 0.4],
        [86.6, 11.1, 5, 1.0, 0.4],
        [186.6, 4.5, 5, 1.0, 0.4],
        [194.6, 5.9, 5, 1.0, 0.4],
        [224.6, 3.7, 4, 1.0, 0.4],
        [413.6, 11.4, 5, 1.0, 0.4],
        [421.6, 13.1, 5, 1.0, 0.4],
    ] satisfies [number, number, number, number, number][])
        arc(pickups, `a${x}`, x, y, count, spacing, lift);
    pickups.push(
        { id: 'heart-glass', x: 156, y: 2.4, kind: 'heart' },
        { id: 'heart-ridge', x: 226, y: 2.8, kind: 'heart' },
        { id: 'heart-ice', x: 296, y: 2.7, kind: 'heart' },
        { id: 'heart-tower', x: 436, y: 9.4, kind: 'heart' },
        { id: 'heart-squall', x: 508, y: 2.0, kind: 'heart' },
        { id: 'heart-arena', x: 568, y: 2.0, kind: 'heart' },
        { id: 'storm-letter-s', x: 24, y: 2.3, kind: 'letter', letter: 'S' },
        { id: 'storm-letter-i', x: 128, y: 1.7, kind: 'letter', letter: 'I' },
        { id: 'storm-letter-l', x: 244, y: 3.1, kind: 'letter', letter: 'L' },
        { id: 'storm-letter-e', x: 460, y: 1.9, kind: 'letter', letter: 'E' },
        { id: 'star-memory', x: 18, y: 5.2, kind: 'memory' },
        { id: 'cliff-memory', x: 89, y: 11.4, kind: 'memory' },
        { id: 'tower-memory', x: 424, y: 13.4, kind: 'memory' }
    );
    return pickups;
}

export function stormEnemies(platforms: Platform[]) {
    const grounded = new Set(['ronceur', 'carapace', 'tireur', 'cage', 'gardien']);
    const spec = (id: string, x: number, y: number, kind = 'ronceur', extra = {}) => enemy(id, x, y, kind, extra);
    return [
        // La constellation
        spec('s-r0', 8, 0),
        spec('s-r1', 36, 0.7),
        spec('s-r2', 52, 1.4),
        spec('cage-s0', 66, 1.4, 'cage', { patrol: 0 }),
        spec('wisp-s0', 68, 3.0, 'wisp', { patrol: 0 }),
        // La voie de verre : la Carapace sous le toit ne tombe qu'au coup lourd.
        spec('s-r3', 112, 1.0),
        spec('s-k1', 124, 1.0, 'carapace', { patrol: 0 }),
        spec('s-f1', 140, 3.8, 'luciole', { bob: 0.35, patrol: 0 }),
        spec('s-r4', 156, 1.0),
        // Le val hanté : deux Lucioles qui suivent le joueur.
        spec('s-k2', 168, 1.0, 'carapace'),
        spec('s-h1', 190, 3.4, 'luciole', { bob: 0.35, haunt: true }),
        spec('s-t1', 205, 1.7, 'tireur', { hp: 2 }),
        spec('s-r5', 217, 1.35),
        spec('s-h2', 228, 3.4, 'luciole', { bob: 0.35, haunt: true }),
        spec('s-c1', 244, 1.0, 'ronceur', { charger: true, patrol: 0, hp: 2 }),
        // Le verglas
        spec('s-r6', 262, 1.0),
        spec('s-f2', 270, 4.4, 'luciole', { bob: 0.35, patrol: 0 }),
        spec('s-t2', 308, 1.0, 'tireur', { hp: 2 }),
        // Le gouffre
        spec('s-f3', 352, 9.0, 'luciole', { bob: 0.35, patrol: 0 }),
        spec('s-r7', 368, 0.6),
        // La tour
        spec('s-r8', 388, 0.6),
        spec('s-t3', 420, 8.0, 'tireur', { hp: 2 }),
        spec('s-h3', 432, 9.8, 'luciole', { bob: 0.35, haunt: true }),
        spec('s-r9', 452, 0.6),
        // La tempête : on ne s'arrête pas.
        spec('s-r10', 556, 0.6),
        // L'arène
        spec('s-r11', 574, 0.6),
        spec('s-boss', 598, 0.6, 'gardien', { arena: { from: 588, to: 612 } }),
    ].map((foe) => (grounded.has(foe.kind) && foe.y < 3 ? { ...foe, y: snapToGround(platforms, foe.x, foe.y) } : foe));
}

export function stormEvents(): Level['events'] {
    return [
        {
            x: 0,
            text: 'Une constellation sous les pas.',
            hint: 'Courez, sautez. Tomber sur un Ronceur l’écrase et vous relance.',
        },
        { x: 74, text: 'La paroi chante.', hint: 'Courez contre la paroi aux repères lumineux pour l’escalader.' },
        {
            x: 100,
            text: 'La voie de verre.',
            hint: 'Sous le toit on ne saute pas : un coup lourd chargé perce la garde.',
        },
        { x: 138, text: 'Les éclairs.', hint: 'Un éclair brûle un temps puis s’éteint : passez quand il est éteint.' },
        { x: 160, text: 'Le val hanté.', hint: 'Les Lucioles vous suivent : distancez-les ou frappez-les.' },
        { x: 254, text: 'Verglas.', hint: 'La glace ne pardonne pas l’hésitation : gardez votre vitesse.' },
        { x: 322, text: 'Le gouffre.', hint: 'La fleur vous lance sur la falaise ; sautez et gardez le voile ouvert.' },
        { x: 385, text: 'La tour.', hint: 'Même geste, plus haut : courez, grimpez, enjambez.' },
        { x: 472, text: 'La tempête vous poursuit !', hint: 'Fuyez ! Ne vous arrêtez pas, le verre cède.' },
        {
            x: 565,
            text: 'Le Gardien-racine veille l’arche.',
            hint: 'Sautez par-dessus ses ondes, frappez-le quand il vacille.',
        },
    ];
}
