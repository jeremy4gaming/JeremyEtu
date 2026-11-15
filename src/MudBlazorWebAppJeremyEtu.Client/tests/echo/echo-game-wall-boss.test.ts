import test from 'node:test';
import assert from 'node:assert/strict';
import { courseLevel } from '../../Scripts/echo/game/Levels.ts';
import { BOSS } from '../../Scripts/echo/game/Foes.ts';
import { createSimulation, stepSimulation, placePlayer, PLAYER, MOVES } from '../../Scripts/echo/game/Simulation.ts';
import { must, run, arena, wall, bossArena } from './echo-game-helpers.ts';
import { bot, landingBot } from './echo-game-bots.ts';
import { required } from '../../Scripts/shared/required.ts';

void test('running into a marked wall climbs it and vaults onto the top; the same wall unmarked stops the player', () => {
    const marked = arena(wall(8, 5, true, 40));
    const events = run(marked, 3, () => ({ x: 1, run: true }));
    assert.ok(events.some((event) => event.type === 'wall-run'));
    assert.ok(events.some((event) => event.type === 'wall-vault'));
    assert.equal(marked.player.grounded, true, 'the climb ends standing on the wall');
    assert.ok(Math.abs(marked.player.y - 5) < 0.02, `stands on the top, y=${marked.player.y}`);
    assert.ok(marked.player.x > 8.6, 'the player is over the wall, not beside it');

    const plain = arena(wall(8, 5, false));
    const plainEvents = run(plain, 3, () => ({ x: 1, run: true, jumpHeld: false }));
    assert.ok(!plainEvents.some((event) => event.type === 'wall-run'));
    assert.ok(plain.player.y < 0.5 && plain.player.x < 8, 'an unmarked wall is an ordinary wall');
});

void test('wall running needs a run or a jump into the wall, and releasing the direction drops the player', () => {
    const walking = arena(wall(8, 5));
    const walkEvents = run(walking, 3, () => ({ x: 1 }));
    assert.ok(!walkEvents.some((event) => event.type === 'wall-run'), 'a slow walk into the wall does not climb');
    assert.ok(walking.player.y < 0.5);

    const jumping = arena(wall(8, 5));
    const jumpEvents = run(jumping, 3, (state, index) => ({
        x: 1,
        jumpPressed: index === 0 || (state.player.grounded && state.player.x > 5.5),
        jumpHeld: true,
    }));
    assert.ok(
        jumpEvents.some((event) => event.type === 'wall-run'),
        'a jump into the wall starts the climb'
    );

    const released = arena(wall(8, 12));
    let peak = 0;
    run(released, 2, (state, _index) => {
        peak = Math.max(peak, state.player.y);
        return { x: state.time < 1.0 ? 1 : 0, run: true };
    });
    assert.ok(peak > 1, 'it climbed while the direction was held');
    assert.equal(released.player.wallRun, false);
    assert.ok(released.player.y < peak, 'letting go of the direction ends the climb');
});

void test('the climb budget refills only on the ground: a tall wall cannot be climbed forever', () => {
    const state = arena(wall(8, 60));
    let peak = 0;
    run(state, 8, (current) => {
        peak = Math.max(peak, current.player.y);
        return { x: 1, run: true, jumpHeld: true };
    });
    assert.ok(peak > 8, `a real climb happened (${peak.toFixed(1)} m)`);
    assert.ok(peak < MOVES.wallRun.speed * MOVES.wallRun.max + 3, `bounded by the budget, peak ${peak.toFixed(1)} m`);
});

void test('jumping off a wall run kicks away from the wall', () => {
    const state = arena(wall(8, 40));
    let kicked = null;
    let pressed = false;
    for (let index = 0; index < 300 && !kicked; index++) {
        const press: boolean = state.player.wallRun && state.player.y > 2.5 && !pressed;
        pressed ||= press;
        stepSimulation(state, { x: 1, run: true, jumpPressed: press, jumpHeld: true });
        if (state.events.some((event) => event.type === 'wall-jump')) kicked = { ...state.player };
    }
    assert.ok(kicked, 'the climb can be left by a jump');
    assert.ok(kicked.vx < -5, `launched away from the wall, vx=${kicked.vx}`);
    assert.equal(kicked.facing, -1);
    assert.equal(kicked.wallRun, false);
    assert.ok(kicked.vy > 10);
});

