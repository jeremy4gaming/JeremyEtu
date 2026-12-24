import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isRaceRunning } from '../../Scripts/immersive/race-phase.ts';
import type { RaceState } from '../../Scripts/immersive/race-phase.ts';
import {
    completeRace,
    crashRace,
    resetRace,
    resumeRace,
    startRace,
    togglePauseRace,
} from '../../Scripts/immersive/race-transitions.ts';

const fresh = (): RaceState => ({ phase: 'lobby' });

void test('reset to a waiting run leaves the lobby phase', () => {
    const race = fresh();
    resetRace(race, false);
    assert.equal(race.phase, 'lobby');
});

void test('start then pause toggle then resume walks lobby → running → paused → running', () => {
    const race = fresh();
    startRace(race);
    assert.equal(race.phase, 'running');
    togglePauseRace(race);
    assert.equal(race.phase, 'paused');
    assert.equal(isRaceRunning(race), false);
    resumeRace(race);
    assert.equal(race.phase, 'running');
});

void test('a crash ends the run as crashed and the next reset starts a fresh run', () => {
    const race = fresh();
    startRace(race);
    crashRace(race);
    assert.equal(race.phase, 'crashed');
    resetRace(race, true);
    assert.equal(race.phase, 'running');
});

void test('completing the level finishes the race whatever came before', () => {
    const race = fresh();
    startRace(race);
    completeRace(race);
    assert.equal(race.phase, 'finished');
});
