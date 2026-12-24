// Achievements: a goal reached in one run, or a feat.
import type { Goal } from '../goals.ts';
import type { RunMode } from '../../run-mode.ts';
import type { Feat } from './feats.ts';
import { deepFreeze } from '../../../shared/freeze.ts';
import { FALL, HARD_LANDING } from './faults.ts';
import { required } from '../../../shared/required.ts';

export type Achievement = {
    id: string;
    name: string;
    text: string;
    /** 50, or 100 for the hard ones. */
    xp: number;
    /** Its text only shows once it is reached. */
    hidden?: true;
} & (
    | {
          goal: Goal;
          /** Only counts in this mode. */
          mode?: RunMode;
      }
    | { feat: Feat }
);

export const ACHIEVEMENTS: readonly Achievement[] = deepFreeze<Achievement[]>([
    {
        id: 'A01',
        name: 'Premier envol',
        text: 'Réussir un premier salto propre.',
        xp: 50,
        goal: { on: 'trick', where: { kind: 'flip' }, eval: 'count', target: 1 },
    },
    {
        id: 'A02',
        name: 'Deux fois le ciel',
        text: 'Réussir un double tour propre.',
        xp: 50,
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 2 } }, eval: 'count', target: 1 },
    },
    // The tricks of one jump are scored together, when it lands.
    {
        id: 'A03',
        name: 'Vertige tranquille',
        text: 'Saisir, puis poser un double tour sur le même saut.',
        xp: 100,
        goal: {
            eval: 'sequence',
            steps: [
                { on: 'trick', where: { kind: 'flip', turns: { min: 2 } } },
                { on: 'trick', where: { kind: 'grab' } },
            ],
            within: 0.05,
            target: 1,
        },
    },
    {
        id: 'A04',
        name: 'Fil tendu',
        text: 'Encaisser un combo ×3.',
        xp: 50,
        goal: { on: 'combo:bank', where: { multiplier: { min: 3 } }, eval: 'count', target: 1 },
    },
    {
        id: 'A05',
        name: 'Constellation',
        text: 'Encaisser un combo ×5.',
        xp: 100,
        goal: { on: 'combo:bank', where: { multiplier: { min: 5 } }, eval: 'count', target: 1 },
    },
    {
        id: 'A06',
        name: 'Sans une chute',
        text: '1\u202F500 m sans réception difficile ni chute.',
        xp: 100,
        goal: { eval: 'cleanDistance', faults: [FALL, HARD_LANDING], target: 1500 },
    },
    {
        id: 'A07',
        name: 'Chemin des crêtes',
        text: 'Prendre le passage haut 5 actes de suite.',
        xp: 50,
        goal: { on: 'act:end', where: { skyway: true }, eval: 'streak', target: 5 },
    },
    {
        id: 'A08',
        name: 'Chemin des creux',
        text: 'Passage bas 5 actes de suite, tous ses éclats cueillis.',
        xp: 50,
        goal: { on: 'act:end', where: { skyway: false, lowComplete: true }, eval: 'streak', target: 5 },
    },
    {
        id: 'A09',
        name: 'Quatre horizons',
        text: '2\u202F000 m dans chacun des quatre horizons.',
        xp: 100,
        feat: { kind: 'everywhere', meters: 2000 },
    },
    {
        id: 'A10',
        name: 'Maîtrise des mondes',
        text: 'Les trois défis de course en une descente, dans chaque horizon.',
        xp: 100,
        feat: { kind: 'mastered' },
    },
    {
        id: 'A11',
        name: 'Relevé',
        text: 'Réussir une figure moins de 5 s après une chute.',
        xp: 50,
        goal: {
            eval: 'sequence',
            steps: [{ on: 'wipeout' }, { on: 'trick' }],
            within: 5,
            target: 1,
        },
    },
    {
        id: 'A12',
        name: 'Pas de côté',
        text: 'Réussir une figure sous le passage haut, par le bas.',
        xp: 50,
        goal: { on: 'trick', where: { route: 'ground', inPassage: true }, eval: 'count', target: 1 },
    },
    {
        id: 'A13',
        name: 'Le vent se lève',
        text: 'Achever le chapitre I.',
        xp: 50,
        feat: { kind: 'chapter', id: 'ch1' },
    },
    {
        id: 'A14',
        name: 'Voyage accompli',
        text: 'Voir la fin du Voyage.',
        xp: 100,
        feat: { kind: 'chapter', id: 'ch5' },
    },
    {
        id: 'A15',
        name: 'Mémoire entière',
        text: 'Retrouver les quinze souvenirs.',
        xp: 100,
        feat: { kind: 'memories' },
    },
    // Zen gives nothing: neither experience, nor a word during the run.
    {
        id: 'A16',
        name: 'Silence',
        text: '10 minutes en Zen, au total.',
        xp: 0,
        hidden: true,
        feat: { kind: 'zen', seconds: 600 },
    },
    // Needs a rail of 24–28 m, common in the ruins and rarer elsewhere, taken from its first joint.
    {
        id: 'A17',
        name: 'Fil d’argent',
        text: 'Glisser 20 m sans quitter la pierre.',
        xp: 50,
        goal: { on: 'grind:end', where: { length: { min: 20 } }, eval: 'count', target: 1 },
    },
    // Canonical glides: median ~6 s, 4–18 % ≥ 8 s depending on the biome (enter low and slow).
    {
        id: 'A18',
        name: 'Porté par le vent',
        text: 'Planer 8 s d\u2019un seul souffle.',
        xp: 50,
        goal: { on: 'glide:end', where: { seconds: { min: 8 } }, eval: 'count', target: 1 },
    },
    {
        id: 'A19',
        name: 'Répertoire',
        text: 'Réussir chaque type de figure : salto, salto arrière, saisie, glisse, cadence.',
        xp: 100,
        feat: { kind: 'trickKinds' },
    },
    {
        id: 'A20',
        name: 'Voyageur accompli',
        text: 'Atteindre le niveau 20.',
        xp: 0,
        feat: { kind: 'level', level: 20 },
    },
    {
        id: 'A21',
        name: 'Trois fois le ciel',
        text: 'Réussir un triple salto.',
        xp: 50,
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 3 } }, eval: 'count', target: 1 },
    },
    {
        id: 'A22',
        name: 'Toupie des sables',
        text: 'Réussir un quadruple salto.',
        xp: 100,
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 4 } }, eval: 'count', target: 1 },
    },
    {
        id: 'A23',
        name: 'Contre-salto',
        text: 'Réussir un salto arrière.',
        xp: 50,
        goal: { on: 'trick', where: { kind: 'flip', direction: 'back' }, eval: 'count', target: 1 },
    },
    {
        id: 'A24',
        name: 'Dans le flow',
        text: 'Entrer en Flow pour la première fois.',
        xp: 50,
        goal: { on: 'flow:start', eval: 'count', target: 1 },
    },
    {
        id: 'A25',
        name: 'L’œil du cyclone',
        text: 'Libre : tenir 10 minutes face à la tempête.',
        xp: 100,
        mode: 'libre',
        goal: { eval: 'time', target: 600 },
    },
    {
        id: 'A26',
        name: 'Au ras du monde',
        text: 'Trois passages « au ras » en une course.',
        xp: 100,
        goal: { eval: 'closeCalls', target: 3 },
    },
    {
        id: 'A27',
        name: 'Sauteur de ravins',
        text: 'Franchir 12 ravins en une course.',
        xp: 50,
        goal: { on: 'gap:clear', eval: 'count', target: 12 },
    },
    {
        id: 'A28',
        name: 'Tempête apprivoisée',
        text: 'Obtenir une médaille Horizon.',
        xp: 100,
        feat: { kind: 'medal', tier: 4, count: 1 },
    },
    {
        id: 'A29',
        name: 'Coureur de défis',
        text: 'Réussir les trois défis d’une course, cinq fois.',
        xp: 50,
        feat: { kind: 'lifetime', key: 'challengeSets', value: 5 },
    },
]);

export const achievementById = (id: string) =>
    required(
        ACHIEVEMENTS.find((achievement) => achievement.id === id),
        id
    );
