import test from 'node:test';
import assert from 'node:assert/strict';
import { courseLevel } from '../../Scripts/echo/game/Levels.ts';
import { ground, ledge, slope } from '../../Scripts/echo/game/levels/Builders.ts';
import { lintLevel } from '../../Scripts/echo/game/levels/Lint.ts';
import type { Level } from '../../Scripts/echo/game/Simulation.ts';

function level(overrides: Partial<Level> = {}): Level {
    return {
        id: 't',
        title: 't',
        theme: 'jardins',
        kind: 'course',
        length: 40,
        spawn: { x: 1, y: 0 },
        platforms: [ground('a', 0, 40, 0)],
        enemies: [],
        hazards: [],
        pickups: [],
        checkpoints: [
            { x: 5, y: 0 },
            { x: 25, y: 0 },
        ],
        events: [],
        portals: [],
        revision: 0,
        ...overrides,
    };
}
const rules = (l: Level) => lintLevel(l).map((i) => i.rule);

void test('a clean level has no issue beyond pacing hints', () => {
    const l = level({
        hazards: [
            { id: 'h1', x: 10, y: 0, w: 1, h: 1 },
            { id: 'h2', x: 22, y: 0, w: 1, h: 1 },
            { id: 'h3', x: 33, y: 0, w: 1, h: 1 },
        ],
    });
    assert.deepEqual(lintLevel(l), []);
});

void test('gap-too-wide: a void with no help is refused, with a spring it is allowed', () => {
    const bad = level({ platforms: [ground('a', 0, 20, 0), ground('b', 30, 20, 0)], length: 50 });
    assert.ok(rules(bad).includes('gap-too-wide'));
    const aided = level({ ...bad, springs: [{ id: 's', x: 18, y: 0, w: 1.2, power: 20 }] });
    assert.ok(!rules(aided).includes('gap-too-wide'));
    const bridged = level({ ...bad, platforms: [...bad.platforms, ledge('l1', 20, 2, 5), ledge('l2', 25, 2, 5)] });
    assert.ok(!rules(bridged).includes('gap-too-wide'), 'a bridge of ledges covers the void');
});

void test('step-too-high: a tall step needs a marked wall or a spring', () => {
    // Up to 4,2 m a jump plus a ledge pull-up reaches the top; beyond, the step needs help.
    const bad = level({ platforms: [ground('a', 0, 20, 0), ground('b', 20, 20, 5)] });
    assert.ok(rules(bad).includes('step-too-high'));
    const climbable = level({ platforms: [ground('a', 0, 20, 0), ground('b', 20, 20, 4)] });
    assert.ok(!rules(climbable).includes('step-too-high'));
    const wall = level({ platforms: [ground('a', 0, 20, 0), ground('b', 20, 20, 5, { runnable: true, face: 5 })] });
    assert.ok(!rules(wall).includes('step-too-high'));
    const spring = level({ ...bad, springs: [{ id: 's', x: 17, y: 0, w: 1.2, power: 20 }] });
    assert.ok(!rules(spring).includes('step-too-high'));
});

void test('checkpoint-spacing warns after 60 m without a checkpoint', () => {
    assert.ok(
        rules(level({ length: 100, platforms: [ground('a', 0, 100, 0)], checkpoints: [{ x: 5, y: 0 }] })).includes(
            'checkpoint-spacing'
        )
    );
});

void test('flat-run warns on a long stretch with nothing new', () => {
    const l = level({
        length: 60,
        platforms: [ground('a', 0, 60, 0)],
        checkpoints: [
            { x: 5, y: 0 },
            { x: 40, y: 0 },
        ],
    });
    assert.ok(rules(l).includes('flat-run'));
});

void test('foe-floating: a ground foe in the air is refused', () => {
    const l = level({ enemies: [{ id: 'f', kind: 'ronceur', x: 10, y: 3, patrol: 0 }] });
    assert.ok(rules(l).includes('foe-floating'));
    assert.ok(
        !rules(level({ enemies: [{ id: 'f', kind: 'luciole', x: 10, y: 3, patrol: 0 }] })).includes('foe-floating'),
        'flyers may hover'
    );
});

