// Le coin « Monde ouvert » de la salle d'essai : toutes les mécaniques du monde ouvert à essayer côte à côte (relief,
// fleurs-rebonds, courant d'air, tyrolienne, liane, courant d'eau, plateformes rythmées, énigme et porte, course,
// habitant et sa quête, gardien), avec une Goutte de Source à chaque bout. Repère : x vers l'avant du chemin.

import { heightfieldFrom } from './Heightfield.ts';
import { doorway } from './Puzzle.ts';
import { rhythmic } from './Rhythm.ts';
import type { Corner, Mark, Pickup, Room, Solid } from './Room.ts';

const smooth = (a: number, b: number, v: number) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
};

/** Ajoute le coin à partir de x0 ; renvoie les champs à fusionner dans la salle. */
export function realmCorner(
    solids: Solid[],
    pickups: Pickup[],
    corners: Corner[],
    marks: Mark[],
    x0: number
): Partial<Room> {
    corners.push({
        title: 'Monde ouvert',
        hint: 'Relief, fleurs, courant d’air, câbles, énigme, course, habitant, gardien',
        x: x0 + 12,
        y: 0,
        z: 0,
    });
    solids.push({ x: x0, y: -4, z: -22, w: 128, h: 4, d: 44, kind: 'ground' });
    const drop = (x: number, y: number, z: number, objective: string, after?: string) =>
        pickups.push({ kind: 'drop', x, y, z, objective, ...(after ? { after } : {}) });
    // Relief : une colline au nord, pente douce de 30° côté chemin, falaise raide (60°) derrière, crête au sommet.
    const terrain = [
        heightfieldFrom({ x: x0 + 2, z: -22, w: 40, d: 16, cell: 1 }, (x, z) => {
            const u = x - x0 - 2;
            const rise = Math.min(Math.max(0, (z + 8) * -0.58), 7);
            const edge = smooth(0, 4, u) * smooth(40, 34, u);
            // Un rien au-dessus de la dalle de la salle (pas de surfaces confondues).
            return 0.04 + (z < -16 ? Math.max(0, 7 - (-16 - z) * 1.7) * edge : rise * edge);
        }),
    ];
    drop(x0 + 22, 7.8, -16, 'crete');
    marks.push({ x: x0 + 22, y: 9, z: -16, text: 'crête' });
    // Fleurs-rebonds en chaîne.
    const blooms = [8, 12.5, 17].map((dx, i) => ({ x: x0 + dx, y: 0.8 + i * 0.4, z: 3 }));
    // Courant d'air vers un perchoir, puis tyrolienne qui redescend loin.
    const updrafts = [{ x: x0 + 23, y: 0, z: 4, radius: 2, height: 13 }];
    solids.push({ x: x0 + 26, y: 9.5, z: 2, w: 4, h: 1, d: 4, kind: 'wood' });
    drop(x0 + 28, 11.3, 3, 'perchoir');
    const cables = [
        { kind: 'zip' as const, a: { x: x0 + 29.5, y: 12.6, z: 4.5 }, b: { x: x0 + 64, y: 2.6, z: 9 } },
        { kind: 'vine' as const, a: { x: x0 + 36, y: 9.5, z: -2 }, b: { x: x0 + 36, y: 3.4, z: -2 } },
    ];
    // Courant d'eau peu profond.
    const currents = [{ x: x0 + 40, y: -0.5, z: 5, w: 10, h: 0.7, d: 4, flowX: 3, flowZ: 0 }];
    // Plateformes rythmées en escalier.
    const rhythms = [
        rhythmic(
            solids,
            { x: x0 + 44, y: 0.5, z: -7, w: 4, h: 0.6, d: 4, kind: 'rock' },
            { kind: 'turn', speed: 0.15 }
        ),
        rhythmic(
            solids,
            { x: x0 + 49.5, y: 1.2, z: -7, w: 3, h: 0.5, d: 3, kind: 'rock' },
            { kind: 'flip', period: 4 }
        ),
        rhythmic(solids, { x: x0 + 54, y: 1.9, z: -7, w: 3, h: 0.5, d: 3, kind: 'rock' }, { kind: 'blink', period: 3 }),
    ];
    // Énigme : deux plaques à enfoncer, une loge fermée par une porte, une Goutte dedans.
    const switches = [
        { kind: 'plate' as const, x: x0 + 61, y: 0, z: -4, group: 0 },
        { kind: 'plate' as const, x: x0 + 61, y: 0, z: 4, group: 0 },
    ];
    solids.push(
        { x: x0 + 66, y: 0, z: -3, w: 4, h: 3, d: 1, kind: 'rock' },
        { x: x0 + 66, y: 0, z: 2, w: 4, h: 3, d: 1, kind: 'rock' },
        { x: x0 + 69, y: 0, z: -2, w: 1, h: 3, d: 4, kind: 'rock' },
        { x: x0 + 66, y: 3, z: -3, w: 4, h: 0.5, d: 6, kind: 'rock' }
    );
    const doors = [doorway(solids, { x: x0 + 65.4, y: 0, z: -2, w: 0.6, h: 3, d: 4, kind: 'rock' }, 0)];
    drop(x0 + 67.6, 0.8, 0, 'loge', 'group:0');
    // Course : 24 cases en 6 s.
    const races = [
        {
            name: 'Le Sentier des Pierres',
            start: { x: x0 + 72, y: 0, z: -10 },
            finish: { x: x0 + 96, y: 0, z: -10, radius: 2 },
            time: 6,
        },
    ];
    drop(x0 + 96, 1.4, -13, 'course', 'race:0');
    // Habitant : un moussin qui a perdu deux glands.
    pickups.push(
        { kind: 'item', item: 'gland', x: x0 + 82, y: 0.6, z: 10 },
        { kind: 'item', item: 'gland', x: x0 + 88, y: 0.6, z: 14 }
    );
    const dwellers = [
        {
            id: 'pepin',
            name: 'Pépin',
            species: 'moussin' as const,
            x: x0 + 76,
            y: 0,
            z: 6,
            yaw: -Math.PI / 2,
            lines: ['Le vent sent la pluie… et les glands tout frais.'],
            quest: {
                kind: 'bring' as const,
                item: 'gland',
                count: 2,
                what: 'rapporter deux glands',
                ask: ['Oh ! Bonjour, petite pousse.', 'Mes deux glands ont roulé vers l’est. Tu me les rapportes ?'],
                wait: ['Deux glands, pas un de moins !'],
                thanks: ['Les voilà ! Tiens, j’ai trouvé ça en creusant.'],
            },
        },
        {
            id: 'roche',
            name: 'Vieille Roche',
            species: 'galet' as const,
            x: x0 + 79,
            y: 0,
            z: 2,
            yaw: -Math.PI / 2,
            lines: ['Hmm. Le gardien dort plus loin. Saute sur son dos quand il s’assomme.'],
        },
        {
            id: 'cline',
            name: 'Clinelle',
            species: 'flutiau' as const,
            x: x0 + 70,
            y: 0,
            z: 9,
            yaw: Math.PI,
            lines: ['Tuuu-lii ! Les fleurs t’envoient plus haut si tu les enchaînes.'],
        },
        {
            id: 'braise',
            name: 'Braisille',
            species: 'lanternier' as const,
            x: x0 + 73,
            y: 0,
            z: 12,
            yaw: Math.PI,
            lines: ['Chaque lanterne allumée est un chemin de retour.'],
        },
    ];
    drop(x0 + 76, 1.6, 8.5, 'pepin', 'quest:pepin');
    // Gardien dans son arène.
    const guardians = [{ id: 'grondebois', name: 'Le Grondebois', x: x0 + 112, y: 0, z: 0, radius: 12 }];
    drop(x0 + 112, 1.6, 0, 'gardien', 'guardian:grondebois');
    return {
        terrain,
        districts: [{ name: 'Le Coin du Monde ouvert', x: x0, z: -22, w: 128, d: 44 }],
        blooms,
        updrafts,
        cables,
        currents,
        rhythms,
        switches,
        doors,
        races,
        dwellers,
        guardians,
        objectives: [
            {
                id: 'crete',
                title: 'Sur la crête de la colline',
                district: 'Le Coin du Monde ouvert',
                hint: 'Par la pente douce',
            },
            {
                id: 'perchoir',
                title: 'Le perchoir du courant d’air',
                district: 'Le Coin du Monde ouvert',
                hint: 'Planer dans la colonne',
            },
            {
                id: 'loge',
                title: 'La loge aux deux plaques',
                district: 'Le Coin du Monde ouvert',
                hint: 'Deux attaques plongeantes',
            },
            {
                id: 'course',
                title: 'Le Sentier des Pierres',
                district: 'Le Coin du Monde ouvert',
                hint: 'Une course de 6 secondes',
            },
            {
                id: 'pepin',
                title: 'Les glands de Pépin',
                district: 'Le Coin du Monde ouvert',
                hint: 'Parler au moussin',
            },
            {
                id: 'gardien',
                title: 'Le sommeil du Grondebois',
                district: 'Le Coin du Monde ouvert',
                hint: 'L’arène au bout du chemin',
            },
        ],
    };
}
