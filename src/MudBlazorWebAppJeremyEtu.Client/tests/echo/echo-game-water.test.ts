import test from 'node:test';
import assert from 'node:assert/strict';
import { MOVES } from '../../Scripts/echo/game/Simulation.ts';
import { waterTop } from '../../Scripts/echo/game/simulation/Water.ts';
import { arena, run } from './echo-game-helpers.ts';
import type { Platform, SimState, Water } from '../../Scripts/echo/game/Simulation.ts';

// Un bassin de 20 m : berge à gauche (sol 0), fond à -6, berge à droite (sol 0). Surface à -1.
function pool(extra: Partial<Water> = {}, floor = -6) {
    const state = arena();
    state.level.platforms = [
        { id: 'l', x: -8, y: -8, w: 28, h: 8, kind: 'ground' },
        { id: 'bed', x: 20, y: floor - 8, w: 20, h: 8, kind: 'ground' },
        { id: 'r', x: 40, y: -8, w: 30, h: 8, kind: 'ground' },
    ] satisfies Platform[];
    state.level.waters = [{ id: 'w', x: 20, y: floor, w: 20, h: -1 - floor, ...extra }];
    state.level.length = 68;
    return state;
}

const inWater = (state: SimState) => {
    state.player.x = 30;
    state.player.y = -2.6;
    state.player.grounded = false;
    state.player.vy = 0;
    return state;
};

void test('in water the player sinks slowly and never faster than the sink speed', () => {
    const state = inWater(pool());
    let fastest = 0;
    run(state, 1.5, (s) => {
        fastest = Math.min(fastest, s.player.vy);
        return {};
    });
    assert.ok(state.player.swimming);
    assert.ok(fastest >= -MOVES.swim.sink - 1e-9, `sink is capped (${fastest})`);
});

void test('a fall into water is slowed at once', () => {
    const state = pool();
    state.player.x = 30;
    state.player.y = 6;
    state.player.grounded = false;
    let worst = 0;
    run(state, 1.6, (s) => {
        if (s.player.swimming) worst = Math.min(worst, s.player.vy);
        return {};
    });
    assert.ok(worst >= -MOVES.swim.sink - 1e-9, 'no plunge at fall speed under the surface');
    assert.ok(state.player.y > -6.5, 'and no death');
});

void test('repeated presses swim upward, a long drop is not needed to climb back', () => {
    const state = inWater(pool());
    state.player.y = -5.5;
    let peak = -99;
    run(state, 2.5, (s) => {
        peak = Math.max(peak, s.player.y);
        return { jumpPressed: s.tick % 30 === 0 };
    });
    assert.ok(peak > -3, `strokes rise (${peak})`);
});

void test('a current carries a motionless swimmer', () => {
    const state = inWater(pool({ flow: { x: 3, y: 0 } }));
    const x0 = state.player.x;
    run(state, 2.5, () => ({}));
    assert.ok(state.player.x - x0 > 4, `drifted ${state.player.x - x0}`);
});

void test('swimming to the bank and pressing jump near the surface leaps out', () => {
    const state = inWater(pool());
    run(state, 8, (s) => {
        const near = s.player.y > -2.4;
        return { x: 1, jumpPressed: s.player.x > 37.5 ? near && s.tick % 12 === 0 : s.tick % 24 === 0 };
    });
    assert.ok(state.player.x > 41, `reached the bank (x ${state.player.x.toFixed(1)})`);
    assert.ok(state.player.y > -0.05 && !state.player.swimming, 'standing on dry ground');
});

void test('the tide raises and lowers the surface of every water', () => {
    const state = pool();
    state.level.tide = { period: 8, low: -0.5, high: 1.5 };
    const water = state.level.waters![0]!;
    state.time = 0;
    assert.equal(waterTop(water, state), -1 + -0.5);
    state.time = 4;
    assert.ok(Math.abs(waterTop(water, state) - (-1 + 1.5)) < 1e-9);
    state.time = 8;
    assert.ok(Math.abs(waterTop(water, state) - (-1 - 0.5)) < 1e-9);
});

void test('at high tide a ledge out of reach at low tide is a short swim away', () => {
    const climb = (time: number) => {
        const state = pool();
        state.level.tide = { period: 8, low: -1, high: 2 };
        state.level.platforms.push({ id: 'shelf', x: 30, y: 0.6, w: 6, h: 0.4, kind: 'ledge', oneWay: true });
        state.time = time;
        state.player.x = 31;
        state.player.y = -4;
        state.player.grounded = false;
        run(state, 1.2, (s) => ({ jumpPressed: s.tick % 24 === 0, jumpHeld: false }));
        return state.player.y;
    };
    assert.ok(climb(4) > climb(0) + 0.5, 'the water is higher at high tide, so the swimmer is higher');
});

void test('deep water below the death line does not kill', () => {
    const state = pool({ y: -30, h: 29 }, -30);
    state.level.platforms = state.level.platforms.filter((p) => p.id !== 'bed');
    state.player.x = 30;
    state.player.y = -12;
    state.player.grounded = false;
    run(state, 1, () => ({}));
    assert.equal(state.player.health, 3);
    assert.equal(state.deaths, 0);
});
