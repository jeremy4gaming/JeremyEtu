import { EXPERIENCES } from '../../Catalog.ts';
import { required } from '../../../shared/required.ts';
import type { Level } from '../Simulation.ts';
import { ground } from './Builders.ts';

// The gallery hangs the three authored paintings. The other experiences (endless,
// story, rhythm scores) stay playable through direct URLs for tests, but the gallery
// is three paintings: walk in, jump in.
const HUB_WORKS = Object.freeze(
    ['jardins', 'marees', 'orage'].map((id) => {
        const experience = required(EXPERIENCES.find((item) => item.id === id) ?? EXPERIENCES[0], `experience ${id}`);
        return {
            id: experience.id,
            title: experience.title,
            short: experience.short,
            tag: experience.tag,
            theme: experience.theme,
            bpm: experience.bpm,
            art: experience,
            label: `${experience.bpm} BPM · musical`,
        };
    })
);

export function hubLevel(returnX = 3): Level {
    const length = HUB_WORKS.length * 14 + 12;
    return {
        id: 'hub',
        title: 'La galerie des voix',
        theme: 'galerie',
        kind: 'hub',
        length,
        spawn: { x: Math.max(1, Math.min(length - 8, returnX)), y: 0 },
        platforms: [ground('gallery-floor', -12, length + 16)],
        enemies: [],
        hazards: [],
        pickups: [],
        checkpoints: [],
        events: [],
        springs: [],
        updrafts: [],
        // Enter only after a deliberate jump, never a ground walk or respawn.
        portals: HUB_WORKS.map((work, index) => ({ ...work, x: 10 + index * 14, y: 1.1, w: 4.5, h: 4.65 })),
        revision: 0,
    };
}
