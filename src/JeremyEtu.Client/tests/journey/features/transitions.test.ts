import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    DT,
    F,
    LATE_GRAB_TOLERANCE,
    comboActive,
    comboHeld,
    fly,
    firstRail,
    firstThermal,
    jump,
    makeRun,
    release,
    run,
    step,
    tap,
    terrainHeight,
} from './helpers.ts';
import { required } from '../../../Scripts/shared/required.ts';
import { assertStepOrder, only } from '../support/events.ts';
import { presented } from '../support/stub-modules.ts';
import { WING_RISE_MAX, WING_SINK_MAX } from '../../../Scripts/journey/features/tuning.ts';

void test('grind: latch from above, joints sing, grace held, cadence hop in the last-joint window', () => {
    const { state, events } = makeRun();
    const rail = firstRail(state.level);
    fly(state, rail.x0 + 1, F.railY(rail, rail.x0 + 1) + 0.45 + 0.3);
    step(state, DT);
    assert.equal(state.rail?.id, rail.id, 'latched');
    assert.ok(state.grounded && Math.abs(state.y - (F.railY(rail, state.x) + 0.45)) < 1e-9);
    assert.deepEqual(
        events.slice(0, 2).map((e) => e.type),
        ['grind:start', 'trick']
    );
    assert.equal(only(events, 'trick')[0]?.kind, 'grind');
    assert.ok(comboHeld(state.combo), 'rail hold');
    const speed = state.speed;
    run(state, 0.4);
    assert.ok(Math.abs(state.speed - F.railTravelSpeed(speed, rail.slope, 0.4)) < 0.05, 'rail friction, no brake');
    assert.ok(run(state, 6, () => F.inCadenceWindow(rail, state.x, state.speed)));
    const joints = only(events, 'grind:joint');
    assert.ok(joints.length >= 2 && joints.every((e, i) => e.index === required(joints[0], 'joints[0]').index + i));
    const notes = presented.sounds.filter(([name]) => name === 'grindJoint');
    assert.equal(notes.length, joints.length);
    assert.ok(notes.every(([, p]) => Number.isInteger(p['noteIndex']) && Number.isInteger(p['index'])));
    assert.ok(comboHeld(state.combo), 'grace frozen on the rail');
    const charge = state.charge;
    jump(state);
    assert.equal(state.rail, null);
    assert.equal(state.vy, F.railHopVelocity(charge, state.speed));
    assert.deepEqual(
        events.slice(-2).map(({ type }) => type),
        ['trick', 'grind:end']
    );
    assert.equal(only(events, 'trick').at(-1)?.kind, 'cadence');
    const end = only(events, 'grind:end').at(-1);
    assert.deepEqual([end?.exit, end?.cadence], ['hop', true]);
    assert.ok(!comboHeld(state.combo), 'cadence releases the hold');
    assert.ok(presented.sounds.some(([name]) => name === 'cadence'));
    run(state, 3, () => state.grounded);
    assertStepOrder(events);
});

void test('grind: holding charges the hop without braking; short hop outside the window; rail end auto-exit', () => {
    const { state, events } = makeRun('arches-de-lune');
    const rail = firstRail(state.level, (r) => r.length >= 20);
    fly(state, rail.x0 + 1, F.railY(rail, rail.x0 + 1) + 0.6);
    step(state, DT);
    assert.equal(state.rail?.id, rail.id);
    state.pressed = true;
    state.inputOwner = 'Space';
    run(state, 0.3);
    assert.ok(state.charge > 0.5 && state.rail?.id === rail.id, 'long hold charges on stone');
    jump(state);
    assert.equal(events.at(-1)?.type, 'grind:end');
    assert.equal(only(events, 'grind:end').at(-1)?.cadence, false, 'early hop: no cadence');
    assert.ok(state.vy > F.railHopVelocity(0, state.speed));
    state.pressed = false;
    state.inputOwner = null;
    // Ride a rail to its end without releasing: automatic exit, hold resumed.
    const second = makeRun('arches-de-lune');
    fly(second.state, rail.x0 + 1, F.railY(rail, rail.x0 + 1) + 0.6);
    step(second.state, DT);
    assert.ok(run(second.state, 8, () => !second.state.grounded));
    const end = required(only(second.events, 'grind:end')[0], 'grind:end');
    assert.equal(end.exit, 'end');
    assert.ok(Math.abs(end.length - (rail.x1 - (rail.x0 + 1))) < 0.5);
    assert.equal(second.state.coyote, 0, 'a late release is just the automatic exit');
    assert.ok(!comboHeld(second.state.combo));
    assertStepOrder(second.events);
});

