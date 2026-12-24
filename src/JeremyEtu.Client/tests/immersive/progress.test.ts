import assert from 'node:assert/strict';
import { test } from 'node:test';
import { progressPercent } from '../../Scripts/immersive/progress.ts';

void test('progress is clamped between 0 and 100 and never divides by zero', () => {
    assert.equal(progressPercent(0, 100), 0);
    assert.equal(progressPercent(50, 100), 50);
    assert.equal(progressPercent(500, 100), 100);
    assert.equal(progressPercent(5, 0), 100);
});
