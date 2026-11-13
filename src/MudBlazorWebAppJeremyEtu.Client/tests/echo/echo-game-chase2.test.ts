import test from 'node:test';
import assert from 'node:assert/strict';
import { MOVES } from '../../Scripts/echo/game/Simulation.ts';
import { arena, run } from './echo-game-helpers.ts';
import type { Platform } from '../../Scripts/echo/game/Simulation.ts';

function chase(extra: Partial<NonNullable<ReturnType<typeof arena>['level']['chases']>[number]> = {}) {
    const state = arena();
    state.level.chases = [{ id: 'c', from: 5, to: 70, speed: 8, lead: 8, ...extra }];
    state.player.x = 6;
    return state;
}

void test('a plain chase keeps a constant speed', () => {
    const state = chase({ lead: 40 });
    run(state, 1, () => ({}));
    assert.equal(state.chase?.speed, 8);
});

void test('a rubber chase accelerates when the player is far ahead and eases off when close', () => {
    const far = chase({ rubber: true, lead: 30 });
    run(far, 0.1, () => ({}));
    assert.ok(Math.abs((far.chase?.speed ?? 0) - 8 * MOVES.chase.farBoost) < 1e-9, 'far ahead: faster');
    const near = chase({ rubber: true, lead: 1 });
    run(near, 0.05, () => ({}));
    assert.ok(Math.abs((near.chase?.speed ?? 0) - 8 * MOVES.chase.nearSlow) < 1e-9, 'close behind: slower');
    const mid = chase({ rubber: true, lead: 8 });
    run(mid, 0.05, () => ({}));
    assert.equal(mid.chase?.speed, 8, 'in between: unchanged');
});

void test('the rubber band keeps a running player ahead', () => {
    const runner = chase({ rubber: true });
    run(runner, 14, () => ({ x: 1, run: true }));
    assert.equal(runner.deaths, 0);
});

void test('a player who stands still is caught even with the rubber band', () => {
    const idle = chase({ rubber: true });
    run(idle, 6, () => ({}));
    assert.ok(idle.deaths >= 1);
});

void test('a vertical chase rises and catches a player who stays low', () => {
    const state = arena();
    state.level.chases = [{ id: 'flood', from: 5, to: 40, speed: 3, lead: 2, axis: 'y' }];
    state.level.platforms.push({ id: 'high', x: 6, y: 9.6, w: 20, h: 0.4, kind: 'ground' } satisfies Platform);
    state.player.x = 10;
    run(state, 0.1, () => ({}));
    assert.equal(state.chase?.axis, 'y');
    assert.ok((state.chase?.x ?? 99) < 0, 'it starts below the player');
    run(state, 4, () => ({}));
    assert.ok(state.deaths >= 1, 'the rising danger reaches a player who did not climb');
});

void test('a vertical chase lets a climbing player escape', () => {
    const state = arena();
    state.level.chases = [{ id: 'flood', from: 5, to: 40, speed: 0.3, lead: 2, axis: 'y' }];
    state.player.x = 10;
    run(state, 3, () => ({ x: 1 }));
    assert.equal(state.deaths, 0, 'a slow rise does not catch a moving player in this short time');
});

void test('planks behind a chase break, and a respawn restores them', () => {
    const state = chase({ breaks: true, speed: 10 });
    const plank: Platform = { id: 'p', x: 12, y: 0.6, w: 3, h: 0.4, kind: 'plank' };
    state.level.platforms.push(plank);
    state.level.checkpoints = [{ x: 0, y: 0 }];
    state.player.x = 40;
    state.chase = { id: 'c', x: 0, speed: 10, from: 5, to: 70 };
    const events = run(state, 1.6, () => ({}));
    assert.ok(events.some((e) => e.type === 'chase-break'));
    assert.equal(plank.broken, true);
    state.chase = { id: 'c', x: 45, speed: 10, from: 5, to: 70 };
    run(state, 0.5, () => ({}));
    assert.ok(state.deaths >= 1, 'caught');
    assert.equal(plank.broken, false, 'the respawn restores it');
    assert.equal(plank.chased, false);
});

void test('ground never breaks behind a chase', () => {
    const state = chase({ breaks: true, speed: 10 });
    state.player.x = 40;
    state.chase = { id: 'c', x: 20, speed: 10, from: 5, to: 70 };
    run(state, 0.5, () => ({}));
    assert.ok(state.level.platforms.every((p) => !p.broken));
});
