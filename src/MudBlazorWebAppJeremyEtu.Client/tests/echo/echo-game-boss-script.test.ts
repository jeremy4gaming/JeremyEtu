import test from 'node:test';
import assert from 'node:assert/strict';
import { BOSS_SCRIPTS, defineBossScript } from '../../Scripts/echo/game/BossScript.ts';
import { arena, foeAt, run } from './echo-game-helpers.ts';
import type { BossScript } from '../../Scripts/echo/game/BossScript.ts';

function fight(script: BossScript, key: string, hp = 4) {
    defineBossScript(key, script);
    const state = arena();
    state.level.length = 90;
    state.level.gateX = 80;
    const boss = foeAt(state, 40, `boss-${key}`, 'gardien', 0, { script: key, hp, arena: { from: 25, to: 55 } });
    state.player.x = 30;
    state.player.invulnerable = 999;
    return { state, boss };
}

void test('the default Gardien is described by data: two phases, enraged under 3 hp', () => {
    const gardien = BOSS_SCRIPTS['gardien'];
    assert.ok(gardien);
    assert.equal(gardien.phases.length, 2);
    // Each loop warns before it attacks, and only `stun` ends the loop.
    for (const phase of gardien.phases) {
        const kinds = phase.loop.map((step) => step.do);
        assert.ok(kinds.indexOf('warn') < kinds.indexOf('waves'));
        assert.equal(kinds.at(-1), 'stun');
    }
});

void test('every authored attack is preceded by a warning step', () => {
    for (const [name, script] of Object.entries(BOSS_SCRIPTS)) {
        for (const phase of script.phases) {
            phase.loop.forEach((step, index) => {
                if (!['waves', 'volley', 'summon'].includes(step.do)) return;
                const before = phase.loop[(index + phase.loop.length - 1) % phase.loop.length];
                assert.ok(before && ['warn', 'summon'].includes(before.do), `${name}: ${step.do} follows a warning`);
            });
        }
    }
});

void test('a volley step fires its count of seeds, spaced by its gap, and can be reflected', () => {
    const { state, boss } = fight(
        {
            phases: [
                {
                    above: 0,
                    loop: [
                        { do: 'warn', t: 0.6 },
                        { do: 'volley', count: 3, gap: 0.4 },
                        { do: 'stun', t: 5 },
                    ],
                },
            ],
        },
        'volley'
    );
    const fired: number[] = [];
    let seen = 0;
    run(state, 4, (s) => {
        const seeds = s.shots.filter((shot) => shot.kind === 'seed').length;
        if (seeds > seen) fired.push(s.time);
        seen = Math.max(seen, seeds);
        return {};
    });
    assert.equal(fired.length, 3);
    assert.ok((fired[1] ?? 0) - (fired[0] ?? 0) >= 0.38);
    assert.equal(boss.phase, 'stun', 'ends in the only vulnerable window');
});

void test('a summon step brings foes into the fight, with unique ids', () => {
    const { state, boss } = fight(
        {
            phases: [
                {
                    above: 0,
                    loop: [
                        { do: 'summon', kind: 'semeur', count: 2 },
                        { do: 'stun', t: 3 },
                    ],
                },
            ],
        },
        'summon'
    );
    run(state, 2);
    const children = state.foes.filter((foe) => foe.id.startsWith(`${boss.id}-s`));
    assert.equal(children.length, 2);
    assert.equal(new Set(children.map((foe) => foe.id)).size, 2);
    assert.ok(children.every((foe) => foe.kind === 'semeur'));
});

void test('a move step slides the boss to a place in the arena in the given time', () => {
    const { state, boss } = fight(
        {
            phases: [
                {
                    above: 0,
                    loop: [
                        { do: 'move', to: 52, t: 1 },
                        { do: 'stun', t: 9 },
                    ],
                },
            ],
        },
        'move'
    );
    run(state, 0.5);
    assert.ok(boss.x > 44 && boss.x < 50, `halfway (${boss.x})`);
    run(state, 1);
    assert.ok(Math.abs(boss.x - 52) < 0.05);
});

