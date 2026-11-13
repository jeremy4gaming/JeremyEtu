import test from 'node:test';
import assert from 'node:assert/strict';
import { MOVES } from '../../Scripts/echo/game/Simulation.ts';
import { arena, must, run } from './echo-game-helpers.ts';
import type { Platform, Rope } from '../../Scripts/echo/game/Simulation.ts';

const rope = (x: number, length = 6, y = 8.5): Rope => ({ id: `rope-${x}`, x, y, length });

// Arène : sol à gauche jusqu'à x=12, vide, sol à droite dès x=`farX`.
function chasm(farX: number, ...ropes: Rope[]) {
    const state = arena();
    state.level.platforms = [
        { id: 'l', x: -8, y: -8, w: 20, h: 8, kind: 'ground' },
        { id: 'r', x: farX, y: -8, w: 30, h: 8, kind: 'ground' },
    ] satisfies Platform[];
    state.level.ropes = ropes;
    state.level.length = farX + 28;
    return state;
}

void test('a jump into a rope grabs it and keeps the player off the ground', () => {
    const state = chasm(40, rope(16));
    state.player.x = 10;
    const events = run(state, 1.4, (s) => ({ x: 1, run: true, jumpPressed: s.tick === 1, jumpHeld: true }));
    assert.ok(events.some((e) => e.type === 'rope-grab'));
    assert.ok(state.player.swing, 'swinging');
    assert.ok(!state.player.grounded);
});

void test('pumping in the direction of travel grows the swing', () => {
    const state = chasm(40, rope(16));
    state.player.x = 10;
    run(state, 1.4, (s) => ({ x: 1, run: true, jumpPressed: s.tick === 1, jumpHeld: true }));
    const start = Math.abs(must(state.player.swing).angle);
    let peak = 0;
    run(state, 8, (s) => {
        const swing = must(s.player.swing);
        peak = Math.max(peak, Math.abs(swing.angle));
        return { x: Math.sign(swing.speed) || 1 };
    });
    assert.ok(peak > Math.max(0.8, start), `the amplitude grows (peak ${peak.toFixed(2)})`);
    assert.ok(peak <= MOVES.rope.maxAngle + 1e-9, 'and stays bounded');
});

void test('without pumping the swing dies down', () => {
    const state = chasm(40, rope(16));
    state.player.x = 10;
    run(state, 1.4, (s) => ({ x: 1, run: true, jumpPressed: s.tick === 1, jumpHeld: true }));
    run(state, 12, () => ({}));
    assert.ok(Math.abs(must(state.player.swing).angle) < 0.15);
});

void test('releasing at the end of a pumped swing crosses a wide chasm', () => {
    const state = chasm(34, rope(18, 7, 9));
    state.player.x = 12;
    run(state, 1.2, (s) => ({ x: 1, run: true, jumpPressed: s.tick === 1, jumpHeld: true }));
    assert.ok(state.player.swing, 'caught the rope');
    // Pump for a while, then let go on the forward swing.
    run(state, 9, (s) => {
        const swing = must(s.player.swing);
        return { x: Math.sign(swing.speed) || 1 };
    });
    run(state, 6, (s) => {
        const swing = s.player.swing;
        if (swing && swing.angle > 0.7 && swing.speed > 0) return { x: 1, jumpPressed: true, jumpHeld: true };
        return swing ? { x: Math.sign(swing.speed) || 1 } : { x: 1, jumpHeld: true };
    });
    assert.ok(state.player.x > 34, `reached the far side (x ${state.player.x.toFixed(1)})`);
});

void test('two ropes chain across a 20 m chasm', () => {
    const state = chasm(36, rope(16, 7, 9), rope(26, 7, 9));
    state.player.x = 10;
    let grabbed = new Set<string>();
    run(state, 22, (s) => {
        const swing = s.player.swing;
        if (swing) grabbed.add(swing.id);
        if (swing && swing.angle > 0.8 && swing.speed > 0 && grabbed.size === 1)
            return { x: 1, jumpPressed: true, jumpHeld: true };
        if (swing && swing.angle > 0.8 && swing.speed > 0) return { x: 1, jumpPressed: true, jumpHeld: true };
        if (swing) return { x: Math.sign(swing.speed) || 1 };
        return { x: 1, run: true, jumpPressed: s.tick === 1, jumpHeld: true };
    });
    assert.equal(grabbed.size, 2, 'both ropes were used');
});

void test('a hit lets go of the rope and the player cannot re-grab it at once', () => {
    const state = chasm(40, rope(16));
    state.player.x = 10;
    run(state, 1.4, (s) => ({ x: 1, run: true, jumpPressed: s.tick === 1, jumpHeld: true }));
    assert.ok(state.player.swing);
    state.level.hazards = [{ x: state.player.x - 1, y: state.player.y - 1, w: 3, h: 4 }];
    run(state, 0.05, () => ({}));
    assert.equal(state.player.swing, null);
    assert.ok(state.player.ropeTimer > 0);
});

void test('Down lets go of the rope to drop', () => {
    const state = chasm(40, rope(16));
    state.player.x = 10;
    run(state, 1.4, (s) => ({ x: 1, run: true, jumpPressed: s.tick === 1, jumpHeld: true }));
    run(state, 0.05, () => ({ downHeld: true }));
    assert.equal(state.player.swing, null);
});
