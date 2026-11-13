import test from 'node:test';
import assert from 'node:assert/strict';
import { PLAYER, MOVES } from '../../Scripts/echo/game/Simulation.ts';
import { arena, foeAt, must, run } from './echo-game-helpers.ts';
import { syncControlledPlatforms } from '../../Scripts/echo/game/simulation/Props.ts';
import type { Platform } from '../../Scripts/echo/game/Simulation.ts';

const roof = (x: number, bottom: number, width = 8): Platform => ({
    id: `roof-${x}`,
    x,
    y: bottom,
    w: width,
    h: 1,
    kind: 'plank',
});

void test('sliding needs speed and ground: it does not start from a stand', () => {
    const state = arena();
    run(state, 0.3, () => ({ downHeld: true }));
    assert.equal(state.player.sliding, 0);
    assert.equal(state.player.height, PLAYER.height);
});

void test('sliding shrinks the body, boosts the run and ends on release', () => {
    const state = arena();
    run(state, 0.8, () => ({ x: 1, run: true }));
    const before = state.player.vx;
    const events = run(state, 0.05, () => ({ x: 1, run: true, downHeld: true }));
    assert.ok(events.some((e) => e.type === 'slide'));
    assert.equal(state.player.height, MOVES.slide.height);
    assert.ok(state.player.vx > before, 'the slide starts with a boost');
    run(state, 0.3, () => ({ x: 1, run: true }));
    assert.equal(state.player.height, PLAYER.height, 'standing again once the key is released');
});

void test('a slide passes under a low roof and does not stand up under it', () => {
    const state = arena(roof(14, 1.2, 12));
    state.player.x = 8;
    run(state, 0.6, () => ({ x: 1, run: true }));
    let blocked = false;
    run(state, 2, (s) => {
        // Hold the slide only until under the roof, then release: the body must stay low.
        if (s.player.x > 15 && s.player.x < 25 && s.player.height === PLAYER.height) blocked = true;
        return { x: 1, run: true, downHeld: s.player.x < 14.5 };
    });
    assert.ok(!blocked, 'never stands up inside the low passage');
    assert.ok(state.player.x > 26, 'comes out the other side');
    assert.equal(state.player.height, PLAYER.height, 'stands once clear');
});

void test('without the slide a low roof blocks the run', () => {
    const state = arena(roof(14, 1.2, 12));
    state.player.x = 8;
    run(state, 3, () => ({ x: 1, run: true }));
    assert.ok(state.player.x < 14.6, 'stopped at the roof');
});

void test('a slide knocks over a plain foe and only stuns an armoured one', () => {
    const plain = arena();
    const foe = foeAt(plain, 14, 'r1');
    plain.player.x = 2;
    run(plain, 0.8, () => ({ x: 1, run: true }));
    run(plain, 0.1, () => ({ x: 1, run: true, downHeld: true }));
    run(plain, 0.9, () => ({ x: 1, run: true, downHeld: true }));
    assert.ok(!foe.alive, 'foe knocked over');
    assert.equal(plain.player.health, 3, 'without taking damage');

    const armoured = arena();
    const shell = foeAt(armoured, 14, 'k1', 'carapace');
    armoured.player.x = 2;
    run(armoured, 0.8, () => ({ x: 1, run: true }));
    let bumped = false;
    run(armoured, 1, (s) => {
        if (s.player.vx < 0) bumped = true;
        return { x: 1, run: true, downHeld: true };
    });
    assert.ok(shell.alive, 'armour is not broken by a slide');
    assert.ok(bumped, 'the slide is repelled by the shell');
    assert.equal(armoured.player.health, 3, 'without taking damage');
    assert.ok(must(shell).hurtAt >= 0, 'the shell was stunned');
});

