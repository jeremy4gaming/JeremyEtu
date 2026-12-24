// Writes tests/shared/races.json (npm run races:write): for each course, a run that finishes, the same one with a
// jump missing and one without any jump, with the place where each of them ends. The tests of the game and those of
// the server both play these runs, so the two versions of the rules cannot drift apart.
import { mkdir, writeFile } from 'node:fs/promises';
import { toCourse } from '../Scripts/immersive/course.ts';
import { playRun } from '../Scripts/immersive/gameplay.ts';
import { progressPercent } from '../Scripts/immersive/progress.ts';
import { findJumps } from '../Scripts/immersive/search.ts';
import { levels } from '../tests/immersive/courses.ts';

const races = levels.flatMap((level) => {
    const course = toCourse(level);
    const { jumps } = findJumps({ ...course, reach: 0.6 });
    const middle = Math.floor(jumps.length / 2);
    return [jumps, jumps.toSpliced(middle, 1), []].map((tried) => {
        const { steps, finished, physics } = playRun(course, tried);
        const { x, y } = physics;
        const percentage = progressPercent(x, course.length);
        return { course: level.metadata.id, jumps: tried, steps, finished, x, y, percentage };
    });
});

const folder = new URL('../../../tests/shared/', import.meta.url);
await mkdir(folder, { recursive: true });
const lines = races.map((race) => `    ${JSON.stringify(race)}`).join(',\n');
await writeFile(new URL('races.json', folder), `{\n  "races": [\n${lines}\n  ]\n}\n`);
console.log(`${races.length} runs`);
