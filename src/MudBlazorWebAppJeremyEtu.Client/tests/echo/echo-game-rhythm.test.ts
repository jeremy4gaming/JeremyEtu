import test from 'node:test';
import assert from 'node:assert/strict';
import { courseLevel } from '../../Scripts/echo/game/Levels.ts';
import {
    SCORES,
    SCORE_UNIT,
    STRIKE_REACH,
    scoreLevel,
    scoreBars,
    scoreBeats,
    scoreSpeed,
    scoreTrack,
    validateScore,
    isScore,
} from '../../Scripts/echo/game/Score.ts';
import { syncAdjust, SYNC } from '../../Scripts/echo/game/Sync.ts';
import { createSimulation, stepSimulation } from '../../Scripts/echo/game/Simulation.ts';
import { getExperience } from '../../Scripts/echo/Catalog.ts';
import { required } from '../../Scripts/shared/required.ts';
import { must, run } from './echo-game-helpers.ts';
import { rhythmBot } from './echo-game-bots.ts';
import type { Score } from '../../Scripts/echo/game/Score.ts';

void test('every score is fair on paper: valid tokens, spaced obstacles, calm opening and ending', () => {
    assert.deepEqual(
        SCORES.map((score) => score.bpm),
        [96, 112, 128]
    );
    for (const score of SCORES) {
        assert.deepEqual(validateScore(score), [], `${score.id} breaks a fairness rule`);
        const bars = scoreBars(score);
        assert.ok(
            bars.every((bar) => bar.length === 4),
            'four beats per bar'
        );
        assert.ok(bars.length >= 32, `${score.id} is a real level (${bars.length} bars)`);
        assert.ok((scoreBeats(score) * 60) / score.bpm >= 80, `${score.id} lasts at least 80 s`);
    }
    assert.notDeepEqual(
        validateScore({ id: 'x', bpm: 96, theme: 'jardins', sequence: [] as string[] } as Score),
        [],
        'an empty score is rejected'
    );
    assert.ok(isScore('cadence-verre') && !isScore('jardins') && !isScore('../../x'));
});

void test('a compiled score places every object on the beat grid and keeps the ground gaps only where tokens say so', () => {
    for (const score of SCORES) {
        const level = scoreLevel(score.id);
        const speed = scoreSpeed(score);
        assert.equal(level.kind, 'rhythm');
        assert.equal(level.autoRun.speed, speed);
        assert.equal(
            Math.round(speed * 100) / 100,
            Math.round(((SCORE_UNIT * score.bpm) / 60) * 100) / 100,
            'speed is one unit per beat'
        );
        const text = scoreBars(score).join('');
        const wideGaps = (text.match(/JJ/g) ?? []).length;
        const smallGaps = (text.match(/j/g) ?? []).length;
        assert.equal(level.platforms.length, wideGaps + smallGaps + 1, 'one segment per gap, plus one');
        assert.equal(level.hazards.length, (text.match(/t/g) ?? []).length);
        assert.equal(level.enemies.filter((foe) => foe.kind === 'ronceur').length, (text.match(/s/g) ?? []).length);
        assert.equal(level.enemies.filter((foe) => foe.kind === 'luciole').length, (text.match(/f/g) ?? []).length);
        assert.equal(level.pickups.filter((item) => item.kind === 'memory').length, (text.match(/m/g) ?? []).length);
        for (const foe of level.enemies)
            assert.ok(
                Math.abs((foe.x - STRIKE_REACH) / SCORE_UNIT - Math.round((foe.x - STRIKE_REACH) / SCORE_UNIT)) < 1e-9,
                `${foe.id} stands a fixed reach past a beat line`
            );
        for (const checkpoint of level.checkpoints)
            assert.ok(
                Math.abs(checkpoint.x - checkpoint.time * speed) < 1e-9,
                'a checkpoint knows the music time of its position'
            );
        assert.deepEqual(scoreLevel(score.id), level, 'compiling is deterministic');
        assert.deepEqual(courseLevel(score.id), level);
        for (let index = 1; index < level.platforms.length; index++) {
            const previous = required(level.platforms[index - 1], 'platforms[index - 1]');
            const gap = required(level.platforms[index], 'platforms[index]').x - (previous.x + previous.w);
            assert.ok(gap > 2.9 && gap < 5.1, `gap ${gap.toFixed(2)} m is jumpable`);
        }
        assert.equal(scoreTrack(score).bpm, score.bpm);
        assert.ok((getExperience(score.theme).melody ?? []).length > 0);
    }
});