void test('a hit cancels the slide and restores the body', () => {
    const state = arena();
    run(state, 0.8, () => ({ x: 1, run: true }));
    run(state, 0.05, () => ({ x: 1, run: true, downHeld: true }));
    state.hitstop = 0;
    state.player.sliding = 0.5;
    state.player.height = MOVES.slide.height;
    state.player.health = 1;
    state.level.hazards = [{ x: state.player.x - 0.4, y: 0, w: 1, h: 1 }];
    run(state, 0.1, () => ({}));
    assert.equal(state.player.height, PLAYER.height);
    assert.equal(state.player.sliding, 0);
});

// --- Accroche de rebord ---------------------------------------------------------------------------
const block = (x: number, top: number, runnable = false): Platform => ({
    id: `b-${x}`,
    x,
    y: top - 6,
    w: 6,
    h: 6,
    kind: 'ground',
    runnable,
});

// Court de 0,5 m : le joueur saute vers un rebord de 3 m, son saut plein monte à ~3,1 m de pieds.
function shortJump(top: number, runnable = false) {
    const state = arena(block(14, top, runnable));
    state.player.x = 11;
    return state;
}

void test('a jump that falls short of a ledge is caught, then climbed', () => {
    const state = shortJump(3.4);
    let hung = false;
    const events = run(state, 1.6, (s) => {
        if (s.player.hang) hung = true;
        return { x: 1, jumpPressed: s.tick === 1, jumpHeld: s.tick < 40 };
    });
    assert.ok(
        events.some((e) => e.type === 'ledge-grab'),
        'the edge is grabbed'
    );
    assert.ok(hung);
    assert.equal(state.player.vy, 0);
    // While hanging, gravity is off: wait a second, still there.
    assert.ok(state.player.hang, 'still hanging');
    const y = state.player.y;
    run(state, 1, () => ({ x: 1 }));
    assert.equal(state.player.y, y, 'no fall while hanging');
    run(state, 1.2, (s) => ({ x: 1, jumpPressed: s.tick % 200 === 0 }));
    assert.ok(state.player.y > 3.3, 'climbed onto the ledge');
    assert.ok(!state.player.hang);
});

void test('Down lets go of a ledge, and a drop cannot re-grab at once', () => {
    const state = shortJump(3.4);
    run(state, 1.6, (s) => ({ x: 1, jumpPressed: s.tick === 1, jumpHeld: s.tick < 40 }));
    assert.ok(state.player.hang);
    const events = run(state, 0.05, () => ({ x: 1, downHeld: true }));
    assert.ok(events.some((e) => e.type === 'ledge-drop'));
    assert.ok(!state.player.hang);
    run(state, 0.1, () => ({ x: 1 }));
    assert.ok(!state.player.hang, 'the grace period prevents an instant re-grab');
});

void test('a marked wall is run, not grabbed', () => {
    const state = shortJump(3.4, true);
    run(state, 1.6, (s) => ({ x: 1, run: true, jumpPressed: s.tick === 1, jumpHeld: true }));
    assert.ok(!state.player.hang);
});

void test('a plunging player does not grab a ledge', () => {
    const state = shortJump(3.4);
    state.player.y = 2;
    state.player.x = 13.5;
    state.player.grounded = false;
    state.player.vy = -17;
    state.player.pounding = true;
    run(state, 0.2, () => ({ x: 1 }));
    assert.ok(!state.player.hang);
});

void test('a ledge that is too high stays out of reach', () => {
    const state = shortJump(5.5);
    run(state, 1.6, (s) => ({ x: 1, jumpPressed: s.tick === 1, jumpHeld: s.tick < 40 }));
    assert.ok(!state.player.hang);
});

// --- Plateformes commandées et vent ----------------------------------------------------------------

const gapArena = (...extra: Platform[]) => {
    const state = arena();
    state.level.platforms = [
        { id: 'l', x: -8, y: -8, w: 16, h: 8, kind: 'ground' },
        { id: 'r', x: 20, y: -8, w: 30, h: 8, kind: 'ground' },
        ...extra,
    ];
    return state;
};

