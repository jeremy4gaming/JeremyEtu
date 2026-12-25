// The home page says that its drawing rides on the rules of Horizons. These tests play both side by side: the same
// presses must give the same run.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sim, makeRun } from '../journey/bots/runtime.ts';
import type { BotState } from '../journey/bots/runtime.ts';
import { STEP, ZEN_FLOW } from '../../Scripts/journey/world-sequence.ts';
import { SHEET_FLOW, advance, createRide, forecast, press, release } from '../../Scripts/site/relief/ride.ts';
import type { Ride } from '../../Scripts/site/relief/ride.ts';

/** Metres before the first fork of the game: until there, only the sand matters. */
const FIRST_ROUTE = 62;

/** Seconds at which the key goes down, then up. */
type Presses = readonly (readonly [down: number, up: number])[];

function gamePress(state: BotState) {
    state.pressed = true;
    state.inputOwner = 'Space';
}

function playBoth(seed: number, presses: Presses) {
    const game = makeRun('aube-des-dunes', seed, 'zen');
    const ride = createRide(game.level!, game.x, ZEN_FLOW);
    const steps = (seconds: number) => Math.round(seconds / STEP);
    const downs = new Set(presses.map(([down]) => steps(down)));
    const ups = new Set(presses.map(([, up]) => steps(up)));
    let jumps = 0;
    for (let step = 0; ; step++) {
        if (downs.has(step)) {
            gamePress(game);
            press(ride);
        }
        if (ups.has(step)) {
            jumps += Number(ride.grounded);
            Sim.release(game, 'Space');
            release(ride);
        }
        Sim.step(game, STEP);
        advance(ride);
        if (ride.x > FIRST_ROUTE) return jumps;
        assertSamePose(game, ride, step);
    }
}

function assertSamePose(game: BotState, ride: Ride, step: number) {
    for (const [name, expected, actual] of [
        ['x', game.x, ride.x],
        ['y', game.y, ride.y],
        ['speed', game.speed, ride.speed],
        ['charge', game.charge, ride.charge],
        ['rotation', game.rotation, ride.rotation],
    ] as const) {
        assert.ok(Math.abs(expected - actual) < 1e-9, `step ${step}, ${name}: ${expected} in the game, ${actual} here`);
    }
    assert.equal(ride.grounded, game.grounded, `step ${step}: on the sand or not`);
}

void test('without a press, the board rolls exactly as in Horizons', () => {
    for (const seed of [1, 7, 2027]) playBoth(seed, []);
});

void test('a short jump, a full charge and a turn in the air follow the same arc as in Horizons', () => {
    for (const seed of [1, 7, 2027]) {
        const jumps = playBoth(seed, [
            [0.3, 0.55],
            [2, 2.9],
            [3.05, 3.9],
        ]);
        assert.ok(jumps >= 2, `seed ${seed}: ${jumps} jump(s)`);
    }
});

void test('the arc drawn at the take-off is the one that is flown', () => {
    const ride = createRide(makeRun('aube-des-dunes', 2027, 'zen').level!, 250);
    press(ride);
    for (let step = 0; step < 60; step++) advance(ride);
    release(ride);
    const { points, top } = forecast(ride);
    let highest = ride.y;
    while (!ride.grounded) {
        advance(ride);
        highest = Math.max(highest, ride.y);
    }
    assert.deepEqual(points.at(-1), [ride.x, ride.y]);
    assert.equal(top[1], highest);
});

void test('the drawing never rides faster than its sheet can show', () => {
    const ride = createRide(makeRun('aube-des-dunes', 2027, 'zen').level!, 250);
    for (let step = 0; step < 60 / STEP; step++) {
        if (step % 240 === 0) press(ride);
        if (step % 240 === 100) release(ride);
        advance(ride);
        assert.ok(ride.speed <= SHEET_FLOW.cap + 1e-9, `${ride.speed} m/s`);
    }
});
