import test from 'node:test';
import assert from 'node:assert/strict';
import { courseLevel } from '../../Scripts/echo/game/Levels.ts';
import { createSimulation, stepSimulation, PLAYER } from '../../Scripts/echo/game/Simulation.ts';
import { source, must, run, arena } from './echo-game-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';
import type { Platform } from '../../Scripts/echo/game/Simulation.ts';

void test('jump buffer, coyote time and variable height behave like a precise platformer', () => {
    const tall = createSimulation(courseLevel('jardins5'));
    const short = createSimulation(courseLevel('jardins5'));
    let tallPeak = 0;
    let shortPeak = 0;
    run(tall, 0.8, (state, index) => {
        tallPeak = Math.max(tallPeak, state.player.y);
        return { jumpPressed: index === 0, jumpHeld: true };
    });
    run(short, 0.8, (state, index) => {
        shortPeak = Math.max(shortPeak, state.player.y);
        return { jumpPressed: index === 0, jumpHeld: index < 6 };
    });
    assert.ok(tallPeak > 2.4, 'a held jump clears platforms');
    assert.ok(shortPeak < tallPeak * 0.7, 'releasing early cuts the jump');

    const buffered = createSimulation(courseLevel('jardins5'));
    buffered.player.y = 0.6;
    buffered.player.grounded = false;
    buffered.player.vy = -6;
    run(buffered, 0.3, (_, index) => ({ jumpPressed: index === 0, jumpHeld: true }));
    assert.ok(buffered.player.vy > 0 || buffered.player.y > 0.6, 'a press just before landing is kept');

    const coyote = createSimulation(courseLevel('jardins5'));
    const edge = required(coyote.level.platforms[0], 'platforms[0]');
    coyote.player.x = edge.x + edge.w + PLAYER.width / 2 + 0.05;
    coyote.player.grounded = false;
    coyote.player.coyote = PLAYER.coyote;
    stepSimulation(coyote, { jumpPressed: true, jumpHeld: true });
    assert.ok(coyote.player.vy > 10, 'a late press just after the edge still jumps');
});

void test('glide slows the fall; down in the air is a plunge; no dash exists', () => {
    const glide = createSimulation(courseLevel('jardins5'));
    const fall = createSimulation(courseLevel('jardins5'));
    for (const state of [glide, fall]) {
        state.player.y = 8;
        state.player.grounded = false;
        state.player.vy = -1;
    }
    run(glide, 0.5, () => ({ jumpHeld: true }));
    run(fall, 0.5, () => ({}));
    assert.ok(glide.player.gliding);
    assert.ok(glide.player.y > fall.player.y + 1.5);
    assert.ok(glide.player.vy >= -3.61);
    const plunge = createSimulation(courseLevel('jardins5'));
    plunge.player.y = 4;
    plunge.player.grounded = false;
    stepSimulation(plunge, { downPressed: true });
    assert.equal(plunge.player.pounding, true);
    assert.ok(plunge.player.vy <= -17);
    assert.ok(!source('Scripts/echo/game/Simulation.ts').includes('dash'));
});

void test('a spring launches higher than a jump, more with the jump held, and only when landing on it', () => {
    const make = () => arena();
    const plain = make();
    let jumpPeak = 0;
    run(plain, 1.2, (state, index) => {
        jumpPeak = Math.max(jumpPeak, state.player.y);
        return { jumpPressed: index === 0, jumpHeld: true };
    });
    const spring = { id: 'spring', x: 5, y: 0, w: 1.6, power: 23 };
    const bounce = make();
    bounce.level.springs = [{ ...spring }];
    bounce.player.x = 5;
    let peak = 0;
    const events = run(bounce, 1.6, (state) => {
        peak = Math.max(peak, state.player.y);
        return {};
    });
    assert.ok(events.some((event) => event.type === 'spring'));
    assert.equal(events.filter((event) => event.type === 'spring').length >= 1, true);
    assert.ok(peak > jumpPeak + 2, `spring ${peak.toFixed(1)} m vs jump ${jumpPeak.toFixed(1)} m`);
    const held = make();
    held.level.springs = [{ ...spring }];
    held.player.x = 5;
    let heldPeak = 0;
    run(held, 1.6, (state) => {
        heldPeak = Math.max(heldPeak, state.player.y);
        return { jumpHeld: true };
    });
    assert.ok(heldPeak > peak, 'holding jump adds height');
    const pass = make();
    pass.level.springs = [{ ...spring, y: 3 }];
    pass.player.x = 5;
    const passEvents = run(pass, 1, () => ({}));
    assert.ok(!passEvents.some((event) => event.type === 'spring'), 'standing below a raised spring does nothing');
    const rising = make();
    rising.level.springs = [{ ...spring }];
    rising.player.x = 5;
    rising.player.y = 0;
    rising.player.grounded = false;
    rising.player.vy = 9;
    const risingEvents = run(rising, 0.05, () => ({}));
    assert.ok(!risingEvents.some((event) => event.type === 'spring'), 'it does not re-trigger while rising through it');
});

