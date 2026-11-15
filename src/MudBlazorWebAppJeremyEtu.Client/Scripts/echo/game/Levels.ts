import { getExperience } from '../Catalog.ts';
import { isScore, scoreLevel } from './Score.ts';
import { gardens } from './levels/Gardens.ts';
import { gardensV6 } from './levels/GardensV6.ts';
import { LEVEL_MEDALS } from './levels/Medals.ts';
import { storm } from './levels/Storm.ts';
import { stormV6 } from './levels/StormV6.ts';
import { tides } from './levels/Tides.ts';
import { tidesV6 } from './levels/TidesV6.ts';
import type { AuthoredLevel, CourseLevel } from './levels/Types.ts';

export type { CourseLevel } from './levels/Types.ts';
export { platformTop, surfaceAt, slope } from './levels/Builders.ts';
export { hubLevel } from './levels/Hub.ts';

// Les versions 6 se jouent par ?level=jardins6, marees6, orage6 ; elles gardent la fiche (titre, thème, tempo) du monde.
const V6: Readonly<Record<string, () => AuthoredLevel>> = Object.freeze({
    jardins6: gardensV6,
    marees6: tidesV6,
    orage6: stormV6,
});
const V5: Readonly<Record<string, () => AuthoredLevel>> = Object.freeze({
    marees: tides,
    orage: storm,
    jardins: gardens,
});

export function courseLevel(id: string, seed = 20261002): CourseLevel {
    if (isScore(id)) return scoreLevel(id);
    const v6 = V6[id];
    const experience = getExperience(v6 ? id.slice(0, -1) : id);
    const authored = v6 ? v6() : (V5[experience.id] ?? gardens)();
    const level: CourseLevel = {
        ...authored,
        id: v6 ? id : experience.id,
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
    const medals = LEVEL_MEDALS[id] ?? LEVEL_MEDALS[experience.id];
    if (medals) level.medals = medals;
    return level;
}
