import test from 'node:test';
import assert from 'node:assert/strict';
import { courseLevel } from '../../Scripts/echo/game/Levels.ts';
import { FOES, SHOOTER, CHARGER } from '../../Scripts/echo/game/Foes.ts';
import { createSimulation, stepSimulation, MOVES } from '../../Scripts/echo/game/Simulation.ts';
import { run, arena, foeAt } from './echo-game-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

void test('a strike defeats one Ronceur once; contact hurts; three hits respawn at the checkpoint', () => {
    const state = createSimulation(courseLevel('jardins5'));
    const foe = required(state.foes[0], 'foes[0]');
    foe.patrol = 0;
    state.player.x = foe.x - 1.1;
    state.player.facing = 1;
    const events = run(state, 0.4, (_, index) => ({ attackPressed: index === 0 }));
    assert.equal(events.filter((event) => event.type === 'enemy-hit').length, 1);
    assert.equal(foe.alive, false);
    const score = state.score;
    run(state, 0.3, (_, index) => ({ attackPressed: index === 0 }));
    assert.equal(state.score, score, 'no farming a defeated enemy');

    const hurt = createSimulation(courseLevel('jardins5'));
    const target = required(hurt.foes[0], 'foes[0]');
    target.patrol = 0;
    for (let hit = 0; hit < 3; hit++) {
        hurt.player.x = target.x;
        hurt.player.y = target.y;
        hurt.player.invulnerable = 0;
        stepSimulation(hurt, {});
    }
    assert.equal(hurt.deaths, 1);
    assert.equal(hurt.player.health, 3);
    assert.equal(hurt.player.x, hurt.checkpoint.x);
});

void test('a tapped strike is the quick punch; holding it charges a planted heavy punch with more reach', () => {
    const tap = arena();
    const near = foeAt(tap, 2 + 2.4);
    tap.player.x = 2;
    tap.player.facing = 1;
    const tapEvents = run(tap, 0.8, (_, index) => ({ attackPressed: index === 0 }));
    assert.ok(!tapEvents.some((event) => event.type === 'heavy'));
    assert.equal(near.alive, true, 'the quick punch cannot reach 2.4 m');

    const charged = arena();
    const target = foeAt(charged, 2 + 2.4);
    const second = foeAt(charged, 2 + 0.9, 'close');
    charged.player.x = 2;
    charged.player.facing = 1;
    let startX = charged.player.x;
    const heavyEvents = run(charged, 1.6, (state, index) => ({
        attackPressed: index === 0,
        attackHeld: state.time < 1.0,
    }));
    assert.ok(
        heavyEvents.some((event) => event.type === 'charged'),
        'charge completion is announced once'
    );
    assert.equal(heavyEvents.filter((event) => event.type === 'heavy').length, 1);
    assert.equal(target.alive, false, 'the heavy punch reaches farther');
    assert.equal(second.alive, false, 'and hits every enemy in range once');
    const hits = heavyEvents.filter((event) => event.type === 'enemy-hit');
    assert.ok(hits.some((event) => event.heavy));
    assert.equal(charged.player.x, startX, 'charging does not move the player');
    assert.ok(charged.player.charge === 0 && !charged.player.charging);
});

void test('releasing a strike before the charge is complete cancels it, and taking damage cancels a charge', () => {
    const early = arena();
    const target = foeAt(early, 2 + 2.4);
    early.player.x = 2;
    const events = run(early, 1.4, (state, index) => ({ attackPressed: index === 0, attackHeld: state.time < 0.5 }));
    assert.ok(!events.some((event) => event.type === 'heavy'), 'too short a hold does nothing extra');
    assert.equal(target.alive, true);

    const hurt = arena();
    const bait = foeAt(hurt, 2 + 2.4);
    hurt.player.x = 2;
    const hurtEvents = run(hurt, 1.6, (state, index) => {
        if (index === 80) hurt.level.hazards.push({ id: 'trap', x: state.player.x - 1, y: 0, w: 2, h: 1 });
        return { attackPressed: index === 0, attackHeld: state.time < 1.2 };
    });
    assert.ok(
        hurtEvents.some((event) => event.type === 'hurt'),
        'the player was hurt mid-charge'
    );
    assert.ok(!hurtEvents.some((event) => event.type === 'heavy'), 'a hit interrupts the charge');
    assert.equal(bait.alive, true);
});