void test('a musical level scrolls at the tempo: the player runs at one speed, input cannot stop or slow it', () => {
    const state = createSimulation(courseLevel('cadence-aube'));
    const speed = must(state.level.autoRun).speed;
    run(state, 2, () => ({ x: -1, run: false }));
    assert.ok(Math.abs(state.player.x - speed * state.time) < 0.02, 'position is tempo × time even against the stick');
    run(state, 1, () => ({ x: 0 }));
    assert.ok(Math.abs(state.player.x - speed * state.time) < 0.02);
    assert.equal(state.player.facing, 1);
});

void test('a player acting on the beat finishes every score without a mistake and is scored as on the beat', () => {
    for (const score of SCORES) {
        const state = createSimulation(courseLevel(score.id));
        const events = run(state, 140, (current) => rhythmBot(current));
        assert.equal(state.finished, true, `${score.id}: reaches the arch`);
        assert.equal(state.deaths, 0, `${score.id}: no unfair death`);
        assert.equal(state.player.health, 3, `${score.id}: not even a scratch`);
        assert.ok(
            Math.abs(state.time - state.level.length / must(state.level.autoRun).speed) < 0.5,
            'the run lasts exactly as long as the music'
        );
        assert.ok(state.timing.total >= 20, `${score.id}: a score of real actions (${state.timing.total})`);
        assert.ok(
            state.timing.perfect / state.timing.total > 0.95,
            `${score.id}: on the beat ${state.timing.perfect}/${state.timing.total}`
        );
        assert.ok(events.filter((event) => event.type === 'enemy-hit').length >= 8);
        assert.ok(state.shards >= 40, `${score.id}: shards follow the line (${state.shards})`);
        assert.equal(state.hitstop, 0, 'no impact freeze in a musical level');
    }
});

void test('the beat is a score, never a gate: early and late players still get through, only the bonus changes', () => {
    for (const score of SCORES) {
        for (const shift of [-0.12, 0.07]) {
            const state = createSimulation(courseLevel(score.id));
            run(state, 140, (current) => rhythmBot(current, shift));
            assert.equal(state.finished, true, `${score.id} ${shift > 0 ? 'late' : 'early'}: still finishes`);
            assert.equal(state.deaths, 0, `${score.id} ${shift > 0 ? 'late' : 'early'}: no death`);
            assert.ok(state.timing.perfect / state.timing.total < 0.6, 'but it is not scored as perfect');
        }
    }
});

void test('dying in a musical level sends the player back to a phrase boundary with the music time rewound', () => {
    const state = createSimulation(courseLevel('cadence-aube'));
    const speed = must(state.level.autoRun).speed;
    const events = run(state, 40, () => ({}));
    assert.ok(
        events.some((event) => event.type === 'respawn'),
        'never jumping falls into the first gap'
    );
    const checkpoint = state.checkpoint;
    assert.ok(state.deaths >= 1);
    for (let index = 0; index < 40; index++) {
        stepSimulation(state, {});
        assert.ok(
            Math.abs(state.player.x - speed * state.time) < 0.5 ||
                state.events.some((event) => event.type === 'respawn'),
            'after a rewind the position still follows the tempo'
        );
    }
    assert.ok(checkpoint.time !== undefined && checkpoint.x === checkpoint.time * speed);
});

void test('the music keeps the simulation honest: small drift is nudged, a large one moves the music', () => {
    assert.deepEqual(syncAdjust(0), { seek: false, nudge: 0 });
    assert.deepEqual(syncAdjust(SYNC.tolerance / 2), { seek: false, nudge: 0 });
    const ahead = syncAdjust(0.03);
    assert.equal(ahead.seek, false);
    assert.ok(ahead.nudge > 0 && ahead.nudge <= SYNC.maxNudge, 'music ahead: simulation catches up');
    assert.ok(syncAdjust(-0.03).nudge < 0, 'music behind: simulation waits');
    assert.equal(syncAdjust(0.5).seek, true);
    assert.equal(syncAdjust(-0.5).seek, true);
    assert.deepEqual(syncAdjust(Number.NaN), { seek: false, nudge: 0 });
    assert.equal(syncAdjust(1).nudge, 0);
    assert.equal(syncAdjust(100 * SYNC.maxNudge).seek, true);
});