void test('grind: a misaligned rider passes through the rail and lands by the usual rules', () => {
    const { state } = makeRun();
    const rail = firstRail(state.level);
    fly(state, rail.x0 + 1, F.railY(rail, rail.x0 + 1) + 0.6, -3);
    state.rotation = -2.8;
    state.airRotation = 2.8;
    run(state, 2, () => state.grounded);
    assert.equal(state.rail, null);
    assert.ok(state.wipeout > 0, 'resolved on the ground (wipeout at 2.8 rad)');
});
void test('grab: short tap near upright eases the tap spin back and lands clean; mid-flip taps stay nudges', () => {
    const { state, events } = makeRun();
    const x = 30;
    fly(state, x, terrainHeight(state.level, x) + 8, 6);
    tap(state, 12); // 0.1 s: spun 0.74 rad during the tap
    assert.equal(state.grabs, 1);
    assert.ok(state.grabPose > 0.35);
    run(state, 0.2);
    assert.ok(Math.abs(state.rotation) < 1e-6 && Math.abs(state.airRotation) < 1e-6, 'rotation eased back');
    assert.ok(presented.sounds.some(([name]) => name === 'grab'));
    assert.ok(run(state, 3, () => state.grounded));
    const landing = required(only(events, 'landing')[0], 'landing');
    assert.equal(landing.kind, 'clean');
    assert.equal(landing.tricks, 1);
    const trick = required(only(events, 'trick')[0], 'trick');
    assert.equal(trick.kind, 'grab');
    assert.equal(trick.points, 120);
    assert.ok(comboActive(state.combo));
    // Mid-flip: a tap at |angle| >= 0.6 keeps today's behaviour (no grab, spin kept).
    const second = makeRun();
    fly(second.state, x, terrainHeight(second.state.level, x) + 8, 6);
    second.state.rotation = -1;
    second.state.airRotation = 1;
    tap(second.state, 12);
    assert.equal(second.state.grabs, 0);
    assert.ok(second.state.rotation < -1.5, 'the nudge spin stays');
    // A long hold near upright is a flip, not a grab.
    const third = makeRun();
    fly(third.state, x, terrainHeight(third.state.level, x) + 8, 6);
    tap(third.state, 40);
    assert.equal(third.state.grabs, 0);
    assertStepOrder(events);
});

void test('grab: late grab lands difficult (chain lost), never a wipeout', () => {
    const { state, events } = makeRun();
    const x = 30;
    fly(state, x, terrainHeight(state.level, x) + 8, 6);
    tap(state, 10);
    run(state, 3, () => state.grounded); // clean grab opens a chain
    assert.ok(comboActive(state.combo));
    fly(state, 60, terrainHeight(state.level, 60) + 0.9, -1);
    state.airTime = 0.4;
    tap(state, 3);
    assert.ok(state.grabPose > LATE_GRAB_TOLERANCE);
    run(state, 1, () => state.grounded);
    const landing = required(only(events, 'landing').at(-1), 'landing');
    assert.equal(landing.kind, 'difficult');
    assert.equal(state.wipeout, 0);
    assert.equal(required(only(events, 'combo:lost').at(-1), 'combo:lost').cause, 'lateGrab');
    assert.equal(comboActive(state.combo), false);
});
void test('glide: a new press in a column opens the wing, lift is capped, holding glides out, release folds', () => {
    const { state, events } = makeRun('jardins-du-ciel');
    const thermal = firstThermal(state.level);
    fly(state, thermal.x0 + 0.5, thermal.base + 3, -2);
    state.speed = 7.2;
    state.pressed = true;
    state.inputOwner = 'Space';
    step(state, DT);
    assert.equal(state.wing, true);
    assert.equal(required(only(events, 'glide:start')[0], 'glide:start').thermalId, thermal.id);
    let peak = -Infinity;
    run(state, 0.8, () => {
        peak = Math.max(peak, state.vy);
        return false;
    });
    assert.ok(peak > 0 && peak <= WING_RISE_MAX + 1e-9, `rises, capped (${peak})`);
    assert.ok(Math.abs(state.rotation) < 1e-9, 'upright under the wing');
    assert.ok(
        run(state, 3, () => state.x > thermal.x1 + 2),
        'forward speed carries the rider out'
    );
    run(state, 0.5);
    assert.ok(state.vy >= -WING_SINK_MAX - 1e-9, 'held wing glides outside the column');
    assert.equal(state.wing, true);
    state.pressed = false;
    state.inputOwner = null;
    step(state, DT);
    assert.equal(state.wing, false);
    const end = required(only(events, 'glide:end')[0], 'glide:end');
    assert.ok(end.seconds > 1 && end.distance > 5);
    assert.ok(
        presented.sounds.some(([name]) => name === 'glideOpen') &&
            presented.sounds.some(([name]) => name === 'glideClose')
    );
    assertStepOrder(events);
});