void test('an updraft lifts a gliding player, and only a gliding one', () => {
    const make = () => {
        const state = arena();
        state.level.updrafts = [{ id: 'draft', x: 4, y: 1, w: 3, h: 12, lift: 34, cap: 5.5 }];
        state.player.x = 5.5;
        state.player.y = 9;
        state.player.vy = -1;
        state.player.grounded = false;
        return state;
    };
    const gliding = make();
    const falling = make();
    let top = 0;
    run(gliding, 1.5, (state) => {
        top = Math.max(top, state.player.y);
        return { jumpHeld: true };
    });
    run(falling, 1.5, () => ({}));
    assert.ok(top > 9.5, `lifted to ${top.toFixed(1)} m`);
    assert.ok(falling.player.y < 2, 'without the leaf-veil it simply falls');
    assert.ok(gliding.player.vy <= 5.5 + 1e-6, 'the lift is capped');
    const outside = make();
    outside.player.x = 12;
    run(outside, 1.5, () => ({ jumpHeld: true }));
    assert.ok(outside.player.y < 9, 'outside the column there is no lift');
});

void test('crumbling platforms give way after a short stand, let fast runners through, and grow back', () => {
    const tile = (x = 6) => ({ id: 'tile', x, y: -2, w: 3, h: 2, kind: 'ledge', crumble: { delay: 0.5, regrow: 2.5 } });
    const stand = arena(tile());
    stand.level.platforms = stand.level.platforms.filter((item) => item.id !== 'g0');
    stand.level.platforms.push({ id: 'g-left', x: -8, y: -8, w: 14, h: 8, kind: 'ground' });
    stand.player.x = 7.5;
    stand.player.y = 0;
    const events = run(stand, 1.2, () => ({}));
    assert.ok(events.some((event) => event.type === 'crumble-start'));
    assert.ok(events.some((event) => event.type === 'crumble'));
    assert.ok(stand.player.y < -1, 'the player falls with it');

    const runner = arena(tile(10));
    runner.level.platforms = runner.level.platforms.filter((item) => item.id !== 'g0');
    runner.level.platforms.push(
        { id: 'g-left', x: -8, y: -8, w: 18, h: 8, kind: 'ground' },
        { id: 'g-right', x: 13, y: -8, w: 30, h: 8, kind: 'ground' }
    );
    runner.player.x = 6;
    run(runner, 2, () => ({ x: 1, run: true }));
    assert.ok(runner.player.x > 13 && runner.player.y > -0.1, 'a runner crosses before it breaks');

    const grow = arena(tile());
    const target = must(grow.level.platforms.find((item) => item.id === 'tile'));
    grow.level.platforms = grow.level.platforms.filter((item) => item.id !== 'g0');
    grow.level.platforms.push({ id: 'g-left', x: -8, y: -8, w: 14, h: 8, kind: 'ground' });
    grow.player.x = 7.5;
    grow.player.y = 0;
    grow.player.grounded = true;
    run(grow, 0.7, () => ({}));
    assert.equal(target.broken, true);
    grow.player.x = 0;
    grow.player.y = 0;
    grow.player.vy = 0;
    grow.player.grounded = true;
    run(grow, 3, () => ({}));
    assert.equal(target.broken, false, 'it grows back once nobody is inside it');
});

