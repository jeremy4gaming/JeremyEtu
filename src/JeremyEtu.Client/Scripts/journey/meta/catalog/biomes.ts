// Landscapes of Libre and Zen, and what opens them.
import { deepFreeze } from '../../../shared/freeze.ts';
import { required } from '../../../shared/required.ts';

export const LEVEL_IDS = deepFreeze({
    dunes: 'aube-des-dunes',
    canyon: 'les-falaises-roses',
    oasis: 'jardins-du-ciel',
    ruins: 'arches-de-lune',
    finale: 'aube-retrouvee',
});

export interface Biome {
    levelId: string;
    name: string;
    /** One of the four landscapes of Libre. The finale only comes with the end of the Voyage. */
    original: boolean;
    /** The first one is open from the start. The others open at the end of a chapter, or after one long run. */
    chapter?: string;
    distanceIn?: { levelId: string; meters: number };
    hint: string;
}

/** In the order of the Voyage. */
export const BIOMES: readonly [Biome, ...Biome[]] = deepFreeze<[Biome, ...Biome[]]>([
    {
        levelId: LEVEL_IDS.dunes,
        original: true,
        name: 'L’aube des dunes',
        hint: 'Toujours ouvert.',
    },
    {
        levelId: LEVEL_IDS.canyon,
        original: true,
        name: 'Les falaises roses',
        chapter: 'ch1',
        distanceIn: { levelId: LEVEL_IDS.dunes, meters: 1200 },
        hint: 'Chapitre I, ou 1\u202F200 m d’une traite dans L’aube des dunes.',
    },
    {
        levelId: LEVEL_IDS.oasis,
        original: true,
        name: 'Les jardins du ciel',
        chapter: 'ch2',
        distanceIn: { levelId: LEVEL_IDS.canyon, meters: 1200 },
        hint: 'Chapitre II, ou 1\u202F200 m d’une traite dans Les falaises roses.',
    },
    {
        levelId: LEVEL_IDS.ruins,
        original: true,
        name: 'Les arches de lune',
        chapter: 'ch3',
        distanceIn: { levelId: LEVEL_IDS.oasis, meters: 1200 },
        hint: 'Chapitre III, ou 1\u202F200 m d’une traite dans Les jardins du ciel.',
    },
    {
        levelId: LEVEL_IDS.finale,
        original: false,
        name: 'L’aube retrouvée',
        chapter: 'ch5',
        hint: 'Au bout du Voyage.',
    },
]);

export const ORIGINAL_LEVEL_IDS: readonly string[] = Object.freeze(
    BIOMES.filter((biome) => biome.original).map((biome) => biome.levelId)
);

export const biomeById = (levelId: string) =>
    required(
        BIOMES.find((biome) => biome.levelId === levelId),
        levelId
    );
