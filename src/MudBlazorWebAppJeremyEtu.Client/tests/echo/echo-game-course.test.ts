import test from 'node:test';
import assert from 'node:assert/strict';
import { hubLevel, courseLevel, platformTop, infiniteChunk } from '../../Scripts/echo/game/Levels.ts';
import { FOES } from '../../Scripts/echo/game/Foes.ts';
import {
    createSimulation,
    stepSimulation,
    enterCourse,
    returnToHub,
    placePlayer,
    PLAYER,
} from '../../Scripts/echo/game/Simulation.ts';
import { must, run, arena } from './echo-game-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';
import { bot, landingBot } from './echo-game-bots.ts';
import type { HubPortal, IntentFn, Moving } from './echo-game-helpers.ts';

void test('the hub is a walkable gallery: three paintings, walking under one never enters it', () => {
    const hub = hubLevel();
    assert.equal(hub.kind, 'hub');
    assert.deepEqual(
        hub.portals.map((portal) => portal.id),
        ['jardins', 'marees', 'orage']
    );
    assert.ok(
        hub.portals.every((portal: HubPortal) => portal.art?.theme && portal.label),
        'every painting has art and a label'
    );
    // The other experiences stay playable through direct URLs, but the gallery shows three paintings.
    assert.equal(courseLevel('infini').kind, 'infini');
    assert.equal(courseLevel('histoire').kind, 'histoire');
    assert.equal(courseLevel('cadence-aube').kind, 'rhythm');
    const state = createSimulation(hubLevel(1));
    run(state, 4, () => ({ x: 1 }));
    assert.equal(state.entering, null, 'walking past every frame must not start a level');
    assert.ok(state.player.x > required(hub.portals[1], 'portals[1]').x, 'the player can traverse the gallery');
    assert.ok(state.player.grounded);
});

void test('jumping into each painting enters that exact level, then returns near the same painting', () => {
    for (const portal of hubLevel().portals) {
        const state = createSimulation(hubLevel(portal.x));
        const events = run(state, 1.2, (_, index) => ({ jumpPressed: index === 0, jumpHeld: true }));
        assert.equal(state.entering, portal.id, `jump into ${portal.id}`);
        assert.ok(events.some((event) => event.type === 'portal' && event.id === portal.id));
        const course = enterCourse(state, portal.id);
        assert.equal(course.level.id, portal.id);
        const back = returnToHub(course);
        assert.ok(Math.abs(back.player.x - (portal.x - 2)) < 0.001);
        assert.equal(back.entering, null, 'returning must not immediately re-enter the frame');
    }
});

void test('every authored course is honestly finishable with running, jumps and strikes', () => {
    for (const id of ['jardins', 'marees', 'orage', 'histoire']) {
        const state = createSimulation(courseLevel(id));
        // The bot stops to punch every cage above its path (the gardens hide seven) and fights the final Gardien, which a human skips or chooses.
        const events = run(state, 200, id === 'histoire' ? bot : landingBot);
        assert.equal(state.finished, true, `${id} must reach its arch`);
        assert.equal(state.deaths, 0, `${id}: the reference route has no unfair deaths`);
        assert.deepEqual(
            state.letters,
            id === 'histoire' ? ['S', 'I'] : ['S', 'I', 'L', 'E'],
            `${id}: the SILE letters sit on the route`
        );
        assert.ok(state.shards >= 20, `${id}: shard lines follow the route`);
        assert.ok(
            events.filter((event) => event.type === 'enemy-hit').length >= 3,
            `${id}: enemies are part of the route`
        );
        assert.ok(
            state.time <
                required(
                    ({ jardins: 150, marees: 130, orage: 130, histoire: 40 } as Record<string, number>)[id],
                    `${id} time limit`
                ),
            `${id}: a few minutes for a human (bot ${state.time.toFixed(1)} s)`
        );
    }
});

