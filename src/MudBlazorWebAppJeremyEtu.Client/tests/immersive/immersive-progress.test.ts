import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isOutOfBounds, playLength, progressPercent, targetDurationSeconds } from '../../Scripts/immersive/progress.ts';

void test('progress is clamped between 0 and 100 and never divides by zero', () => {
    assert.equal(progressPercent(0, 100), 0);
    assert.equal(progressPercent(50, 100), 50);
    assert.equal(progressPercent(500, 100), 100);
    assert.equal(progressPercent(5, 0), 100);
});

void test('out-of-bounds limits are strict below -15 and above 20', () => {
    assert.equal(isOutOfBounds(-15), false);
    assert.equal(isOutOfBounds(-15.01), true);
    assert.equal(isOutOfBounds(20), false);
    assert.equal(isOutOfBounds(20.01), true);
});

void test('difficulty is clamped and the target duration stays within bounds', () => {
    assert.equal(targetDurationSeconds(0), targetDurationSeconds(1));
    assert.equal(targetDurationSeconds(99), targetDurationSeconds(10));
    assert.ok(targetDurationSeconds(10) <= 60);
});

void test('play length honours the authored length but respects min and max durations', () => {
    const short = playLength(1, 10, 1);
    const long = playLength(100000, 10, 1);
    assert.ok(short >= 10);
    assert.ok(long < 100000);
});
