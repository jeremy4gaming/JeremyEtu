// Horizons 3.0 « Flow » V3 — la jauge et le mode Flow (règles pures de FlowMode.js)
// et le score par mode (Libre, Voyage, Zen). Les tests de trick et de runtime
// sont dans journey-flow-grammar, journey-flow-effects et journey-flow-human.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT } from './journey-bots.ts';

const F = await import('../../Scripts/journey/FlowMode.ts');
const { STEP_ORDER, EVENT_CONTRACT } = await import('../../Scripts/journey/meta/Events.ts');
const { createFlow, flowGain, flowBreak, flowTick, flowCapBonus, flowRules, FLOW_MODE, FLOW_GAIN, FLOW_RULES } = F;

// ------------------------------------------------------------------ pure rules
void test('Flow gauge: fills from gains, decays after a pause, drops on a hard landing, collapses on a wipeout', () => {
    const flow = createFlow();
    assert.equal(flowGain(flow, FLOW_GAIN.flip), 0);
    assert.equal(flow.gauge, FLOW_GAIN.flip);
    // No decay during decayDelay, then FLOW_MODE.decay per second.
    for (let t = 0; t < FLOW_MODE.decayDelay - 0.05; t += DT) flowTick(flow, DT, 0);
    assert.equal(flow.gauge, FLOW_GAIN.flip);
    for (let t = 0; t < 1; t += DT) flowTick(flow, DT, 0);
    assert.ok(Math.abs(flow.gauge - (FLOW_GAIN.flip - FLOW_MODE.decay * (1.05 - DT))) < 0.004, `gauge ${flow.gauge}`);
    flowGain(flow, 0.5);
    const before = flow.gauge;
    assert.equal(flowBreak(flow, 'difficult'), false);
    assert.ok(Math.abs(flow.gauge - (before - FLOW_MODE.difficultDrop)) < 1e-9);
    const kept = flow.gauge;
    flowBreak(flow, 'wipeout');
    assert.ok(Math.abs(flow.gauge - kept * FLOW_MODE.wipeoutKeep) < 1e-9);
    assert.equal(flow.active, false);
});

void test('Flow mode: starts full or at ×4 (once per chain), lasts, extends with tricks up to maxTime, deepens, ends', () => {
    const flow = createFlow();
    flowGain(flow, 1);
    assert.equal(flowTick(flow, DT, 0), 'start');
    assert.equal(flow.trigger, 'gauge');
    assert.equal(flow.level, 1);
    assert.equal(flow.count, 1);
    assert.equal(flow.timeLeft, FLOW_MODE.duration);
    // A trick while active extends it (gain × extendPerGauge s), never past maxTime.
    const added = flowGain(flow, FLOW_GAIN.flip);
    assert.ok(Math.abs(added - FLOW_GAIN.flip * FLOW_MODE.extendPerGauge) < 1e-9);
    for (let i = 0; i < 40; i++) flowGain(flow, FLOW_GAIN.flip);
    assert.equal(flow.timeLeft, FLOW_MODE.maxTime);
    assert.equal(flow.level, FLOW_MODE.maxLevel, 'chaining deepens the Flow');
    let edge = null,
        seconds = 0;
    while (edge !== 'end' && seconds < 30) {
        edge = flowTick(flow, DT, 0);
        seconds += DT;
    }
    assert.equal(edge, 'end');
    assert.ok(Math.abs(seconds - FLOW_MODE.maxTime) < 0.02);
    assert.equal(flow.gauge, 0);
    assert.equal(flow.best, flow.seconds);
    // The ×4 trigger: once per chain, re-armed only when the multiplier falls under it.
    const combo = createFlow();
    assert.equal(flowTick(combo, DT, 4), 'start');
    assert.equal(combo.trigger, 'combo');
    for (let t = 0; t < FLOW_MODE.duration + 0.1; t += DT) flowTick(combo, DT, 5);
    assert.equal(combo.active, false);
    for (let t = 0; t < 1; t += DT) assert.equal(flowTick(combo, DT, 5), null, 'the same ×5 chain cannot re-enter');
    flowTick(combo, DT, 0);
    assert.equal(flowTick(combo, DT, 4), 'start', 'a new ×4 chain can');
    // A wipeout ends it at once; a difficult landing costs time.
    flowGain(combo, 0.2);
    const left = combo.timeLeft;
    flowBreak(combo, 'difficult');
    assert.ok(Math.abs(combo.timeLeft - (left - FLOW_MODE.difficultCost)) < 1e-9);
    assert.equal(flowBreak(combo, 'wipeout'), true);
    assert.equal(combo.active, false);
    assert.equal(combo.gauge, 0);
});

void test('Flow rules per mode: Libre ×2 and +8 u/s (+2 per level); Voyage speed only; Zen none', () => {
    assert.deepEqual([FLOW_RULES.libre.score, FLOW_RULES.voyage.score], [2, 1]);
    const flow = createFlow();
    assert.equal(flowCapBonus(flow, flowRules('libre')), 0, 'idle: no bonus');
    flowGain(flow, 1);
    flowTick(flow, DT, 0);
    assert.equal(flowCapBonus(flow, flowRules('libre')), 8);
    assert.equal(flowCapBonus(flow, flowRules('voyage')), 4);
    flow.level = 3;
    assert.equal(flowCapBonus(flow, flowRules('libre')), 12);
    const zen = createFlow(false);
    flowGain(zen, 1);
    assert.equal(zen.gauge, 0);
    assert.equal(flowTick(zen, DT, 5), null);
    assert.equal(flowRules('zen').enabled, false);
    // Event contract.
    for (const type of ['flow:start', 'flow:end'])
        assert.ok((EVENT_CONTRACT as Record<string, unknown>)[type] && STEP_ORDER.includes(type), type);
});