void test('a platform tied to a switch is solid only once the switch is on', () => {
    const bridge: Platform = { id: 'bridge', x: 8, y: -0.4, w: 12, h: 0.4, kind: 'plank', when: 'lamp' };
    const off = gapArena(bridge);
    off.level.switches = [{ id: 'lamp', x: 0, y: 0, w: 1, h: 1 }];
    syncControlledPlatforms(off);
    assert.equal(bridge.off, true, 'absent at creation');
    off.player.x = 6;
    run(off, 3, () => ({ x: 1, run: true }));
    assert.ok(off.player.y < 0 || off.player.x < 21, 'without the bridge the run ends in the gap');

    const on = gapArena({ ...bridge });
    on.level.switches = [{ id: 'lamp', x: 0, y: 0, w: 1, h: 1, on: true }];
    on.player.x = 6;
    run(on, 3, () => ({ x: 1, run: true }));
    assert.ok(on.player.x > 22 && on.player.y > -0.01, 'with the switch on it is a bridge');
});

void test('a blinking platform drops the player while it is off', () => {
    const blink: Platform = {
        id: 'blink',
        x: 8,
        y: -0.4,
        w: 12,
        h: 0.4,
        kind: 'plank',
        blink: { on: 0.5, off: 0.5 },
    };
    const state = gapArena(blink);
    syncControlledPlatforms(state);
    const seen = new Set<boolean>();
    for (let i = 0; i < 480; i++) {
        run(state, 1 / 120, () => ({}));
        seen.add(!!blink.off);
    }
    assert.ok(seen.has(true) && seen.has(false), 'both phases occur');
    const dropped = gapArena({ ...blink, blink: { on: 0.5, off: 0.5 } });
    dropped.player.x = 12;
    dropped.player.y = 0;
    dropped.player.grounded = false;
    run(dropped, 0.05, () => ({}));
    run(dropped, 0.9, () => ({}));
    assert.ok(dropped.player.y < -0.1, 'fell through during the off phase');
});

void test('an orbiting platform carries a motionless player for a full turn', () => {
    const orbit: Platform = {
        id: 'wheel',
        x: 0,
        y: 0,
        w: 3,
        h: 0.4,
        kind: 'plank',
        orbit: { cx: 14, cy: 3, r: 3, period: 4 },
    };
    const state = gapArena(orbit);
    syncControlledPlatforms(state);
    state.player.x = orbit.x + 1.5;
    state.player.y = orbit.y + orbit.h;
    state.player.grounded = true;
    let farthest = 0;
    run(state, 4, (s) => {
        farthest = Math.max(farthest, Math.abs(s.player.x - 14));
        return {};
    });
    assert.ok(farthest > 2.5, 'moved with the platform');
    assert.ok(Math.abs(state.player.y - (orbit.y + orbit.h)) < 0.02, 'still standing on it');
    assert.ok(state.player.grounded);
});

void test('a gust lengthens a jump in its direction, and only while it blows', () => {
    const jumpDistance = (push: number, gust?: { on: number; off: number }) => {
        const state = arena();
        state.level.updrafts = [{ id: 'w', x: 0, y: -1, w: 60, h: 12, lift: 0, push, ...(gust ? { gust } : {}) }];
        state.player.x = 10;
        run(state, 1.1, (_, i) => ({ x: 0, jumpPressed: i === 0, jumpHeld: true }));
        return state.player.x - 10;
    };
    const calm = jumpDistance(0);
    assert.ok(jumpDistance(4) > calm + 2, 'tailwind carries further');
    assert.ok(jumpDistance(-4) < calm - 2, 'headwind shortens');
    assert.ok(Math.abs(jumpDistance(4, { on: 0.0001, off: 100 }) - calm) < 0.6, 'a calm gust has no effect');
});