void test('the phase changes at the start of a loop, never in the middle of a stun', () => {
    const { state, boss } = fight(
        {
            phases: [
                {
                    above: 2,
                    loop: [
                        { do: 'walk', t: 0.3, speed: 1 },
                        { do: 'stun', t: 1 },
                    ],
                },
                {
                    above: 0,
                    loop: [
                        { do: 'stun', t: 1 },
                        { do: 'warn', t: 0.5 },
                    ],
                },
            ],
        },
        'phases',
        5
    );
    run(state, 0.6);
    assert.equal(boss.phase, 'stun');
    boss.hp = 1; // crosses the threshold during the stun
    run(state, 0.1);
    assert.equal(boss.phase, 'stun', 'the stun is not cut short');
    run(state, 1.2);
    assert.equal(boss.scriptPhase, 1, 'the new loop took over at the boundary');
});

void test('a boss without a script of its own falls back to the Gardien', () => {
    const state = arena();
    const boss = foeAt(state, 24, 'g', 'gardien', 0, { arena: { from: 16, to: 30 } });
    state.player.x = 8;
    run(state, 0.3);
    assert.equal(boss.phase, 'walk');
});

void test('a flood step raises the arena water at its speed, a drain empties it, and its creatures vanish', () => {
    const { state, boss } = fight(
        {
            phases: [
                {
                    above: 0,
                    loop: [
                        { do: 'flood', water: 'pool', to: 2, speed: 1 },
                        { do: 'warn', t: 0.5 },
                        { do: 'summon', kind: 'sauteur', count: 2 },
                        { do: 'flood', water: 'pool', to: 0, speed: 2 },
                        { do: 'stun', t: 9 },
                    ],
                },
            ],
        },
        'flood'
    );
    state.level.waters = [{ id: 'pool', x: 20, y: 0, w: 40, h: 0 }];
    const water = state.level.waters[0]!;
    run(state, 1.05);
    assert.ok(water.h > 0.8 && water.h < 1.2, `rising at 1 m/s (${water.h.toFixed(2)})`);
    run(state, 1.2);
    assert.equal(water.h, 2, 'stops at its level');
    run(state, 1.5);
    const summoned = state.foes.filter((foe) => foe.id.startsWith(`${boss.id}-s`));
    assert.equal(summoned.length, 2);
    run(state, 1.5);
    assert.equal(water.h, 0, 'drained');
    assert.ok(
        summoned.every((foe) => !foe.alive),
        'the creatures of the water go with it'
    );
});

void test('a respawn puts a boss-flooded water back to its rest level', () => {
    const { state } = fight(
        {
            phases: [
                {
                    above: 0,
                    loop: [
                        { do: 'flood', water: 'pool', to: 3, speed: 3 },
                        { do: 'stun', t: 9 },
                    ],
                },
            ],
        },
        'flood-rest'
    );
    state.level.waters = [{ id: 'pool', x: 20, y: 0, w: 40, h: 0 }];
    state.player.invulnerable = 0;
    run(state, 1.5);
    assert.equal(state.level.waters[0]?.h, 3);
    state.player.health = 1;
    state.level.hazards = [{ x: state.player.x - 1, y: state.player.y - 1, w: 3, h: 4 }];
    run(state, 0.1);
    assert.equal(state.deaths, 1);
    assert.equal(state.level.waters[0]?.h, 0);
});

void test('a boss defeat takes its summoned creatures with it', () => {
    const { state, boss } = fight(
        {
            phases: [
                {
                    above: 0,
                    loop: [
                        { do: 'warn', t: 0.2 },
                        { do: 'summon', kind: 'semeur', count: 2 },
                        { do: 'stun', t: 9 },
                    ],
                },
            ],
        },
        'dismiss',
        1
    );
    run(state, 1.5);
    assert.equal(boss.phase, 'stun');
    boss.hp = 1;
    state.player.x = boss.x - 1.6;
    state.player.facing = 1;
    run(state, 0.4, (_, i) => ({ attackPressed: i === 0 }));
    assert.ok(!boss.alive);
    assert.ok(state.foes.filter((f) => f.id.startsWith(`${boss.id}-s`)).every((f) => !f.alive));
});

import { bossLabel } from '../../Scripts/echo/game/BossScript.ts';
import { courseLevel } from '../../Scripts/echo/game/Levels.ts';
import { createSimulation } from '../../Scripts/echo/game/Simulation.ts';

