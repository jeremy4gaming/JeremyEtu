import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localProfile, profileIdFor, readStoredSession } from '../../Scripts/immersive/session.ts';

void test('a local profile id is a lowercase slug and falls back to guest', () => {
    assert.equal(profileIdFor('Ysé Boulet'), 'ys-boulet');
    assert.equal(profileIdFor('  !!  '), 'guest');
});

void test('a local profile keeps the display name and marks the session as local', () => {
    assert.deepEqual(localProfile('Jeremy'), { id: 'jeremy', displayName: 'Jeremy', bio: 'Session locale' });
});

void test('a stored session restores the token and parses the profile', () => {
    const storage = new Map([
        ['immersive-token', 'abc'],
        ['immersive-profile', '{"id":"p1"}'],
    ]);
    const session = readStoredSession({ getItem: (key) => storage.get(key) ?? null });
    assert.deepEqual(session, { token: 'abc', profile: { id: 'p1' } });
});

void test('an empty storage gives no token and no profile', () => {
    assert.deepEqual(readStoredSession({ getItem: () => null }), { token: null, profile: null });
});