void test('jardins: every stretch has its own verb: spring, cliffs, drafts, swaying ledges, lantern door, chase, glide, guardian', () => {
    const level = courseLevel('jardins');
    assert.equal(level.length, 620, 'a long course, not a corridor');
    assert.ok((level.springs ?? []).length >= 3, 'flower-springs lift to the terraces');
    assert.ok((level.updrafts ?? []).length >= 3, 'updrafts carry the canopy crossing and the great glide');
    assert.equal(level.platforms.filter((item) => item.runnable).length, 2, 'two marked cliffs to run up');
    const moving = level.platforms.filter((item): item is Moving => !!item.motion && !!item.oneWay);
    assert.equal(moving.length, 2, 'two swaying ledges in the canopy');
    const chase = must((level.chases ?? [])[0], 'a bramble chase');
    const crumbling = level.platforms.filter((item) => item.crumble && item.x >= chase.from && item.x <= chase.to);
    assert.equal(crumbling.length, 4, 'four planks give way during the chase');
    assert.ok(
        crumbling.every((item) => !item.crumble?.regrow),
        'they only come back with the checkpoint'
    );
    assert.ok(
        level.checkpoints.some((item) => item.x < chase.from && chase.from - item.x < 8),
        'a checkpoint right before the chase'
    );
    assert.ok(
        level.enemies.some((foe) => foe.charger),
        'a bramble that charges'
    );
    assert.ok(
        level.enemies.some((foe) => foe.kind === 'cage') && level.enemies.some((foe) => foe.kind === 'wisp'),
        'a cage to open and a wild wisp'
    );
    assert.equal(level.gates?.[0]?.switch, 'lamp', 'the door is wired to the lantern');
    assert.equal(level.hazards.filter((item) => item.when === 'lamp').length, 3, 'the lantern arms three thorns');
});

void test('jardins: every rise is walkable, run up or sprung; voids are jumpable or carried by a draft; no obstacle in a landing', () => {
    const level = courseLevel('jardins');
    const floors = level.platforms.filter((item) => item.kind === 'ground').sort((a, b) => a.x - b.x);
    const gaps: { at: number; to: number; width: number }[] = [];
    for (let index = 1; index < floors.length; index++) {
        const before = required(floors[index - 1], 'floors[index - 1]');
        const after = required(floors[index], 'floors[index]');
        const rise = platformTop(after) - platformTop(before);
        const gap = after.x - (before.x + before.w);
        if (gap > 0.05) {
            gaps.push({ at: before.x + before.w, to: after.x, width: gap });
            assert.ok(rise <= 2.3, `the jump up to ${after.id} (${rise} m) is within one jump`);
        } else if (rise > 0.35 + 1e-9) {
            const sprung = (level.springs ?? []).some((item) => after.x - item.x > 0 && after.x - item.x < 6);
            assert.ok(after.runnable || sprung, `the ${rise} m wall of ${after.id} has a marked face or a spring`);
        }
    }
    assert.ok(new Set(gaps.map((gap) => Math.round(gap.width * 2) / 2)).size >= 4, 'void widths vary');
    for (const gap of gaps) {
        const carried =
            (level.updrafts ?? []).some((item) => item.x > gap.at && item.x < gap.to) ||
            level.platforms.some((item) => item.kind !== 'ground' && item.x >= gap.at && item.x < gap.to);
        assert.ok(
            gap.width <= 6.5 || carried,
            `the ${gap.width} m void at ${gap.at} is jumpable, bridged or has a draft`
        );
        // Nothing waits in the first metres after a void: a jump is never punished on landing.
        for (const hazard of level.hazards)
            assert.ok(hazard.x < gap.to || hazard.x - gap.to > 5, `hazard ${hazard.id} sits clear of the landing`);
    }
    for (const foe of level.enemies.filter((item) => item.kind === 'carapace')) {
        const next = gaps.find((gap) => gap.at > foe.x);
        assert.ok(!next || next.at - foe.x >= 8, `carapace ${foe.id} stands 8 m or more before a void`);
    }
});

void test('a bramble chase starts at its trigger, catches a player who stands still and ends at its goal', () => {
    const chase = { id: 'bramble', from: 10, to: 50, speed: 8, lead: 20 };
    assert.ok(chase.speed > 6.8 && chase.speed < 10.6, 'faster than a walk, slower than a run');
    const idle = arena();
    idle.level.chases = [chase];
    idle.player.x = chase.from + 2;
    idle.player.y = 0;
    const events = run(idle, 6, () => ({}));
    assert.ok(
        events.some((event) => event.type === 'chase-start'),
        'the wall wakes up on entry'
    );
    assert.ok(
        events.some((event) => event.type === 'respawn' && event.reason === 'chase'),
        'standing still is fatal'
    );
    assert.equal(idle.chase, null, 'the wall is gone after a respawn behind the trigger');
    const safe = arena();
    safe.level.chases = [chase];
    safe.player.x = chase.to + 5;
    safe.player.y = 0;
    run(safe, 1, () => ({}));
    assert.equal(safe.chase, null, 'no wall beyond the goal');
});

