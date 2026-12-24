// The 18 courses of the game, as the server gives them.
import { readdir, readFile } from 'node:fs/promises';
import type { LevelData } from '../Scripts/immersive/course.ts';

const folder = new URL('../../JeremyEtu/App_Data/levels/immersive/', import.meta.url);

export const levels = await Promise.all(
    (await readdir(folder))
        .sort()
        .map(async (file) => JSON.parse(await readFile(new URL(file, folder), 'utf8')) as LevelData)
);