void test('the storm cliff is a real gate: walking stalls at its foot, the marked face carries the route up', () => {
    const climber = createSimulation(courseLevel('orage5'));
    const events = run(climber, 150, landingBot);
    assert.ok(
        events.some((event) => event.type === 'wall-run'),
        'the reference route climbs the cliff'
    );
    assert.ok(events.some((event) => event.type === 'wall-vault'));
    assert.equal(climber.finished, true);
    assert.equal(climber.deaths, 0);

    const cliff = courseLevel('orage5').platforms.find((item) => item.runnable);
    assert.ok(cliff && cliff.id === 'cliff-1');
    const walker = createSimulation(courseLevel('orage5'));
    let reach = 0;
    run(walker, 60, (state) => {
        reach = Math.max(reach, state.player.x);
        return { ...bot(state), run: false };
    });
    assert.ok(reach < cliff.x, `walking never passes the cliff (reached ${reach.toFixed(1)})`);
    assert.equal(walker.finished, false);

    const unmarked = createSimulation(courseLevel('orage5'));
    must(unmarked.level.platforms.find((item) => item.id === cliff.id)).runnable = false;
    let stuck = 0;
    run(unmarked, 60, (state) => {
        stuck = Math.max(stuck, state.player.x);
        return bot(state);
    });
    assert.ok(stuck < cliff.x, 'without the mark the same cliff is an ordinary wall');
});

void test('the Gardien wakes when approached, telegraphs every slam and sends jumpable waves along the ground', () => {
    const { state, boss } = bossArena();
    const phases: string[] = [];
    let waveAt = -1;
    let warnAt = -1;
    state.player.invulnerable = 999;
    for (let index = 0; index < 1200; index++) {
        stepSimulation(state, {});
        if (phases.at(-1) !== boss.phase) phases.push(boss.phase);
        if (state.events.some((event) => event.type === 'telegraph') && warnAt < 0) warnAt = state.time;
        if (state.shots.some((item) => item.kind === 'wave') && waveAt < 0) waveAt = state.time;
    }
    assert.deepEqual(phases.slice(0, 5), ['walk', 'telegraph', 'slam', 'stun', 'walk'], 'a readable loop');
    assert.ok(waveAt - warnAt >= BOSS.telegraph - 0.02, `${(waveAt - warnAt).toFixed(2)} s between warning and slam`);
    const idle = bossArena();
    idle.state.player.x = -3;
    run(idle.state, 3, () => ({}));
    assert.equal(idle.boss.phase, 'idle', 'it sleeps until approached');

    const waves = bossArena();
    run(waves.state, 3.3, () => ({ x: 0 }));
    const sides = waves.state.shots.filter((item) => item.kind === 'wave');
    assert.ok(sides.some((item) => item.vx < 0) && sides.some((item) => item.vx > 0), 'a wave in each direction');
    assert.ok(
        sides.every((item) => item.solid && item.h < 1),
        'low, solid waves that punches cannot remove'
    );
});

void test('a wave hurts a player standing in it but not one who jumps over it', () => {
    const jumper = bossArena();
    let hurt = false;
    run(jumper.state, 6, (current) => {
        const wave = current.shots.find(
            (item) =>
                item.kind === 'wave' &&
                item.vx < 0 &&
                item.x - current.player.x > 0 - 0.5 &&
                item.x - current.player.x < 3.2
        );
        return { x: 0, jumpPressed: !!wave && current.player.grounded, jumpHeld: true };
    }).forEach((event) => {
        if (event.type === 'hurt') hurt = true;
    });
    assert.equal(hurt, false, 'a timed jump clears the wave');
    const stander = bossArena();
    const events = run(stander.state, 6, () => ({ x: 0 }));
    assert.ok(
        events.some((event) => event.type === 'hurt'),
        'standing still in the wave is punished'
    );
});

void test('the Gardien is only vulnerable while stunned; hits take its life, defeating it opens the gate', () => {
    const { state, boss } = bossArena();
    state.player.x = boss.x - 1.6;
    state.player.facing = 1;
    boss.phase = 'walk';
    boss.t = 0;
    const guarded = run(state, 0.5, (_, index) => ({ attackPressed: index === 0 }));
    assert.ok(
        guarded.some((event) => event.type === 'guard'),
        'punching a moving Gardien is guarded'
    );
    assert.equal(boss.hp, boss.maxHp);

    const hits = bossArena();
    hits.boss.phase = 'stun';
    hits.boss.t = 0;
    hits.state.player.x = hits.boss.x - 1.8;
    hits.state.player.facing = 1;
    const first = run(hits.state, 0.5, (_, index) => ({ attackPressed: index === 0 }));
    assert.ok(first.some((event) => event.type === 'boss-hit'));
    assert.equal(hits.boss.hp, hits.boss.maxHp - 1, 'a quick punch takes one');

    const strong = bossArena();
    strong.boss.phase = 'stun';
    strong.boss.t = 0;
    strong.state.player.x = strong.boss.x - 3.0;
    strong.state.player.facing = 1;
    strong.boss.hp = 5;
    run(strong.state, 1.2, (current, index) => ({ attackPressed: index === 0, attackHeld: current.time < 0.85 }));
    assert.equal(strong.boss.hp, 3, 'a heavy punch takes two');

    const last = bossArena();
    last.boss.hp = 1;
    last.boss.phase = 'stun';
    last.boss.t = 0;
    last.state.player.x = last.boss.x - 1.8;
    last.state.player.facing = 1;
    const finish = run(last.state, 0.6, (_, index) => ({ attackPressed: index === 0 }));
    assert.ok(finish.some((event) => event.type === 'boss-defeated'));
    assert.equal(last.boss.alive, false);
    assert.equal(last.state.boss, null);
    assert.ok(last.state.score >= 1500);
});

