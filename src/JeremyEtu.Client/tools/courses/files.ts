// The courses of the game, as the server reads them.
import { readFile, readdir } from 'node:fs/promises';
import type { LevelData } from '../../Scripts/immersive/course.ts';

const folder = new URL('../../../JeremyEtu/App_Data/levels/immersive/', import.meta.url);

export const fileOf = (id: string) => new URL(`${id}.json`, folder);

/** One object per line: a change of a course can be read in its history. */
export function toText({ objects, ...course }: LevelData) {
    const line = (value: object) =>
        Object.entries(value)
            .map(([name, field]) => `${JSON.stringify(name)}: ${JSON.stringify(field)}`)
            .join(', ');
    return `{
  ${line(course)},
  "objects": [
${objects.map((object) => `    { ${line(object)} }`).join(',\n')}
  ]
}
`;
}

export async function readLevels() {
    const files = (await readdir(folder)).toSorted();
    return Promise.all(
        files.map(async (file) => JSON.parse(await readFile(new URL(file, folder), 'utf8')) as LevelData)
    );
}
