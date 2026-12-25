import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { toCourse } from '../../Scripts/immersive/course.ts';
import { playRun } from '../../Scripts/immersive/gameplay.ts';
import { hasActiveRival } from '../../Scripts/immersive/presence.ts';
import type { RemotePlayers } from '../../Scripts/immersive/presence.ts';
import { progressPercent } from '../../Scripts/immersive/progress.ts';
import { isOver, planRobot, robotPose } from '../../Scripts/immersive/robots.ts';
import { findRun } from '../../Scripts/immersive/search.ts';
import { required } from '../../Scripts/shared/required.ts';
import { readLevels } from '../../tools/courses/files.ts';

const levels = await readLevels();
const courses = new Map(levels.map((level) => [level.id, toCourse(level)]));
const courseOf = (id: string) => required(courses.get(id), id);

void test('every course can be finished with the physics of the player', () => {
    assert.ok(courses.size >= 18);
    for (const [id, course] of courses) {
        const { finished } = findRun({ course, reach: 0.6 });
        assert.ok(finished, `${id} cannot be finished`);
    }
});

void test('a robot that gives up falls after the announced share of the course, never before', () => {
    for (const [id, course] of courses) {
        for (const [reach, giveUpAt] of [
            [0.9, 0.38],
            [0.75, 0.7],
        ] as const) {
            const path = planRobot({ course, reach, giveUpAt });
            assert.equal(path.finished, false, id);
            const end = robotPose(path, 1e6);
            assert.ok(end.x / course.length > giveUpAt - 0.02, `${id}: ${end.x}`);
        }
    }
});

void test('a robot runs up behind the line, then moves without jumps in time', () => {
    const path = planRobot({ course: courseOf('nebula-run'), reach: 0.6 });
    assert.ok(Math.abs(robotPose(path, -60).x + 4) < 1e-9);
    let previous = robotPose(path, -60).x;
    for (let step = -59.3; !isOver(path, step); step += 0.7) {
        const { x } = robotPose(path, step);
        assert.ok(x > previous && x - previous < 0.2);
        previous = x;
    }
});

void test('the search tells every try, each one starting where a choice was left', () => {
    const tries: { from: number; to: number; crashed: boolean }[] = [];
    const course = courseOf('storm-rush');
    const { finished } = findRun({
        course,
        reach: 0.6,
        onTry: (way, { alive, physics }) =>
            tries.push({ from: required(way[0], 'start')[0], to: physics.x, crashed: !alive }),
    });
    assert.ok(finished);
    assert.ok(tries.some(({ crashed }) => crashed));
    assert.ok(tries.every(({ from }) => from >= 0 && from < course.length));
    assert.ok(
        tries.every(({ to }, index) => to < course.length === index < tries.length - 1),
        'the last one is the good one'
    );
});

// The server plays the runs again in C# (Features/Immersive/RaceReplay.cs). Both sides are compared with this file,
// which holds the end of a run of each course to the last digit: npm run races:write after a change of the rules.
void test('the runs shared with the server are up to date', async () => {
    const shared = new URL('../../../../tests/shared/races.json', import.meta.url);
    const { races } = JSON.parse(await readFile(shared, 'utf8')) as {
        races: { course: string; button: number[]; steps: number; x: number; y: number; percentage: number }[];
    };
    assert.deepEqual(new Set(races.map(({ course }) => course)), new Set(courses.keys()));
    for (const { course: id, button, steps, x, y, percentage } of races) {
        const course = courseOf(id);
        const run = playRun(course, button);
        assert.deepEqual(
            [run.steps, run.physics.x, run.physics.y, progressPercent(run.physics.x, course.length)],
            [steps, x, y, percentage],
            `${id}: run npm run races:write`
        );
    }
});

void test('only a player who is running keeps the robots away', () => {
    const withPlayer = (presence: object) =>
        hasActiveRival(new Map([['a', { presence: { connectionId: 'a', ...presence } }]]) as unknown as RemotePlayers);
    assert.equal(hasActiveRival(new Map()), false);
    assert.equal(withPlayer({ isAlive: true, isPaused: false }), true);
    assert.equal(withPlayer({ isAlive: true, isPaused: true }), false);
    assert.equal(withPlayer({ isAlive: false, isPaused: false }), false);
    assert.equal(withPlayer({ isAlive: true, isPaused: false, isLevelComplete: true }), false);
});