void test('the gate holds the player back while the Gardien lives, and a defeat during the fight resets it', () => {
    const { state, boss } = bossArena();
    state.player.x = 30;
    state.player.y = 0;
    boss.phase = 'stun';
    boss.t = -99;
    run(state, 3, () => ({ x: 1, run: true }));
    assert.ok(state.player.x < (state.level.gateX ?? -Infinity), `held at ${state.player.x.toFixed(1)}`);
    assert.equal(state.finished, false);

    const fight = bossArena();
    fight.boss.hp = 2;
    fight.boss.phase = 'walk';
    fight.state.shots.push({
        id: 99,
        alive: true,
        kind: 'wave',
        x: 10,
        y: 0.35,
        vx: 9,
        vy: 0,
        w: 1,
        h: 0.7,
        life: 2,
        solid: true,
    });
    fight.state.checkpoint = { x: 4, y: 0 };
    fight.state.player.health = 1;
    fight.state.player.invulnerable = 0;
    fight.state.level.hazards.push({ id: 'kill', x: 7, y: 0, w: 3, h: 2 });
    run(fight.state, 0.1, () => ({}));
    assert.equal(fight.state.deaths, 1);
    assert.equal(fight.boss.hp, fight.boss.maxHp, 'the Gardien is back at full strength');
    assert.equal(fight.boss.phase, 'idle');
    assert.equal(fight.state.shots.length, 0);

    const clear = bossArena();
    clear.boss.alive = false;
    clear.state.player.x = 34;
    run(clear.state, 1.5, () => ({ x: 1, run: true }));
    assert.equal(clear.state.finished, true, 'with the Gardien down the arch is reachable');
});

void test('arena gates hold a runner, open when both guardians fall, and stay open through respawn', () => {
    const state = createSimulation(courseLevel('marees5'));
    const gate = must(state.level.gates)[0];
    assert.ok(gate && !gate.open);
    const before = gate.x - 4;
    placePlayer(state, before);
    assert.ok(gate.h > 3.2, 'too tall to jump over');
    run(state, 3, () => ({ x: 1, run: true }));
    assert.ok(state.player.x <= gate.x - PLAYER.width / 2 + 0.01, 'the wall holds a sprinting runner');
    assert.ok(!gate.open, 'still closed while guardians live');
    const events = run(state, 4, (_, index) => ({ attackPressed: index % 3 === 0 }));
    assert.ok(gate.open, 'both guardians struck down');
    assert.ok(events.some((event) => event.type === 'gate-open' && event.x === gate.x));
    run(state, 1, () => ({ x: 1 }));
    assert.ok(state.player.x > gate.x + 1, 'the way is free');
    state.player.y = -10;
    stepSimulation(state, {});
    assert.ok(gate.open, 'respawn never re-locks an opened gate');
    assert.equal(state.player.x, before, 'respawn at the checkpoint right before the gate');
});

void test('a switch opens its gate when a strike lights it, and nothing else does', () => {
    const state = arena();
    state.level.switches = [{ id: 'lamp', x: 19.8, y: 0.5, w: 1, h: 1.2 }];
    state.level.gates = [{ id: 'door', x: 30, y: 0, w: 0.6, h: 6, foes: [], switch: 'lamp' }];
    state.player.x = 19;
    state.player.facing = 1;
    run(state, 0.2, () => ({}));
    assert.equal(
        required(state.level.gates[0], 'gates[0]').open,
        undefined,
        'a switch gate stays shut before the strike'
    );
    const events = run(state, 0.3, (_, index) => ({ attackPressed: index === 0 }));
    assert.equal(required(state.level.switches[0], 'switches[0]').on, true, 'the strike lights the switch');
    assert.ok(events.some((event) => event.type === 'switch' && event.id === 'lamp'));
    assert.equal(required(state.level.gates[0], 'gates[0]').open, true, 'the door opens with the switch');
});
