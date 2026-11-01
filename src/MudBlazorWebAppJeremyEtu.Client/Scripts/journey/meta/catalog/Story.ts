// Voyage : texte de l'histoire et chapitres.
import { deepFreeze } from './Freeze.ts';
import { LEVEL_IDS } from './Biomes.ts';

// ---------------------------------------------------------------- story (Voyage)
// Chapter lengths are whole acts (240 m); beats are `{ act, local }` crossings
// checked by Simulation (R3), which emits `chapter:beat`. Memory placement is
// LevelDesign's (R3): only the count lives here. `introduces` (chapter select)
// echoes what the chapter asks for (Story.js MEMORY_PLANS): every mechanic
// already exists from chapter I, each chapter puts one in the spotlight.
export const STORY = deepFreeze({
    heroine: 'Ysé',
    premise: [
        "Au village d'Ysé, le vent qui portait les caravanes de sable s'est tu la saison où sa grand-mère est partie.",
        'On raconte que la lumière s\u2019est brisée en éclats le long des anciennes routes, et que les Veilleurs — des guetteurs de pierre qui éclairaient le chemin — se sont endormis.',
        'Ysé prend la vieille planche de sa grand-mère et une clochette de laiton qui ne sonne qu\u2019auprès de la lumière. Elle part vers l\u2019horizon.',
    ],
    ending: 'Il y aura d\u2019autres horizons.',
    epilogue: "La caravane traverse, au lever du jour, le même sable qu'autrefois.",
});

export const CHAPTERS = deepFreeze([
    {
        id: 'ch1',
        numeral: 'I',
        title: 'Le départ',
        levelId: LEVEL_IDS.dunes,
        time: 'aube',
        acts: 5,
        introduces: ['saut', 'salto', 'passage haut', 'chant de pierre'],
        arrival: 'Le premier feu répond.',
        firstXp: 250,
        memories: 3,
        beats: [
            { id: 'B0', act: 0, local: 20, kind: 'departure' },
            { id: 'B1', act: 2, local: 120, kind: 'firstBell' },
            { id: 'B2', act: 4, local: 200, kind: 'arrival' },
        ],
    },
    {
        id: 'ch2',
        numeral: 'II',
        title: 'Le vent',
        levelId: LEVEL_IDS.canyon,
        time: 'jour',
        acts: 6,
        introduces: ['souffles', 'plané'],
        feature: 'glide',
        arrival: 'Le vent se souvient de la route.',
        firstXp: 250,
        memories: 3,
        beats: [
            { id: 'B0', act: 0, local: 20, kind: 'beacons' },
            { id: 'B1', act: 3, local: 60, kind: 'gusts' },
            { id: 'B2', act: 5, local: 200, kind: 'arrival' },
        ],
    },
    {
        id: 'ch3',
        numeral: 'III',
        title: 'Les sources',
        levelId: LEVEL_IDS.oasis,
        time: 'crépuscule',
        acts: 6,
        introduces: ['saisie', 'variété'],
        feature: 'grab',
        arrival: "L'eau garde les reflets.",
        firstXp: 250,
        memories: 3,
        beats: [
            { id: 'B0', act: 0, local: 20, kind: 'beacons' },
            { id: 'B1', act: 3, local: 60, kind: 'fireflies' },
            { id: 'B2', act: 5, local: 200, kind: 'arrival' },
        ],
    },
    {
        id: 'ch4',
        numeral: 'IV',
        title: 'La veille',
        levelId: LEVEL_IDS.ruins,
        time: 'nuit',
        acts: 8,
        introduces: ['cadence', 'aqueduc'],
        feature: 'grind',
        arrival: 'La nuit laisse passer.',
        firstXp: 250,
        memories: 3,
        beats: [
            { id: 'B0', act: 0, local: 20, kind: 'beacons' },
            { id: 'B1', act: 4, local: 60, kind: 'lanterns' },
            { id: 'B2', act: 7, local: 200, kind: 'arrival' },
        ],
    },
    {
        id: 'ch5',
        numeral: 'V',
        title: 'Le retour',
        levelId: LEVEL_IDS.finale,
        time: 'aube retrouvée',
        acts: 4,
        introduces: ['tout, en douceur'],
        arrival: null,
        firstXp: 400,
        memories: 3,
        ending: true,
        beats: [
            { id: 'B0', act: 0, local: 20, kind: 'beacons' },
            { id: 'B1', act: 2, local: 60, kind: 'windRises' },
            { id: 'B2', act: 3, local: 200, kind: 'arrival' },
        ],
    },
]);

export const MEMORY_TOTAL = CHAPTERS.reduce((sum, chapter) => sum + chapter.memories, 0);

export function chapterById(id: string) {
    return CHAPTERS.find((chapter) => chapter.id === id) ?? null;
}

export const MASTERY_ALL = 7;