void test('escape planks never grow back, but the checkpoint restores them so a fall never soft-locks', () => {
    const tile = (x: number) => ({ id: `e${x}`, x, y: -2, w: 2, h: 2, kind: 'plank', crumble: { delay: 0.5 } });
    const state = arena(tile(10), tile(12), tile(14));
    state.level.platforms = state.level.platforms.filter((item) => item.id !== 'g0');
    state.level.platforms.push(
        { id: 'g-left', x: -8, y: -8, w: 18, h: 8, kind: 'ground' },
        { id: 'g-right', x: 16, y: -8, w: 30, h: 8, kind: 'ground' }
    );
    state.player.x = 6;
    state.checkpoint = { x: 6, y: 0 };
    run(state, 2.5, () => ({ x: 1, run: true }));
    assert.ok(state.player.x > 16, 'a runner crosses before they break');
    const broken = state.level.platforms.filter((item) => item.crumble && item.broken).length;
    assert.ok(broken >= 1, 'planks broke behind the runner');
    run(state, 4, () => ({}));
    assert.equal(
        state.level.platforms.filter((item) => item.crumble && item.broken).length,
        broken,
        'without regrow they stay broken'
    );
    state.player.y = -10;
    stepSimulation(state, {});
    assert.equal(state.deaths, 1);
    assert.equal(state.player.x, 6);
    assert.equal(
        state.level.platforms.filter((item) => item.crumble && item.broken).length,
        0,
        'respawn restores one-way bridges'
    );
    run(state, 2.5, () => ({ x: 1, run: true }));
    assert.ok(state.player.x > 16, 'the restored bridge carries again');
});

void test('ice and wet stone slow acceleration but never stop a run or clip a jump', () => {
    const slab = (x: number, extra: Partial<Platform>): Platform => ({
        id: `s${x}`,
        x,
        y: -8,
        w: 60,
        h: 8,
        kind: 'ground',
        ...extra,
    });
    const plain = arena();
    plain.level.platforms = plain.level.platforms.filter((item) => item.id !== 'g0');
    plain.level.platforms.push(slab(-8, {}));
    const slick = arena();
    slick.level.platforms = slick.level.platforms.filter((item) => item.id !== 'g0');
    slick.level.platforms.push(slab(-8, { slick: true }));
    for (const setup of [plain, slick]) {
        setup.player.x = 0;
        setup.player.y = 0;
        setup.level.pickups = [];
    }
    run(plain, 0.2, () => ({ x: 1 }));
    run(slick, 0.2, () => ({ x: 1 }));
    assert.ok(slick.player.vx < plain.player.vx, 'slower to speed up on ice');
    assert.ok(slick.player.vx > 3, 'but still gets moving');
    run(slick, 1.5, () => ({ x: 1 }));
    assert.ok(Math.abs(slick.player.vx - 10.6) < 0.05, 'same top speed (momentum builds the run)');
    let peak = 0;
    run(slick, 1, (current, index) => {
        peak = Math.max(peak, current.player.y);
        return { x: 1, jumpPressed: index === 0, jumpHeld: true };
    });
    assert.ok(peak > 2.4, 'full jump height on ice');
});

void test('pounding onto a spring launches much higher than a plain bounce', () => {
    const make = () => {
        const setup = arena();
        setup.level.springs = [{ id: 's', x: 5, y: 0, w: 1.6, power: 19 }];
        setup.player.x = 5;
        setup.player.y = 0.5;
        setup.player.grounded = false;
        setup.player.vy = -2;
        return setup;
    };
    const plain = make();
    let peak = 0;
    run(plain, 1.5, (current) => {
        peak = Math.max(peak, current.player.y);
        return {};
    });
    const dive = make();
    run(dive, 0.02, (_, index) => ({ downPressed: index === 0 }));
    let peakDive = 0;
    run(dive, 2, (current) => {
        peakDive = Math.max(peakDive, current.player.y);
        return {};
    });
    assert.ok(peakDive > peak + 4, `pound bounce ${peakDive.toFixed(1)} m vs plain ${peak.toFixed(1)} m`);
});

void test('a heart heals one hit, never beyond full health', () => {
    const state = arena();
    state.level.pickups = [{ id: 'h', x: 3, y: 1.2, kind: 'heart' }];
    state.player.x = 3;
    state.player.health = 1;
    const events = run(state, 0.3, () => ({}));
    assert.equal(state.player.health, 2);
    assert.ok(events.some((event) => event.type === 'heart'));
    state.player.health = 3;
    state.level.pickups.push({ id: 'h2', x: 3.2, y: 1.2, kind: 'heart' });
    run(state, 0.3, () => ({}));
    assert.equal(state.player.health, 3, 'never overheals');
});

