import test from 'node:test';
import assert from 'node:assert/strict';
import { courseLevel } from '../../Scripts/echo/game/Levels.ts';
import { createSimulation, placePlayer, stepSimulation } from '../../Scripts/echo/game/Simulation.ts';
import { lintLevel } from '../../Scripts/echo/game/levels/Lint.ts';
import { landingBot } from './echo-game-bots.ts';
import { run } from './echo-game-helpers.ts';

// Marées v6 (`?level=marees6`) : l'eau qui monte et descend. Bassins, courants, Pinceurs, Sauteurs, roue à aubes,
// conduites à glisser, crue verticale, et la Vanne-mère à trois phases.
void test('marees6 has no blocking lint issue and few pacing warnings', () => {
    const issues = lintLevel(courseLevel('marees'));
    assert.deepEqual(
        issues.filter((i) => i.severity === 'error'),
        []
    );
    assert.ok(issues.filter((i) => i.severity === 'warn').length <= 9, 'pacing warnings (baseline 9)');
});

void test('marees6 is built around water', () => {
    const level = courseLevel('marees');
    assert.equal(level.theme, 'marees');
    assert.ok(level.length > 500, 'a full level');
    assert.ok((level.waters ?? []).length >= 5, 'pools to swim');
    assert.ok(
        (level.waters ?? []).some((w) => (w.flow?.x ?? 0) >= 4),
        'a fast current'
    );
    assert.ok(level.tide && level.tide.high > level.tide.low, 'a tide');
    assert.ok(
        level.platforms.some((p) => p.orbit),
        'a paddle wheel'
    );
    assert.ok(
        level.chases?.some((c) => c.axis === 'y'),
        'a rising flood'
    );
    assert.ok(level.enemies.filter((e) => e.kind === 'pinceur').length >= 8, 'Pinceurs');
    assert.ok(level.enemies.filter((e) => e.kind === 'sauteur').length >= 3, 'Sauteurs');
    assert.equal(level.enemies.filter((e) => e.kind === 'cage').length, 10, 'ten cages');
    assert.equal(level.pickups.filter((p) => p.kind === 'memory').length, 3);
    assert.deepEqual(
        level.pickups
            .filter((p) => p.kind === 'letter')
            .map((p) => p.letter)
            .join(''),
        'SILE'
    );
    assert.equal(level.rooms?.length, 2);
    assert.equal(level.doors?.length, 4);
});

void test('the reference robot swims, slides and climbs marees6 to the end without a death', () => {
    const state = createSimulation(courseLevel('marees'));
    let swam = false;
    let slid = false;
    for (let i = 0; i < 120 * 200 && !state.finished; i++) {
        stepSimulation(state, landingBot(state));
        swam ||= state.player.swimming;
        slid ||= state.player.sliding > 0;
    }
    assert.ok(state.finished, `finishes (x ${state.player.x.toFixed(0)})`);
    assert.equal(state.deaths, 0);
    assert.ok(swam && slid, 'the new verbs are on the main route');
});

void test('the Vanne-mère goes through its phases and can be beaten', () => {
    const state = createSimulation(courseLevel('marees'));
    const boss = state.foes.find((f) => f.script === 'vanne-mere');
    assert.ok(boss);
    assert.equal(boss.maxHp, 8);
    placePlayer(state, boss.x - 30);
    const phases = new Set<number>();
    const water = state.level.waters?.find((item) => item.id === 'arena-flood');
    assert.ok(water, 'the arena has a water');
    let deepest = 0;
    let swam = false;
    for (let i = 0; i < 120 * 120 && !state.finished; i++) {
        stepSimulation(state, landingBot(state));
        phases.add(boss.scriptPhase);
        deepest = Math.max(deepest, water.h);
        swam ||= state.player.swimming;
    }
    assert.ok(deepest > 2, 'the second phase floods the arena');
    assert.ok(swam, 'the fight is partly swum');
    assert.equal(water.h, 0, 'and the third drains it');
    assert.ok(state.finished, 'the level ends once the boss falls');
    assert.equal(state.deaths, 0);
    assert.ok(phases.has(0) && phases.has(1) && phases.has(2), 'three phases were played');
});

void test('standing still in the dike, the flood catches up', () => {
    const state = createSimulation(courseLevel('marees'));
    const flood = state.level.chases?.find((c) => c.axis === 'y');
    assert.ok(flood);
    placePlayer(state, flood.from + 1);
    run(state, 0.1, () => ({ x: 1 }));
    assert.ok(state.chase, 'the flood starts');
    const deaths = state.deaths;
    run(state, 12, () => ({}));
    assert.ok(state.deaths > deaths || state.events.some((e) => e.type === 'respawn'), 'the water caught the player');
});
