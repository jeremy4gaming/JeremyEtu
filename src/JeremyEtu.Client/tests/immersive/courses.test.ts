import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import type { LevelData } from '../../Scripts/immersive/course.ts';
import { MODES } from '../../Scripts/immersive/gameplay.ts';
import { SONGS } from '../../Scripts/immersive/music/songs.ts';
import { check, compose } from '../../tools/courses/compose.ts';
import { fileOf, readLevels, toText } from '../../tools/courses/files.ts';
import { SCORES } from '../../tools/courses/scores.ts';

const levels = await readLevels();

void test('each course is the one of its score: its run finishes, each press can be early or late, its coins can be taken', async () => {
    assert.deepEqual(new Set(levels.map(({ id }) => id)), new Set(Object.keys(SONGS)));
    for (const { id } of levels) {
        const name = id as keyof typeof SONGS;
        const composed = compose(id, SCORES[name], SONGS[name]);
        check(composed);
        const file = await readFile(fileOf(id), 'utf8');
        assert.ok(file === toText(composed.level), `${id}: run npm run courses:write`);
    }
});

/** Objects of these types. */
const count = ({ objects }: LevelData, ...types: string[]) => objects.filter(({ type }) => types.includes(type)).length;

void test('the courses go from a few spikes to every vehicle', () => {
    const vehicles = Object.keys(MODES);
    for (const portal of vehicles)
        assert.ok(
            levels.some((level) => count(level, portal) > 0),
            portal
        );
    const portals = (level: LevelData) => count(level, ...vehicles, 'GravityPortal');
    const [easy, hard] = [levels.filter(({ difficulty }) => difficulty === 1), levels.filter((l) => l.difficulty >= 9)];
    assert.ok(easy.length > 0 && hard.length > 0);
    assert.ok(Math.max(...easy.map(portals)) < Math.min(...hard.map(portals)));
    for (const level of levels) assert.equal(count(level, 'BigCoin'), 3, level.id);
});