void test('a plunge landing sends a shockwave that defeats grounded enemies nearby and spares distant ones', () => {
    const state = arena();
    const near = foeAt(state, 6.1, 'near');
    const far = foeAt(state, 12, 'far');
    state.player.x = 3;
    state.player.y = 6;
    state.player.grounded = false;
    const events = run(state, 1.2, (_, index) => ({ downPressed: index === 0 }));
    const wave = events.find((event) => event.type === 'shockwave');
    assert.ok(wave, 'landing from a plunge emits a shockwave');
    assert.equal(near.alive, false);
    assert.ok(events.some((event) => event.type === 'enemy-hit' && event.source === 'shock'));
    assert.equal(far.alive, true);
    assert.equal(state.deaths, 0);

    const soft = arena();
    foeAt(soft, 4.5, 'soft');
    soft.player.x = 3;
    soft.player.y = 6;
    soft.player.grounded = false;
    const softEvents = run(soft, 1.2, () => ({}));
    assert.ok(!softEvents.some((event) => event.type === 'shockwave'), 'an ordinary landing has no shockwave');
});

void test('a hit freezes the simulation briefly, keeps buffered presses and never stalls the game', () => {
    const state = arena();
    const foe = foeAt(state, 2 + 1.1);
    state.player.x = 2;
    state.player.facing = 1;
    let frozenFrom = -1;
    const times = [];
    for (let index = 0; index < 120; index++) {
        const frozen = state.hitstop > 0;
        const before = state.time;
        stepSimulation(state, { attackPressed: index === 0, jumpPressed: index === 40, jumpHeld: true });
        if (frozen) {
            assert.equal(state.time, before, 'time does not advance during the freeze');
            if (frozenFrom < 0) frozenFrom = index;
        }
        times.push(state.hitstop);
    }
    assert.equal(foe.alive, false);
    assert.ok(frozenFrom >= 0, 'the hit froze the world');
    assert.ok(Math.max(...times) <= MOVES.heavy.stop + 1e-9, 'a freeze stays short');
    assert.equal(state.hitstop, 0);
    assert.ok(state.player.y > 0 || state.player.jumpArmed, 'a press made during the freeze still counted');
    const buffered = arena();
    buffered.hitstop = 0.1;
    stepSimulation(buffered, { jumpPressed: true, jumpHeld: true });
    stepSimulation(buffered, { jumpHeld: true, x: 0 });
    for (let index = 0; index < 20; index++) stepSimulation(buffered, { jumpHeld: true });
    assert.ok(buffered.player.y > 0.3, 'the jump pressed during the freeze fires when it ends');
});

void test('defeated enemies are launched away from the strike, harder after a heavy punch', () => {
    const state = arena();
    const foe = foeAt(state, 2 + 1.1);
    state.player.x = 2;
    state.player.facing = 1;
    run(state, 0.4, (_, index) => ({ attackPressed: index === 0 }));
    assert.deepEqual({ dir: foe.launch?.dir, light: (foe.launch?.power ?? Infinity) < 1 }, { dir: 1, light: true });
    const heavy = arena();
    const strong = foeAt(heavy, 2 - 2.2);
    heavy.player.x = 2;
    heavy.player.facing = -1;
    run(heavy, 1.4, (current, index) => ({
        x: index === 0 ? -0.01 : 0,
        attackPressed: index === 0,
        attackHeld: current.time < 0.9,
    }));
    assert.equal(strong.launch?.dir, -1);
    assert.equal(strong.launch?.power, 1);
});