void test('glide: a press begun outside the column stays a spin; landing with the wing open is soft', () => {
    const { state } = makeRun('jardins-du-ciel');
    const thermal = firstThermal(state.level);
    // High enough that a turn can finish before touchdown (lower presses are dives).
    fly(state, thermal.x0 - 2, thermal.base + 9, 1);
    state.speed = 12;
    state.pressed = true;
    state.inputOwner = 'Space';
    run(state, 0.4);
    assert.equal(state.wing, false, 'held from outside: no wing');
    assert.equal(state.diving, false);
    assert.ok(state.rotation < -1);
    const second = makeRun('jardins-du-ciel');
    fly(second.state, thermal.x0 + 1, thermal.base + 1.2, -3);
    second.state.rotation = -0.4;
    second.state.airRotation = 0.4;
    second.state.pressed = true;
    second.state.inputOwner = 'Space';
    step(second.state, DT);
    assert.equal(second.state.wing, true);
    second.state.vy = -9;
    second.state.y = terrainHeight(second.state.level, second.state.x) + 0.5;
    assert.ok(run(second.state, 1, () => second.state.grounded));
    const landing = required(only(second.events, 'landing')[0], 'landing');
    assert.equal(landing.kind, 'ordinary');
    assert.equal(second.state.wipeout, 0);
    assert.equal(second.state.wing, false);
});

void test('a tap in the air shorter than one fixed step still grabs', () => {
    const { state } = makeRun();
    fly(state, 30, terrainHeight(state.level, 30) + 8, 6);
    state.pressed = true;
    state.inputOwner = 'Space';
    release(state, 'Space');
    assert.equal(state.grabs, 1);
    step(state, DT);
    assert.equal(state.grabs, 1, 'not evaluated twice');
});

void test('zen: tricks and relic-free landings score nothing and a wipeout loses nothing', () => {
    const { state, events } = makeRun('aube-des-dunes', 'zen');
    fly(state, 30, terrainHeight(state.level, 30) + 8, 6);
    tap(state, 10);
    run(state, 3, () => state.grounded);
    assert.equal(required(only(events, 'landing')[0], 'landing').kind, 'clean');
    const trick = required(only(events, 'trick')[0], 'trick');
    assert.equal(trick.points, 0);
    assert.equal(comboActive(state.combo), false);
    assert.equal(state.score, 0);
    const speed = 14;
    fly(state, 60, terrainHeight(state.level, 60) + 1, -4);
    state.speed = speed;
    state.rotation = -Math.PI;
    state.airRotation = Math.PI;
    run(state, 1, () => state.grounded);
    assert.ok(state.wipeout > 0);
    assert.ok(state.speed > speed - 0.2, 'no speed loss');
    const rail = firstRail(state.level);
    state.wipeout = 0;
    fly(state, rail.x0 + 1, F.railY(rail, rail.x0 + 1) + 0.6);
    step(state, DT);
    assert.equal(state.rail?.id, rail.id);
    assert.equal(comboActive(state.combo), false, 'no chain on stone either');
    assert.equal(state.score, 0);
});
