import test from 'node:test';
import assert from 'node:assert/strict';
import { CAMERA, cameraGoal, easeZoom, zoneAt } from '../../Scripts/echo/game/worldview/CameraRules.ts';
import { arena, bossArena, run } from './echo-game-helpers.ts';

void test('with no zone and nothing special the goal is the default framing', () => {
    const state = arena();
    const goal = cameraGoal(state);
    assert.equal(goal.zoom, 1);
    assert.equal(goal.lift, 0);
    assert.equal(goal.lead, CAMERA.lead);
    assert.equal(goal.lockY, undefined);
});

void test('a zone applies only to its own interval', () => {
    const state = arena();
    state.level.cameras = [{ from: 10, to: 20, zoom: 1.4, lift: 1, lead: 0.3, lockY: 5, blend: 0.4 }];
    state.player.x = 15;
    const inside = cameraGoal(state);
    assert.deepEqual([inside.zoom, inside.lift, inside.lead, inside.lockY, inside.blend], [1.4, 1, 0.3, 5, 0.4]);
    state.player.x = 20;
    assert.equal(cameraGoal(state).zoom, 1, 'the end of a zone is exclusive');
    state.player.x = 9.9;
    assert.equal(zoneAt(state.level, state.player.x), undefined);
});

void test('a boss in range zooms out and frames the middle between the player and the boss', () => {
    const { state, boss } = bossArena();
    run(state, 0.02);
    const goal = cameraGoal(state);
    assert.ok(goal.zoom >= CAMERA.bossZoom);
    assert.equal(goal.focusX, (state.player.x + boss.x) / 2);
});

void test('a defeated or distant boss no longer steers the camera', () => {
    const { state, boss } = bossArena();
    run(state, 0.02);
    boss.x = state.player.x + CAMERA.bossRange + 5;
    assert.equal(cameraGoal(state).focusX, undefined);
    boss.x = state.player.x + 5;
    boss.alive = false;
    assert.equal(cameraGoal(state).focusX, undefined);
});

void test('a chase zooms out and looks less ahead', () => {
    const state = arena();
    state.chase = { id: 'c', x: 0, speed: 8, from: 0, to: 50 };
    const goal = cameraGoal(state);
    assert.ok(goal.zoom >= CAMERA.chaseZoom);
    assert.ok(goal.lead <= CAMERA.chaseLead);
});

void test('a long fall lowers the frame, but a locked zone keeps its height', () => {
    const state = arena();
    assert.equal(cameraGoal(state, 0.1).lift, 0);
    assert.equal(cameraGoal(state, 0.5).lift, CAMERA.fallLift);
    state.level.cameras = [{ from: 0, to: 80, lockY: 3 }];
    assert.equal(cameraGoal(state, 0.5).lift, 0);
    assert.equal(cameraGoal(state, 0.5).lockY, 3);
});

void test('the zoom eases toward its goal, never overshoots, and jumps in reduced motion', () => {
    let zoom = 1;
    for (let i = 0; i < 600; i++) {
        zoom = easeZoom(zoom, 1.5, 0.8, 1 / 60, false);
        assert.ok(zoom <= 1.5 + 1e-9);
    }
    assert.ok(Math.abs(zoom - 1.5) < 0.01);
    assert.equal(easeZoom(1, 1.5, 0.8, 1 / 60, true), 1.5);
    assert.ok(easeZoom(1, 1.5, 0.8, 1 / 60, false) < 1.02, 'a single frame moves only a little');
});

void test('the simulation is unaffected by camera data', () => {
    const plain = arena();
    const zoned = arena();
    zoned.level.cameras = [{ from: 0, to: 80, zoom: 1.5 }];
    run(plain, 2, () => ({ x: 1 }));
    run(zoned, 2, () => ({ x: 1 }));
    assert.equal(plain.player.x, zoned.player.x);
});
