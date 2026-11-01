import type { Hazard, Pickup, Platform } from '../Simulation.ts';
import { arc, enemy, guide, ground, ledge, plank, snapToGround, track } from './Builders.ts';
import type { AuthoredLevel } from './Types.ts';

// Les jardins battent à 96 BPM : un temps = 0,625 s. Les rebords et les jets sont calés sur cette pulsation.
const BEAT = 60 / 96;
// Épreuve chronométrée des jardins : durée totale de la course, en secondes, pour une course de 2 à 4 minutes.
// Seuils provisoires : à recaler après des essais avec de vrais joueurs.
export const JARDINS_MEDALS = Object.freeze({ gold: 120, silver: 160, bronze: 220 });

// Les jardins suspendus, version 4 : huit pièces courtes, à la manière des niveaux du dépôt de référence.
// Chaque pièce combine quelques éléments ; un interrupteur ouvre une porte et arme les épines derrière.
//  1 Antichambre (0–45)     courir, un vide de 3 m, un Ronceur.
//  2 Passerelle (45–79)     un vide de 6 m, deux Ronceurs, une Ronce qui charge.
//  3 Puits (79–104)         deux rebords qui montent, un souvenir au sommet, une luciole.
//  4 Halle (104–154)        une Carapace, un Tireur, des épines, un vide de 4 m.
//  5 Porte (154–210)        une lanterne ouvre la porte ; les épines derrière s'arment.
//  6 Pont (210–270)         des rebords qui oscillent, des planches friables, une cage, un Tireur.
//  7 Arène (270–350)        le Gardien-racine, puis l'arche.
function gardenPlatforms(): Platform[] {
    const platforms = [
        ...track('a', -8, [[30, 0], 3, [20, 0]]),
        ...track('b', 45, [[12, 0], 6, [16, 0]]),
        ...track('c', 79, [[25, 0]]),
        ...track('e', 104, [[30, 0], 4, [16, 0]]),
        ...track('f', 154, [[24, 0]]),
        ...track('g', 178, [[32, 0]]),
        ...track('h', 210, [[20, 0], 6, [14, 0]]),
        plank('leaf-a', 250.2, 0, 2.2, { crumble: { delay: 0.55, regrow: 3.2 } }),
        plank('leaf-b', 252.4, 0, 2.2, { crumble: { delay: 0.55, regrow: 3.2 } }),
        plank('leaf-c', 254.6, 0, 2.2, { crumble: { delay: 0.55, regrow: 3.2 } }),
        plank('leaf-d', 256.8, 0, 2.2, { crumble: { delay: 0.55, regrow: 3.2 } }),
        ground('g3', 259, 11, 0),
        ground('arena', 270, 62, 0),
        ground('finish', 332, 18, 0),
    ];
    platforms.push(ledge('shaft-1', 86, 2.2, 6), ledge('shaft-2', 95, 4.4, 6));
    platforms.push(
        ledge('sway-a', 230.4, 2.0, 2.4, { motion: { amplitude: 0.5, period: 2 * BEAT, phase: 0 } }),
        ledge('sway-b', 233.6, 2.0, 2.4, { motion: { amplitude: 0.5, period: 2 * BEAT, phase: Math.PI } })
    );
    return platforms;
}

function gardenPickups(platforms: Platform[]): Pickup[] {
    const pickups: Pickup[] = [];
    arc(pickups, 'pit-a', 22.4, 1.0, 5, 0.55, 1.4);
    arc(pickups, 'gap-b', 57.4, 1.2, 6, 0.7, 1.6);
    arc(pickups, 'gap-e', 134.4, 1.0, 4, 0.8, 1.2);
    arc(pickups, 'gap-h', 230.4, 3.2, 5, 0.6, 1.2);
    arc(pickups, 'shaft-notes', 87, 3.0, 4, 0.7, 0.4);
    for (const [from, to] of [
        [3, 20],
        [46, 56],
        [64, 78],
        [106, 132],
        [139, 152],
        [156, 176],
        [212, 228],
        [238, 248],
        [262, 268],
        [272, 330],
    ] satisfies [number, number][])
        guide(pickups, platforms, `l${from}`, from, to, { step: 1.2 });
    pickups.push(
        { id: 'heart-hall', x: 116, y: 1.8, kind: 'heart' },
        { id: 'heart-boss', x: 272, y: 1.8, kind: 'heart' },
        { id: 'heart-pont', x: 246, y: 1.8, kind: 'heart' },
        { id: 'letter-s', x: 20, y: 1.6, kind: 'letter', letter: 'S' },
        { id: 'letter-i', x: 52, y: 1.6, kind: 'letter', letter: 'I' },
        { id: 'letter-l', x: 214, y: 1.6, kind: 'letter', letter: 'L' },
        { id: 'letter-e', x: 262, y: 1.6, kind: 'letter', letter: 'E' },
        { id: 'memory-shaft', x: 98, y: 4.8, kind: 'memory' },
        { id: 'memory-door', x: 206, y: 1.8, kind: 'memory' },
        { id: 'memory-sway', x: 242, y: 2.6, kind: 'memory' }
    );
    return pickups;
}

