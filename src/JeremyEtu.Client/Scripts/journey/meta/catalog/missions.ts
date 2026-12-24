// Missions: goals by tier, with their hints.
import type { Goal } from '../goals.ts';
import type { RunMode } from '../../run-mode.ts';
import { deepFreeze } from '../../../shared/freeze.ts';
import { LEVEL_IDS } from './biomes.ts';
import { FALL, HARD_LANDING } from './faults.ts';
import { required } from '../../../shared/required.ts';

export type Tier = 1 | 2 | 3 | 4;

export interface Mission {
    id: string;
    tier: Tier;
    /** In one run, or added up from run to run. */
    scope: 'run' | 'cumul';
    text: string;
    goal: Goal;
    /** Shown after a few runs without progress. */
    hint: string;
    /** Only counts in this landscape, and is only drawn once it is open. */
    biome?: string;
    /** Only counts in this mode. */
    mode?: RunMode;
    /** Id of the cosmetic that it gives. */
    reward?: string;
    /** About one gesture to learn: a single one is drawn at a time. */
    mechanic?: true;
}

export const MISSIONS: readonly Mission[] = deepFreeze<Mission[]>([
    // Tier I — first descents: one verb each, reachable without prior skill.
    {
        id: 'M01',
        tier: 1,
        scope: 'run',
        text: 'Réussir 3 figures propres',
        goal: { on: 'trick', eval: 'count', target: 3 },
        hint: 'Maintiens en l’air pour tourner, relâche quand la planche revient à plat.',
    },
    {
        id: 'M02',
        tier: 1,
        scope: 'run',
        text: 'Prendre le passage haut 2 fois',
        goal: { on: 'route:enter', where: { route: 'skyway' }, eval: 'count', target: 2 },
        hint: 'Laisse rouler sans appuyer : la rampe te monte d’elle-même.',
    },
    {
        id: 'M03',
        tier: 1,
        scope: 'run',
        text: 'Ramasser 20 éclats',
        goal: { on: 'pickup', eval: 'count', target: 20 },
        hint: 'Suis les lignes d’éclats : elles dessinent la bonne trajectoire.',
    },
    {
        id: 'M04',
        tier: 1,
        scope: 'run',
        text: 'Encaisser un combo ×2',
        goal: { on: 'combo:bank', where: { multiplier: { min: 2 } }, eval: 'count', target: 1 },
        hint: 'Une figure propre ouvre la chaîne : laisse-la s’encaisser au sol.',
    },
    {
        id: 'M05',
        tier: 1,
        scope: 'run',
        text: 'Filer 2 fois par le passage bas',
        goal: { on: 'route:enter', where: { route: 'ground', via: 'keptLow' }, eval: 'count', target: 2 },
        hint: 'Saute juste avant la rampe, ou garde l’appui : tu passes dessous.',
    },
    // Told at 16, 20 and 24 m/s: only a rider who dives gets to the last one.
    {
        id: 'M06',
        tier: 1,
        scope: 'run',
        text: 'Atteindre 24 m/s',
        goal: { on: 'speed:peak', eval: 'max', field: 'speed', target: 24 },
        hint: 'Garde l’appui dans les descentes : la planche plonge et prend de la vitesse.',
    },
    {
        id: 'M07',
        tier: 1,
        scope: 'run',
        text: 'L’aube des dunes : parcourir 1\u202F000 m',
        biome: LEVEL_IDS.dunes,
        goal: { on: 'distance', eval: 'max', field: 'meters', target: 1000 },
        hint: 'Une descente tranquille suffit : laisse-toi porter.',
    },
    // Tier II — one line per mechanic.
    {
        id: 'M08',
        tier: 2,
        scope: 'run',
        text: 'Les 3 défis de course en une descente',
        reward: 'S5',
        goal: { on: 'challenge:complete', eval: 'count', target: 3 },
        hint: 'En Libre, les trois défis tirés au départ : lis-les avant de partir.',
    },
    {
        id: 'M09',
        tier: 2,
        scope: 'run',
        text: 'Réussir un double tour propre',
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 2 } }, eval: 'count', target: 1 },
        hint: 'Charge à fond depuis le passage haut, puis tourne tôt.',
    },
    {
        id: 'M10',
        tier: 2,
        scope: 'run',
        text: 'Cueillir les 5 éclats hauts d’un même passage',
        goal: { on: 'act:end', where: { highTaken: { min: 5 } }, eval: 'count', target: 1 },
        hint: 'Sur le passage haut, de petits sauts cueillent les éclats perchés.',
    },
    // ×3 = 6 links: salto (2 + variety) + saisie (1 + variety) + one shard.
    {
        id: 'M11',
        tier: 2,
        scope: 'run',
        text: 'Encaisser un combo ×3',
        goal: { on: 'combo:bank', where: { multiplier: { min: 3 } }, eval: 'count', target: 1 },
        hint: 'Salto et saisie sur un même saut, puis un éclat, sans traîner au sol.',
    },
    {
        id: 'M12',
        tier: 2,
        scope: 'run',
        text: 'Les falaises roses : 3 figures sur le passage haut',
        biome: LEVEL_IDS.canyon,
        goal: { on: 'trick', where: { route: 'skyway' }, eval: 'count', target: 3 },
        hint: 'Le passage est long : deux sauts y tiennent.',
    },
    {
        id: 'M13',
        tier: 2,
        scope: 'run',
        text: 'Les jardins du ciel : 8 éclats du passage bas',
        biome: LEVEL_IDS.oasis,
        goal: { on: 'pickup', where: { kind: 'low' }, eval: 'count', target: 8 },
        hint: 'Saute avant la rampe : les éclats bas t’attendent dessous.',
    },
    {
        id: 'M14',
        tier: 2,
        scope: 'run',
        text: 'Les arches de lune : 1\u202F500 m sans chute',
        biome: LEVEL_IDS.ruins,
        reward: 'B3',
        goal: { eval: 'cleanDistance', faults: [FALL], target: 1500 },
        hint: 'Ne force pas le dernier tour : une réception sûre vaut mieux.',
    },
    {
        id: 'M15',
        tier: 2,
        scope: 'cumul',
        text: 'Voyage : retrouver 4 souvenirs',
        goal: { on: 'memory:found', eval: 'distinct', field: 'memoryId', target: 4 },
        hint: 'Les souvenirs se cachent sur les lignes risquées.',
    },
    // Rails: 1–2 per act from act 1 (grind:start fires on every latch).
    {
        id: 'M16',
        tier: 2,
        scope: 'run',
        text: 'Glisser sur 3 pierres différentes',
        mechanic: true,
        goal: { on: 'grind:start', eval: 'distinct', field: 'railId', target: 3 },
        hint: 'Retombe à plat sur une pierre : la glisse est automatique.',
    },
    // Thermals from act 3 (~720 m); one glide lasts ~4–7 s, so 10 s ≈ two souffles.
    {
        id: 'M17',
        tier: 2,
        scope: 'run',
        text: 'Planer 10 s au total',
        mechanic: true,
        goal: { on: 'glide:end', eval: 'count', sum: 'seconds', target: 10 },
        hint: 'Dans une colonne de souffle, appuie à nouveau pour ouvrir l’aile, et garde l’appui.',
    },
    {
        id: 'M18',
        tier: 2,
        scope: 'run',
        text: 'Franchir 6 obstacles sans les toucher',
        mechanic: true,
        goal: { on: 'obstacle:clear', eval: 'count', target: 6 },
        hint: 'Un petit saut suffit : saute tôt, la montée te protège.',
    },
    {
        id: 'M19',
        tier: 2,
        scope: 'run',
        text: 'Réussir 3 types de figures',
        mechanic: true,
        goal: { on: 'trick', eval: 'distinct', field: 'kind', target: 3 },
        hint: 'Salto, saisie, glisse : varie, la chaîne grandit plus vite.',
    },
    // Tier III — combine two verbs.
    // ×4 = 9 links: the full line salto → glisse → cadence → saisie.
    {
        id: 'M20',
        tier: 3,
        scope: 'run',
        text: 'Encaisser un combo ×4',
        reward: 'T3',
        goal: { on: 'combo:bank', where: { multiplier: { min: 4 } }, eval: 'count', target: 1 },
        hint: 'Salto, glisse, cadence, saisie : varie sans laisser la chaîne retomber.',
    },
    // Deck to deck: ~10–17 % of charged launches from the deck give 1.86 s of air, in every act.
    {
        id: 'M21',
        tier: 3,
        scope: 'run',
        text: 'Poser un double tour sur le passage haut',
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 2 }, route: 'skyway' }, eval: 'count', target: 1 },
        hint: 'Charge à fond au début du passage : il reste de la place pour s’y reposer.',
    },
    {
        id: 'M22',
        tier: 3,
        scope: 'run',
        text: '2\u202F500 m sans réception difficile ni chute',
        goal: { eval: 'cleanDistance', faults: [FALL, HARD_LANDING], target: 2500 },
        hint: 'Relâche tôt : une planche bien à plat ne ment jamais.',
    },
    {
        id: 'M23',
        tier: 3,
        scope: 'run',
        text: 'Passage haut 4 actes de suite, une figure à chaque fois',
        goal: { on: 'act:end', where: { skyway: true, skywayTricks: { min: 1 } }, eval: 'streak', target: 4 },
        hint: 'Une figure au-dessus du passage, puis la rampe suivante.',
    },
    {
        id: 'M24',
        tier: 3,
        scope: 'run',
        text: 'Se relever d’une chute et réussir une figure en moins de 5 s',
        goal: {
            eval: 'sequence',
            steps: [{ on: 'wipeout' }, { on: 'trick' }],
            within: 5,
            target: 1,
        },
        hint: 'Après la chute, recharge aussitôt le prochain saut.',
    },
    {
        id: 'M25',
        tier: 3,
        scope: 'run',
        text: 'Enchaîner glisse, figure et réception propre',
        mechanic: true,
        reward: 'O3',
        goal: {
            eval: 'sequence',
            steps: [{ on: 'grind:end' }, { on: 'landing', where: { kind: 'clean' } }],
            within: 4,
            target: 1,
        },
        hint: 'Quitte la pierre d\u2019un saut, puis une saisie ou un salto avant le sol.',
    },
    {
        id: 'M26',
        tier: 3,
        scope: 'run',
        text: 'Planer par-dessus un obstacle',
        mechanic: true,
        goal: { on: 'obstacle:clear', where: { method: 'glide' }, eval: 'count', target: 1 },
        hint: 'Un souffle précède parfois une colonne tombée.',
    },
    {
        id: 'M27',
        tier: 3,
        scope: 'run',
        text: 'Les jardins du ciel : encaisser ×3 deux fois',
        biome: LEVEL_IDS.oasis,
        goal: { on: 'combo:bank', where: { multiplier: { min: 3 } }, eval: 'count', target: 2 },
        hint: 'Les jardins sont doux : prends le temps de relancer la chaîne.',
    },
    // Tier IV — mastery.
    {
        id: 'M28',
        tier: 4,
        scope: 'run',
        text: 'Encaisser un combo ×5',
        reward: 'B5',
        goal: { on: 'combo:bank', where: { multiplier: { min: 5 } }, eval: 'count', target: 1 },
        hint: 'Chaque nouveau type de figure ajoute un maillon : varie.',
    },
    // The wing keeps completed turns: a double through a thermal (turn, wing, fold past the column, turn) exists in
    // most thermal acts.
    {
        id: 'M29',
        tier: 4,
        scope: 'run',
        text: 'Poser un double tour en repliant l’aile en vol',
        mechanic: true,
        reward: 'S8',
        goal: {
            eval: 'sequence',
            steps: [{ on: 'glide:end' }, { on: 'trick', where: { kind: 'flip', turns: { min: 2 } } }],
            within: 2,
            target: 1,
        },
        hint: 'Un tour avant le souffle, l’aile pour monter, replie-la à la sortie et finis le second tour.',
    },
    {
        id: 'M30',
        tier: 4,
        scope: 'cumul',
        text: 'Encaisser ×3 dans chaque horizon',
        reward: 'T4',
        goal: { on: 'combo:bank', where: { multiplier: { min: 3 } }, eval: 'perBiome', target: 4 },
        hint: 'Un ×3 par horizon : dunes, falaises, jardins, arches.',
    },
    // The verbs of Flow (multi-flips, back flip, Flow, chasms, « au ras », the storm).
    {
        id: 'M31',
        tier: 1,
        scope: 'run',
        text: 'Réussir un salto arrière',
        mechanic: true,
        goal: { on: 'trick', where: { kind: 'flip', direction: 'back' }, eval: 'count', target: 1 },
        hint: 'Saute, attends le sommet, puis maintiens : la planche tourne vers l’arrière.',
    },
    {
        id: 'M32',
        tier: 1,
        scope: 'run',
        text: 'Libre : tenir 3 minutes face à la tempête',
        mode: 'libre',
        goal: { eval: 'time', target: 180 },
        hint: 'Plonge dans les descentes, saute aux crêtes : la vitesse garde la tempête à distance.',
    },
    {
        id: 'M33',
        tier: 2,
        scope: 'run',
        text: 'Entrer 2 fois en Flow',
        goal: { on: 'flow:start', eval: 'count', target: 2 },
        hint: 'Figures variées et réceptions propres remplissent la jauge : à ras bord, le Flow part.',
    },
    {
        id: 'M34',
        tier: 2,
        scope: 'run',
        text: 'Franchir 5 ravins',
        goal: { on: 'gap:clear', eval: 'count', target: 5 },
        hint: 'Garde l’appui dans la pente et relâche au bord : le ravin passe dessous.',
    },
    {
        id: 'M35',
        tier: 3,
        scope: 'run',
        text: 'Réussir un triple salto',
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 3 } }, eval: 'count', target: 1 },
        hint: 'Un envol parfait au sommet d’un tremplin, et tourne dès le départ.',
    },
    {
        id: 'M36',
        tier: 3,
        scope: 'run',
        text: 'Réussir un double salto arrière',
        mechanic: true,
        goal: { on: 'trick', where: { kind: 'flip', direction: 'back', turns: { min: 2 } }, eval: 'count', target: 1 },
        hint: 'Il faut un grand saut : lance la rotation juste après le sommet.',
    },
    {
        id: 'M37',
        tier: 3,
        scope: 'run',
        text: 'Deux passages « au ras » en une course',
        mechanic: true,
        goal: { eval: 'closeCalls', target: 2 },
        hint: 'Frôle un rocher, ou pose-toi juste après la lèvre d’un ravin.',
    },
    {
        id: 'M38',
        tier: 3,
        scope: 'run',
        text: 'Rester 30 s en Flow en une course',
        goal: { on: 'flow:end', eval: 'count', sum: 'seconds', target: 30 },
        hint: 'En Flow, chaque figure le prolonge : ne relâche pas la cadence.',
    },
    {
        id: 'M39',
        tier: 2,
        scope: 'cumul',
        text: 'Réussir 10 défis de course',
        goal: { on: 'challenge:complete', eval: 'count', target: 10 },
        hint: 'Trois défis nouveaux à chaque course, en mode Libre.',
    },
    {
        id: 'M40',
        tier: 4,
        scope: 'run',
        text: 'Réussir un quadruple salto',
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 4 } }, eval: 'count', target: 1 },
        hint: 'En Flow, la vitesse porte plus haut : un tremplin parfait, et tourne tout du long.',
    },
    {
        id: 'M41',
        tier: 4,
        scope: 'run',
        text: 'Libre : tenir 10 minutes face à la tempête',
        mode: 'libre',
        goal: { eval: 'time', target: 600 },
        hint: 'Le Flow repousse la tempête bien plus loin qu’une figure seule.',
    },
]);

export const SCOPE_LABELS = deepFreeze({ run: 'EN UNE DESCENTE', cumul: 'AU FIL DES VOYAGES' });

export const missionById = (id: string) =>
    required(
        MISSIONS.find((mission) => mission.id === id),
        id
    );
