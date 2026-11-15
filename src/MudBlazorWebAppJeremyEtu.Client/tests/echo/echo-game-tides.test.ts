import test from 'node:test';
import assert from 'node:assert/strict';
import { courseLevel, platformTop } from '../../Scripts/echo/game/Levels.ts';
import {
    createSimulation,
    placePlayer,
    stepSimulation,
    PLAYER,
    FIXED_STEP,
} from '../../Scripts/echo/game/Simulation.ts';
import type { Level } from '../../Scripts/echo/game/Simulation.ts';
import { landingBot } from './echo-game-bots.ts';
import { must } from './echo-game-helpers.ts';

// Marées v5, et les règles de composition communes aux longs niveaux (Jardins, Marées).

const BEAT = 60 / 112;
// Les règles de géométrie ci-dessous décrivent les versions 5 (marches basses, pas de rétablissement au bord).
const LONG_LEVELS = ['jardins5', 'marees5', 'orage5'];
// Ce qui vaut pour toute version : médailles, et une course finie depuis chaque jalon. Ce sont les niveaux de la galerie.
const GALLERY = ['jardins', 'marees', 'orage'];
// Un saut atteint 2,77 m quoi qu'il arrive : un rebord n'est une route que s'il est dans cette portée.
const JUMP_REACH = 2.6;

function groundSteps(level: Level) {
    return level.platforms.filter((item) => item.kind === 'ground').sort((a, b) => a.x - b.x);
}

void test('marees: every stretch has its own verb', () => {
    const level = courseLevel('marees5');
    assert.equal(level.length, 620, 'a long course');
    assert.equal(level.bpm, 112);
    const springs = level.springs ?? [];
    assert.ok(
        springs.some((item) => item.angle),
        'a tide cannon launches sideways over the water'
    );
    assert.ok(
        springs.some((item) => !item.angle),
        'a straight spring lifts onto the cliff'
    );
    assert.equal((level.updrafts ?? []).length, 2, 'the geyser over the pontoons and the draft of the great swell');
    assert.equal(level.platforms.filter((item) => item.runnable).length, 1, 'one marked dike to run up');
    const pontoons = level.platforms.filter((item) => item.motion && item.oneWay);
    assert.equal(pontoons.length, 3, 'three bobbing pontoons');
    assert.ok(
        pontoons.every((item) => Math.abs(item.motion!.period / BEAT - Math.round(item.motion!.period / BEAT)) < 1e-9),
        'the pontoons bob on whole beats'
    );
    const jets = level.hazards.filter((item) => item.jet);
    assert.ok(jets.length >= 6, 'forge jets on the wheels, the dike and the rising tide');
    for (const { jet } of jets) {
        const on = must(jet).on / BEAT;
        assert.ok(Math.abs(on - Math.round(on)) < 1e-9, 'a jet burns a whole number of beats');
        assert.ok(must(jet).off / BEAT >= 2 - 1e-9, 'and is dark long enough to cross');
    }
    assert.ok(
        level.platforms.some((item) => item.id === 'pipe-roof' && !item.crumble),
        'a pipe to crawl under'
    );
    assert.ok(
        level.enemies.some((foe) => foe.kind === 'carapace' && foe.id === 't-k3' && foe.x > 306 && foe.x < 320),
        'whose armour only a charged punch breaks'
    );
    assert.equal(must(level.gates)[0]?.foes.length, 2, 'an arena behind two guardians');
    assert.ok(level.platforms.filter((item) => item.slick).length >= 6, 'wet pontoons and a wet rising tide');
});

void test('marees: the rising tide chases a runner, starts at a checkpoint and never catches the reference run', () => {
    const level = courseLevel('marees5');
    const chase = must((level.chases ?? [])[0]);
    assert.ok(chase.speed > PLAYER.walk && chase.speed < PLAYER.run, 'faster than a walk, slower than a run');
    assert.ok(
        level.checkpoints.some((item) => item.x < chase.from && chase.from - item.x < 5),
        'a checkpoint right before the wave'
    );
    const planks = level.platforms.filter((item) => item.crumble && item.x >= chase.from && item.x <= chase.to);
    assert.equal(planks.length, 5, 'five planks give way during the chase');
    assert.ok(
        planks.every((item) => !item.crumble?.regrow),
        'they only come back with the checkpoint'
    );
    const state = createSimulation(courseLevel('marees5'));
    placePlayer(state, 502);
    for (let index = 0; index < 40 / FIXED_STEP && !state.finished; index++) stepSimulation(state, landingBot(state));
    assert.equal(state.finished, true, 'the reference run outruns the wave');
    assert.equal(state.deaths, 0);
    const idle = createSimulation(courseLevel('marees5'));
    placePlayer(idle, 505);
    for (let index = 0; index < 20 / FIXED_STEP; index++) stepSimulation(idle, {});
    assert.ok(idle.deaths >= 1, 'a player who stands still is swept back to the checkpoint');
});

