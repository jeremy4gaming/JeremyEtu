// Biomes (horizons) et règles de déverrouillage.
import { deepFreeze } from './Freeze.ts';

// ---------------------------------------------------------------- biomes
export const LEVEL_IDS = deepFreeze({
    dunes: 'aube-des-dunes',
    canyon: 'les-falaises-roses',
    oasis: 'jardins-du-ciel',
    ruins: 'arches-de-lune',
    finale: 'aube-retrouvee',
});

// Unlock (Libre / Zen): always, OR a story chapter, OR a single-run distance
// in the previous biome. Grandfathering: any best > 0 in an original biome
// unlocks it and every earlier one. The finale is story-exclusive.
export const BIOMES = deepFreeze([
    {
        levelId: LEVEL_IDS.dunes,
        order: 1,
        original: true,
        name: "L'aube des dunes",
        always: true,
        hint: 'Toujours ouvert.',
    },
    {
        levelId: LEVEL_IDS.canyon,
        order: 2,
        original: true,
        name: 'Les falaises roses',
        chapter: 'ch1',
        distanceIn: { levelId: LEVEL_IDS.dunes, meters: 1200 },
        hint: "Chapitre I, ou 1200 m d'une traite dans L'aube des dunes.",
    },
    {
        levelId: LEVEL_IDS.oasis,
        order: 3,
        original: true,
        name: 'Les jardins du ciel',
        chapter: 'ch2',
        distanceIn: { levelId: LEVEL_IDS.canyon, meters: 1200 },
        hint: "Chapitre II, ou 1200 m d'une traite dans Les falaises roses.",
    },
    {
        levelId: LEVEL_IDS.ruins,
        order: 4,
        original: true,
        name: 'Les arches de lune',
        chapter: 'ch3',
        distanceIn: { levelId: LEVEL_IDS.oasis, meters: 1200 },
        hint: "Chapitre III, ou 1200 m d'une traite dans Les jardins du ciel.",
    },
    {
        levelId: LEVEL_IDS.finale,
        order: 5,
        original: false,
        name: "L'aube retrouvée",
        ending: true,
        requires: ['voyage'],
        hint: 'Au bout du Voyage.',
    },
]);

export const ORIGINAL_LEVEL_IDS = deepFreeze(BIOMES.filter((b) => b.original).map((b) => b.levelId));

export function biomeById(levelId: string) {
    return BIOMES.find((biome) => biome.levelId === levelId) ?? null;
}
