// Chapters of the Voyage. The page has the words of its story (Islands/Journey/Models/JourneyStory.cs); the ones of the
// chapters are here, and it receives them with the progression.
import { deepFreeze } from '../../../shared/freeze.ts';
import { LEVEL_IDS } from './biomes.ts';
import { required } from '../../../shared/required.ts';

export interface Chapter {
    id: 'ch1' | 'ch2' | 'ch3' | 'ch4' | 'ch5';
    numeral: string;
    title: string;
    levelId: string;
    time: string;
    /** Of 240 m each. */
    acts: number;
    /** What the story says at its end. */
    arrival: string | null;
    firstXp: number;
    memories: number;
    /** Where the story speaks: an act, and metres from its start. */
    beats: readonly { id: string; act: number; local: number; kind: string }[];
}

export const CHAPTERS: readonly Chapter[] = deepFreeze<Chapter[]>([
    {
        id: 'ch1',
        numeral: 'I',
        title: 'Le départ',
        levelId: LEVEL_IDS.dunes,
        time: 'aube',
        acts: 5,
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
        arrival: 'L’eau garde les reflets.',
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
        arrival: null,
        firstXp: 400,
        memories: 3,
        beats: [
            { id: 'B0', act: 0, local: 20, kind: 'beacons' },
            { id: 'B1', act: 2, local: 60, kind: 'windRises' },
            { id: 'B2', act: 3, local: 200, kind: 'arrival' },
        ],
    },
]);

export const MEMORY_TOTAL = CHAPTERS.reduce((sum, chapter) => sum + chapter.memories, 0);

export const chapterById = (id: string) =>
    required(
        CHAPTERS.find((chapter) => chapter.id === id),
        id
    );
