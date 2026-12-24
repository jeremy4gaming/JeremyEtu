// The landscapes of Horizons, as the files that the server imports.
import { readFile } from 'node:fs/promises';
import { LEVEL_IDS } from '../../../Scripts/journey/meta/catalog.ts';
import type { JourneyLevel } from '../../../Scripts/journey/runtime/state.ts';

export const levelFolder = new URL('../../../../JeremyEtu/App_Data/levels/journey/', import.meta.url);

export const levelIds = Object.values(LEVEL_IDS);

export const readLevel = async (id: string): Promise<JourneyLevel> =>
    JSON.parse(await readFile(new URL(`${id}.json`, levelFolder), 'utf8'));