void test('long levels: every rise is walkable, run up or sprung; every void is jumpable, bridged, carried or sprung', () => {
    for (const id of LONG_LEVELS) {
        const level = courseLevel(id);
        const floors = groundSteps(level);
        const widths = new Set<number>();
        for (let index = 1; index < floors.length; index++) {
            const before = must(floors[index - 1]);
            const after = must(floors[index]);
            const rise = platformTop(after) - platformTop(before);
            const gap = after.x - (before.x + before.w);
            if (gap > 0.05) {
                widths.add(Math.round(gap * 2) / 2);
                assert.ok(rise <= 2.3, `${id}: the jump up to ${after.id} (${rise} m) is within one jump`);
                const carried = (level.updrafts ?? []).some((item) => item.x > before.x + before.w && item.x < after.x);
                const bridged = level.platforms.some(
                    (item) => item.kind !== 'ground' && item.x >= before.x + before.w && item.x < after.x
                );
                const sprung = (level.springs ?? []).some((item) => item.x > before.x && item.x < before.x + before.w);
                assert.ok(
                    gap <= 6.5 || carried || bridged || sprung,
                    `${id}: the ${gap} m void before ${after.id} is crossable`
                );
                for (const hazard of level.hazards)
                    assert.ok(
                        hazard.x < after.x || hazard.x - after.x > 5,
                        `${id}: ${hazard.id} sits clear of the landing at ${after.x}`
                    );
            } else if (rise > 0.35 + 1e-9) {
                const sprung = (level.springs ?? []).some((item) => after.x - item.x > 0 && after.x - item.x < 6);
                assert.ok(
                    after.runnable || sprung,
                    `${id}: the ${rise} m wall of ${after.id} has a marked face or a spring`
                );
            }
        }
        assert.ok(widths.size >= 4, `${id}: void widths vary`);
    }
});

void test('long levels: every ledge of an upper route can be reached by a single jump from something below', () => {
    for (const id of LONG_LEVELS) {
        const level = courseLevel(id);
        for (const ledge of level.platforms.filter((item) => item.oneWay)) {
            const top = platformTop(ledge) + (ledge.motion?.amplitude ?? 0);
            // A ledge is entered by one jump from below, or by dropping onto it from something higher.
            const supported = level.platforms.some((other) => {
                if (other === ledge || other.broken) return false;
                const otherTop = platformTop(other) + (other.motion?.amplitude ?? 0);
                const near = other.x < ledge.x + ledge.w + 7 && other.x + other.w > ledge.x - 7;
                const jumpable = top - otherTop <= JUMP_REACH;
                const droppable = other.x + other.w >= ledge.x - 20 && other.x <= ledge.x + ledge.w && otherTop > top;
                return (near && jumpable) || droppable;
            });
            assert.ok(
                supported,
                `${id}/${ledge.id} (y ${platformTop(ledge).toFixed(1)}) is entered by a jump or a drop`
            );
        }
    }
});

void test('long levels: the reference run finishes from every checkpoint without dying', () => {
    for (const id of [...GALLERY, ...LONG_LEVELS]) {
        for (const checkpoint of courseLevel(id).checkpoints) {
            const state = placePlayer(createSimulation(courseLevel(id)), checkpoint.x);
            for (let index = 0; index < 150 / FIXED_STEP && !state.finished && state.deaths < 1; index++)
                stepSimulation(state, landingBot(state));
            assert.equal(state.finished, true, `${id}: from ${checkpoint.x} the run reaches the arch`);
            assert.equal(state.deaths, 0, `${id}: from ${checkpoint.x} without dying`);
        }
    }
});

void test('marees: the optional routes reach their memories', () => {
    const hop = (state: ReturnType<typeof createSimulation>, pace: number) => {
        const player = state.player;
        const footing = state.level.platforms.find(
            (item) =>
                player.grounded &&
                !item.broken &&
                player.x >= item.x - 0.38 &&
                player.x <= item.x + item.w + 0.38 &&
                Math.abs(platformTop(item, state.time) - player.y) < 0.16
        );
        return { x: pace, jumpPressed: !!footing && footing.x + footing.w - player.x < 0.9, jumpHeld: true };
    };
    const explore = (
        x: number,
        y: number,
        seconds: number,
        intent: (state: ReturnType<typeof createSimulation>) => object
    ) => {
        const state = createSimulation(courseLevel('marees5'));
        state.foes = [];
        Object.assign(state.player, { x, y, grounded: true, vy: 0 });
        state.previous = { x, y };
        state.checkpoint = { x, y };
        for (let index = 0; index < seconds / FIXED_STEP; index++) stepSimulation(state, intent(state));
        return state;
    };
    const walk = PLAYER.walk / PLAYER.run;
    assert.equal(explore(176, 0.3, 9, (state) => hop(state, walk)).memories, 1, 'the wheel staircase holds a memory');
    for (const pace of [walk, 1]) {
        const dike = explore(272, 6.2, 4, (state) => ({
            x: state.player.x > 277.5 && state.player.y < 8 ? 0.3 : pace,
            jumpPressed: state.player.grounded && state.player.x > 275 && state.player.y < 7,
            jumpHeld: true,
        }));
        assert.equal(dike.memories, 1, `the ledge above the dike holds a memory (pace ${pace})`);
    }
});

void test('long levels: medals are ordered and leave room above the reference run', () => {
    for (const id of [...GALLERY, ...LONG_LEVELS]) {
        const medals = must(courseLevel(id).medals, `${id} has medals`);
        assert.ok(medals.gold < medals.silver && medals.silver < medals.bronze, `${id}: gold < silver < bronze`);
        const state = createSimulation(courseLevel(id));
        for (let index = 0; index < 200 / FIXED_STEP && !state.finished; index++)
            stepSimulation(state, landingBot(state));
        assert.ok(state.finished, `${id}: the reference run finishes`);
        assert.ok(
            state.time * 1.3 <= medals.gold,
            `${id}: gold (${medals.gold} s) is 30% above the bot (${state.time.toFixed(0)} s)`
        );
        assert.ok(state.time >= 60, `${id}: a long course, not a sprint (${state.time.toFixed(0)} s)`);
    }
});