void test('hazard-on-landing: no hazard right after a wide void', () => {
    const l = level({
        platforms: [ground('a', 0, 20, 0), ground('b', 26, 20, 0)],
        length: 46,
        hazards: [{ id: 'h', x: 26.5, y: 0, w: 1, h: 1 }],
        springs: [{ id: 's', x: 18, y: 0, w: 1.2, power: 20 }],
    });
    assert.ok(rules(l).includes('hazard-on-landing'));
});

void test('pickup-in-solid: a pickup inside a block is refused', () => {
    const l = level({ pickups: [{ id: 'p', x: 10, y: -2, kind: 'shard' }] });
    assert.ok(rules(l).includes('pickup-in-solid'));
    assert.ok(!rules(level({ pickups: [{ id: 'p', x: 10, y: 1.2, kind: 'shard' }] })).includes('pickup-in-solid'));
});

void test('id-unique: duplicate identifiers are refused', () => {
    const l = level({ platforms: [ground('a', 0, 40, 0), ground('a', 40, 10, 0)], length: 50 });
    assert.ok(rules(l).includes('id-unique'));
});

void test('slope-joint and slope-grade: a slope must meet the ground at its height and not be too steep', () => {
    const joined = level({ platforms: [ground('a', 0, 10, 0), slope('s', 10, 10, 0, 3), ground('b', 20, 20, 3)] });
    assert.ok(!rules(joined).includes('slope-joint'));
    const wall = level({ platforms: [ground('a', 0, 10, 0), slope('s', 10, 10, 1, 3), ground('b', 20, 20, 3)] });
    assert.ok(rules(wall).includes('slope-joint'), 'a lip at the foot of the slope');
    const steep = level({ platforms: [ground('a', 0, 10, 0), slope('s', 10, 5, 0, 4), ground('b', 15, 25, 4)] });
    assert.ok(rules(steep).includes('slope-grade'));
});

void test('the three courses have no blocking issue, and their pacing warnings do not grow', () => {
    // Known pacing warnings of the current courses (counted on 2026-11-13). Fixing the courses lowers these numbers;
    // a new warning means a new defect.
    const baseline: Record<string, number> = { jardins5: 11, marees5: 10, orage5: 10 };
    for (const id of ['jardins5', 'marees5', 'orage5']) {
        const issues = lintLevel(courseLevel(id));
        assert.deepEqual(
            issues.filter((i) => i.severity === 'error'),
            [],
            `${id} has no blocking issue`
        );
        const warns = issues.filter((i) => i.severity === 'warn').length;
        assert.ok(warns <= (baseline[id] ?? 0), `${id} has ${warns} pacing warnings (baseline ${baseline[id]})`);
    }
});

import { flightPath } from '../../Scripts/echo/game/levels/Builders.ts';
import { PLAYER } from '../../Scripts/echo/game/Simulation.ts';
import type { Pickup } from '../../Scripts/echo/game/Simulation.ts';

void test('flightPath follows the real jump: its apex matches the jump height and it stops at the floor', () => {
    const pickups: Pickup[] = [];
    flightPath(pickups, 'f', { x: 10, y: 0, vx: 6.8, vy: PLAYER.jump, step: 0.5, until: 0, lift: 0 });
    const apex = Math.max(...pickups.map((p) => p.y));
    const expected = (PLAYER.jump * PLAYER.jump) / (2 * PLAYER.gravity);
    assert.ok(Math.abs(apex - expected) < 0.15, `apex ${apex} vs ${expected}`);
    assert.ok(
        pickups.every((p) => p.y >= 0),
        'never below the floor'
    );
    assert.ok(
        pickups.every((p, i) => i === 0 || p.x > (pickups[i - 1]?.x ?? 0)),
        'x increases'
    );
    const last = pickups.at(-1);
    assert.ok(last && last.y < 1, 'ends back near the floor');
    assert.equal(new Set(pickups.map((p) => p.id)).size, pickups.length, 'unique ids');
});

void test('flightPath respects the limit and ignores a motionless start', () => {
    const none: Pickup[] = [];
    flightPath(none, 'n', { x: 0, y: 0, vx: 0, vy: 10 });
    assert.equal(none.length, 0);
    const few: Pickup[] = [];
    flightPath(few, 'n', { x: 0, y: 0, vx: 5, vy: 10, limit: 4 });
    assert.equal(few.length, 4);
});
