// Effects of Flow on the real step: points and cap for each mode, the pull on the relics, its end with a fall, and a
// complete Libre run.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT, makeRun, ride, Sim, T, W } from '../bots/bots.ts';
import type { BotState } from '../bots/bots.ts';
import type { RunMode } from '../../../Scripts/journey/run-mode.ts';
import { assertStepOrder, only } from '../support/events.ts';
import { air, FOOT, land, startFlow, tricksOf, X0 } from './helpers.ts';
import { required } from '../../../Scripts/shared/required.ts';

const F = await import('../../../Scripts/journey/flow-mode.ts');
const { flowGain } = F;

void test('Flow effects on the real step: Libre doubles trick points and raises the cap; Voyage keeps the speed only; Zen has no Flow', () => {
    const pointsOf = (mode: RunMode, flow: boolean) => {
        const state = makeRun('aube-des-dunes', 3, mode);
        if (flow) startFlow(state);
        air(state, X0, 0.3, -2, { turns: 2 });
        land(state);
        return { points: required(tricksOf(state)[0], 'tricks[0]').points, bonus: state.speedCapBonus, state };
    };
    const calm = pointsOf('libre', false),
        flowing = pointsOf('libre', true);
    assert.equal(calm.points, 650);
    assert.equal(flowing.points, 1300, 'Flow ×2 in Libre');
    assert.equal(flowing.bonus, 8);
    assert.equal(W.speedCap(W.travelProfile('libre'), flowing.bonus), 48);
    const voyage = pointsOf('voyage', true);
    assert.equal(voyage.points, 650, 'Voyage: no score effect');
    assert.equal(voyage.bonus, 4);
    assert.equal(voyage.state.storm.enabled, false, 'no storm in Voyage');
    const zen = makeRun('aube-des-dunes', 3, 'zen');
    assert.equal(zen.flow.enabled, false);
    flowGain(zen.flow, 1);
    Sim.step(zen, DT);
    assert.equal(zen.flow.active, false);
    assert.equal(zen.storm.enabled, false);
    // Flow pushes a grounded rider on sand toward the raised cap.
    const push = makeRun('aube-des-dunes', 3);
    startFlow(push);
    Object.assign(push, { x: X0, y: T.terrainHeight(push.level, X0) + FOOT, grounded: true, speed: 20, vy: 0 });
    const reference = makeRun('aube-des-dunes', 3);
    Object.assign(reference, {
        x: X0,
        y: T.terrainHeight(reference.level, X0) + FOOT,
        grounded: true,
        speed: 20,
        vy: 0,
    });
    for (let i = 0; i < 60; i++) {
        Sim.step(push, DT);
        Sim.step(reference, DT);
    }
    assert.ok(push.speed > reference.speed + 0.5, `flow ${push.speed.toFixed(2)} vs ${reference.speed.toFixed(2)}`);
});

void test('Flow magnet: relics are gathered from a little further during Flow', () => {
    const reach = (flowOn: boolean) => {
        const state = makeRun('aube-des-dunes', 3);
        if (flowOn) startFlow(state);
        Object.assign(state, { x: X0, y: T.terrainHeight(state.level, X0) + FOOT, grounded: true, speed: 0.001 });
        state.collectibles = [
            { id: 'level:magnet', x: X0 + 1.1, y: state.y + 1.6, points: 50, route: null, mesh: { visible: true } },
        ] as unknown as BotState['collectibles'];
        Sim.step(state, DT);
        return state.coins;
    };
    assert.equal(reach(false), 0);
    assert.equal(reach(true), 1);
});

void test('a wipeout ends Flow: flow:end (reason wipeout) in STEP_ORDER, gauge collapsed, cap bonus removed; the storm surges', () => {
    const state = makeRun('aube-des-dunes', 3);
    startFlow(state);
    air(state, X0, 0.3, -2);
    state.rotation = Math.PI; // upside down: a wipeout
    const { x } = state.storm;
    land(state);
    Sim.step(state, DT);
    assert.equal(only(state.recorded, 'wipeout').length, 1);
    assert.equal(only(state.recorded, 'flow:end')[0]?.reason, 'wipeout');
    assert.equal(state.flow.active, false);
    assert.equal(state.flow.gauge, 0);
    assert.equal(state.speedCapBonus, 0);
    assert.ok(state.storm.x - x > state.storm.params.surge.wipeout, 'the storm surged');
    assertStepOrder(state.recorded);
});

void test('a tricks rider on seeded Libre terrain enters Flow repeatedly; events alternate and validate; cap = 40 + Flow bonus', () => {
    for (const [id, seed] of [
        ['aube-des-dunes', 11],
        ['les-falaises-roses', 2026],
    ] as [string, number][]) {
        const state = makeRun(id, seed);
        let maxOver = 0;
        const probe = () => {
            const cap = W.speedCap(W.travelProfile('libre'), 12);
            maxOver = Math.max(maxOver, state.speed - cap);
            if (state.flow.active) assert.equal(state.speedCapBonus, 8 + 2 * (state.flow.level - 1));
        };
        ride(state, 'tricks', 300, { onStep: probe });
        assert.ok(maxOver <= 1e-9, `speed beyond 52: ${maxOver}`);
        const flows = state.recorded.map(({ type }) => type).filter((type) => type.startsWith('flow:'));
        assert.ok(flows.filter((type) => type === 'flow:start').length >= 2, `${id}: ${flows.length} flow events`);
        for (let i = 0; i < flows.length; i++) assert.equal(flows[i], i % 2 === 0 ? 'flow:start' : 'flow:end');
        const tricks = tricksOf(state);
        assert.ok(state.runStats.perfects > 5 && tricks.length > 20);
        assert.ok(
            tricks.some(({ direction }) => direction === 'back'),
            'back flips used'
        );
        assert.ok(state.runStats.bestTrick!.points >= 1200, `best ${state.runStats.bestTrick!.name}`);
        assert.ok(
            state.recorded.some(({ type }) => type === 'gap:clear' || type === 'obstacle:clear'),
            'hazards cleared'
        );
        assertStepOrder(state.recorded);
    }
});