function gardenEnemies(platforms: Platform[]) {
    const groundedKinds = new Set(['ronceur', 'carapace', 'tireur', 'cage', 'gardien']);
    return [
        enemy('r1', 36, 0),
        enemy('r2', 52, 0),
        enemy('r3', 66, 0),
        enemy('c1', 74, 0, 'ronceur', { charger: true, patrol: 0, hp: 2 }),
        enemy('l1', 90, 5.2, 'luciole', { bob: 0.4 }),
        enemy('k1', 122, 0, 'carapace'),
        enemy('t1', 130, 0, 'tireur', { hp: 2 }),
        enemy('r4', 146, 0),
        enemy('tp', 218, 0, 'tireur', { hp: 2 }),
        enemy('wisp-6', 226, 3.0, 'wisp', { patrol: 0 }),
        enemy('cage-6', 240, 0, 'cage', { patrol: 0 }),
        enemy('l6', 242, 3.2, 'luciole', { bob: 0.4 }),
        enemy('r6', 266, 0),
        enemy('g-boss', 300, 0, 'gardien', { arena: { from: 292, to: 314 } }),
    ].map((foe) =>
        groundedKinds.has(foe.kind) && foe.y < 4 ? { ...foe, y: snapToGround(platforms, foe.x, foe.y) } : foe
    );
}

export function gardens(): AuthoredLevel {
    const platforms = gardenPlatforms();
    const pickups = gardenPickups(platforms);
    const enemies = gardenEnemies(platforms);
    const hazards: Hazard[] = [
        { id: 'thorns-hall', x: 108, y: 0, w: 1.4, h: 0.55 },
        { id: 'thorns-h', x: 216, y: 0, w: 1.4, h: 0.55 },
        { id: 'trap-1', x: 184, y: 0, w: 1.4, h: 0.55, when: 'lamp' },
        { id: 'trap-2', x: 192, y: 0, w: 1.4, h: 0.55, when: 'lamp' },
        { id: 'trap-3', x: 200, y: 0, w: 1.4, h: 0.55, when: 'lamp' },
    ].map((item) => ({ ...item, y: snapToGround(platforms, item.x, item.y) }));
    const switches = [{ id: 'lamp', x: 162.5, y: 0, w: 1.2, h: 1.2 }];
    const gates = [{ id: 'door', x: 178, y: 0, w: 0.6, h: 6, foes: [], switch: 'lamp' }];
    const checkpoints = [
        { x: 3, y: 0 },
        { x: 50, y: 0 },
        { x: 82, y: 0 },
        { x: 104, y: 0 },
        { x: 140, y: 0 },
        { x: 170, y: 0 },
        { x: 212, y: 0 },
        { x: 262, y: 0 },
    ].map((item) => ({ ...item, y: snapToGround(platforms, item.x, item.y) }));
    return {
        platforms,
        pickups,
        enemies,
        hazards,
        switches,
        gates,
        checkpoints,
        length: 350,
        gateX: 318,
        events: [
            {
                x: 0,
                text: 'Les jardins suspendus.',
                hint: 'Courez (Maj) et sautez le vide. Les éclats montrent la route.',
            },
            { x: 45, text: 'La passerelle.', hint: 'Une Ronce charge : sautez pendant sa mise en garde.' },
            { x: 79, text: 'Le puits.', hint: 'Montez par les rebords. Le souvenir est au sommet.' },
            { x: 104, text: 'La halle.', hint: 'Les Carapaces se brisent au coup lourd : maintenez la frappe.' },
            { x: 154, text: 'Une lanterne.', hint: 'Frappez-la : elle ouvre la porte, mais arme les épines derrière.' },
            { x: 178, text: 'La porte.', hint: 'Sautez les épines armées. Le souvenir est au bout.' },
            { x: 210, text: 'Le pont.', hint: 'Les rebords oscillent, les planches cèdent : ne vous arrêtez pas.' },
            { x: 270, text: 'Le Gardien-racine.', hint: 'Esquivez ses ondes en sautant. Frappez-le quand il vacille.' },
        ],
    };
}
