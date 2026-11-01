// Succès : objectifs en course ou évalués sur les données persistantes.
import { deepFreeze } from './Freeze.ts';
import { FALL, HARD_LANDING } from './Faults.ts';

// ---------------------------------------------------------------- achievements
// Either `goal` (in-run events, same evaluators as missions) or `meta`
// (evaluated on persistent data at run end / load). XP: 50 standard, 100 hard.
export const ACHIEVEMENTS = deepFreeze([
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
    // R4: was « triple tour propre » (unreachable, see the header). A grab tap
    // then two turns on the same jump: flip and grab tricks share one landing (same t).
    {
        id: 'A03',
        name: 'Vertige tranquille',
        text: 'Saisir, puis poser un double tour sur le même saut.',
        xp: 100,
        requires: ['grab'],
        goal: {
            on: 'trick',
            eval: 'sequence',
            steps: [
                { type: 'trick', where: { kind: 'flip', turns: { min: 2 } } },
                { type: 'trick', where: { kind: 'grab' } },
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
        text: '1500 m sans réception difficile ni chute.',
        xp: 100,
        goal: { on: '*', eval: 'cleanDistance', faults: [FALL, HARD_LANDING], target: 1500 },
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
        text: '2000 m dans chacun des quatre horizons.',
        xp: 100,
        meta: { kind: 'bestAll', meters: 2000 },
    },
    {
        id: 'A10',
        name: 'Maîtrise des mondes',
        text: 'Les trois défis de course en une descente, dans chaque horizon.',
        xp: 100,
        meta: { kind: 'masteryAll' },
    },
    {
        id: 'A11',
        name: 'Relevé',
        text: 'Réussir une figure moins de 5 s après une chute.',
        xp: 50,
        goal: {
            on: 'wipeout',
            eval: 'sequence',
            steps: [{ type: 'wipeout' }, { type: 'trick' }],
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
        requires: ['voyage'],
        meta: { kind: 'chapter', id: 'ch1' },
    },
    {
        id: 'A14',
        name: 'Voyage accompli',
        text: 'Voir la fin du Voyage.',
        xp: 100,
        requires: ['voyage'],
        meta: { kind: 'ending' },
    },
    {
        id: 'A15',
        name: 'Mémoire entière',
        text: 'Retrouver les quinze souvenirs.',
        xp: 100,
        requires: ['voyage'],
        meta: { kind: 'memoriesAll' },
    },
    // Zen awards nothing (vision.md): recognition only, 0 XP, revealed afterwards in the Carnet.
    {
        id: 'A16',
        name: 'Silence',
        text: '10 minutes en Zen, au total.',
        xp: 0,
        hidden: true,
        meta: { kind: 'zenSeconds', seconds: 600 },
    },
    // R4: was 40 m (no rail is long enough outside one 44 u ruins parapet). 20 m
    // needs a 24–28 u rail (common in the ruins, rarer elsewhere) taken from its first joint.
    {
        id: 'A17',
        name: "Fil d'argent",
        text: 'Glisser 20 m sans quitter la pierre.',
        xp: 50,
        requires: ['grind'],
        goal: { on: 'grind:end', where: { length: { min: 20 } }, eval: 'count', target: 1 },
    },
    // Canonical glides: median ~6 s, 4–18 % ≥ 8 s depending on the biome (enter low and slow).
    {
        id: 'A18',
        name: 'Porté par le vent',
        text: 'Planer 8 s d\u2019un seul souffle.',
        xp: 50,
        requires: ['glide'],
        goal: { on: 'glide:end', where: { seconds: { min: 8 } }, eval: 'count', target: 1 },
    },
    {
        id: 'A19',
        name: 'Répertoire',
        text: 'Réussir chaque type de figure : salto, salto arrière, saisie, glisse, cadence.',
        xp: 100,
        requires: ['grab', 'grind'],
        meta: { kind: 'trickKinds' },
    },
    {
        id: 'A20',
        name: 'Voyageur accompli',
        text: 'Atteindre le niveau 20.',
        xp: 0,
        meta: { kind: 'level', level: 20 },
    },
    // Flow V4 — the V3 verbs. Meta kinds: 'medal' (a medal tier on any Libre level),
    // 'lifetime' (a persistent counter of save.lifetime reaches `value`).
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
        requires: ['reverse'],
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
        name: "L'œil du cyclone",
        text: 'Libre : tenir 10 minutes face à la tempête.',
        xp: 100,
        mode: 'libre',
        goal: { on: '*', eval: 'time', target: 600 },
    },
    {
        id: 'A26',
        name: 'Au ras du monde',
        text: 'Trois passages « au ras » en une course.',
        xp: 100,
        requires: ['obstacles'],
        goal: { on: ['obstacle:clear', 'gap:clear'], where: { close: true }, eval: 'count', target: 3 },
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
        meta: { kind: 'medal', tier: 4 },
    },
    {
        id: 'A29',
        name: 'Coureur de défis',
        text: 'Réussir les trois défis d’une course, cinq fois.',
        xp: 50,
        meta: { kind: 'lifetime', key: 'challengeSets', value: 5 },
    },
]);

export function achievementById(id: string) {
    return ACHIEVEMENTS.find((entry) => entry.id === id) ?? null;
}
