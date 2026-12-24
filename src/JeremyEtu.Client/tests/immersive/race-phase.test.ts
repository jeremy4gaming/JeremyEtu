import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acceptsInput, hasStarted, isAlive, isFinished, isRaceRunning } from '../../Scripts/immersive/race-phase.ts';
import type { RaceState } from '../../Scripts/immersive/race-phase.ts';
import { completeRace, resumeRace, startRace, togglePauseRace } from '../../Scripts/immersive/race-transitions.ts';

const inPhase = (phase: RaceState['phase']): RaceState => ({ phase });

void test('a started, unpaused race is running and accepts input', () => {
    assert.equal(inPhase('running').phase, 'running');
    assert.equal(isRaceRunning(inPhase('running')), true);
    assert.equal(acceptsInput(inPhase('running')), true);
});

void test('pausing a started race leaves it paused, not running', () => {
    assert.equal(isRaceRunning(inPhase('paused')), false);
    assert.equal(acceptsInput(inPhase('paused')), false);
    assert.equal(hasStarted(inPhase('paused')), true);
});

void test('a race that was never started is in the lobby and accepts the first tap', () => {
    assert.equal(inPhase('lobby').phase, 'lobby');
    assert.equal(acceptsInput(inPhase('lobby')), true);
    assert.equal(hasStarted(inPhase('lobby')), false);
});

void test('a crashed player is not alive, never accepts input and has not started a live run', () => {
    assert.equal(isAlive(inPhase('crashed')), false);
    assert.equal(acceptsInput(inPhase('crashed')), false);
    assert.equal(hasStarted(inPhase('crashed')), false);
});

void test('a finished race is finished, still alive and no longer accepts input', () => {
    assert.equal(isFinished(inPhase('finished')), true);
    assert.equal(isAlive(inPhase('finished')), true);
    assert.equal(acceptsInput(inPhase('finished')), false);
});

void test('pausing from the lobby is ignored: the first tap still starts the race', () => {
    const race = inPhase('lobby');
    togglePauseRace(race);
    assert.equal(race.phase, 'lobby');
    startRace(race);
    assert.equal(race.phase, 'running');
});

void test('transitions write one phase and ignore moves that are not allowed', () => {
    const race = inPhase('running');
    resumeRace(race);
    assert.equal(race.phase, 'running');
    completeRace(race);
    togglePauseRace(race);
    assert.equal(race.phase, 'finished');
});
