import test from 'node:test';
import assert from 'node:assert/strict';
import { arena, run } from './echo-game-helpers.ts';
import { DOOR_COOLDOWN, roomAt } from '../../Scripts/echo/game/simulation/Rooms.ts';
import type { Platform } from '../../Scripts/echo/game/Simulation.ts';

// Niveau de 72 m ; une salle de 30 m à x=300 ; une porte d'entrée en x=20, une de sortie dans la salle.
function withRoom() {
    const state = arena();
    state.level.platforms.push({ id: 'room-floor', x: 295, y: -8, w: 40, h: 8, kind: 'ground' } satisfies Platform);
    state.level.rooms = [{ id: 'cave', from: 300, to: 330 }];
    state.level.doors = [
        { id: 'in', x: 20, y: 0, w: 1.2, h: 2, to: 'cave-in' },
        { id: 'cave-in', x: 302, y: 0, w: 1.2, h: 2, to: 'in-out' },
        { id: 'cave-out', x: 328, y: 0, w: 1.2, h: 2, to: 'out' },
        { id: 'out', x: 40, y: 0, w: 1.2, h: 2, to: 'cave-out' },
        { id: 'in-out', x: 20, y: 0, w: 1.2, h: 2, to: 'cave-in' },
    ];
    // The entry door leads in; the cave's own door leads back to the same spot.
    state.level.doors[0] = { id: 'in', x: 20, y: 0, w: 1.2, h: 2, to: 'cave-in' };
    state.level.doors[1] = { id: 'cave-in', x: 302, y: 0, w: 1.2, h: 2, to: 'in' };
    state.level.doors.length = 2;
    state.level.checkpoints = [
        { x: 2, y: 0 },
        { x: 60, y: 0 },
    ];
    return state;
}

void test('touching a door on the ground leads to its twin and back', () => {
    const state = withRoom();
    state.player.x = 18;
    const events = run(state, 0.8, () => ({ x: 1, y: -1 }));
    assert.ok(events.some((e) => e.type === 'door'));
    assert.equal(state.room, 'cave');
    assert.ok(state.player.x > 299 && state.player.x < 331);
    assert.deepEqual(state.roomReturn, { x: 20.6, y: 0 });
});

void test('walking back into the cave door returns to the level after the cooldown', () => {
    const state = withRoom();
    state.player.x = 18;
    run(state, 0.8, () => ({ x: 1, y: -1 }));
    run(state, DOOR_COOLDOWN + 0.2, () => ({}));
    assert.equal(state.room, 'cave', 'standing on the arrival door does not bounce back during the cooldown');
    state.player.x = 302;
    run(state, 0.3, () => ({ y: -1 }));
    assert.equal(state.room, null, 'came out again');
    assert.ok(state.player.x < 100);
});

void test('in a room, checkpoints, chapters and the finish are switched off', () => {
    const state = withRoom();
    state.level.length = 40;
    state.level.events = [
        { x: 0, text: 'a', hint: '' },
        { x: 100, text: 'b', hint: '' },
    ];
    state.player.x = 18;
    run(state, 0.8, () => ({ x: 1, y: -1 }));
    run(state, 1, () => ({}));
    assert.equal(state.checkpointIndex, 0, 'no checkpoint reached from inside the room');
    assert.ok(!state.finished, 'x is beyond the level length yet the level is not finished');
    assert.ok(state.chapter <= 0);
});

void test('the player is held between the walls of the room', () => {
    const state = withRoom();
    state.player.x = 18;
    run(state, 0.8, () => ({ x: 1, y: -1 }));
    run(state, 0.8, () => ({}));
    run(state, 4, () => ({ x: 1 }));
    assert.ok(state.player.x <= 330 && state.player.x > 320);
    state.level.doors = [];
    run(state, 8, () => ({ x: -1 }));
    assert.ok(state.player.x >= 300, 'the left wall holds too');
});

void test('dying in a room sends the player back to the door they came through', () => {
    const state = withRoom();
    state.player.x = 18;
    run(state, 0.8, () => ({ x: 1, y: -1 }));
    run(state, 0.8, () => ({}));
    state.player.health = 1;
    state.level.hazards = [{ x: state.player.x - 1, y: 0, w: 3, h: 3 }];
    run(state, 0.1, () => ({}));
    assert.equal(state.deaths, 1);
    assert.equal(state.room, null);
    assert.ok(Math.abs(state.player.x - 20.6) < 0.1, `respawned at the door (${state.player.x})`);
});

void test('roomAt finds the room containing an x', () => {
    const state = withRoom();
    assert.equal(roomAt(state, 310)?.id, 'cave');
    assert.equal(roomAt(state, 10), undefined);
});

void test('walking through a door without pressing Up does nothing', () => {
    const state = withRoom();
    state.player.x = 18;
    run(state, 1.2, () => ({ x: 1 }));
    assert.equal(state.room, null);
    assert.ok(state.player.x > 22, 'walked past the door');
});
