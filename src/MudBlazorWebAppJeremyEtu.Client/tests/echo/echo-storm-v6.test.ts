import test from 'node:test';
import assert from 'node:assert/strict';
import { courseLevel } from '../../Scripts/echo/game/Levels.ts';
import { createSimulation, placePlayer, stepSimulation } from '../../Scripts/echo/game/Simulation.ts';
import { lintLevel } from '../../Scripts/echo/game/levels/Lint.ts';
import { landingBot } from './echo-game-bots.ts';
import { run } from './echo-game-helpers.ts';

// Orage v6 (`?level=orage6`) : le vent et la foudre. Vent de dos, rafales de face, paratonnerres qui allument des
// ponts, verglas, planches d'éclair, tour, mur d'orage, et le Cœur de l'orage à trois phases.
void test('orage6 has no blocking lint issue and few pacing warnings', () => {
    const issues = lintLevel(courseLevel('orage'));
    assert.deepEqual(
        issues.filter((i) => i.severity === 'error'),
        []
    );
    assert.ok(issues.filter((i) => i.severity === 'warn').length <= 8, 'pacing warnings (baseline 8)');
});

void test('orage6 is built around wind and lightning', () => {
    const level = courseLevel('orage');
    assert.equal(level.theme, 'orage');
    assert.ok(level.length > 500, 'a full level');
    const winds = (level.updrafts ?? []).filter((u) => u.push && !u.lift);
    assert.ok(winds.some((u) => (u.push ?? 0) > 0) && winds.some((u) => (u.push ?? 0) < 0), 'tail and head winds');
    assert.ok(
        winds.some((u) => u.gust),
        'gusts'
    );
    assert.ok((level.switches ?? []).length >= 3, 'lightning rods');
    assert.ok(level.platforms.filter((p) => p.when).length >= 10, 'bridges lit by the rods');
    assert.ok(level.platforms.filter((p) => p.blink).length >= 6, 'lightning planks');
    assert.ok(level.platforms.filter((p) => p.slick && p.rise).length >= 3, 'ice slopes');
    assert.ok(
        level.chases?.some((c) => c.rubber && c.breaks),
        'the storm wall'
    );
    assert.ok(level.enemies.some((e) => e.kind === 'nuee') && level.enemies.some((e) => e.kind === 'givreur'));
    assert.equal(level.enemies.filter((e) => e.kind === 'cage').length, 10, 'ten cages');
    assert.equal(level.pickups.filter((p) => p.kind === 'memory').length, 3);
    assert.equal(
        level.pickups
            .filter((p) => p.kind === 'letter')
            .map((p) => p.letter)
            .join(''),
        'SILE'
    );
    assert.equal(level.rooms?.length, 2);
    assert.equal(level.doors?.length, 4);
});

void test('without striking its rod, a lightning bridge is not there', () => {
    const state = createSimulation(courseLevel('orage'));
    const rod = state.level.switches?.[0];
    assert.ok(rod);
    placePlayer(state, rod.x + 1.6);
    run(state, 3, () => ({ x: 1 }));
    assert.ok(state.deaths > 0 || state.player.y < rod.y - 2, 'walking past the rod falls into the void');
});

void test('the reference robot strikes the rods and crosses orage6 without a death', () => {
    const state = createSimulation(courseLevel('orage'));
    for (let i = 0; i < 120 * 200 && !state.finished; i++) stepSimulation(state, landingBot(state));
    assert.ok(state.finished, `finishes (x ${state.player.x.toFixed(0)})`);
    assert.equal(state.deaths, 0);
    assert.ok(
        state.level.switches?.every((s) => s.on),
        'every rod was lit'
    );
});

void test('the Cœur de l’orage goes through its phases and can be beaten', () => {
    const state = createSimulation(courseLevel('orage'));
    const boss = state.foes.find((f) => f.script === 'coeur-orage');
    assert.ok(boss);
    assert.equal(boss.maxHp, 8);
    placePlayer(state, boss.x - 30);
    const phases = new Set<number>();
    const floor = boss.y;
    let highest = 0;
    for (let i = 0; i < 120 * 120 && !state.finished; i++) {
        stepSimulation(state, landingBot(state));
        phases.add(boss.scriptPhase);
        highest = Math.max(highest, boss.y - floor);
    }
    assert.ok(state.finished, 'the level ends once the boss falls');
    assert.equal(state.deaths, 0);
    assert.ok(phases.has(0) && phases.has(1) && phases.has(2), 'three phases were played');
    assert.ok(highest > 3, 'in the last one it rises above the arena');
});

void test('at two hit points the Cœur fires a volley that can be punched back', () => {
    const state = createSimulation(courseLevel('orage'));
    const boss = state.foes.find((f) => f.script === 'coeur-orage');
    assert.ok(boss);
    placePlayer(state, boss.x - 12);
    boss.hp = 2;
    let volley = false;
    for (let i = 0; i < 120 * 12 && !volley; i++) {
        stepSimulation(state, landingBot(state));
        volley = state.shots.some((s) => !s.solid);
    }
    assert.ok(volley, 'the third phase shoots');
    assert.equal(boss.scriptPhase, 2);
});
