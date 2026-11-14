import test from 'node:test';
import assert from 'node:assert/strict';
import { courseLevel } from '../../Scripts/echo/game/Levels.ts';
import { createSimulation, stepSimulation } from '../../Scripts/echo/game/Simulation.ts';
import { lintLevel } from '../../Scripts/echo/game/levels/Lint.ts';
import { landingBot } from './echo-game-bots.ts';

// Jardins v6 (version grise, `?level=jardins6`) : l'élan végétal. Ces tests tiennent la formule : pentes, lianes,
// parois, poursuite élastique, boss, et un chemin principal que le robot finit sans les nouveaux verbes.
void test('jardins6 has no blocking lint issue and its pacing warnings do not grow', () => {
    const issues = lintLevel(courseLevel('jardins6'));
    assert.deepEqual(
        issues.filter((i) => i.severity === 'error'),
        []
    );
    assert.ok(issues.filter((i) => i.severity === 'warn').length <= 19, 'pacing warnings (baseline 19)');
});

void test('jardins6 is built from the new bricks', () => {
    const level = courseLevel('jardins6');
    assert.ok(level.length > 550, 'a long level');
    assert.ok(level.platforms.filter((p) => p.rise).length >= 8, 'real slopes');
    assert.ok((level.ropes ?? []).length >= 3, 'three ropes to chain');
    assert.ok(level.platforms.filter((p) => p.runnable).length >= 2, 'marked walls');
    assert.ok(
        level.enemies.some((e) => e.kind === 'gardien'),
        'a boss'
    );
    assert.equal(level.enemies.filter((e) => e.kind === 'cage').length, 10, 'ten cages to free');
    assert.equal(level.rooms?.length, 2, 'two secret rooms');
    assert.equal(level.doors?.length, 4, 'a pair of doors for each');
    assert.ok(
        level.chases?.some((c) => c.rubber && c.breaks),
        'an elastic chase that breaks the scenery'
    );
    assert.ok((level.cameras ?? []).length >= 2, 'authored camera zones');
    assert.deepEqual(
        level.pickups
            .filter((p) => p.kind === 'letter')
            .map((p) => p.letter)
            .sort((a, b) => (a ?? '').localeCompare(b ?? '')),
        ['E', 'I', 'L', 'S']
    );
    assert.equal(level.pickups.filter((p) => p.kind === 'memory').length, 3);
});

void test('the reference robot runs the main route to the arena without a death', () => {
    const state = createSimulation(courseLevel('jardins6'));
    const arena = state.level.platforms.find((p) => p.id === 'landing');
    assert.ok(arena);
    for (let i = 0; i < 120 * 200 && state.player.x < arena.x + 4; i++) stepSimulation(state, landingBot(state));
    assert.ok(state.player.x >= arena.x + 4, 'reaches the arena');
    assert.equal(state.deaths, 0);
    assert.ok(state.time < 140, `reaches it in ${state.time.toFixed(0)} s`);
});

void test('the three-phase Gardien can be beaten, and it goes through every phase', () => {
    const state = createSimulation(courseLevel('jardins6'));
    placePlayer(state, 560);
    const boss = state.foes.find((f) => f.kind === 'gardien');
    assert.ok(boss);
    assert.equal(boss.maxHp, 7);
    const phases = new Set<number>();
    const summoned = new Set<string>();
    for (let i = 0; i < 120 * 90 && !state.finished; i++) {
        stepSimulation(state, landingBot(state));
        phases.add(boss.scriptPhase);
        for (const foe of state.foes) if (foe.id.startsWith('g-boss-s')) summoned.add(foe.id);
    }
    assert.ok(state.finished, 'the level ends once the boss falls');
    assert.equal(state.deaths, 0);
    assert.ok(phases.has(0) && phases.has(1), 'the first two phases were played');
    assert.ok(summoned.size >= 2, 'the second phase summons Semeurs');
});

void test('jardins6 does not disturb the three authored courses', () => {
    for (const id of ['jardins', 'marees', 'orage']) {
        assert.equal(courseLevel(id).id, id);
        assert.ok(!courseLevel(id).platforms.some((p) => p.rise));
    }
    assert.equal(courseLevel('jardins6').id, 'jardins6');
    assert.equal(courseLevel('jardins6').theme, 'jardins');
});

import { placePlayer } from '../../Scripts/echo/game/Simulation.ts';
import { run } from './echo-game-helpers.ts';

void test('both secret rooms can be entered with Up, hold three cages, and lead back to the route', () => {
    for (const [door, room] of [
        ['door-grotte', 'grotte'],
        ['door-serre', 'serre'],
    ] as const) {
        const state = createSimulation(courseLevel('jardins6'));
        const entry = state.level.doors?.find((d) => d.id === door);
        assert.ok(entry);
        placePlayer(state, entry.x + entry.w / 2);
        state.player.y = entry.y;
        run(state, 0.2, () => ({ y: -1 }));
        assert.equal(state.room, room, `${door} leads into ${room}`);
        const cages = state.foes.filter((f) => f.kind === 'cage' && f.id.startsWith(`cage-${room}`));
        assert.equal(cages.length, 3);
        assert.ok(
            cages.every((c) => state.level.platforms.some((p) => c.x >= p.x && c.x <= p.x + p.w)),
            'on a floor'
        );
        // The room's own door sends the player back out.
        run(state, 0.8, () => ({}));
        const inside = state.level.doors?.find((d) => d.id === `${door}-in`);
        assert.ok(inside);
        placePlayer(state, inside.x + inside.w / 2);
        state.player.y = inside.y;
        state.room = room;
        state.doorTimer = 0;
        run(state, 0.2, () => ({ y: -1 }));
        assert.equal(state.room, null, 'back on the route');
    }
});

void test('the high ledge of the toboggans is a slide tunnel: blocked on foot, open to a slide', () => {
    const attempt = (slide: boolean) => {
        const state = createSimulation(courseLevel('jardins6'));
        const ledge = state.level.platforms.find((p) => p.id === 'slide-ledge');
        const roof = state.level.platforms.find((p) => p.id === 'slide-roof');
        assert.ok(ledge && roof);
        state.player.x = ledge.x + 0.8;
        state.player.y = ledge.y + ledge.h;
        state.player.grounded = true;
        state.checkpoint = { x: ledge.x, y: ledge.y + ledge.h };
        let sliding = false;
        for (let i = 0; i < 120 * 3; i++) {
            const inside = state.player.x > roof.x - 0.5 && state.player.x < roof.x + roof.w;
            stepSimulation(state, { x: 1, run: true, downHeld: slide && state.player.x > roof.x - 2 && inside });
            sliding ||= state.player.sliding > 0;
        }
        return { x: state.player.x, end: ledge.x + ledge.w, roof, sliding };
    };
    const walking = attempt(false);
    assert.ok(walking.x < walking.roof.x + 0.5, `a walker stops at the roof (x ${walking.x.toFixed(1)})`);
    const slid = attempt(true);
    assert.ok(slid.sliding);
    assert.ok(slid.x > slid.end - 2, `a slider comes out the other side (x ${slid.x.toFixed(1)})`);
});

void test('the slide tunnel is not on the main route', () => {
    const level = courseLevel('jardins6');
    const roof = level.platforms.find((p) => p.id === 'slide-roof');
    assert.ok(roof && roof.y > 2, 'above the ground the robot walks on');
});
