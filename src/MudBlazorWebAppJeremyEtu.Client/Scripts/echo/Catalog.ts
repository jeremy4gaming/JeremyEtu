import { required } from '../shared/required.ts';
// Échos: the playable experiences (musical courses, infinite, story). No dependency on the Horizons runtime.
export const EXPERIENCES = Object.freeze([
    {
        id: 'jardins',
        number: '01',
        title: 'Les jardins suspendus',
        short: 'Jardins suspendus',
        kind: 'musical',
        theme: 'jardins',
        bpm: 96,
        duration: '3 min',
        difficulty: 'Découverte',
        instrument: 'Cordes pincées & souffle',
        tag: 'MUSICAL I',
        description: 'Des pas légers, des îles de mousse. Le monde vous apprend à écouter.',
        // Original 8-bar melody in F pentatonic; -1 denotes a rest, not a sample.
        melody: [
            65, -1, 69, 72, -1, 74, 72, -1, 69, -1, 67, -1, 65, 67, 69, -1, 72, -1, 74, 77, -1, 74, 72, -1, 69, 67, -1,
            69, 65, -1, -1, -1,
        ],
        roots: [53, 58, 50, 53],
        tone: 'triangle',
        pattern: ['frappe', 'éclat', 'saut', 'éclat', 'course', 'plané', 'éclat', 'repos'],
    },
    {
        id: 'marees',
        number: '02',
        title: 'La fabrique des marées',
        short: 'Fabrique des marées',
        kind: 'musical',
        theme: 'marees',
        bpm: 112,
        duration: '3 min 15',
        difficulty: 'Enchaînement',
        instrument: 'Maillets & cuivre doux',
        tag: 'MUSICAL II',
        description: 'Des roseaux de cuivre font danser les marées. Trouvez votre cadence.',
        melody: [
            62, 69, -1, 74, 72, -1, 69, 65, 67, -1, 69, 74, -1, 72, 69, -1, 65, 69, 72, -1, 74, 77, -1, 74, 72, 69, -1,
            67, 65, -1, 62, -1,
        ],
        roots: [50, 55, 57, 50],
        tone: 'sine',
        pattern: ['saut', 'frappe', 'course', 'éclat', 'saut', 'plané', 'frappe', 'repos'],
    },
    {
        id: 'orage',
        number: '03',
        title: 'La constellation d’orage',
        short: 'Constellation d’orage',
        kind: 'musical',
        theme: 'orage',
        bpm: 128,
        duration: '3 min 30',
        difficulty: 'Maîtrise',
        instrument: 'Verre & arpèges',
        tag: 'MUSICAL III',
        description: 'Au-dessus des nuages, les éclats dessinent une dernière constellation.',
        melody: [
            69, 76, 79, -1, 81, 79, 76, 74, -1, 72, 76, 79, 83, -1, 81, 79, 76, -1, 74, 72, 69, 72, -1, 76, 79, 81, 83,
            -1, 81, 76, 69, -1,
        ],
        roots: [45, 48, 53, 52],
        tone: 'sine',
        pattern: ['frappe', 'éclat', 'saut', 'mur', 'éclat', 'plongeon', 'saut', 'repos'],
    },
    {
        id: 'infini',
        number: '04',
        title: 'La dérive infinie',
        short: 'Dérive infinie',
        kind: 'infini',
        theme: 'jardins',
        bpm: 96,
        duration: 'Sans fin',
        difficulty: 'Progressive',
        instrument: 'Boucles adaptatives',
        tag: 'INFINI',
        description: 'Une nouvelle ligne d’îles à chaque départ. Gardez le souffle, pas la pression.',
    },
    {
        id: 'histoire',
        number: '05',
        title: 'Le dernier phare',
        short: 'Le dernier phare',
        kind: 'histoire',
        theme: 'jardins',
        bpm: 96,
        duration: '3 chapitres',
        difficulty: 'Exploration',
        instrument: 'Motifs & silences',
        tag: 'HISTOIRE',
        description: 'Trois graines de mémoire, une lanterne et un phare qui attend une voix.',
    },
]);

export function getExperience(id: string) {
    return EXPERIENCES.find((experience) => experience.id === id) ?? required(EXPERIENCES[0], 'premier parcours');
}

export function getMusicalExperience(id: string): MusicalExperience {
    const experience = getExperience(id);
    if (!isMusical(experience)) throw new Error(`Échos : ${id} n'est pas un parcours musical.`);
    return experience;
}

type MusicalExperience = Extract<(typeof EXPERIENCES)[number], { melody: readonly number[]; roots: readonly number[] }>;

function isMusical(experience: (typeof EXPERIENCES)[number]): experience is MusicalExperience {
    return 'melody' in experience && 'roots' in experience;
}
