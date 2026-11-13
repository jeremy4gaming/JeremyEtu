import test from 'node:test';
import assert from 'node:assert/strict';
import { PLAYER, MOVES } from '../../Scripts/echo/game/Simulation.ts';
import { arena, foeAt, must, run } from './echo-game-helpers.ts';
import type { Platform } from '../../Scripts/echo/game/Simulation.ts';

const roof = (x: number, bottom: number, width = 8): Platform => ({
    id: `roof-${x}`,
    x,
    y: bottom,
    w: width,
    h: 1,
    kind: 'plank',
});

void test('sliding needs speed and ground: it does not start from a stand', () => {
    const state = arena();
    run(state, 0.3, () => ({ downHeld: true }));
    assert.equal(state.player.sliding, 0);
    assert.equal(state.player.height, PLAYER.height);
});

void test('sliding shrinks the body, boosts the run and ends on release', () => {
    const state = arena();
    run(state, 0.8, () => ({ x: 1, run: true }));
    const before = state.player.vx;
    const events = run(state, 0.05, () => ({ x: 1, run: true, downHeld: true }));
    assert.ok(events.some((e) => e.type === 'slide'));
    assert.equal(state.player.height, MOVES.slide.height);
    assert.ok(state.player.vx > before, 'the slide starts with a boost');
    run(state, 0.3, () => ({ x: 1, run: true }));
    assert.equal(state.player.height, PLAYER.height, 'standing again once the key is released');
});

void test('a slide passes under a low roof and does not stand up under it', () => {
    const state = arena(roof(14, 1.2, 12));
    state.player.x = 8;
    run(state, 0.6, () => ({ x: 1, run: true }));
    let blocked = false;
    run(state, 2, (s) => {
        // Hold the slide only until under the roof, then release: the body must stay low.
        if (s.player.x > 15 && s.player.x < 25 && s.player.height === PLAYER.height) blocked = true;
        return { x: 1, run: true, downHeld: s.player.x < 14.5 };
    });
    assert.ok(!blocked, 'never stands up inside the low passage');
    assert.ok(state.player.x > 26, 'comes out the other side');
    assert.equal(state.player.height, PLAYER.height, 'stands once clear');
});

void test('without the slide a low roof blocks the run', () => {
    const state = arena(roof(14, 1.2, 12));
    state.player.x = 8;
    run(state, 3, () => ({ x: 1, run: true }));
    assert.ok(state.player.x < 14.6, 'stopped at the roof');
});

void test('a slide knocks over a plain foe and only stuns an armoured one', () => {
    const plain = arena();
    const foe = foeAt(plain, 14, 'r1');
    plain.player.x = 2;
    run(plain, 0.8, () => ({ x: 1, run: true }));
    run(plain, 0.1, () => ({ x: 1, run: true, downHeld: true }));
    run(plain, 0.9, () => ({ x: 1, run: true, downHeld: true }));
    assert.ok(!foe.alive, 'foe knocked over');
    assert.equal(plain.player.health, 3, 'without taking damage');

    const armoured = arena();
    const shell = foeAt(armoured, 14, 'k1', 'carapace');
    armoured.player.x = 2;
    run(armoured, 0.8, () => ({ x: 1, run: true }));
    let bumped = false;
    run(armoured, 1, (s) => {
        if (s.player.vx < 0) bumped = true;
        return { x: 1, run: true, downHeld: true };
    });
    assert.ok(shell.alive, 'armour is not broken by a slide');
    assert.ok(bumped, 'the slide is repelled by the shell');
    assert.equal(armoured.player.health, 3, 'without taking damage');
    assert.ok(must(shell).hurtAt >= 0, 'the shell was stunned');
});

void test('a hit cancels the slide and restores the body', () => {
    const state = arena();
    run(state, 0.8, () => ({ x: 1, run: true }));
    run(state, 0.05, () => ({ x: 1, run: true, downHeld: true }));
    state.hitstop = 0;
    state.player.sliding = 0.5;
    state.player.height = MOVES.slide.height;
    state.player.health = 1;
    state.level.hazards = [{ x: state.player.x - 0.4, y: 0, w: 1, h: 1 }];
    run(state, 0.1, () => ({}));
    assert.equal(state.player.height, PLAYER.height);
    assert.equal(state.player.sliding, 0);
});
