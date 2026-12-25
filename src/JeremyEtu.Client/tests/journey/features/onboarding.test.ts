import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TrickKind } from '../../../Scripts/journey/meta/catalog.ts';
import { SAVE_KEY, createSave } from '../../../Scripts/journey/meta/save.ts';
import type { RunMode } from '../../../Scripts/journey/run-mode.ts';
import { createMetaBridge } from '../../../Scripts/journey/runtime/meta-bridge.ts';
import { required } from '../../../Scripts/shared/required.ts';
import {
    ACT_LENGTH,
    comboHeld,
    DT,
    F,
    ONBOARD,
    ONBOARD_ALL,
    ONBOARD_GRAB_ACT,
    ONBOARD_RUN_LIMIT,
    ONBOARD_TEXT,
    SKYWAY_START,
    createState,
    fly,
    firstRail,
    firstThermal,
    forkOfAct,
    ground,
    hints,
    IDS,
    jump,
    levels,
    makeRun,
    onboardingMask,
    resetPlayer,
    run,
    step,
    tap,
    terrainHeight,
} from './helpers.ts';
import { assertStepOrder, only } from '../support/events.ts';
import { memoryStorage } from '../support/memory-storage.ts';
import { presented } from '../support/stub-modules.ts';

/** The save of a player who has ridden `runs` times, and knows these tricks. */
function savedAfter(runs: number, ...trickKinds: TrickKind[]) {
    const save = createSave(1);
    Object.assign(save.stats, { runs, trickKinds });
    return save;
}

void test('onboarding: hint texts are short words (no numbers) and the save/mode mask is pure', () => {
    for (const text of Object.values(ONBOARD_TEXT)) {
        assert.doesNotMatch(text, /\d/, text);
        assert.ok(text.length <= 40, text);
    }
    assert.equal(onboardingMask(null, 'libre'), 0);
    assert.equal(onboardingMask(savedAfter(2, 'grind', 'flip'), 'libre'), ONBOARD.rail);
    assert.equal(onboardingMask(savedAfter(2, 'cadence', 'grab'), 'voyage'), ONBOARD.cadence | ONBOARD.grab);
    assert.equal(onboardingMask(savedAfter(0), 'zen'), 0, 'first run: Zen teaches too');
    assert.equal(onboardingMask(savedAfter(1), 'zen'), ONBOARD_ALL, 'Zen: first run only');
    assert.equal(onboardingMask(savedAfter(ONBOARD_RUN_LIMIT), 'libre'), ONBOARD_ALL);
});

void test('onboarding: the two ways of a fork are told once, just before a ramp, and not in act 0', () => {
    const { state } = makeRun();
    const fork = (act: number) => required(forkOfAct(state.level, act), `fork of act ${act}`);
    ground(state, fork(0).start - 30, 11);
    step(state, DT);
    assert.ok(!hints().includes(ONBOARD_TEXT.fork), 'the dive and the crest come first');
    ground(state, fork(2).start - 36, 11);
    step(state, DT);
    assert.ok(!hints().includes(ONBOARD_TEXT.fork), 'too far');
    ground(state, fork(2).start - 30, 11);
    step(state, DT);
    assert.equal(hints().at(-1), ONBOARD_TEXT.fork);
    ground(state, fork(3).start - 30, 11);
    step(state, DT);
    assert.equal(hints().filter((text) => text === ONBOARD_TEXT.fork).length, 1, 'once');
});

void test('onboarding: a rail is telegraphed once, ahead, on its route; the cadence follows the first latch', () => {
    const { state } = makeRun();
    state.onboard |= ONBOARD.fork;
    const rail = firstRail(state.level, (r) => r.x0 % ACT_LENGTH > SKYWAY_START + 20);
    // Still before the fork: a lower rail under the deck is not announced yet.
    ground(state, Math.floor(rail.x0 / ACT_LENGTH) * ACT_LENGTH + SKYWAY_START - 2, 20);
    step(state, DT);
    assert.deepEqual(hints(), []);
    // On the deck, the lower rail is not the rider's route.
    ground(state, rail.x0 - 15, 10);
    state.route = 'skyway';
    step(state, DT);
    assert.deepEqual(hints(), []);
    // Busy notice line (a landing result holds it): the hint waits, nothing is lost.
    ground(state, rail.x0 - 15, 10);
    presented.noticeBusy = true;
    step(state, DT);
    presented.noticeBusy = false;
    assert.deepEqual(hints(), []);
    assert.equal(state.onboard & ONBOARD.rail, 0);
    step(state, DT);
    assert.deepEqual(hints(), [ONBOARD_TEXT.rail]);
    run(state, 0.3);
    assert.deepEqual(hints(), [ONBOARD_TEXT.rail], 'once');
    // First latch: the cadence hint (time left to read it), then never again.
    fly(state, rail.x0 + 1, F.railY(rail, rail.x0 + 1) + 0.6);
    step(state, DT);
    assert.equal(state.rail?.id, rail.id);
    assert.deepEqual(hints(), [ONBOARD_TEXT.rail, ONBOARD_TEXT.cadence]);
    fly(state, rail.x0 + 1, F.railY(rail, rail.x0 + 1) + 0.6);
    step(state, DT);
    assert.equal(hints().length, 2);
});

