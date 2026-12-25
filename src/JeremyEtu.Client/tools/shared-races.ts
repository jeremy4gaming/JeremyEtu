// Writes tests/shared/races.json (npm run races:write): for each course, a run that finishes, the same one with a press
// missing and one without any press, with the place where each of them ends. The tests of the game and those of the
// server both play these runs, so the two versions of the rules cannot drift apart.
import { mkdir, writeFile } from 'node:fs/promises';
import { toCourse } from '../Scripts/immersive/course.ts';
import { playRun } from '../Scripts/immersive/gameplay.ts';
import { progressPercent } from '../Scripts/immersive/progress.ts';
import { findRun } from '../Scripts/immersive/search.ts';
import { readLevels } from './courses/files.ts';

const races = (await readLevels()).flatMap((level) => {
    const course = toCourse(level);
    const { button } = findRun({ course, reach: 0.6 });
    // Each press goes with its release.
    const middle = 2 * Math.floor(button.length / 4);
    return [button, button.toSpliced(middle, 2), []].map((tried) => {
        const { steps, finished, physics } = playRun(course, tried);
        const { x, y } = physics;
        const percentage = progressPercent(x, course.length);
        return { course: level.id, button: tried, steps, finished, x, y, percentage };
    });
});

const folder = new URL('../../../tests/shared/', import.meta.url);
await mkdir(folder, { recursive: true });
const lines = races.map((race) => `    ${JSON.stringify(race)}`).join(',\n');
await writeFile(new URL('races.json', folder), `{\n  "races": [\n${lines}\n  ]\n}\n`);
console.log(`${races.length} runs`);