void test('levels are composed, not repeated: distinct layouts, secrets above the main route and checkpoints', () => {
    const layouts = new Set();
    for (const id of ['jardins', 'marees', 'orage']) {
        const level = courseLevel(id);
        layouts.add(JSON.stringify(level.platforms.map((item) => [item.x, item.y, item.w])));
        assert.equal(level.pickups.filter((item) => item.kind === 'memory').length, 3);
        assert.ok(
            level.platforms.some((item) => item.oneWay && item.y > 2),
            `${id} has an upper route`
        );
        assert.ok(level.checkpoints.length >= 3);
        assert.ok(level.events.length >= 2);
        // Fliers may hover over a void (they are stepping stones); everything else needs footing.
        for (const foe of level.enemies.filter((item) => !['luciole', 'wisp'].includes(item.kind))) {
            const support = level.platforms.find((item) => foe.x >= item.x && foe.x <= item.x + item.w);
            assert.ok(support, `${id}/${foe.id} stands on a platform`);
        }
    }
    assert.equal(layouts.size, 3);
});

void test('each course teaches its own props: crumbling planks, a sniper, fliers and a guarded finale', () => {
    const gardens = courseLevel('jardins');
    assert.ok(gardens.enemies.some((foe) => foe.kind === 'carapace'));
    const tides = courseLevel('marees');
    assert.ok(tides.platforms.filter((item) => item.crumble).length >= 3, 'a crumbling bridge');
    assert.ok(tides.enemies.some((foe) => foe.kind === 'tireur'));
    const storm = courseLevel('orage');
    assert.ok(storm.enemies.filter((foe) => foe.kind === 'luciole').length >= 2);
    const boss = storm.enemies.find((foe) => foe.kind === 'gardien');
    assert.ok(boss, 'the storm ends on a boss');
    const { gateX = NaN } = storm;
    const zone = boss.arena ?? { from: NaN, to: NaN };
    assert.ok(gateX < storm.length && boss.x < gateX && zone.from < zone.to, 'the boss fights inside a gated arena');
    for (const id of ['jardins', 'marees', 'orage'])
        for (const foe of courseLevel(id).enemies) assert.ok(FOES[foe.kind], `${id}/${foe.id} is a known enemy kind`);
    for (const level of [gardens, tides, storm]) {
        for (const spring of level.springs ?? [])
            assert.ok(
                level.platforms.some(
                    (item) =>
                        Math.abs(platformTop(item) - spring.y) < 0.05 && spring.x > item.x && spring.x < item.x + item.w
                ),
                'every spring sits on a surface'
            );
    }
});

// A course player placed at x, y: runs right at `pace` and jumps where `jumpAt` says, veil held.
function explore(x: number, y: number, seconds: number, intent: IntentFn, keepFoes = false) {
    const state = createSimulation(courseLevel('jardins'));
    if (!keepFoes) state.foes = [];
    Object.assign(state.player, { x, y, grounded: true, vy: 0 });
    state.previous = { x, y };
    state.checkpoint = { x, y };
    run(state, seconds, intent);
    return state;
}

