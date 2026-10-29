import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getRacePhase } from '../wwwroot/js/immersive/race-phase.js';
import { completeRace, crashRace, resetRace, resumeRace, startRace, togglePauseRace } from '../wwwroot/js/immersive/race-transitions.js';

const fresh = () => ({ runStarted: false, paused: false, levelCompleted: false, physics: { alive: true } });

test('reset to a waiting run leaves the lobby phase', () => {
    const race = fresh();
    resetRace(race, false);
    assert.equal(getRacePhase(race), 'lobby');
});

test('start then pause toggle then resume walks lobby → running → paused → running', () => {
    const race = fresh();
    startRace(race);
    assert.equal(getRacePhase(race), 'running');
    togglePauseRace(race);
    assert.equal(getRacePhase(race), 'paused');
    resumeRace(race);
    assert.equal(getRacePhase(race), 'running');
});

test('a crash ends the run as crashed and the next reset starts a fresh run', () => {
    const race = fresh();
    startRace(race);
    crashRace(race);
    assert.equal(getRacePhase(race), 'crashed');
    resetRace(race, true);
    assert.equal(getRacePhase(race), 'running');
});

test('completing the level finishes the race whatever came before', () => {
    const race = fresh();
    startRace(race);
    completeRace(race);
    assert.equal(getRacePhase(race), 'finished');
});
