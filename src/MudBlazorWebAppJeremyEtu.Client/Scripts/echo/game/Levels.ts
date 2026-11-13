import { getExperience } from '../Catalog.ts';
import { isScore, scoreLevel } from './Score.ts';
import { gardens } from './levels/Gardens.ts';
import { gardensV6 } from './levels/GardensV6.ts';
import { LEVEL_MEDALS } from './levels/Medals.ts';
import { storm } from './levels/Storm.ts';
import { tides } from './levels/Tides.ts';
import type { CourseLevel } from './levels/Types.ts';

export type { CourseLevel } from './levels/Types.ts';
export { platformTop, surfaceAt, slope } from './levels/Builders.ts';
export { hubLevel } from './levels/Hub.ts';

export function courseLevel(id: string, seed = 20261002): CourseLevel {
    if (isScore(id)) return scoreLevel(id);
    // `jardins6` : la version 6 des jardins, jouable par ?level=jardins6 tant qu'elle n'est pas validée par un essai humain.
    const experience = getExperience(id === 'jardins6' ? 'jardins' : id);
    const authored =
        id === 'jardins6'
            ? gardensV6()
            : experience.id === 'marees'
              ? tides()
              : experience.id === 'orage'
                ? storm()
                : gardens();
    const level: CourseLevel = {
        ...authored,
        id: id === 'jardins6' ? 'jardins6' : experience.id,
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
    const medals = LEVEL_MEDALS[id === 'jardins6' ? 'jardins' : experience.id];
    if (medals) level.medals = medals;
    return level;
}