void test('armoured Carapaces guard against a quick punch; a heavy punch, a plunge or a dazed moment defeats them', () => {
    const light = arena();
    const shell = foeAt(light, 2 + 1.1, 'shell', 'carapace');
    light.player.x = 2;
    light.player.facing = 1;
    const events = run(light, 0.5, (_, index) => ({ attackPressed: index === 0 }));
    assert.ok(
        events.some((event) => event.type === 'guard'),
        'a quick punch is guarded'
    );
    assert.equal(shell.alive, true);
    assert.ok(!events.some((event) => event.type === 'enemy-hit'));

    const heavy = arena();
    const target = foeAt(heavy, 2 + 1.8, 'shell', 'carapace');
    heavy.player.x = 2;
    run(heavy, 1.6, (state, index) => ({ attackPressed: index === 0, attackHeld: state.time < 1.0 }));
    assert.equal(target.alive, false, 'a charged punch breaks the guard');

    const plunge = arena();
    const under = foeAt(plunge, 3, 'shell', 'carapace');
    plunge.player.x = 3;
    plunge.player.y = 4;
    plunge.player.grounded = false;
    run(plunge, 0.8, (_, index) => ({ downPressed: index === 0 }));
    assert.equal(under.alive, false, 'landing on its shell defeats it');

    const slam = arena();
    const dazed = foeAt(slam, 3 + 2.4, 'shell', 'carapace');
    slam.player.x = 3;
    slam.player.y = 5;
    slam.player.grounded = false;
    slam.player.facing = 1;
    const slamEvents = run(slam, 0.9, (_, index) => ({ downPressed: index === 0 }));
    assert.ok(
        slamEvents.some((event) => event.type === 'stagger'),
        'the shockwave only dazes armour'
    );
    assert.equal(dazed.alive, true);
    assert.ok(dazed.exposed > 0);
    slam.player.x = dazed.x - 1.1;
    slam.player.facing = 1;
    const follow = run(slam, 0.4, (_, index) => ({ attackPressed: index === 0 }));
    assert.ok(
        follow.some((event) => event.type === 'enemy-hit'),
        'a dazed Carapace falls to a quick punch'
    );
    assert.equal(dazed.alive, false);

    const late = arena();
    const recovered = foeAt(late, 2 + 1.1, 'shell', 'carapace');
    recovered.exposed = 0.1;
    late.player.x = 2;
    run(late, 0.3, () => ({}));
    const lateEvents = run(late, 0.5, (_, index) => ({ attackPressed: index === 0 }));
    assert.ok(
        lateEvents.some((event) => event.type === 'guard'),
        'the daze wears off'
    );
});

void test('a Tireur telegraphs before it fires, only at a player in range, and its seeds can be punched away', () => {
    const state = arena();
    const shooter = foeAt(state, 14, 'shooter', 'tireur');
    state.player.x = 6;
    const log = [];
    for (let index = 0; index < 600; index++) {
        stepSimulation(state, {});
        for (const event of state.events)
            if (event.type === 'telegraph') log.push({ type: 'telegraph', time: state.time });
        if (state.shots.length && !log.some((entry) => entry.type === 'seed'))
            log.push({ type: 'seed', time: state.time });
        if (state.player.health < 3) break;
    }
    const warn = log.find((entry) => entry.type === 'telegraph');
    const seed = log.find((entry) => entry.type === 'seed');
    assert.ok(warn && seed, 'it telegraphs then fires');
    assert.ok(
        seed.time - warn.time >= SHOOTER.telegraph - 0.02,
        `a ${(seed.time - warn.time).toFixed(2)} s warning before the shot`
    );
    assert.equal(shooter.facing, -1, 'it faces the player');

    const far = arena();
    foeAt(far, 40, 'far-shooter', 'tireur');
    far.player.x = 2;
    run(far, 8, () => ({}));
    assert.equal(far.shots.length, 0, 'it does not snipe from off screen');
    const close = arena();
    foeAt(close, 4, 'close-shooter', 'tireur');
    close.player.x = 2;
    run(close, 5, () => ({ x: 0 }));
    assert.equal(close.shots.length, 0, 'nor at point-blank range');

    const punched = arena();
    foeAt(punched, 14, 'p-shooter', 'tireur');
    punched.player.x = 6;
    let hit = false;
    let hurt = false;
    run(punched, 6, (current) => {
        const seedAhead = current.shots.find(
            (item) => item.x - current.player.x > 0 && item.x - current.player.x < 1.7
        );
        return { attackPressed: !!seedAhead };
    }).forEach((event) => {
        if (event.type === 'shot-hit') hit = true;
        if (event.type === 'hurt') hurt = true;
    });
    assert.ok(hit, 'a punch destroys a seed');
    assert.equal(hurt, false);

    const taken = arena();
    foeAt(taken, 14, 't-shooter', 'tireur');
    taken.player.x = 6;
    const takenEvents = run(taken, 5, () => ({}));
    assert.ok(
        takenEvents.some((event) => event.type === 'hurt'),
        'an ignored seed hurts'
    );
    assert.ok(
        taken.shots.every((item) => item.alive),
        'spent seeds are removed'
    );
});