void test('jardins: the three memories sit on optional routes a single jump chain reaches', () => {
    for (const pace of [PLAYER.walk / PLAYER.run, 1]) {
        const cliff = explore(170, 10, 3, (state) => ({
            x: state.player.x < 181 ? pace : 0,
            jumpPressed: state.player.grounded && state.player.y < 14,
            jumpHeld: true,
        }));
        assert.equal(cliff.memories, 1, `the two ledges above the cliff reach its memory (pace ${pace})`);
        const summit = explore(473, 15, 3, (state) => ({
            x: state.player.y > 17 ? Math.sign(480.5 - state.player.x) : pace,
            jumpPressed: state.player.grounded && state.player.x > 475.4 && state.player.y < 16,
            jumpHeld: true,
        }));
        assert.equal(summit.memories, 1, `the ledge above the summit holds the last memory (pace ${pace})`);
    }
    // The canopy: off the cliff, through the draft, along the ledges to the cage and its memory.
    const canopy = explore(184, 10, 12, (state) => {
        const player = state.player;
        const footing = state.level.platforms.find(
            (item) =>
                player.grounded &&
                player.x >= item.x - 0.4 &&
                player.x <= item.x + item.w + 0.4 &&
                Math.abs(platformTop(item, state.time) - player.y) < 0.16
        );
        return {
            x: PLAYER.walk / PLAYER.run,
            jumpPressed: !!footing && footing.x + footing.w - player.x < 0.9,
            jumpHeld: true,
        };
    });
    assert.equal(canopy.memories, 1, 'the canopy route reaches its memory');
    assert.equal(canopy.deaths, 0, 'and never kills: a miss only drops to the undergrowth');
});

void test('jardins: the great glide lands at any pace, and the shard line follows the running glide', () => {
    for (const pace of [PLAYER.walk / PLAYER.run, 1]) {
        let jumped = false;
        const glide = explore(480, 15, 9, (state) => {
            const press = !jumped && state.player.grounded && state.player.x > 485.4;
            jumped ||= press;
            return { x: pace, run: pace === 1, jumpPressed: press, jumpHeld: true };
        });
        assert.equal(glide.deaths, 0, `the glide from the summit lands (pace ${pace})`);
        assert.ok(glide.player.x > 522, `beyond the void, at ${glide.player.x}`);
        if (pace === 1) assert.ok(glide.shards >= 20, `the shards trace the glide (${glide.shards})`);
    }
});

void test('jardins: missing the canopy or the high terraces never kills: the low road goes on', () => {
    // Walks on and only hops the thorns: no veil, no route finding.
    const stroll: IntentFn = (state) => ({
        x: PLAYER.walk / PLAYER.run,
        jumpPressed: state.level.hazards.some(
            (item) => item.x - state.player.x > 0 && item.x - state.player.x < 2.2 && item.y <= state.player.y + 0.6
        ),
        jumpHeld: state.player.vy > 0,
    });
    const fall = explore(186, 10, 12, stroll);
    assert.equal(fall.deaths, 0, 'walking off the cliff lands in the undergrowth');
    assert.ok(fall.player.x > 230, 'and the undergrowth leads on');
    const low = explore(104, 4, 5, stroll);
    assert.equal(low.deaths, 0, 'stepping off the terrace lands on the low road');
    assert.ok(low.player.y > 5 && low.player.x > 131, 'and its spring lifts back onto the next terrace');
});

void test('falling respawns at the last reached checkpoint, never in a gap', () => {
    const state = createSimulation(courseLevel('marees'));
    run(state, 20, landingBot);
    const checkpoint = state.checkpoint.x;
    assert.ok(checkpoint > 3, 'a checkpoint was reached');
    state.player.y = -10;
    stepSimulation(state, {});
    assert.equal(state.player.x, checkpoint);
    run(state, 0.5, () => ({}));
    assert.equal(state.player.grounded, true);
});

void test('the infinite run streams seeded chunks, keeps memory bounded and respawns ahead', () => {
    assert.deepEqual(infiniteChunk(7, 42), infiniteChunk(7, 42));
    const state = createSimulation(courseLevel('infini'));
    run(state, 75, bot);
    assert.ok(state.player.x > 450, `run reached ${state.player.x}`);
    assert.equal(state.deaths, 0, 'generated phrases stay reachable');
    assert.ok(state.level.platforms.length <= 16);
    assert.ok(state.foes.length <= 8);
    const checkpoint = state.checkpoint.x;
    assert.ok(checkpoint > 350, 'respawn moves with released terrain');
    state.player.y = -10;
    stepSimulation(state, {});
    run(state, 0.4, () => ({}));
    assert.equal(state.player.grounded, true);
});

