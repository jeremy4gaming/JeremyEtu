import test from 'node:test';
import assert from 'node:assert/strict';
import { arena, run } from './echo-game-helpers.ts';
import { createSimulation } from '../../Scripts/echo/game/Simulation.ts';
import { courseLevel } from '../../Scripts/echo/game/Levels.ts';

void test('checkpoints follow the order of the list, not x: a zigzag level can go back to a smaller x', () => {
    const state = arena();
    state.level.platforms.push(
        { id: 'high', x: 0, y: 5, w: 20, h: 0.4, kind: 'ground' } // second floor above the first
    );
    state.level.checkpoints = [
        { x: 2, y: 0 },
        { x: 30, y: 0 },
        { x: 6, y: 5.4, zone: { w: 4, h: 3 } }, // after the climb, back at a smaller x
    ];
    state.checkpointIndex = 0;
    state.player.x = 30;
    run(state, 0.05);
    assert.equal(state.checkpointIndex, 1);
    state.player.x = 6;
    state.player.y = 5.4;
    state.player.grounded = true;
    state.player.vy = 0;
    run(state, 0.05);
    assert.equal(state.checkpointIndex, 2, 'a later checkpoint at a smaller x is reached');
    assert.equal(state.checkpoint.y, 5.4);
});

void test('a checkpoint zone does not trigger from the floor below', () => {
    const state = arena();
    state.level.checkpoints = [
        { x: 2, y: 0 },
        { x: 20, y: 6, zone: { w: 4, h: 3 } },
    ];
    state.checkpointIndex = 0;
    state.player.x = 20;
    run(state, 0.1);
    assert.equal(state.checkpointIndex, 0, 'standing under the zone does not count');
});

void test('without a zone a checkpoint keeps its original rule: reached past its x', () => {
    const state = arena();
    state.level.checkpoints = [
        { x: 2, y: 0 },
        { x: 10, y: 0 },
    ];
    state.checkpointIndex = 0;
    state.player.x = 9;
    run(state, 0.05);
    assert.equal(state.checkpointIndex, 0);
    state.player.x = 11;
    run(state, 0.05);
    assert.equal(state.checkpointIndex, 1);
});

void test('a local pit sets its own death line, elsewhere it stays at -9', () => {
    const state = arena();
    state.level.platforms = [{ id: 'g', x: -8, y: -8, w: 10, h: 8, kind: 'ground' }];
    state.level.pits = [{ from: 10, to: 30, y: -30 }];
    state.level.checkpoints = [{ x: 0, y: 0 }];
    state.player.x = 15;
    state.player.y = 0;
    state.player.grounded = false;
    run(state, 1.5);
    assert.equal(state.deaths, 0, 'still falling inside the pit zone');
    assert.ok(state.player.y < -9);
    const elsewhere = arena();
    elsewhere.level.platforms = [{ id: 'g', x: -8, y: -8, w: 10, h: 8, kind: 'ground' }];
    elsewhere.player.x = 15;
    elsewhere.player.y = 0;
    elsewhere.player.grounded = false;
    run(elsewhere, 1.5);
    assert.equal(elsewhere.deaths, 1, 'outside a pit the default line applies');
});

void test('a finish zone ends the level there, not at the end of the length', () => {
    const state = arena();
    state.level.finish = { x: 20, y: 0, w: 3, h: 4 };
    state.level.length = 200;
    state.player.x = 19;
    run(state, 0.6, () => ({ x: 1 }));
    assert.ok(state.finished);
    assert.ok(state.player.x < 30);
    const plain = arena();
    plain.level.length = 200;
    plain.player.x = 19;
    run(plain, 0.6, () => ({ x: 1 }));
    assert.ok(!plain.finished);
});

void test('the courses start at the same checkpoint index as before', () => {
    for (const id of ['jardins', 'marees', 'orage']) {
        const state = createSimulation(courseLevel(id));
        assert.equal(state.checkpointIndex, 0, id);
        assert.equal(state.checkpoint.x, 3);
    }
});
