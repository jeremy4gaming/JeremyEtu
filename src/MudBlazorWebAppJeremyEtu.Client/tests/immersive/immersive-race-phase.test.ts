import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acceptsInput, getRacePhase, hasStarted, isAlive, isFinished, isRaceRunning } from '../../Scripts/immersive/race-phase.ts';
import { completeRace, resumeRace, startRace, togglePauseRace } from '../../Scripts/immersive/race-transitions.ts';

const inPhase = (phase: string) => ({ phase });

test('a started, unpaused race is running and accepts input', () => {
    assert.equal(getRacePhase(inPhase('running')), 'running');
    assert.equal(isRaceRunning(inPhase('running')), true);
    assert.equal(acceptsInput(inPhase('running')), true);
});

test('pausing a started race leaves it paused, not running', () => {
    assert.equal(isRaceRunning(inPhase('paused')), false);
    assert.equal(acceptsInput(inPhase('paused')), false);
    assert.equal(hasStarted(inPhase('paused')), true);
});

test('a race that was never started is in the lobby and accepts the first tap', () => {
    assert.equal(getRacePhase(inPhase('lobby')), 'lobby');
    assert.equal(acceptsInput(inPhase('lobby')), true);
    assert.equal(hasStarted(inPhase('lobby')), false);
});

test('a crashed player is not alive, never accepts input and has not started a live run', () => {
    assert.equal(isAlive(inPhase('crashed')), false);
    assert.equal(acceptsInput(inPhase('crashed')), false);
    assert.equal(hasStarted(inPhase('crashed')), false);
});

test('a finished race is finished, still alive and no longer accepts input', () => {
    assert.equal(isFinished(inPhase('finished')), true);
    assert.equal(isAlive(inPhase('finished')), true);
    assert.equal(acceptsInput(inPhase('finished')), false);
});

test('pausing from the lobby is ignored: the first tap still starts the race', () => {
    const race = { phase: 'lobby' };
    togglePauseRace(race);
    assert.equal(getRacePhase(race), 'lobby');
    startRace(race);
    assert.equal(getRacePhase(race), 'running');
});

test('transitions write one phase and ignore moves that are not allowed', () => {
    const race = { phase: 'running' };
    resumeRace(race);
    assert.equal(getRacePhase(race), 'running');
    completeRace(race);
    togglePauseRace(race);
    assert.equal(getRacePhase(race), 'finished');
});
