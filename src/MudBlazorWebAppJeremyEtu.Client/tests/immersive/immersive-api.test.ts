import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authHeaders, buildScorePayload, scoreAccuracy } from '../../Scripts/immersive/api.ts';

void test('accuracy drops by five points per extra attempt and never goes below zero', () => {
    assert.equal(scoreAccuracy(1), 100);
    assert.equal(scoreAccuracy(3), 90);
    assert.equal(scoreAccuracy(100), 0);
});

void test('a guest score uses safe defaults and at least one star', () => {
    const payload = buildScorePayload({ profile: null, level: null, attempts: 1, progress: 40 });
    assert.equal(payload.playerId, 'guest');
    assert.equal(payload.levelId, 'unknown');
    assert.equal(payload.stars, 1);
    assert.equal(payload.percentage, 40);
});

void test('a signed-in score carries the profile and level metadata', () => {
    const payload = buildScorePayload({
        profile: { id: 'p1', displayName: 'Ysé' },
        level: { metadata: { id: 'aube', name: 'Aube', difficulty: 4 } },
        attempts: 2,
        progress: 100,
    });
    assert.deepEqual(payload, {
        playerId: 'p1',
        playerName: 'Ysé',
        levelId: 'aube',
        levelName: 'Aube',
        attempts: 2,
        accuracy: 95,
        percentage: 100,
        stars: 4,
    });
});

void test('auth headers are only sent when a token exists', () => {
    assert.deepEqual(authHeaders(null), {});
    assert.deepEqual(authHeaders('abc'), { Authorization: 'Bearer abc' });
});