void test('infinite chunks stay fair for every enemy kind: the first tier is plain, later ones vary, nothing floats off its platform', () => {
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
        for (let index = 0; index < 24; index++) {
            const chunk = infiniteChunk(index, seed * 7919);
            const foe = required(chunk.enemies[0], 'chunk.enemies[0]');
            kinds.add(foe.kind);
            assert.ok(FOES[foe.kind], `known kind ${foe.kind}`);
            if (chunk.tier === 0) assert.equal(foe.kind, 'ronceur', 'the opening phrases are plain');
            const support = chunk.platforms.find((item) => foe.x >= item.x && foe.x <= item.x + item.w);
            assert.ok(support, 'every enemy stands over a platform');
            assert.ok(
                foe.kind === 'luciole'
                    ? foe.y >= platformTop(support) + 0.5 - 1e-9
                    : Math.abs(foe.y - platformTop(support)) < 1e-9,
                'grounded enemies stand on the surface, fliers hover above it'
            );
        }
    }
    assert.deepEqual(
        [...kinds].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
        ['carapace', 'luciole', 'ronceur', 'tireur']
    );
});

void test('the QA placement helper stands on the surface, keeps the last checkpoint behind it and the music time in step', () => {
    const storm = placePlayer(createSimulation(courseLevel('orage')), 140);
    assert.ok(Math.abs(storm.player.y - 1.0) < 1e-9);
    assert.equal(storm.checkpoint.x, 104);
    const terrace = placePlayer(createSimulation(courseLevel('orage')), 90);
    assert.equal(terrace.player.y, 7.6, 'it stands on the raised cliff, not the ground below');
    const rhythm = placePlayer(createSimulation(courseLevel('cadence-aube')), 96);
    assert.ok(Math.abs(rhythm.time * must(rhythm.level.autoRun).speed - 96) < 1e-9);
    assert.equal(rhythm.checkpoint.x <= 96, true);
});

void test('level events and checkpoints march with the route: strictly ordered, on solid ground', () => {
    for (const id of ['jardins', 'marees', 'orage']) {
        const level = courseLevel(id);
        const xs = level.events.map((event) => event.x);
        assert.deepEqual(
            xs,
            [...xs].sort((a, b) => a - b),
            `${id}: events sorted or chapter hints show stale text`
        );
        for (const checkpoint of level.checkpoints) {
            const support = level.platforms.find(
                (item) => !item.oneWay && !item.broken && checkpoint.x >= item.x && checkpoint.x <= item.x + item.w
            );
            assert.ok(support, `${id}: checkpoint ${checkpoint.x} stands on ground`);
        }
    }
});

void test('the three long levels teach every move: charges, cages, escapes, ice and springs', () => {
    for (const [id, kinds] of [
        ['jardins', ['carapace', 'tireur', 'luciole']],
        ['marees', ['carapace', 'tireur', 'luciole']],
        ['orage', ['tireur', 'luciole', 'gardien']],
    ] as Array<[string, string[]]>) {
        const level = courseLevel(id);
        assert.ok(
            level.enemies.some((foe) => foe.charger),
            `${id} has a charging Ronceur`
        );
        assert.ok(
            level.enemies.some((foe) => foe.kind === 'cage'),
            `${id} has a cage to open`
        );
        assert.ok(
            level.enemies.some((foe) => foe.kind === 'wisp'),
            `${id} has a wild wisp to catch`
        );
        if (id === 'marees')
            assert.ok(
                (level.gates ?? []).some((gate) => gate.foes.length === 2),
                `${id} locks an arena behind two guardians`
            );
        for (const kind of kinds)
            assert.ok(
                level.enemies.some((foe) => foe.kind === kind),
                `${id} keeps its ${kind}`
            );
        assert.ok(
            level.pickups.some((item) => item.kind === 'heart'),
            `${id} hides a heart`
        );
    }
    const marees = courseLevel('marees');
    assert.ok(
        marees.platforms.some((item) => item.crumble && (item.crumble.regrow ?? 0) <= 0),
        'the escape bridge never grows back'
    );
    assert.ok(
        courseLevel('orage').enemies.some((foe) => foe.haunt),
        'the storm is haunted'
    );
    const orage = courseLevel('orage');
    assert.ok(
        orage.platforms.some((item) => item.slick),
        'the storm has ice'
    );
    assert.ok(
        courseLevel('marees').platforms.some((item) => item.slick),
        'the pontoons are wet'
    );
});
