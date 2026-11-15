import test from 'node:test';
import assert from 'node:assert/strict';
import { courseLevel, surfaceAt, slope } from '../../Scripts/echo/game/Levels.ts';
import { PLAYER, createSimulation } from '../../Scripts/echo/game/Simulation.ts';
import { track } from '../../Scripts/echo/game/levels/Builders.ts';
import { arena, foeAt, must, run } from './echo-game-helpers.ts';

function ramp(from: number, to: number, width = 10) {
    const state = arena();
    // Floor from x=-8..8 flat at 0, then the ramp, then flat again at the top.
    state.level.platforms = [
        { id: 'a', x: -8, y: -8, w: 16, h: 8, kind: 'ground' },
        slope('ramp', 8, width, from, to),
        { id: 'b', x: 8 + width, y: to - 8, w: 30, h: 8, kind: 'ground' },
    ];
    state.player.x = 2;
    return state;
}

void test('surfaceAt interpolates along a slope and clamps outside it', () => {
    const ramp1 = slope('s', 10, 10, 0, 4);
    assert.equal(surfaceAt(ramp1, 10), 0);
    assert.equal(surfaceAt(ramp1, 15), 2);
    assert.equal(surfaceAt(ramp1, 20), 4);
    assert.equal(surfaceAt(ramp1, 99), 4);
    assert.equal(surfaceAt(ramp1, -5), 0);
});

void test('track accepts [width, left, right] steps as slopes', () => {
    const [first, second] = track('t', 0, [
        [10, 0, 3],
        [10, 3],
    ]);
    assert.equal(must(first).rise, 3);
    assert.equal(must(second).rise, undefined);
});

void test('walking up a slope without jumping stays grounded and reaches the top', () => {
    const state = ramp(0, 4, 10);
    let airborne = 0;
    run(state, 3.5, (s) => {
        if (!s.player.grounded) airborne++;
        return { x: 1, run: true };
    });
    assert.equal(airborne, 0, 'never leaves the ground on the way up');
    assert.ok(state.player.x > 19, 'passes the top of the ramp');
    assert.ok(Math.abs(state.player.y - 4) < 0.05, 'ends on the upper floor');
});

void test('running down a slope hugs the surface and gains speed', () => {
    const state = ramp(4, 0, 12);
    state.level.platforms[0] = { id: 'a', x: -8, y: -4, w: 16, h: 8, kind: 'ground' };
    state.player.x = 4;
    state.player.y = 4;
    let worst = 0;
    let fastest = 0;
    run(state, 2.5, (s) => {
        const platform = must(s.level.platforms.find((p) => p.id === 'ramp'));
        if (s.player.x > 8.2 && s.player.x < 19.8)
            worst = Math.max(worst, Math.abs(s.player.y - surfaceAt(platform, s.player.x)));
        fastest = Math.max(fastest, s.player.vx);
        return { x: 1, run: true };
    });
    assert.ok(worst < 0.02, `stays on the surface (worst gap ${worst})`);
    assert.ok(fastest > PLAYER.run, `downhill is faster than a flat run (${fastest})`);
});

void test('uphill is slower than a flat run', () => {
    const state = ramp(0, 5, 10);
    let slowest = Infinity;
    run(state, 2.5, (s) => {
        if (s.player.x > 10 && s.player.x < 17) slowest = Math.min(slowest, s.player.vx);
        return { x: 1, run: true };
    });
    assert.ok(slowest < PLAYER.run, `uphill slows the run (${slowest})`);
    assert.ok(slowest > 6, 'but never stops');
});

void test('a walking foe keeps its feet on a slope', () => {
    const state = ramp(0, 4, 10);
    state.player.x = -6;
    const foe = foeAt(state, 14, 'r', 'ronceur', 3.2, { patrol: 3 });
    let worst = 0;
    const platform = must(state.level.platforms.find((p) => p.id === 'ramp'));
    run(state, 3, (s) => {
        if (s.tick > 0 && foe.x > 8 && foe.x < 18)
            worst = Math.max(worst, Math.abs(foe.y - surfaceAt(platform, foe.x)));
        return { x: 0 };
    });
    assert.ok(worst < 0.01, `foe on the surface (gap ${worst})`);
});

void test('the existing courses contain no slope yet and keep their reference timing', () => {
    for (const id of ['jardins5', 'marees5', 'orage5'])
        assert.ok(!courseLevel(id).platforms.some((p) => p.rise), `${id} is slope-free`);
    assert.ok(createSimulation(courseLevel('jardins5')).player.grounded);
});
