import test from 'node:test';
import assert from 'node:assert/strict';
import { rewrite } from '../tools/journey-versions.mjs';

test('every Journey module import carries its current content hash (run tools/journey-versions.mjs)', () => {
    assert.deepEqual(rewrite({ check: true }), []);
});