void test('a reed cannon tilts its launch sideways; a straight spring keeps its column', () => {
    const cannon = must((courseLevel('marees5').springs ?? []).find((item) => item.angle));
    const tilted = createSimulation(courseLevel('marees5'));
    tilted.foes = [];
    tilted.level.enemies = [];
    tilted.level.hazards = [];
    tilted.player.x = cannon.x;
    tilted.player.y = cannon.y + 0.1;
    tilted.player.vx = 0;
    tilted.player.vy = -2;
    tilted.player.grounded = false;
    stepSimulation(tilted, {});
    assert.ok(
        tilted.player.vx > 8 && tilted.player.vy > 14,
        `cannon launch ${tilted.player.vx.toFixed(1)} / ${tilted.player.vy.toFixed(1)}`
    );

    const column = arena();
    column.level.springs = [{ id: 'straight', x: 20, y: 0, w: 1.6, power: 19 }];
    column.player.x = 20;
    column.player.y = 0.1;
    column.player.vx = 0;
    column.player.vy = -2;
    column.player.grounded = false;
    stepSimulation(column, {});
    assert.equal(column.player.vx, 0, 'a straight spring adds no sideways speed');
});

void test('forge jets only burn while their cycle is on, shifted by phase', () => {
    const state = arena();
    state.level.hazards = [{ id: 'j', x: 10, y: 0, w: 1.2, h: 1.0, jet: { on: 1.0, off: 1.6, phase: 0 } }];
    state.player.x = 10.5;
    state.player.y = 0;
    state.time = 0.5;
    state.player.invulnerable = 0;
    stepSimulation(state, {});
    assert.equal(state.player.health, 2, 'burns while on');
    state.player.invulnerable = 0;
    state.time = 1.5;
    stepSimulation(state, {});
    assert.equal(state.player.health, 2, 'harmless while off');
    state.player.invulnerable = 0;
    state.time = 0.5;
    must(required(state.level.hazards[0], 'hazards[0]').jet).phase = 0.7;
    stepSimulation(state, {});
    assert.equal(state.player.health, 2, 'phase shifts the cycle (0.5 + 0.7 is off)');
});

void test('momentum: holding a direction builds the run without Shift; a half tilt keeps a walk; releasing bleeds it off', () => {
    const flat = () => {
        const setup = arena();
        setup.player.x = 0;
        setup.player.y = 0;
        setup.level.pickups = [];
        return setup;
    };
    const held = flat();
    run(held, 0.15, () => ({ x: 1 }));
    assert.ok(held.player.vx > PLAYER.walk - 0.01 && held.player.vx < PLAYER.run - 1, 'a walk first');
    run(held, PLAYER.rampTime + 0.5, () => ({ x: 1 }));
    assert.ok(Math.abs(held.player.vx - PLAYER.run) < 0.05, 'then the full run, no modifier');
    run(held, 0.1, () => ({}));
    assert.ok(held.player.momentum > 0.5, 'a brief release keeps most of the momentum');
    run(held, 0.6, () => ({}));
    assert.equal(held.player.momentum, 0);
    const half = flat();
    run(half, 2, () => ({ x: PLAYER.walk / PLAYER.run }));
    assert.ok(Math.abs(half.player.vx - PLAYER.walk) < 0.05, 'half tilt never exceeds a walk');
    const shortcut = flat();
    run(shortcut, 0.4, () => ({ x: 1, run: true }));
    assert.ok(Math.abs(shortcut.player.vx - PLAYER.run) < 0.05, 'Shift is an immediate run');
});

void test('a light punch can be followed up as soon as its hit is done (combo chain), and a held jump hangs at its apex', () => {
    const fight = arena();
    fight.player.x = 2;
    const events = run(fight, 0.6, () => ({ attackPressed: true }));
    assert.ok(
        events.filter((event) => event.type === 'attack').length >= 2,
        'the second punch starts before the first one fully ends'
    );
    const peak = (held: boolean) => {
        const setup = arena();
        setup.player.x = 2;
        setup.player.y = 0;
        let top = 0,
            steps = 0;
        run(setup, 1.2, (current, index) => {
            top = Math.max(top, current.player.y);
            if (current.player.y > top - 0.001 && !current.player.grounded) steps++;
            return { jumpPressed: index === 0, jumpHeld: held };
        });
        return { top, steps };
    };
    assert.ok(peak(true).steps > peak(false).steps, 'holding jump lingers near the apex');
});
