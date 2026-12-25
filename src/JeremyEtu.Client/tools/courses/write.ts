// Composes every course from its score and writes its file (npm run courses:write), once its runs have been checked.
import { writeFile } from 'node:fs/promises';
import { SONGS } from '../../Scripts/immersive/music/songs.ts';
import { check, compose } from './compose.ts';
import { fileOf, toText } from './files.ts';
import { SCORES } from './scores.ts';

for (const [id, score] of Object.entries(SCORES)) {
    const composed = compose(id, score, SONGS[id as keyof typeof SONGS]);
    check(composed);
    await writeFile(fileOf(id), toText(composed.level));
    console.log(`${id}: ${composed.level.objects.length} objects`);
}
