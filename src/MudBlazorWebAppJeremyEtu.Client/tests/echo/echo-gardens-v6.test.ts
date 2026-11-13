import test from 'node:test';
import assert from 'node:assert/strict';
import { courseLevel } from '../../Scripts/echo/game/Levels.ts';
import { createSimulation, stepSimulation } from '../../Scripts/echo/game/Simulation.ts';
import { lintLevel } from '../../Scripts/echo/game/levels/Lint.ts';
import { landingBot } from './echo-game-bots.ts';

// Jardins v6 (version grise, `?level=jardins6`) : l'élan végétal. Ces tests tiennent la formule : pentes, lianes,
// parois, poursuite élastique, boss, et un chemin principal que le robot finit sans les nouveaux verbes.
void test('jardins6 has no blocking lint issue and its pacing warnings do not grow', () => {
    const issues = lintLevel(courseLevel('jardins6'));
    assert.deepEqual(
        issues.filter((i) => i.severity === 'error'),
        []
    );
    assert.ok(issues.filter((i) => i.severity === 'warn').length <= 19, 'pacing warnings (baseline 19)');
});

void test('jardins6 is built from the new bricks', () => {
    const level = courseLevel('jardins6');
    assert.ok(level.length > 550, 'a long level');
    assert.ok(level.platforms.filter((p) => p.rise).length >= 8, 'real slopes');
    assert.ok((level.ropes ?? []).length >= 3, 'three ropes to chain');
    assert.ok(level.platforms.filter((p) => p.runnable).length >= 2, 'marked walls');
    assert.ok(
        level.enemies.some((e) => e.kind === 'gardien'),
        'a boss'
    );
    assert.ok(level.enemies.filter((e) => e.kind === 'cage').length >= 2, 'cages');
    assert.ok(
        level.chases?.some((c) => c.rubber && c.breaks),
        'an elastic chase that breaks the scenery'
    );
    assert.ok((level.cameras ?? []).length >= 2, 'authored camera zones');
    assert.deepEqual(
        level.pickups
            .filter((p) => p.kind === 'letter')
            .map((p) => p.letter)
            .sort((a, b) => (a ?? '').localeCompare(b ?? '')),
        ['E', 'I', 'L', 'S']
    );
    assert.equal(level.pickups.filter((p) => p.kind === 'memory').length, 3);
});

void test('the main route is finishable without a death by the reference robot', () => {
    const state = createSimulation(courseLevel('jardins6'));
    for (let i = 0; i < 120 * 200 && !state.finished; i++) stepSimulation(state, landingBot(state));
    assert.ok(state.finished, 'reaches the arch');
    assert.equal(state.deaths, 0);
    assert.ok(state.time < 140, `finishes in ${state.time.toFixed(0)} s`);
});

void test('jardins6 does not disturb the three authored courses', () => {
    for (const id of ['jardins', 'marees', 'orage']) {
        assert.equal(courseLevel(id).id, id);
        assert.ok(!courseLevel(id).platforms.some((p) => p.rise));
    }
    assert.equal(courseLevel('jardins6').id, 'jardins6');
    assert.equal(courseLevel('jardins6').theme, 'jardins');
});