void test('the health bar names each boss and gives the hint of the step it is playing', () => {
    const names = ['jardins', 'marees', 'orage'].map((id) => {
        const boss = createSimulation(courseLevel(id)).foes.find((f) => f.kind === 'gardien');
        assert.ok(boss);
        return bossLabel(boss).name;
    });
    assert.deepEqual(names, ['Le Gardien-racine', 'La Vanne-mère', 'Le Cœur de l’orage']);
    const { state, boss } = fight(
        {
            phases: [
                {
                    above: 0,
                    loop: [
                        { do: 'flood', water: 'none', to: 1, speed: 1 },
                        { do: 'stun', t: 9 },
                    ],
                },
            ],
        },
        'label'
    );
    run(state, 0.02);
    assert.equal(bossLabel(boss).hint, 'Étourdi : frappez maintenant !', 'a missing water ends the flood step at once');
    for (const script of Object.values(BOSS_SCRIPTS)) assert.ok(script.phases.length > 0);
});

void test('a rise step lifts the boss above its floor and brings it back; a respawn sets it down', () => {
    const { state, boss } = fight(
        {
            phases: [
                {
                    above: 0,
                    loop: [
                        { do: 'rise', to: 3, speed: 3 },
                        { do: 'stun', t: 0.5 },
                        { do: 'rise', to: 0, speed: 6 },
                        { do: 'stun', t: 9 },
                    ],
                },
            ],
        },
        'rise'
    );
    const floor = boss.y;
    run(state, 0.55);
    assert.ok(boss.y - floor > 1.4 && boss.y - floor < 1.8, `rising at 3 m/s (${(boss.y - floor).toFixed(2)})`);
    run(state, 0.6);
    assert.equal(boss.y, floor + 3);
    run(state, 1.2);
    assert.equal(boss.y, floor, 'back on its floor');
});

void test('an aimed volley fires toward the player, never steeper than the aim slope, and a parry sends it back up', () => {
    const { state, boss } = fight(
        {
            phases: [
                {
                    above: 0,
                    loop: [
                        { do: 'rise', to: 3.2, speed: 9 },
                        { do: 'warn', t: 0.2 },
                        { do: 'volley', count: 1, gap: 1, aim: true },
                        { do: 'stun', t: 9 },
                    ],
                },
            ],
        },
        'aim'
    );
    state.player.invulnerable = 0;
    run(state, 0.75);
    const shot = state.shots.find((s) => s.kind === 'seed');
    assert.ok(shot, 'a seed was fired');
    assert.ok(shot.vy < 0, 'downward, from the air');
    assert.ok(Math.abs(shot.vy / shot.vx) <= 0.46, 'at a bounded slope: it arrives from the front');
    assert.ok(Math.sign(shot.vx) === Math.sign(state.player.x - boss.x), 'toward the player');
    // Punch it back as it comes in: it flies up again and hurts the boss although it is not stunned.
    const before = boss.hp;
    run(state, 3, (s) => {
        const seed = s.shots.find((item) => !item.friendly);
        const near = !!seed && Math.hypot(seed.x - s.player.x, seed.y - (s.player.y + 1)) < 2.3;
        return { x: (Math.sign(boss.x - s.player.x) || 1) * 0.01, attackPressed: near && s.player.attack < 0 };
    });
    assert.equal(state.player.health, 3, 'parried, not hit');
    assert.equal(boss.hp, before - 1, 'the boss takes it');
});

void test('a boss takes one reflected shot at a time: a whole volley sent back is worth one point', () => {
    const state = arena();
    const boss = foeAt(state, 24, 'g', 'gardien', 0, { arena: { from: 20, to: 40 } });
    state.player.x = 5;
    for (let index = 0; index < 4; index++)
        state.shots.push({
            id: index + 1,
            alive: true,
            kind: 'seed',
            x: 19 - index * 0.6,
            y: 1,
            vx: 8,
            vy: 0,
            w: 0.4,
            h: 0.4,
            life: 3,
            friendly: true,
        });
    const before = boss.hp;
    run(state, 1);
    assert.equal(boss.hp, before - 1);
});
