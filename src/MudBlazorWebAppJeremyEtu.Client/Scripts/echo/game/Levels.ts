import { getExperience } from '../Catalog.ts';
import { isScore, scoreLevel } from './Score.ts';
import { appendInfinite } from './levels/Infinite.ts';
import { gardens } from './levels/Gardens.ts';
import { LEVEL_MEDALS } from './levels/Medals.ts';
import { story } from './levels/Story.ts';
import { storm } from './levels/Storm.ts';
import { tides } from './levels/Tides.ts';
import type { CourseLevel } from './levels/Types.ts';

export type { CourseLevel } from './levels/Types.ts';
export { platformTop } from './levels/Builders.ts';
export { hubLevel } from './levels/Hub.ts';
export { infiniteChunk, appendInfinite } from './levels/Infinite.ts';

export function courseLevel(id: string, seed = 20261002): CourseLevel {
    if (isScore(id)) return scoreLevel(id);
    const experience = getExperience(id);
    const authored =
        experience.id === 'marees'
            ? tides()
            : experience.id === 'orage'
              ? storm()
              : experience.id === 'histoire'
                ? story()
                : gardens();
    const level: CourseLevel = {
        ...authored,
        id: experience.id,
        title: experience.title,
        theme: experience.theme,
        kind: experience.kind,
        bpm: experience.bpm,
        spawn: { x: 2, y: 0 },
        portals: [],
        springs: authored.springs ?? [],
        updrafts: authored.updrafts ?? [],
        seed: seed >>> 0 || 1,
        revision: 0,
    };
    const medals = LEVEL_MEDALS[experience.id];
    if (medals) level.medals = medals;
    if (id === 'infini') {
        Object.assign(level, {
            length: Infinity,
            platforms: [],
            pickups: [],
            enemies: [],
            hazards: [],
            // The drift borrows only the gardens' look: none of their doors, springs, drafts or chases.
            springs: [],
            updrafts: [],
            gates: [],
            switches: [],
            chases: [],
            gateX: undefined,
            checkpoints: [],
            events: [
                {
                    x: 0,
                    text: 'La dérive n’a pas de fin.',
                    hint: 'Les phrases changent, les réceptions restent honnêtes.',
                },
            ],
            firstChunk: 0,
            lastChunk: -1,
        });
        appendInfinite(level, 0, 4);
    }
    return level;
}
