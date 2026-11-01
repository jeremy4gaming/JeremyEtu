// Missions : objectifs par niveau de difficulté, avec leurs indications.
import { deepFreeze } from './Freeze.ts';
import { LEVEL_IDS } from './Biomes.ts';
import { FALL, HARD_LANDING } from './Faults.ts';

// ---------------------------------------------------------------- missions
// Goal shape (shared by missions and event achievements):
//   on: event type (or '*'), where: field matcher ({field: value | [values] | {min,max}}),
//   eval: 'count' | 'max' | 'distinct' | 'cleanDistance' | 'streak' | 'sequence' | 'perBiome',
//   target, field (max/distinct/sum), sum (count adds payload[sum] instead of 1),
//   faults (cleanDistance), steps + within seconds (sequence).
export const MISSIONS = deepFreeze([
    // Tier I — first descents: one verb each, reachable without prior skill.
    {
        id: 'M01',
        tier: 1,
        scope: 'run',
        text: 'Réussir 3 figures propres',
        goal: { on: 'trick', eval: 'count', target: 3 },
        hint: "Maintenez en l'air pour tourner, relâchez quand la planche revient à plat.",
    },
    {
        id: 'M02',
        tier: 1,
        scope: 'run',
        text: 'Prendre le passage haut 2 fois',
        goal: { on: 'route:enter', where: { route: 'skyway' }, eval: 'count', target: 2 },
        hint: "Laissez rouler sans appuyer : la rampe vous monte d'elle-même.",
    },
    {
        id: 'M03',
        tier: 1,
        scope: 'run',
        text: 'Ramasser 20 éclats',
        goal: { on: 'pickup', eval: 'count', target: 20 },
        hint: "Suivez les lignes d'éclats : elles dessinent la bonne trajectoire.",
    },
    {
        id: 'M04',
        tier: 1,
        scope: 'run',
        text: 'Encaisser un combo ×2',
        goal: { on: 'combo:bank', where: { multiplier: { min: 2 } }, eval: 'count', target: 1 },
        hint: "Une figure propre ouvre la chaîne : laissez-la s'encaisser au sol.",
    },
    {
        id: 'M05',
        tier: 1,
        scope: 'run',
        text: 'Filer 2 fois par le passage bas',
        goal: { on: 'route:enter', where: { route: 'ground', via: 'keptLow' }, eval: 'count', target: 2 },
        hint: "Sautez juste avant la rampe, ou gardez l'appui : vous passez dessous.",
    },
    // speed:peak only reports the 16 / 20 / 24 m/s crossings. Passive riding
    // peaks at 13–16 m/s; one or two clean landings (+2 m/s each) reach 16.
    {
        id: 'M06',
        tier: 1,
        scope: 'run',
        text: 'Atteindre 16 m/s',
        goal: { on: 'speed:peak', eval: 'max', field: 'speed', target: 16 },
        hint: "Laissez filer dans les pentes : chaque réception propre relance l'élan.",
    },
    {
        id: 'M07',
        tier: 1,
        scope: 'run',
        text: "L'aube des dunes : parcourir 1000 m",
        biome: LEVEL_IDS.dunes,
        goal: { on: 'distance', eval: 'max', field: 'meters', target: 1000 },
        hint: 'Une descente tranquille suffit : laissez-vous porter.',
    },
    // Tier II — one line per mechanic.
    // Flow V4: the 3 defis are now the run challenges drawn per Libre run (bits 1, 2, 4 = slots).
    {
        id: 'M08',
        tier: 2,
        scope: 'run',
        text: 'Les 3 défis de course en une descente',
        reward: 'S5',
        goal: { on: 'mastery:complete', eval: 'distinct', field: 'flag', target: 3 },
        hint: 'En Libre, les trois défis tirés au départ : lisez-les avant de partir.',
    },
    {
        id: 'M09',
        tier: 2,
        scope: 'run',
        text: 'Réussir un double tour propre',
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 2 } }, eval: 'count', target: 1 },
        hint: 'Chargez à fond depuis le passage haut, puis tournez tôt.',
    },
    {
        id: 'M10',
        tier: 2,
        scope: 'run',
        text: "Cueillir les 5 éclats hauts d'un même passage",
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
        hint: 'Sautez avant la rampe : les éclats bas vous attendent dessous.',
    },
    {
        id: 'M14',
        tier: 2,
        scope: 'run',
        text: 'Les arches de lune : 1500 m sans chute',
        biome: LEVEL_IDS.ruins,
        reward: 'B3',
        goal: { on: '*', eval: 'cleanDistance', faults: [FALL], target: 1500 },
        hint: 'Ne forcez pas le dernier tour : une réception sûre vaut mieux.',
    },
    {
        id: 'M15',
        tier: 2,
        scope: 'cumul',
        text: 'Voyage : retrouver 4 souvenirs',
        requires: ['voyage'],
        goal: { on: 'memory:found', eval: 'distinct', field: 'memoryId', target: 4 },
        hint: 'Les souvenirs se cachent sur les lignes risquées.',
    },
    // Rails: 1–2 per act from act 1 (grind:start fires on every latch).
    {
        id: 'M16',
        tier: 2,
        scope: 'run',
        text: 'Glisser sur 3 pierres différentes',
        requires: ['grind'],
        goal: { on: 'grind:start', eval: 'distinct', field: 'railId', target: 3 },
        hint: 'Retombez à plat sur une pierre : la glisse est automatique.',
    },
    // Thermals from act 3 (~720 m); one glide lasts ~4–7 s, so 10 s ≈ two souffles.
    {
        id: 'M17',
        tier: 2,
        scope: 'run',
        text: 'Planer 10 s au total',
        requires: ['glide'],
        goal: { on: 'glide:end', eval: 'count', sum: 'seconds', target: 10 },
        hint: "Dans une colonne de souffle, appuyez à nouveau pour ouvrir l'aile, et gardez l'appui.",
    },
    {
        id: 'M18',
        tier: 2,
        scope: 'run',
        text: 'Franchir 6 obstacles sans les toucher',
        requires: ['obstacles'],
        goal: { on: 'obstacle:clear', eval: 'count', target: 6 },
        hint: 'Un petit saut suffit : sautez tôt, la montée vous protège.',
    },
    {
        id: 'M19',
        tier: 2,
        scope: 'run',
        text: 'Réussir 3 types de figures',
        requires: ['grab', 'grind'],
        goal: { on: 'trick', eval: 'distinct', field: 'kind', target: 3 },
        hint: 'Salto, saisie, glisse : variez, la chaîne grandit plus vite.',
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
        hint: 'Salto, glisse, cadence, saisie : variez sans laisser la chaîne retomber.',
    },
    // Deck to deck: ~10–17 % of charged launches from the deck give 1.86 s of air, in every act.
    {
        id: 'M21',
        tier: 3,
        scope: 'run',
        text: 'Poser un double tour sur le passage haut',
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 2 }, route: 'skyway' }, eval: 'count', target: 1 },
        hint: "Chargez à fond au début du passage : il reste de la place pour s'y reposer.",
    },
    {
        id: 'M22',
        tier: 3,
        scope: 'run',
        text: '2500 m sans réception difficile ni chute',
        goal: { on: '*', eval: 'cleanDistance', faults: [FALL, HARD_LANDING], target: 2500 },
        hint: 'Relâchez tôt : une planche bien à plat ne ment jamais.',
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
        text: "Se relever d'une chute et réussir une figure en moins de 5 s",
        goal: {
            on: 'wipeout',
            eval: 'sequence',
            steps: [{ type: 'wipeout' }, { type: 'trick' }],
            within: 5,
            target: 1,
        },
        hint: 'Après la chute, rechargez aussitôt le prochain saut.',
    },
    {
        id: 'M25',
        tier: 3,
        scope: 'run',
        text: 'Enchaîner glisse, figure et réception propre',
        requires: ['grind'],
        reward: 'O3',
        goal: {
            on: 'grind:end',
            eval: 'sequence',
            steps: [{ type: 'grind:end' }, { type: 'landing', where: { kind: 'clean' } }],
            within: 4,
            target: 1,
        },
        hint: 'Quittez la pierre d\u2019un saut, puis une saisie ou un salto avant le sol.',
    },
    {
        id: 'M26',
        tier: 3,
        scope: 'run',
        text: 'Planer par-dessus un obstacle',
        requires: ['glide', 'obstacles'],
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
        hint: 'Les jardins sont doux : prenez le temps de relancer la chaîne.',
    },
    // Tier IV — mastery.
    {
        id: 'M28',
        tier: 4,
        scope: 'run',
        text: 'Encaisser un combo ×5',
        reward: 'B5',
        goal: { on: 'combo:bank', where: { multiplier: { min: 5 } }, eval: 'count', target: 1 },
        hint: 'Chaque nouveau type de figure ajoute un maillon : variez.',
    },
    // R4: was « triple tour propre » (2.71 s of air: unreachable). Same id and
    // reward; the wing keeps completed turns, so a double through a thermal
    // (turn, wing, fold past the column, turn) exists in most thermal acts.
    {
        id: 'M29',
        tier: 4,
        scope: 'run',
        text: "Poser un double tour en repliant l'aile en vol",
        requires: ['glide'],
        reward: 'S8',
        goal: {
            on: 'glide:end',
            eval: 'sequence',
            steps: [{ type: 'glide:end' }, { type: 'trick', where: { kind: 'flip', turns: { min: 2 } } }],
            within: 2,
            target: 1,
        },
        hint: "Un tour avant le souffle, l'aile pour monter, repliez-la à la sortie et finissez le second tour.",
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
    // Flow V4 — the V3 verbs (multi-flips, back flip, Flow, chasms, « au ras », the storm).
    // `mode`: the mission only progresses in that mode (the storm is Libre only).
    // `eval: 'time'`: seconds since the start of the run (read from every event's t).
    {
        id: 'M31',
        tier: 1,
        scope: 'run',
        text: 'Réussir un salto arrière',
        requires: ['reverse'],
        goal: { on: 'trick', where: { kind: 'flip', direction: 'back' }, eval: 'count', target: 1 },
        hint: "Sautez, attendez le sommet, puis maintenez : la planche tourne vers l'arrière.",
    },
    {
        id: 'M32',
        tier: 1,
        scope: 'run',
        text: 'Libre : tenir 3 minutes face à la tempête',
        mode: 'libre',
        goal: { on: '*', eval: 'time', target: 180 },
        hint: 'Plongez dans les descentes, sautez aux crêtes : la vitesse garde la tempête à distance.',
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
        hint: 'Gardez l’appui dans la pente et relâchez au bord : le ravin passe dessous.',
    },
    {
        id: 'M35',
        tier: 3,
        scope: 'run',
        text: 'Réussir un triple salto',
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 3 } }, eval: 'count', target: 1 },
        hint: 'Un envol parfait au sommet d’un tremplin, et tournez dès le départ.',
    },
    {
        id: 'M36',
        tier: 3,
        scope: 'run',
        text: 'Réussir un double salto arrière',
        requires: ['reverse'],
        goal: { on: 'trick', where: { kind: 'flip', direction: 'back', turns: { min: 2 } }, eval: 'count', target: 1 },
        hint: 'Il faut un grand saut : lancez la rotation juste après le sommet.',
    },
    {
        id: 'M37',
        tier: 3,
        scope: 'run',
        text: 'Deux passages « au ras » en une course',
        requires: ['obstacles'],
        goal: { on: ['obstacle:clear', 'gap:clear'], where: { close: true }, eval: 'count', target: 2 },
        hint: 'Frôlez un rocher, ou posez-vous juste après la lèvre d’un ravin.',
    },
    {
        id: 'M38',
        tier: 3,
        scope: 'run',
        text: 'Rester 30 s en Flow en une course',
        goal: { on: 'flow:end', eval: 'count', sum: 'seconds', target: 30 },
        hint: 'En Flow, chaque figure le prolonge : ne relâchez pas la cadence.',
    },
    {
        id: 'M39',
        tier: 2,
        scope: 'cumul',
        text: 'Réussir 10 défis de course',
        goal: { on: 'mastery:complete', eval: 'count', target: 10 },
        hint: 'Trois défis nouveaux à chaque course, en mode Libre.',
    },
    {
        id: 'M40',
        tier: 4,
        scope: 'run',
        text: 'Réussir un quadruple salto',
        goal: { on: 'trick', where: { kind: 'flip', turns: { min: 4 } }, eval: 'count', target: 1 },
        hint: 'En Flow, la vitesse porte plus haut : un tremplin parfait, et tournez tout du long.',
    },
    {
        id: 'M41',
        tier: 4,
        scope: 'run',
        text: 'Libre : tenir 10 minutes face à la tempête',
        mode: 'libre',
        goal: { on: '*', eval: 'time', target: 600 },
        hint: 'Le Flow repousse la tempête bien plus loin qu’une figure seule.',
    },
]);

export const SCOPE_LABELS = deepFreeze({ run: 'EN UNE DESCENTE', cumul: 'AU FIL DES VOYAGES' });

export function missionById(id: string) {
    return MISSIONS.find((mission) => mission.id === id) ?? null;
}

const MECHANIC_FLAGS = ['grind', 'grab', 'glide', 'obstacles', 'reverse'];
export function isMechanicMission(mission: { requires?: readonly string[] }) {
    return (mission.requires ?? []).some((flag) => MECHANIC_FLAGS.includes(flag));
}