void test('a pure wind zone is not an updraft: it never opens the glide lift', () => {
    const state = arena();
    state.level.updrafts = [{ id: 'w', x: 0, y: -1, w: 60, h: 12, lift: 0, push: 3 }];
    state.player.x = 10;
    run(state, 0.8, (_, i) => ({ jumpPressed: i === 0, jumpHeld: true }));
    assert.ok(state.player.y < 3.5, 'no extra altitude from a zero-lift zone');
});

// --- Frappes en mouvement ---------------------------------------------------------------------------
void test('an air strike hits a foe behind the player, a ground strike does not', () => {
    const behind = arena();
    const foe = foeAt(behind, 9, 'r', 'ronceur', 1.6);
    behind.player.x = 10;
    behind.player.y = 1.6;
    behind.player.grounded = false;
    behind.player.vy = 2;
    behind.player.facing = 1;
    run(behind, 0.3, (_, i) => ({ attackPressed: i === 0 }));
    assert.ok(!foe.alive, 'the spin reaches backwards');

    const ground = arena();
    const other = foeAt(ground, 9.2, 'r');
    ground.player.x = 10;
    ground.player.facing = 1;
    run(ground, 0.3, (_, i) => ({ attackPressed: i === 0 }));
    assert.ok(other.alive || ground.player.health < 3, 'a grounded punch only goes forward');
});

void test('striking in the air slows the fall', () => {
    const fall = (strike: boolean) => {
        const state = arena();
        state.player.x = 10;
        state.player.y = 8;
        state.player.grounded = false;
        state.player.vy = 0;
        run(state, 0.3, (_, i) => ({ attackPressed: strike && i === 0 }));
        return state.player.y;
    };
    assert.ok(fall(true) > fall(false) + 0.05);
});

void test('a strike while running keeps the speed', () => {
    const state = arena();
    run(state, 1, () => ({ x: 1, run: true }));
    const before = state.player.vx;
    run(state, 0.1, (_, i) => ({ x: 1, run: true, attackPressed: i === 0 }));
    assert.ok(state.player.vx >= before - 0.5, 'no braking from the punch');
});

void test('a punched seed flies back and defeats its shooter without hurting the player', () => {
    const state = arena();
    const shooter = foeAt(state, 18, 't', 'tireur');
    state.player.x = 9;
    let reflected = false;
    run(state, 6, (s) => {
        if (s.shots.some((shot) => shot.friendly)) reflected = true;
        const seed = s.shots.find((shot) => !shot.friendly && shot.x - s.player.x > 0 && shot.x - s.player.x < 1.7);
        return { attackPressed: !!seed };
    });
    assert.ok(reflected, 'the seed was sent back');
    assert.ok(!shooter.alive, 'the shooter is hit by its own seed');
    assert.equal(state.player.health, 3);
});

void test('a reflected seed damages a boss even when it is not stunned', () => {
    const state = arena();
    const boss = foeAt(state, 24, 'g', 'gardien', 0, { arena: { from: 20, to: 40 } });
    state.shots.push({
        id: 1,
        alive: true,
        kind: 'seed',
        x: 20,
        y: 1,
        vx: 8,
        vy: 0,
        w: 0.4,
        h: 0.4,
        life: 3,
        friendly: true,
    });
    state.player.x = 5;
    const before = boss.hp;
    run(state, 1, () => ({}));
    assert.equal(boss.hp, before - 1);
});

void test('a shot with gravity falls in an arc', () => {
    const state = arena();
    state.player.x = 2;
    state.shots.push({
        id: 1,
        alive: true,
        kind: 'seed',
        x: 20,
        y: 1,
        vx: 6,
        vy: 8,
        w: 0.4,
        h: 0.4,
        life: 5,
        gravity: 18,
    });
    let peak = 0;
    run(state, 1.6, (s) => {
        peak = Math.max(peak, s.shots[0]?.y ?? 0);
        return {};
    });
    assert.ok(peak > 2.5 && peak < 3.2, `peak ${peak}`);
    assert.ok((state.shots[0]?.y ?? -1) < 1, 'and it comes back down');
});
