import assert from 'node:assert/strict';
import { test } from 'node:test';

// Flow V4 UI onboarding hooks (runtime/Simulation.js): back flip, Flow, storm —
// words only, once per run, silenced by the save like the R4 hints. Real step()
// through the bots harness (presentation stubbed; announce records notices).

void test('Flow V4 onboarding: Flow, storm and back-flip hints show once, on a free notice line, never after the run limit', async () => {
    const { makeRun, Sim, DT } = await import('./journey-bots.ts');
    const { ONBOARD_FLOW, ONBOARD_FLOW_ALL, ONBOARD_FLOW_TEXT, ONBOARD_RUN_LIMIT, onboardingFlowMask } = Sim;
    for (const text of Object.values(ONBOARD_FLOW_TEXT)) {
        assert.doesNotMatch(text, /\d/, text);
        assert.ok(text.length <= 40, text);
    }
    assert.equal(onboardingFlowMask(null, 'libre'), 0);
    assert.equal(onboardingFlowMask({ stats: { runs: ONBOARD_RUN_LIMIT } }, 'libre'), ONBOARD_FLOW_ALL);
    assert.equal(onboardingFlowMask({ stats: { runs: 1 } }, 'zen'), ONBOARD_FLOW_ALL, 'Zen: first run only');
    const texts: string[] = Object.values(ONBOARD_FLOW_TEXT);
    const bag = globalThis as unknown as { __notices?: string[] };
    const hints = () => (bag.__notices ?? []).filter((message) => texts.includes(message));
    bag.__notices = [];
    const state = makeRun('aube-des-dunes', 11, 'libre');
    assert.equal(state.onboardFlow, 0, 'a fresh save teaches');
    assert.ok(state.flow && state.storm && state.achievement);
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
    Sim.jump(state);
    assert.ok(state.vy >= 9, `vy ${state.vy}`);
    assert.deepEqual(hints(), [ONBOARD_FLOW_TEXT.flow, ONBOARD_FLOW_TEXT.storm, ONBOARD_FLOW_TEXT.back]);
    assert.equal(state.onboardFlow, ONBOARD_FLOW_ALL);
    // Voyage: no storm hint; a back spin found alone silences its hint.
    bag.__notices = [];
    const voyage = makeRun('aube-des-dunes', 11, 'voyage');
    voyage.runSeconds = 40;
    voyage.spinDir = 1;
    Sim.step(voyage, DT);
    assert.deepEqual(hints(), []);
    assert.equal(voyage.onboardFlow & ONBOARD_FLOW.back, ONBOARD_FLOW.back);
    // Libre after the run limit: nothing.
    bag.__notices = [];
    const veteran = makeRun('aube-des-dunes', 11, 'libre');
    veteran.onboardFlow = onboardingFlowMask({ stats: { runs: ONBOARD_RUN_LIMIT } }, 'libre');
    assert.ok(veteran.flow);
    veteran.flow.gauge = 0.9;
    veteran.runSeconds = 34;
    Sim.step(veteran, DT);
    assert.deepEqual(hints(), []);
});