void test('onboarding: grab hint on a take-off from act 2, one new verb per act; thermal then wing hold', () => {
    const { state } = makeRun('jardins-du-ciel');
    state.onboard |= ONBOARD.fork;
    ground(state, ACT_LENGTH + 30, 11);
    jump(state);
    assert.deepEqual(hints(), [], 'act 1: no grab hint yet');
    const x = ONBOARD_GRAB_ACT * ACT_LENGTH + 30;
    state.onboardAct = ONBOARD_GRAB_ACT; // this act already introduced a verb
    ground(state, x, 11);
    jump(state);
    assert.deepEqual(hints(), []);
    state.onboardAct = -1;
    ground(state, x, 11);
    jump(state);
    assert.deepEqual(hints(), [ONBOARD_TEXT.grab]);
    // Thermal: telegraphed ahead in a later act, then the wing hold on opening.
    const thermal = firstThermal(state.level);
    assert.ok(Math.floor(thermal.x0 / ACT_LENGTH) > ONBOARD_GRAB_ACT);
    ground(state, thermal.x0 - 10, 11);
    step(state, DT);
    assert.deepEqual(hints(), [ONBOARD_TEXT.grab, ONBOARD_TEXT.thermal]);
    fly(state, thermal.x0 + 0.5, thermal.base + 3, -2);
    state.pressed = true;
    state.inputOwner = 'Space';
    step(state, DT);
    assert.equal(state.wing, true);
    assert.deepEqual(hints(), [ONBOARD_TEXT.grab, ONBOARD_TEXT.thermal, ONBOARD_TEXT.wing]);
    state.pressed = false;
    state.inputOwner = null;
    // Nothing repeats for the rest of the run.
    ground(state, x + ACT_LENGTH * 3, 11);
    jump(state);
    run(state, 2);
    assert.equal(hints().length, 3);
});

void test('onboarding: a known trick or a later Zen run shows nothing; doing it first silences its hint', () => {
    const quiet = (mode: RunMode) => {
        presented.sounds = [];
        presented.notices = [];
        const state = createState();
        state.level = levels['aube-des-dunes'];
        state.mode = mode;
        const save = savedAfter(1, 'grind', 'grab');
        state.metaBridge = createMetaBridge(state, memoryStorage({ [SAVE_KEY]: JSON.stringify(save) }));
        resetPlayer(state);
        state.playing = true;
        return state;
    };
    const libre = quiet('libre');
    libre.onboard |= ONBOARD.fork;
    const rail = firstRail(libre.level, (r) => r.x0 % ACT_LENGTH > SKYWAY_START + 20);
    ground(libre, rail.x0 - 15, 10);
    step(libre, DT);
    ground(libre, ONBOARD_GRAB_ACT * ACT_LENGTH + 30, 11);
    jump(libre);
    assert.deepEqual(hints(), [], 'rail and grab already known from the save');
    const zen = quiet('zen');
    assert.equal(zen.onboard, ONBOARD_ALL);
    // A grab made before its hint marks it learned.
    const { state } = makeRun();
    state.onboard |= ONBOARD.fork;
    fly(state, 30, terrainHeight(state.level, 30) + 8, 6);
    tap(state, 10);
    assert.ok(state.onboard & ONBOARD.grab);
    ground(state, ONBOARD_GRAB_ACT * ACT_LENGTH + 30, 11);
    jump(state);
    assert.deepEqual(hints(), []);
});

void test('balance: rolling off a rail end onto the next rail is support, not a grind trick', () => {
    let checked = 0;
    for (const id of IDS) {
        for (let act = 5; act <= 40 && checked < 3; act++) {
            const rails = F.actFeatures(levels[id], act).rails;
            for (let i = 0; i + 1 < rails.length; i++) {
                const a = required(rails[i], `rails[${i}]`);
                const b = required(rails[i + 1], `rails[${i + 1}]`);
                if (a.route !== 'ground' || b.route !== 'ground' || b.x0 - a.x1 > 8) continue;
                const { state, events } = makeRun(id);
                fly(state, a.x0 + 1, F.railY(a, a.x0 + 1) + 0.6);
                state.speed = 12;
                step(state, DT);
                assert.equal(state.rail?.id, a.id);
                if (!run(state, 6, () => state.rail?.id === b.id)) continue;
                checked++;
                const grinds = only(events, 'trick').filter(({ kind }) => kind === 'grind');
                assert.equal(grinds.length, 1, 'only the air entry of rail A is a trick');
                const start = only(events, 'grind:start').at(-1);
                assert.deepEqual([start?.railId, start?.fromAir], [b.id, false]);
                assert.ok(comboHeld(state.combo), 'the chain is held on rail B');
                assertStepOrder(events);
            }
        }
    }
    assert.ok(checked >= 1, 'a phrase pair where the roll-off reaches rail B');
});
