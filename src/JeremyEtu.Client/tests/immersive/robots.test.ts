import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { STEP, playRun } from '../../Scripts/immersive/gameplay.ts';
import { hasActiveRival } from '../../Scripts/immersive/presence.ts';
import type { RemotePlayers } from '../../Scripts/immersive/presence.ts';
import { progressPercent } from '../../Scripts/immersive/progress.ts';
import { planRobot, robotPose } from '../../Scripts/immersive/robots.ts';
import { findJumps } from '../../Scripts/immersive/search.ts';
import { required } from '../../Scripts/shared/required.ts';
import { toCourse } from '../../Scripts/immersive/course.ts';
import { levels } from '../../tools/courses.ts';

const pose = () => ({ x: 0, y: 0, rotation: 0, gravityDirection: 1 });
const first = () => toCourse(required(levels[0], 'level'));

void test('every course can be finished with the physics of the player', () => {
    assert.ok(levels.length >= 18);
    for (const level of levels) {
        const { finished } = findJumps({ ...toCourse(level), reach: 0.6 });
        assert.ok(finished, `${level.metadata.id} cannot be finished`);
    }
});

void test('a robot that gives up falls after the announced share of the course, never before', () => {
    for (const level of levels) {
        const course = toCourse(level);
        for (const giveUpAt of [0.38, 0.7]) {
            const path = planRobot({ ...course, reach: giveUpAt === 0.7 ? 1.8 : 3, giveUpAt });
            const end = pose();
            assert.equal(robotPose(path, 1e6, end), false);
            assert.equal(path.finished, false, level.metadata.id);
            assert.ok(end.x / course.length > giveUpAt - 0.02, `${level.metadata.id}: ${end.x}`);
        }
    }
});

void test('a robot runs up behind the line, then moves without jumps in time', () => {
    const path = planRobot({ ...first(), reach: 0.6 });
    const at = pose();
    assert.equal(robotPose(path, -0.4, at), true);
    assert.ok(Math.abs(at.x + 3.4) < 1e-6);
    let previous = at.x;
    for (let time = -0.39; time < 20; time += 0.007) {
        robotPose(path, time, at);
        assert.ok(at.x >= previous && at.x - previous < 0.2);
        previous = at.x;
    }
});

void test('the search tells every try, each one starting where a choice was left', () => {
    const tries: { from: number; to: number; crashed: boolean }[] = [];
    const course = toCourse(
        required(
            levels.find(({ metadata }) => metadata.id === 'storm-rush'),
            'level'
        )
    );
    const { finished } = findJumps({
        ...course,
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
        races: { course: string; jumps: number[]; steps: number; x: number; y: number; percentage: number }[];
    };
    assert.deepEqual(new Set(races.map(({ course }) => course)), new Set(levels.map(({ metadata }) => metadata.id)));
    for (const { course: id, jumps, steps, x, y, percentage } of races) {
        const course = toCourse(
            required(
                levels.find(({ metadata }) => metadata.id === id),
                id
            )
        );
        const run = playRun(course, jumps);
        assert.deepEqual(
            [run.steps, run.physics.x, run.physics.y, progressPercent(run.physics.x, course.length)],
            [steps, x, y, percentage],
            id
        );
        assert.ok(steps * STEP < 90, id);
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