void test('a Luciole drifts at head height, falls to a punch, is bounced on by a plunge and ignores the shockwave', () => {
    const state = arena();
    const bug = foeAt(state, 8, 'bug', 'luciole', 1.0, { patrol: 2.2 });
    state.player.x = 2;
    const heights = new Set();
    const xs: number[] = [];
    run(state, 4, (_current) => {
        heights.add(Math.round(bug.y * 20));
        xs.push(bug.x);
        return {};
    });
    assert.ok(heights.size > 4, 'it bobs');
    assert.ok(Math.max(...xs) - Math.min(...xs) > 3, 'it sweeps sideways');

    const punched = arena();
    const target = foeAt(punched, 8, 'bug', 'luciole', 1.0);
    punched.player.x = 6.9;
    punched.player.facing = 1;
    run(punched, 0.4, (_, index) => ({ attackPressed: index === 0 }));
    assert.equal(target.alive, false);

    const bounced = arena();
    const below = foeAt(bounced, 5, 'bug', 'luciole', 1.0);
    bounced.player.x = 5;
    bounced.player.y = 5;
    bounced.player.grounded = false;
    run(bounced, 0.5, (_, index) => ({ downPressed: index === 0 }));
    assert.equal(below.alive, false);
    assert.ok(bounced.player.y > 1, 'a stomp rebounds');

    const slam = arena();
    const bug2 = foeAt(slam, 6, 'bug', 'luciole', 2.6);
    slam.player.x = 4;
    slam.player.y = 6;
    slam.player.grounded = false;
    run(slam, 1, (_, index) => ({ downPressed: index === 0 }));
    assert.equal(bug2.alive, true, 'a flier above the ground is out of the shockwave');
});

void test('cages are harmless to touch and burst open when struck, with a bonus and an event', () => {
    const state = arena();
    state.level.pickups = [];
    const cage = foeAt(state, 6, 'cage', 'cage');
    state.player.x = 6;
    state.player.y = 0;
    run(state, 0.3, () => ({}));
    assert.equal(cage.alive, true, 'touching a cage neither hurts nor opens it');
    assert.equal(state.player.health, 3);
    assert.equal(state.deaths, 0);
    state.player.x = 4.6;
    state.player.facing = 1;
    const before = state.score;
    const events = run(state, 0.5, (_, index) => ({ attackPressed: index === 0 }));
    assert.equal(cage.alive, false);
    assert.ok(events.some((event) => event.type === 'enemy-hit'));
    assert.ok(events.some((event) => event.type === 'cage-open' && event.x === cage.x));
    assert.ok(state.score - before >= 200 + 250, 'defeat points plus the liberation bonus (caught motes add more)');
    assert.equal(state.foes.filter((foe) => foe.kind === 'wisp').length, 3, 'three motes burst out');
    assert.ok(FOES['cage'] && !FOES['cage'].boss && !FOES['cage'].armor);
});

void test('a charger paws, telegraphs, dashes at the player, then rests; jumping the telegraph avoids it', () => {
    const state = arena();
    const charger = foeAt(state, 10, 'ch', 'ronceur', 0, { charger: true });
    charger.cooldown = 0;
    state.player.x = 4;
    let warned = -1;
    let dashed = -1;
    for (let index = 0; index < 600 && dashed < 0; index++) {
        stepSimulation(state, {});
        if (warned < 0 && charger.telegraph > 0) warned = state.time;
        if (charger.dashT > 0 && dashed < 0) dashed = state.time;
    }
    assert.ok(warned >= 0 && dashed > warned, 'telegraph first, then the dash');
    assert.ok(Math.abs(dashed - warned - CHARGER.telegraph) < 0.05, `a ${CHARGER.telegraph} s warning`);
    assert.equal(charger.dashDir, -1, 'toward the player on its left');
    const x0 = charger.x;
    run(state, 0.6, () => ({}));
    assert.ok(x0 - charger.x > 1, `the dash carries it toward the player (${(x0 - charger.x).toFixed(1)} m)`);
    assert.ok(charger.cooldown > 1, 'then it rests');

    const clean = arena();
    foeAt(clean, 10, 'ch', 'ronceur', 0, { charger: true }).cooldown = 0;
    clean.player.x = 4;
    run(clean, 3, (current) => {
        const warn = current.foes.some(
            (foe) => foe.charger && foe.telegraph > 0 && foe.x - current.player.x > 0 && foe.x - current.player.x < 3
        );
        return { x: 1, jumpPressed: warn && current.player.grounded, jumpHeld: true };
    });
    assert.equal(clean.player.health, 3, 'jumping the telegraph avoids every dash');
    assert.equal(clean.deaths, 0);
});

