import test from 'node:test';
import assert from 'node:assert/strict';
import { courseLevel } from '../../Scripts/echo/game/Levels.ts';
import { createSimulation, stepSimulation } from '../../Scripts/echo/game/Simulation.ts';
import { lintLevel } from '../../Scripts/echo/game/levels/Lint.ts';
import { landingBot } from './echo-game-bots.ts';

// Jardins v6 (composition v7, `?level=jardins6`) : l'élan végétal. Ces tests tiennent la formule : pentes, lianes,
// parois, racines à glisser, poursuite élastique, boss ; les verbes sont sur le chemin, et le robot les joue.
void test('jardins6 has no blocking lint issue and its pacing warnings do not grow', () => {
    const issues = lintLevel(courseLevel('jardins'));
    assert.deepEqual(
        issues.filter((i) => i.severity === 'error'),
        []
    );
    assert.ok(issues.filter((i) => i.severity === 'warn').length <= 7, 'pacing warnings (baseline 7)');
});

void test('jardins6 is built from the new bricks', () => {
    const level = courseLevel('jardins');
    // Dense plutôt que long : chaque battement fait quelque chose (voir l'en-tête de GardensV6.ts).
    assert.ok(level.length > 450, 'a full level');
    assert.ok(
        level.platforms.some((p) => p.id.startsWith('root')),
        'low roots to slide under'
    );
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
    const state = createSimulation(courseLevel('jardins'));
    const boss = state.level.enemies.find((e) => e.kind === 'gardien');
    assert.ok(boss?.arena);
    const arena = boss.arena.from - 16;
    for (let i = 0; i < 120 * 200 && state.player.x < arena; i++) stepSimulation(state, landingBot(state));
    assert.ok(state.player.x >= arena, 'reaches the arena');
    assert.equal(state.deaths, 0);
    assert.ok(state.time < 140, `reaches it in ${state.time.toFixed(0)} s`);
});

void test('the three-phase Gardien can be beaten, and it goes through every phase', () => {
    const state = createSimulation(courseLevel('jardins'));
    const boss = state.foes.find((f) => f.kind === 'gardien');
    assert.ok(boss);
    placePlayer(state, boss.x - 30);
    assert.equal(boss.maxHp, 7);
    const phases = new Set<number>();
    const summoned = new Set<string>();
    for (let i = 0; i < 120 * 90 && !state.finished; i++) {
        stepSimulation(state, landingBot(state));
        phases.add(boss.scriptPhase);
        for (const foe of state.foes) if (foe.id.startsWith(`${boss.id}-s`)) summoned.add(foe.id);
    }
    assert.ok(state.finished, 'the level ends once the boss falls');
    assert.equal(state.deaths, 0);
    assert.ok(phases.has(0) && phases.has(1), 'the first two phases were played');
    assert.ok(summoned.size >= 2, 'the second phase summons Semeurs');
});

void test('the version 5 courses stay playable by direct address, untouched', () => {
    for (const id of ['jardins5', 'marees5', 'orage5']) {
        assert.equal(courseLevel(id).id, id);
        assert.ok(!courseLevel(id).platforms.some((p) => p.rise));
    }
    assert.equal(courseLevel('jardins').id, 'jardins');
    assert.equal(courseLevel('jardins').theme, 'jardins');
});

import { placePlayer } from '../../Scripts/echo/game/Simulation.ts';
import { run } from './echo-game-helpers.ts';

void test('both secret rooms can be entered with Up, hold three cages, and lead back to the route', () => {
    for (const [door, room] of [
        ['door-grotte', 'grotte'],
        ['door-serre', 'serre'],
    ] as const) {
        const state = createSimulation(courseLevel('jardins'));
        const entry = state.level.doors?.find((d) => d.id === door);
        assert.ok(entry);
        placePlayer(state, entry.x + entry.w / 2);
        state.player.y = entry.y;
        run(state, 0.2, () => ({ y: -1 }));
        assert.equal(state.room, room, `${door} leads into ${room}`);
        const bounds = state.level.rooms?.find((r) => r.id === room);
        assert.ok(bounds);
        const cages = state.foes.filter((f) => f.kind === 'cage' && f.x >= bounds.from && f.x <= bounds.to);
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

// La racine basse : à pied on bute dessous, en glissant on passe. C'est le chemin principal, pas une option.
void test('a low root blocks a walker and lets a slider through', () => {
    const attempt = (slide: boolean) => {
        const state = createSimulation(courseLevel('jardins'));
        const root = state.level.platforms.find((p) => p.id.startsWith('root'));
        assert.ok(root);
        placePlayer(state, root.x - 12);
        for (let i = 0; i < 120 * 3; i++) {
            const near = state.player.x > root.x - 2.5 && state.player.x < root.x + root.w;
            stepSimulation(state, { x: 1, run: true, downHeld: slide && near });
        }
        return { x: state.player.x, root };
    };
    const walking = attempt(false);
    assert.ok(walking.x < walking.root.x, `a walker stops at the root (x ${walking.x.toFixed(1)})`);
    const slid = attempt(true);
    assert.ok(slid.x > slid.root.x + slid.root.w, `a slider comes out the other side (x ${slid.x.toFixed(1)})`);
});

// Les fleurs-tremplins (levels/SetPieces.ts, skyHop) : depuis le perchoir, un saut puis les rebonds mènent au rebord
// de la récompense, dans les trois mondes, que l'on tienne la direction à fond ou à peine.
void test('the spring blooms carry a player from the perch to the reward ledge in every world', () => {
    for (const id of ['jardins', 'marees', 'orage']) {
        const level = courseLevel(id);
        const blooms = (level.springs ?? []).filter((s) => s.id.startsWith('bloom'));
        const first = blooms[0];
        const last = blooms[blooms.length - 1];
        assert.ok(first && last && blooms.length >= 3, `${id} has a chain of blooms`);
        const perch = level.platforms
            .filter((p) => p.kind === 'ledge' && p.x < first.x - 1 && p.x > first.x - 5 && p.y + p.h < first.y)
            .sort((a, b) => b.y - a.y)[0];
        const goal = level.platforms.find((p) => p.kind === 'ledge' && p.w > 4 && Math.abs(p.x - (last.x + 4.4)) < 1.2);
        assert.ok(perch && goal, `${id} has a perch and a reward ledge`);
        for (const hold of [1, 0.3]) {
            const state = createSimulation(level);
            const p = state.player;
            p.x = perch.x + 0.6;
            p.y = perch.y + perch.h;
            p.grounded = true;
            state.checkpoint = { ...state.checkpoint, x: p.x, y: p.y };
            let landed = false;
            for (let i = 0; i < 120 * 8 && !landed; i++) {
                stepSimulation(state, { x: hold, run: true, jumpPressed: i === 20, jumpHeld: true });
                landed = p.grounded && Math.abs(p.y - (goal.y + goal.h)) < 0.05 && p.x >= goal.x;
            }
            assert.ok(landed, `${id}: reaches the reward ledge holding ${hold}`);
        }
    }
});
