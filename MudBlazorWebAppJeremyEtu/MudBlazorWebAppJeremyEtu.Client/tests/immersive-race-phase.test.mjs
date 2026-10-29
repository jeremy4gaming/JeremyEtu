import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getRacePhase, isRaceRunning } from '../wwwroot/js/immersive/race-phase.js';

const fresh = (overrides = {}) => ({
    runStarted: true,
    paused: false,
    levelCompleted: false,
    physics: { alive: true },
    ...overrides
});

test('a started, alive, unpaused race is running', () => {
    assert.equal(getRacePhase(fresh()), 'running');
    assert.equal(isRaceRunning(fresh()), true);
});

test('pausing a started race leaves it paused, not running', () => {
    assert.equal(getRacePhase(fresh({ paused: true })), 'paused');
    assert.equal(isRaceRunning(fresh({ paused: true })), false);
});

test('a race that was never started is in the lobby', () => {
    assert.equal(getRacePhase(fresh({ runStarted: false })), 'lobby');
});

test('a dead player is crashed even when unpaused', () => {
    assert.equal(getRacePhase(fresh({ physics: { alive: false } })), 'crashed');
});

test('completion wins over every other flag', () => {
    assert.equal(getRacePhase(fresh({ levelCompleted: true, physics: { alive: false }, paused: true })), 'finished');
});
