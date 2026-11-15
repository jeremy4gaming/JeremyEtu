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

// La galerie joue les versions 6 (composées au curseur, voir levels/Draft.ts). Les versions 5 restent jouables par
// adresse directe (`?level=jardins5`, `marees5`, `orage5`) ; `jardins6`, `marees6`, `orage6` restent des alias.
const CURRENT: Readonly<Record<string, () => AuthoredLevel>> = Object.freeze({
    jardins: gardensV6,
    marees: tidesV6,
    orage: stormV6,
});
const LEGACY: Readonly<Record<string, () => AuthoredLevel>> = Object.freeze({
    jardins: gardens,
    marees: tides,
    orage: storm,
});
const VERSIONED = /^(jardins|marees|orage)([56])$/;

export function courseLevel(id: string, seed = 20261002): CourseLevel {
    if (isScore(id)) return scoreLevel(id);
    const versioned = VERSIONED.exec(id);
    const legacy = versioned?.[2] === '5';
    const experience = getExperience(versioned?.[1] ?? id);
    const authored = ((legacy ? LEGACY : CURRENT)[experience.id] ?? gardensV6)();
    const levelId = legacy ? id : experience.id;
    const level: CourseLevel = {
        ...authored,
        id: levelId,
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
    const medals = LEVEL_MEDALS[levelId];
    if (medals) level.medals = medals;
    return level;
}