void test('wild wisps bob until approached, then flee slowly and stay catchable for +150', () => {
    const state = arena();
    state.level.pickups = [];
    const wild = foeAt(state, 10, 'w', 'wisp', 1.0);
    state.player.x = 0;
    run(state, 1, () => ({}));
    assert.ok(Math.abs(wild.x - 10) < 0.3, 'unexcited wisps just bob in place');
    assert.ok(!wild.excited);
    state.player.x = 5.5;
    run(state, 0.5, () => ({}));
    assert.ok(wild.excited, 'wakes up within 6 m');

    const chase = arena();
    chase.level.pickups = [];
    const target = foeAt(chase, 10, 'w', 'wisp', 1.0);
    chase.player.x = 4;
    const before = chase.score;
    run(chase, 2, () => ({ x: 1 }));
    assert.equal(target.alive, false, 'a runner catches the fleeing wisp');
    assert.equal(chase.score - before, 150);
    assert.equal(chase.player.health, 3, 'catching never hurts');
});

void test('cage-burst wisps fade after a while if not caught', () => {
    const state = arena();
    state.level.pickups = [];
    const wisp = foeAt(state, 10, 'w', 'wisp', 1.0, { fromCage: true, excited: true });
    wisp.age = 0;
    state.player.x = -50;
    run(state, 9, () => ({}));
    assert.equal(wisp.alive, false, 'freed motes fly off');
});

void test('a haunter drifts toward the player but never leaves its beat', () => {
    const state = arena();
    state.level.pickups = [];
    const haunter = foeAt(state, 14, 'h', 'luciole', 1.0, { haunt: true, patrol: 0, bob: 0 });
    state.player.x = 4;
    const x0 = haunter.x;
    run(state, 2, () => ({}));
    assert.ok(haunter.x < x0, 'drifts toward the player on its left');
    assert.ok(haunter.x >= haunter.originX - 8, 'leashed to its beat');
    state.player.x = haunter.originX - 20;
    run(state, 6, () => ({}));
    assert.ok(haunter.x >= haunter.originX - 8, 'even a distant player never drags it out');
});

// Drops the player onto x from `height` above the floor and stops right after the first contact.
function dropOnto(state: ReturnType<typeof arena>, x: number, height: number, jumpHeld = false) {
    Object.assign(state.player, { x, y: height, vy: 0, grounded: false });
    state.previous = { x, y: height };
    for (let index = 0; index < 360; index++) {
        stepSimulation(state, { jumpHeld });
        if (state.events.some((event) => event.type === 'stomp' || event.type === 'hurt')) return [...state.events];
    }
    return [];
}

void test('a stomp defeats a plain enemy and bounces: a tap bounces low, a held jump bounces high', () => {
    for (const held of [false, true]) {
        const state = arena();
        const foe = foeAt(state, 10);
        const events = dropOnto(state, 10, 3.2, held);
        assert.equal(foe.alive, false, 'falling on its head defeats it');
        assert.equal(state.player.health, 3, 'and costs nothing');
        assert.equal(events.filter((event) => event.type === 'stomp').length, 1);
        assert.equal(state.combo, 1, 'a stomp feeds the combo like a punch');
        assert.equal(state.player.vy, held ? MOVES.stomp.high : MOVES.stomp.low, 'holding jump bounces higher');
    }
});

void test('a stomp only dazes armour, bounces off it unharmed, and never works on a boss or from the side', () => {
    const armoured = arena();
    const shell = foeAt(armoured, 10, 'shell', 'carapace');
    dropOnto(armoured, 10, 3.4);
    assert.equal(shell.alive, true, 'armour survives a stomp');
    assert.ok(shell.exposed > 0, 'but is left dazed, open to a punch');
    assert.equal(armoured.player.health, 3, 'the bounce is safe');

    const side = arena();
    foeAt(side, 10);
    side.player.x = 9.3;
    run(side, 0.2, () => ({ x: 1 }));
    assert.equal(side.player.health, 2, 'walking into an enemy still hurts');

    const boss = arena();
    foeAt(boss, 10, 'boss', 'gardien', 0, { arena: { from: 4, to: 16 } });
    dropOnto(boss, 10, 5.2);
    assert.equal(boss.player.health, 2, 'a boss is never a stepping stone');
});
