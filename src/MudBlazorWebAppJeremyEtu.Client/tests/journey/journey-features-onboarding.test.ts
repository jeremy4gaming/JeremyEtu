import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RunMode } from '../../Scripts/journey/runtime/State.ts';
import type { SimState } from '../../Scripts/journey/runtime/Simulation.ts';
import { required } from '../../Scripts/shared/required.ts';
import {
    ACT_LENGTH,
    assertStepOrder,
    comboActive,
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
    ground,
    hints,
    IDS,
    jump,
    levels,
    makeRun,
    onboardingMask,
    resetPlayer,
    run,
    sink,
    step,
    tap,
    terrainHeight,
} from './journey-features-helpers.ts';

void test('onboarding: hint texts are short words (no numbers) and the save/mode mask is pure', () => {
    for (const text of Object.values(ONBOARD_TEXT)) {
        assert.doesNotMatch(text, /\d/, text);
        assert.ok(text.length <= 40, text);
    }
    assert.equal(onboardingMask(null, 'libre'), 0);
    assert.equal(onboardingMask({ stats: { runs: 2, trickKinds: ['grind', 'flip'] } }, 'libre'), ONBOARD.rail);
    assert.equal(
        onboardingMask({ stats: { runs: 2, trickKinds: ['cadence', 'grab'] } }, 'voyage'),
        ONBOARD.cadence | ONBOARD.grab
    );
    assert.equal(onboardingMask({ stats: { runs: 0, trickKinds: [] } }, 'zen'), 0, 'first run: Zen teaches too');
    assert.equal(onboardingMask({ stats: { runs: 1, trickKinds: [] } }, 'zen'), ONBOARD_ALL, 'Zen: first run only');
    assert.equal(onboardingMask({ stats: { runs: ONBOARD_RUN_LIMIT, trickKinds: [] } }, 'libre'), ONBOARD_ALL);
    assert.equal(onboardingMask({ stats: { runs: 'x', trickKinds: 'grind' } }, 'libre'), 0, 'tolerant of odd saves');
});

void test('onboarding: a rail is telegraphed once, ahead, on its route; the cadence follows the first latch', () => {
    const { state } = makeRun();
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
    sink.__noticeBusy = true;
    step(state, DT);
    sink.__noticeBusy = false;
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
        sink.__sfx = [];
        sink.__feedback = [];
        const state = createState() as SimState;
        state.level = levels['aube-des-dunes'];
        state.mode = mode;
        state.metaBridge = {
            model: { save: { stats: { runs: 1, trickKinds: ['grind', 'grab'] } } },
        } as unknown as SimState['metaBridge'];
        resetPlayer(state);
        state.playing = true;
        return state;
    };
    const libre = quiet('libre');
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
                const grinds = events.filter((e) => e.type === 'trick' && e.kind === 'grind');
                assert.equal(grinds.length, 1, 'only the air entry of rail A is a trick');
                const start = events.filter((e) => e.type === 'grind:start').at(-1)!;
                assert.equal(start.railId, b.id);
                assert.equal(start.fromAir, false);
                assert.ok(state.combo.hold === true && comboActive(state.combo), 'the chain is held on rail B');
                assertStepOrder(events);
            }
        }
    }
    assert.ok(checked >= 1, 'a phrase pair where the roll-off reaches rail B');
});
