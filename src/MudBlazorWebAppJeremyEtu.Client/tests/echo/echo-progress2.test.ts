import test from 'node:test';
import assert from 'node:assert/strict';
import {
    blankProgress,
    cupFor,
    isUnlocked,
    loadProgress,
    recordResult,
    saveProgress,
    totalRescued,
} from '../../Scripts/echo/game/Progress.ts';
import { arena, foeAt, run } from './echo-game-helpers.ts';

void test('cupFor: bronze at 50 %, silver at 75 %, gold at 95 %', () => {
    assert.deepEqual(
        [0, 49, 50, 74, 75, 94, 95, 100].map((n) => cupFor(n, 100)),
        [0, 0, 1, 1, 2, 2, 3, 3]
    );
    assert.equal(cupFor(5, 0), 0);
});

void test('rescued cages and the best cup accumulate across runs, and survive a reload', () => {
    const memory = new Map<string, string>();
    const storage = {
        getItem: (k: string) => memory.get(k) ?? null,
        setItem: (k: string, v: string) => memory.set(k, v),
    };
    const progress = blankProgress();
    recordResult(progress, 'jardins', { rescued: ['a', 'b'], shards: 60, shardTotal: 100 });
    recordResult(progress, 'jardins', { rescued: ['b', 'c'], shards: 40, shardTotal: 100 });
    assert.deepEqual(progress.levels['jardins']?.rescued, ['a', 'b', 'c']);
    assert.equal(progress.levels['jardins']?.cup, 1, 'the best cup is kept');
    saveProgress(progress, storage);
    const back = loadProgress(storage);
    assert.equal(totalRescued(back), 3);
    assert.equal(back.levels['jardins']?.cup, 1);
});

void test('an old save without the new fields still loads', () => {
    const storage = { getItem: () => JSON.stringify({ levels: { jardins: { best: { wins: 1 }, stars: 2 } } }) };
    const progress = loadProgress(storage);
    assert.deepEqual(progress.levels['jardins']?.rescued, []);
    assert.equal(progress.levels['jardins']?.cup, 0);
    assert.equal(progress.levels['jardins']?.stars, 2);
});

void test('unlock rules: Marées after Jardins, Orage after Marées and 8 cages, cadences after their world', () => {
    const progress = blankProgress();
    assert.ok(isUnlocked(progress, 'jardins'));
    assert.ok(!isUnlocked(progress, 'marees'));
    recordResult(progress, 'jardins', {});
    assert.ok(isUnlocked(progress, 'marees'));
    assert.ok(isUnlocked(progress, 'cadence-aube'));
    assert.ok(!isUnlocked(progress, 'cadence-cuivre'));
    recordResult(progress, 'marees', { rescued: ['1', '2', '3', '4', '5', '6', '7'] });
    assert.ok(!isUnlocked(progress, 'orage'), 'seven cages are not enough');
    recordResult(progress, 'marees', { rescued: ['8'] });
    assert.ok(isUnlocked(progress, 'orage'));
});

void test('opening a cage records its id in the run', () => {
    const state = arena();
    foeAt(state, 14, 'cage-1', 'cage');
    state.player.x = 12.4;
    state.player.facing = 1;
    run(state, 0.4, (_, i) => ({ attackPressed: i === 0 }));
    assert.deepEqual(state.rescued, ['cage-1']);
});

void test('dying returns the shards picked up since the last checkpoint, and only those', () => {
    const state = arena();
    state.level.checkpoints = [
        { x: 0, y: 0 },
        { x: 30, y: 0 },
    ];
    state.level.pickups = [
        { id: 'before', x: 12, y: 1, kind: 'shard' },
        { id: 'after', x: 34, y: 1, kind: 'shard' },
    ];
    state.player.x = 11;
    run(state, 0.6, () => ({ x: 1 }));
    state.player.x = 31;
    state.player.grounded = true;
    run(state, 0.2, () => ({}));
    state.player.x = 33.5;
    run(state, 0.3, () => ({ x: 1 }));
    assert.equal(state.shards, 2);
    state.player.health = 1;
    state.level.hazards = [{ x: state.player.x - 1, y: 0, w: 3, h: 3 }];
    run(state, 0.1, () => ({}));
    assert.equal(state.deaths, 1);
    assert.equal(state.shards, 1, 'the shard past the checkpoint is back');
    assert.ok(state.level.pickups[1] && !state.level.pickups[1].collected);
    assert.ok(state.level.pickups[0]?.collected, 'the one before the checkpoint is kept');
});
