import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSave } from '../../../Scripts/journey/meta/save.ts';
import { presented } from '../support/stub-modules.ts';

/** The save of a player who has ridden this many times. */
function savedAfter(runs: number) {
    const save = createSave(1);
    save.stats.runs = runs;
    return save;
}

// UI onboarding hooks (runtime/simulation.ts): back flip, Flow, storm —
// words only, once per run, silenced by the save like the other hints. Real step()
// through the bots harness (presentation stubbed; announce records notices).

void test('Onboarding: Flow, storm and back-flip hints show once, on a free notice line, never after the run limit', async () => {
    // The stubs of the bots come first: they are in place before the simulation is loaded.
    const { makeRun, Sim, DT } = await import('../bots/bots.ts');
    const { jump } = await import('../../../Scripts/journey/runtime/simulation/launch.ts');
    const { ONBOARD_FLOW, ONBOARD_FLOW_ALL, ONBOARD_FLOW_TEXT, ONBOARD_RUN_LIMIT, onboardingFlowMask } =
        await import('../../../Scripts/journey/runtime/onboarding.ts');
    for (const text of Object.values(ONBOARD_FLOW_TEXT)) {
        assert.doesNotMatch(text, /\d/, text);
        assert.ok(text.length <= 40, text);
    }
    assert.equal(onboardingFlowMask(null, 'libre'), 0);
    assert.equal(onboardingFlowMask(savedAfter(ONBOARD_RUN_LIMIT), 'libre'), ONBOARD_FLOW_ALL);
    assert.equal(onboardingFlowMask(savedAfter(1), 'zen'), ONBOARD_FLOW_ALL, 'Zen: first run only');
    const texts: string[] = Object.values(ONBOARD_FLOW_TEXT);
    const hints = () => presented.notices.filter((message) => texts.includes(message));
    presented.notices = [];
    const state = makeRun('aube-des-dunes', 11, 'libre');
    assert.equal(state.onboardFlow, 0, 'a fresh save teaches');
    state.flow.gauge = 0.5;
    Sim.step(state, DT);
    Sim.step(state, DT);
    assert.deepEqual(hints(), [ONBOARD_FLOW_TEXT.flow]);
    state.runSeconds = state.storm.params.grace - 5;
    Sim.step(state, DT);
    Sim.step(state, DT);
    assert.deepEqual(hints(), [ONBOARD_FLOW_TEXT.flow, ONBOARD_FLOW_TEXT.storm]);
    // Back flip: a real take-off after a landed flip.
    state.achievement.flips = 1;
    state.grounded = true;
    state.charge = 1;
    state.speed = 18;
    jump(state);
    assert.ok(state.vy >= 9, `vy ${state.vy}`);
    assert.deepEqual(hints(), [ONBOARD_FLOW_TEXT.flow, ONBOARD_FLOW_TEXT.storm, ONBOARD_FLOW_TEXT.back]);
    assert.equal(state.onboardFlow, ONBOARD_FLOW_ALL);
    // Voyage: no storm hint; a back spin found alone silences its hint.
    presented.notices = [];
    const voyage = makeRun('aube-des-dunes', 11, 'voyage');
    voyage.runSeconds = 40;
    voyage.spinDir = 1;
    Sim.step(voyage, DT);
    assert.deepEqual(hints(), []);
    assert.equal(voyage.onboardFlow & ONBOARD_FLOW.back, ONBOARD_FLOW.back);
    // Libre after the run limit: nothing.
    presented.notices = [];
    const veteran = makeRun('aube-des-dunes', 11, 'libre');
    veteran.onboardFlow = onboardingFlowMask(savedAfter(ONBOARD_RUN_LIMIT), 'libre');
    veteran.flow.gauge = 0.9;
    veteran.runSeconds = 34;
    Sim.step(veteran, DT);
    assert.deepEqual(hints(), []);
});
