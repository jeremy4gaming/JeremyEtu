import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { hubLevel, courseLevel, platformTop, infiniteChunk } from '../../Scripts/echo/game/Levels.ts';
import {
    SCORES,
    SCORE_UNIT,
    STRIKE_REACH,
    THORN_OFFSET,
    scoreLevel,
    scoreBars,
    scoreBeats,
    scoreSpeed,
    scoreTrack,
    validateScore,
    isScore,
} from '../../Scripts/echo/game/Score.ts';
import { syncAdjust, SYNC } from '../../Scripts/echo/game/Sync.ts';
import { createParticles, PARTICLE_KINDS } from '../../Scripts/echo/game/Particles.ts';
import {
    createPhases,
    trackAll,
    withTimeout,
    createLoadTask,
    formatPercent,
    slowHint,
} from '../../Scripts/echo/game/Loading.ts';
import {
    loadProgress,
    saveProgress,
    recordResult,
    starsFor,
    starsForRun,
    totalStars,
    formatStars,
    formatTime,
    medalFor,
} from '../../Scripts/echo/game/Progress.ts';
import { makeFoe, FOES, SHOOTER, BOSS, CHARGER } from '../../Scripts/echo/game/Foes.ts';
import {
    createSimulation,
    stepSimulation,
    enterCourse,
    returnToHub,
    placePlayer,
    PLAYER,
    MOVES,
    FIXED_STEP,
} from '../../Scripts/echo/game/Simulation.ts';
import type { Foe, Intent, Platform, Portal, SimEvent, SimState } from '../../Scripts/echo/game/Simulation.ts';
import type { FoeSpec } from '../../Scripts/echo/game/Foes.ts';
import type { Particle } from '../../Scripts/echo/game/Particles.ts';
import type { Score } from '../../Scripts/echo/game/Score.ts';

const client = new URL('../../', import.meta.url);
const source = (path: string) => readFileSync(new URL(path, client), 'utf8');
// Le jeu est découpé : Game.ts assemble, les sous-systèmes sont dans game/game/.
const GAME_MODULES = readdirSync(new URL('Scripts/echo/game/game/', client)).map((file) => `game/${file}`);
const gameSource = () => ['Game.ts', ...GAME_MODULES].map((file) => source(`Scripts/echo/game/${file}`)).join('\n');

type IntentFn = (state: SimState, index: number) => Intent;
type HubPortal = Portal & { art?: { theme?: string }; label?: string };
type Moving = Platform & { motion: NonNullable<Platform['motion']> };

function must<T>(value: T | null | undefined, message?: string): T {
    assert.ok(value !== null && value !== undefined, message ?? 'valeur manquante');
    return value;
}

function run(state: SimState, seconds: number, intent: IntentFn = () => ({})) {
    const steps = Math.round(seconds / FIXED_STEP);
    const events: SimEvent[] = [];
    for (let index = 0; index < steps && !state.finished && !state.entering; index++) {
        stepSimulation(state, intent(state, index));
        events.push(...state.events);
    }
    return events;
}

// Simple honest player: runs right, jumps before edges and thorns, strikes Ronceurs ahead,
// runs up marked walls, jumps over armour, punches seeds away and fights the Gardien.
function bot(state: SimState): Intent {
    const player = state.player;
    const surface = state.level.platforms.find(
        (item) =>
            !item.broken &&
            player.x >= item.x &&
            player.x < item.x + item.w &&
            Math.abs(platformTop(item, state.time) - player.y) < 0.16
    );
    // Rolling hillocks meet end to end: only a real void after the surface is an edge.
    // And like a human, no jump is needed to drop down a short gap: the leaf-veil
    // glide carries a walk off the edge. Jump only to rise or to cross a wide void.
    const following = surface
        ? state.level.platforms
              .filter((item) => !item.broken && !item.oneWay && item.x > surface.x + surface.w - 0.5)
              .sort((a, b) => a.x - b.x)
        : [];
    const gapAfter = surface && following.length ? following[0].x - (surface.x + surface.w) : Infinity;
    const nextTop = following.length ? platformTop(following[0], state.time) : -Infinity;
    const nearEnd = surface && surface.x + surface.w - player.x < 2.1 && gapAfter > 0.3;
    const edge = nearEnd && (gapAfter > 4 || nextTop > player.y - 0.5);
    const thorn = state.level.hazards.some((item) => item.x - player.x > 0 && item.x - player.x < 2.7);
    const ahead = state.foes.filter((item) => item.alive && item.x - player.x > 0 && item.x - player.x < 2.6);
    const foe = state.foes.some(
        (item) => item.alive && item.kind !== 'gardien' && item.x - player.x > 0 && item.x - player.x < 1.6
    );
    const armour = ahead.some((item) => item.kind === 'carapace');
    const seed = state.shots.some((item) => !item.solid && item.x - player.x > 0 && item.x - player.x < 1.7);
    // A marked wall ahead is run up, never jumped at.
    const cliff = state.level.platforms.some(
        (item) =>
            item.runnable &&
            item.x - player.x > 0 &&
            item.x - player.x < 2.6 &&
            platformTop(item, state.time) > player.y + 0.5
    );
    const boss = state.boss && state.boss.phase !== 'idle' ? state.boss : null;
    // A Carapace in range is worth a charged heavy punch: hold until the charge is ready, then release.
    // (Gardien excluded: charging at a moving boss only earns a guard spark.)
    const guard =
        !boss &&
        state.foes.some(
            (item) =>
                item.alive &&
                item.kind === 'carapace' &&
                item.x - player.x > 0 &&
                item.x - player.x < 2.9 &&
                Math.abs(item.y - player.y) < 2
        );
    const holding = guard && player.charge < 0.45;
    // A pawing charger telegraphs its dash: jump over it like any other low attack.
    const dashWarn =
        !boss &&
        state.foes.some(
            (item) => item.alive && item.charger && item.telegraph > 0 && item.x - player.x > 0 && item.x - player.x < 9
        );
    if (boss) {
        const gap = boss.x - player.x;
        const wave = state.shots.some(
            (item) => item.solid && (item.x - player.x) * item.vx < 0 && Math.abs(item.x - player.x) < 3.2
        );
        if (wave && player.grounded) return { x: 0, jumpPressed: true, jumpHeld: true };
        if (boss.phase === 'stun') return gap > 1.9 ? { x: 1 } : { x: 0.01, attackPressed: player.attack < 0 };
        return { x: gap < 7 ? -1 : 0, run: gap < 7 };
    }
    // A lantern in reach is struck once, like a human who sees it: the switch opens its door.
    const lamp = (state.level.switches ?? []).some(
        (item) => !item.on && item.x - player.x > 0 && item.x - player.x < 1.4
    );
    if (lamp) return { x: 0.5, jumpHeld: true, attackPressed: player.attack < 0 };
    if (holding)
        return { x: 0, attackPressed: player.attack < 0 && !player.charging, attackHeld: true, jumpHeld: true };
    // The reference route keeps a walking pace (6.8 m/s); only a cliff or a chase asks for the full run, which momentum now builds by itself.
    const pace = cliff || state.chase || player.wallRun || player.wall ? 1 : PLAYER.walk / PLAYER.run;
    if (dashWarn && player.grounded)
        return { x: pace, run: cliff || !!state.chase, jumpPressed: true, jumpHeld: true, attackPressed: foe || seed };
    // Right after releasing a charge the heavy punch is still playing: it killed the armour,
    // so an armour-jump on the same step (or while it plays) would only launch into trouble.
    // The release step itself predicts the heavy: charging, charged, and about to let go.
    // Edges and thorns still jump. Pressing slightly early is kept by the jump buffer,
    // like a human anticipating over rolling hills (no grounded requirement).
    const releasing = player.charging && player.charge >= 0.38 && player.attack < 0;
    const recovering = player.attackKind === 'heavy' && player.attack >= 0;
    return {
        x: pace,
        run: cliff,
        jumpPressed: (edge || thorn || (armour && !recovering && !releasing)) && !cliff,
        jumpHeld: true,
        attackPressed: foe || seed,
    };
}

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
    assert.ok(state.player.x > hub.portals[1].x, 'the player can traverse the gallery');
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
        const events = run(state, 200, bot);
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
            state.time < ({ jardins: 150, marees: 75, orage: 80, histoire: 40 } as Record<string, number>)[id],
            `${id}: a few minutes for a human (bot ${state.time.toFixed(1)} s)`
        );
    }
});

void test('jardins: each room teaches its verb: the shaft, the charge, the lantern door, the swaying ledges, the planks, the guardian', () => {
    const level = courseLevel('jardins');
    const moving = level.platforms.filter((item): item is Moving => !!item.motion && !!item.oneWay);
    assert.equal(moving.length, 2, 'two swaying ledges over the broken bridge');
    const crumbling = level.platforms.filter((item) => item.crumble && item.x >= 250 && item.x <= 260);
    assert.equal(crumbling.length, 4, 'four crumbling planks over the gap');
    assert.ok(
        level.enemies.some((foe) => foe.charger),
        'a bramble that charges in the passage'
    );
    assert.ok(
        level.enemies.some((foe) => foe.kind === 'cage') && level.enemies.some((foe) => foe.kind === 'wisp'),
        'a cage to open and a wild wisp'
    );
    assert.ok(
        level.switches?.some((item) => item.id === 'lamp'),
        'a lantern that opens the door'
    );
    assert.equal(level.gates?.[0]?.switch, 'lamp', 'the door is wired to the lantern');
    assert.ok(
        level.hazards.filter((item) => item.when === 'lamp').length >= 2,
        'the spikes behind the door arm with the lantern'
    );
});

void test('jardins: the route has varied voids, walkable steps and carapaces far from every gap', () => {
    const level = courseLevel('jardins');
    const floors = level.platforms.filter((item) => item.kind === 'ground').sort((a, b) => a.x - b.x);
    const gaps: { at: number; width: number }[] = [];
    for (let index = 1; index < floors.length; index++) {
        const before = floors[index - 1];
        const after = floors[index];
        const rise = platformTop(after) - platformTop(before);
        const gap = after.x - (before.x + before.w);
        if (gap > 0.05) gaps.push({ at: before.x + before.w, width: gap });
        else if (rise > 0 && !after.runnable)
            assert.ok(rise <= 0.35 + 1e-9, `step up of ${rise} m at ${after.x} is walkable`);
    }
    assert.ok(
        gaps.length >= 4 && gaps.every((gap) => gap.width >= 1.5 && gap.width <= 9),
        'voids stay between 1.5 and 9 m'
    );
    assert.ok(new Set(gaps.map((gap) => Math.round(gap.width * 2) / 2)).size >= 4, 'void widths vary');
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
        for (const foe of level.enemies) {
            const support = level.platforms.find((item) => !item.oneWay && foe.x >= item.x && foe.x <= item.x + item.w);
            assert.ok(support, `${id}/${foe.id} stands on the ground`);
        }
    }
    assert.equal(layouts.size, 3);
});

void test('jump buffer, coyote time and variable height behave like a precise platformer', () => {
    const tall = createSimulation(courseLevel('jardins'));
    const short = createSimulation(courseLevel('jardins'));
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

    const buffered = createSimulation(courseLevel('jardins'));
    buffered.player.y = 0.6;
    buffered.player.grounded = false;
    buffered.player.vy = -6;
    run(buffered, 0.3, (_, index) => ({ jumpPressed: index === 0, jumpHeld: true }));
    assert.ok(buffered.player.vy > 0 || buffered.player.y > 0.6, 'a press just before landing is kept');

    const coyote = createSimulation(courseLevel('jardins'));
    const edge = coyote.level.platforms[0];
    coyote.player.x = edge.x + edge.w + PLAYER.width / 2 + 0.05;
    coyote.player.grounded = false;
    coyote.player.coyote = PLAYER.coyote;
    stepSimulation(coyote, { jumpPressed: true, jumpHeld: true });
    assert.ok(coyote.player.vy > 10, 'a late press just after the edge still jumps');
});

void test('glide slows the fall; down in the air is a plunge; no dash exists', () => {
    const glide = createSimulation(courseLevel('jardins'));
    const fall = createSimulation(courseLevel('jardins'));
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
    const plunge = createSimulation(courseLevel('jardins'));
    plunge.player.y = 4;
    plunge.player.grounded = false;
    stepSimulation(plunge, { downPressed: true });
    assert.equal(plunge.player.pounding, true);
    assert.ok(plunge.player.vy <= -17);
    assert.ok(!source('Scripts/echo/game/Simulation.ts').includes('dash'));
});

void test('a strike defeats one Ronceur once; contact hurts; three hits respawn at the checkpoint', () => {
    const state = createSimulation(courseLevel('jardins'));
    const foe = state.foes[0];
    foe.patrol = 0;
    state.player.x = foe.x - 1.1;
    state.player.facing = 1;
    const events = run(state, 0.4, (_, index) => ({ attackPressed: index === 0 }));
    assert.equal(events.filter((event) => event.type === 'enemy-hit').length, 1);
    assert.equal(foe.alive, false);
    const score = state.score;
    run(state, 0.3, (_, index) => ({ attackPressed: index === 0 }));
    assert.equal(state.score, score, 'no farming a defeated enemy');

    const hurt = createSimulation(courseLevel('jardins'));
    const target = hurt.foes[0];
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

function arena(...extra: Platform[]) {
    const state = createSimulation(courseLevel('jardins'));
    // Unit sandbox: a lone flat floor, no hills, springs, drafts, gates or
    // pickups from the authored course to interfere with the mechanic under test.
    state.foes = [];
    state.level.enemies = [];
    state.level.hazards = [];
    state.level.platforms = [{ id: 'g0', x: -8, y: -8, w: 80, h: 8, kind: 'ground' }];
    state.level.platforms.push(...extra);
    state.level.springs = [];
    state.level.updrafts = [];
    state.level.pickups = [];
    state.level.gates = [];
    state.level.checkpoints = [{ x: 0, y: 0 }];
    state.level.events = [];
    state.level.length = 72;
    return state;
}
const wall = (x: number, height: number, runnable = true, width = 3): Platform => ({
    id: `wall-${x}`,
    x,
    y: -2,
    w: width,
    h: height + 2,
    kind: 'wall',
    runnable,
});
const foeAt = (
    state: SimState,
    x: number,
    id = `f${x}`,
    kind = 'ronceur',
    y = 0,
    extra: Partial<FoeSpec> = {}
): Foe => {
    const foe = makeFoe({ id, x, y, kind, patrol: 0, ...extra });
    state.foes.push(foe);
    return foe;
};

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
    run(released, 2, (state, index) => {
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

void test('the storm cliff is a real gate: walking stalls at its foot, the marked face carries the route up', () => {
    const climber = createSimulation(courseLevel('orage'));
    const events = run(climber, 110, bot);
    assert.ok(
        events.some((event) => event.type === 'wall-run'),
        'the reference route climbs the cliff'
    );
    assert.ok(events.some((event) => event.type === 'wall-vault'));
    assert.equal(climber.finished, true);
    assert.equal(climber.deaths, 0);

    const cliff = courseLevel('orage').platforms.find((item) => item.runnable);
    assert.ok(cliff && cliff.id === 's3');
    const walker = createSimulation(courseLevel('orage'));
    let reach = 0;
    run(walker, 60, (state) => {
        reach = Math.max(reach, state.player.x);
        return { ...bot(state), run: false };
    });
    assert.ok(reach < cliff.x, `walking never passes the cliff (reached ${reach.toFixed(1)})`);
    assert.equal(walker.finished, false);

    const unmarked = createSimulation(courseLevel('orage'));
    must(unmarked.level.platforms.find((item) => item.id === 's3')).runnable = false;
    let stuck = 0;
    run(unmarked, 60, (state) => {
        stuck = Math.max(stuck, state.player.x);
        return bot(state);
    });
    assert.ok(stuck < cliff.x, 'without the mark the same cliff is an ordinary wall');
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
    run(state, 4, (current) => {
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

function bossArena() {
    const state = arena();
    const boss = foeAt(state, 24, 'boss', 'gardien', 0, { arena: { from: 16, to: 30 } });
    state.level.gateX = 36;
    state.level.length = 40;
    state.player.x = 8;
    return { state, boss };
}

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

function reaches(state: SimState, seconds: number, intent: IntentFn, height: number) {
    let landed = null;
    for (let index = 0; index < seconds * 120 && !landed; index++) {
        stepSimulation(state, intent(state, index));
        if (state.player.grounded && state.player.y > height) landed = { x: state.player.x, y: state.player.y };
    }
    return landed;
}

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

void test('the shaft climbs in two jumps to the memory on top', () => {
    const shaft = createSimulation(courseLevel('jardins'));
    shaft.foes = [];
    shaft.player.x = 88;
    shaft.player.y = 2.2;
    shaft.player.grounded = true;
    shaft.player.vy = 0;
    const top = reaches(shaft, 3, (_, index) => ({ x: 1, jumpPressed: index === 0, jumpHeld: true }), 4.0);
    assert.ok(top && top.x > 92 && top.x < 101, `reached the top ledge at ${JSON.stringify(top)}`);
    run(shaft, 0.5, () => ({ x: 1 }));
    assert.equal(shaft.memories, 1, 'the memory on top of the shaft is collected');
});

// A player who acts on the beat lines: jumps on the line before a gap or thorns (holding the
// leaf-veil only over wide gaps), strikes on the line before a foe. A positive shift acts later.
function rhythmBot(state: SimState, shift = 0): Intent {
    const player = state.player;
    const v = must(state.level.autoRun).speed;
    const lead = -shift * v;
    const platforms = state.level.platforms;
    const gaps = platforms
        .slice(1)
        .map((item, index) => ({ from: platforms[index].x + platforms[index].w, to: item.x }));
    const next = gaps.find((gap) => gap.to > player.x);
    const jumpEdge =
        !!next && player.grounded && next.from - player.x < v * 0.12 + lead && next.from - player.x > -v * 0.1;
    const thorn =
        player.grounded &&
        state.level.hazards.some(
            (item) => item.x - THORN_OFFSET - player.x < lead && item.x - THORN_OFFSET - player.x > lead - 0.08
        );
    const foe = state.foes.find(
        (item) => item.alive && item.x - STRIKE_REACH - player.x < lead && item.x - player.x > 0.3
    );
    const gliding = gaps.some((gap) => gap.to - gap.from > 4 && player.x > gap.from - 1.2 && player.x < gap.to + 0.4);
    return { jumpPressed: jumpEdge || thorn, jumpHeld: gliding, attackPressed: !!foe };
}

void test('every score is fair on paper: valid tokens, spaced obstacles, calm opening and ending', () => {
    assert.deepEqual(
        SCORES.map((score) => score.bpm),
        [96, 112, 128]
    );
    for (const score of SCORES) {
        assert.deepEqual(validateScore(score), [], `${score.id} breaks a fairness rule`);
        const bars = scoreBars(score);
        assert.ok(
            bars.every((bar) => bar.length === 4),
            'four beats per bar'
        );
        assert.ok(bars.length >= 32, `${score.id} is a real level (${bars.length} bars)`);
        assert.ok((scoreBeats(score) * 60) / score.bpm >= 80, `${score.id} lasts at least 80 s`);
    }
    assert.notDeepEqual(
        validateScore({ id: 'x', bpm: 96, theme: 'jardins', sequence: [] as string[] } as Score),
        [],
        'an empty score is rejected'
    );
    assert.ok(isScore('cadence-verre') && !isScore('jardins') && !isScore('../../x'));
});

void test('a compiled score places every object on the beat grid and keeps the ground gaps only where tokens say so', () => {
    for (const score of SCORES) {
        const level = scoreLevel(score.id);
        const speed = scoreSpeed(score);
        assert.equal(level.kind, 'rhythm');
        assert.equal(level.autoRun.speed, speed);
        assert.equal(
            Math.round(speed * 100) / 100,
            Math.round(((SCORE_UNIT * score.bpm) / 60) * 100) / 100,
            'speed is one unit per beat'
        );
        const text = scoreBars(score).join('');
        const wideGaps = (text.match(/JJ/g) ?? []).length;
        const smallGaps = (text.match(/j/g) ?? []).length;
        assert.equal(level.platforms.length, wideGaps + smallGaps + 1, 'one segment per gap, plus one');
        assert.equal(level.hazards.length, (text.match(/t/g) ?? []).length);
        assert.equal(level.enemies.filter((foe) => foe.kind === 'ronceur').length, (text.match(/s/g) ?? []).length);
        assert.equal(level.enemies.filter((foe) => foe.kind === 'luciole').length, (text.match(/f/g) ?? []).length);
        assert.equal(level.pickups.filter((item) => item.kind === 'memory').length, (text.match(/m/g) ?? []).length);
        for (const foe of level.enemies)
            assert.ok(
                Math.abs((foe.x - STRIKE_REACH) / SCORE_UNIT - Math.round((foe.x - STRIKE_REACH) / SCORE_UNIT)) < 1e-9,
                `${foe.id} stands a fixed reach past a beat line`
            );
        for (const checkpoint of level.checkpoints)
            assert.ok(
                Math.abs(checkpoint.x - checkpoint.time * speed) < 1e-9,
                'a checkpoint knows the music time of its position'
            );
        assert.deepEqual(scoreLevel(score.id), level, 'compiling is deterministic');
        assert.deepEqual(courseLevel(score.id), level);
        for (let index = 1; index < level.platforms.length; index++) {
            const gap = level.platforms[index].x - (level.platforms[index - 1].x + level.platforms[index - 1].w);
            assert.ok(gap > 2.9 && gap < 5.1, `gap ${gap.toFixed(2)} m is jumpable`);
        }
        assert.equal(scoreTrack(score).bpm, score.bpm);
        assert.ok((scoreTrack(score).melody ?? []).length > 0);
    }
});

void test('a musical level scrolls at the tempo: the player runs at one speed, input cannot stop or slow it', () => {
    const state = createSimulation(courseLevel('cadence-aube'));
    const speed = must(state.level.autoRun).speed;
    run(state, 2, () => ({ x: -1, run: false }));
    assert.ok(Math.abs(state.player.x - speed * state.time) < 0.02, 'position is tempo × time even against the stick');
    run(state, 1, () => ({ x: 0 }));
    assert.ok(Math.abs(state.player.x - speed * state.time) < 0.02);
    assert.equal(state.player.facing, 1);
});

void test('a player acting on the beat finishes every score without a mistake and is scored as on the beat', () => {
    for (const score of SCORES) {
        const state = createSimulation(courseLevel(score.id));
        const events = run(state, 140, (current) => rhythmBot(current));
        assert.equal(state.finished, true, `${score.id}: reaches the arch`);
        assert.equal(state.deaths, 0, `${score.id}: no unfair death`);
        assert.equal(state.player.health, 3, `${score.id}: not even a scratch`);
        assert.ok(
            Math.abs(state.time - state.level.length / must(state.level.autoRun).speed) < 0.5,
            'the run lasts exactly as long as the music'
        );
        assert.ok(state.timing.total >= 20, `${score.id}: a score of real actions (${state.timing.total})`);
        assert.ok(
            state.timing.perfect / state.timing.total > 0.95,
            `${score.id}: on the beat ${state.timing.perfect}/${state.timing.total}`
        );
        assert.ok(events.filter((event) => event.type === 'enemy-hit').length >= 8);
        assert.ok(state.shards >= 40, `${score.id}: shards follow the line (${state.shards})`);
        assert.equal(state.hitstop, 0, 'no impact freeze in a musical level');
    }
});

void test('the beat is a score, never a gate: early and late players still get through, only the bonus changes', () => {
    for (const score of SCORES) {
        for (const shift of [-0.12, 0.07]) {
            const state = createSimulation(courseLevel(score.id));
            run(state, 140, (current) => rhythmBot(current, shift));
            assert.equal(state.finished, true, `${score.id} ${shift > 0 ? 'late' : 'early'}: still finishes`);
            assert.equal(state.deaths, 0, `${score.id} ${shift > 0 ? 'late' : 'early'}: no death`);
            assert.ok(state.timing.perfect / state.timing.total < 0.6, 'but it is not scored as perfect');
        }
    }
});

void test('dying in a musical level sends the player back to a phrase boundary with the music time rewound', () => {
    const state = createSimulation(courseLevel('cadence-aube'));
    const speed = must(state.level.autoRun).speed;
    const events = run(state, 40, () => ({}));
    assert.ok(
        events.some((event) => event.type === 'respawn'),
        'never jumping falls into the first gap'
    );
    const checkpoint = state.checkpoint;
    assert.ok(state.deaths >= 1);
    for (let index = 0; index < 40; index++) {
        stepSimulation(state, {});
        assert.ok(
            Math.abs(state.player.x - speed * state.time) < 0.5 ||
                state.events.some((event) => event.type === 'respawn'),
            'after a rewind the position still follows the tempo'
        );
    }
    assert.ok(checkpoint.time !== undefined && checkpoint.x === checkpoint.time * speed);
});

void test('the music keeps the simulation honest: small drift is nudged, a large one moves the music', () => {
    assert.deepEqual(syncAdjust(0), { seek: false, nudge: 0 });
    assert.deepEqual(syncAdjust(SYNC.tolerance / 2), { seek: false, nudge: 0 });
    const ahead = syncAdjust(0.03);
    assert.equal(ahead.seek, false);
    assert.ok(ahead.nudge > 0 && ahead.nudge <= SYNC.maxNudge, 'music ahead: simulation catches up');
    assert.ok(syncAdjust(-0.03).nudge < 0, 'music behind: simulation waits');
    assert.equal(syncAdjust(0.5).seek, true);
    assert.equal(syncAdjust(-0.5).seek, true);
    assert.deepEqual(syncAdjust(Number.NaN), { seek: false, nudge: 0 });
    assert.equal(syncAdjust(1).nudge, 0);
    assert.equal(syncAdjust(100 * SYNC.maxNudge).seek, true);
});

void test('falling respawns at the last reached checkpoint, never in a gap', () => {
    const state = createSimulation(courseLevel('marees'));
    run(state, 9, bot);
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
            const [foe] = chunk.enemies;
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

void test('the playable page is the only Echo route and has a standalone page', () => {
    const entry = source('Scripts/entries/echo.ts');
    assert.match(entry, /game\/Game\.ts/);
    assert.doesNotMatch(entry, /maquette|Prototype/);
    assert.match(source('wwwroot/echo/game.html'), /echo-game/);
    // Art is generated by our own scripts (Blender, canvas) and shipped under echo folders. Only three loader
    // modules may fetch it, and only from those folders; every other module stays free of file access.
    const loaders = ['Models.ts', 'Backdrop2D.ts', 'TerrainSprites.ts'];
    const files = [
        'Game.ts',
        'Simulation.ts',
        'Levels.ts',
        'WorldView.ts',
        'Art.ts',
        'ShellView.ts',
        'Foes.ts',
        'Score.ts',
        'Sync.ts',
        'Particles.ts',
        'FoeActor.ts',
        'SileActor.ts',
        'PropKit.ts',
        'Look.ts',
        'Loading.ts',
        'Progress.ts',
        ...loaders,
        ...GAME_MODULES,
    ];
    for (const file of files) {
        const text = source(`Scripts/echo/game/${file}`);
        assert.doesNotMatch(text, /\/js\/journey\/|Journey\.razor|\/api\/journey|\/hubs\//, file);
        assert.doesNotMatch(text, /https?:\/\//, `${file} must not reference a remote asset`);
        if (loaders.includes(file))
            assert.match(text, /(?:models|img)\/echo\//, `${file} loads only from the echo asset folders`);
        else assert.doesNotMatch(text, /fetch\(|\.png|\.jpg|\.mp3/i, `${file} must not load external art`);
    }
    const css = source('wwwroot/css/EchoGame.css').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(css, /(?:^|\n)\s*(?:body|html|:root|\.journey)\s*[{,:]/);
});

void test('particles are bounded, deterministic, expire, and never crowd out gameplay effects with ambience', () => {
    const make = () => createParticles({ capacity: 40, seed: 5 });
    const a = make();
    const b = make();
    for (const system of [a, b]) {
        system.burst('spark', 3, 1, { count: 12 });
        system.line('dust', 3, 0, { count: 10 });
    }
    assert.deepEqual(
        a.items.map((item) => [item.x, item.y, item.vx, item.vy]),
        b.items.map((item) => [item.x, item.y, item.vx, item.vy]),
        'the same seed makes the same scene'
    );
    const crowded = make();
    for (let index = 0; index < 400; index++) crowded.burst('dust', 0, 0, { count: 5 });
    assert.ok(crowded.items.length <= 40, 'a flood recycles the oldest instead of growing');
    const ambient = make();
    for (let index = 0; index < 200; index++) ambient.ambient(0, 0);
    assert.ok(ambient.items.filter((item) => item.kind === 'mote').length <= 26, 'ambient motes are capped');
    const aged = (age: number) => ({ age, life: 0.4 }) as Particle;
    const aging = make();
    aging.burst('spark', 0, 0, { count: 8 });
    for (let index = 0; index < 120; index++) aging.update(1 / 60);
    assert.equal(aging.items.length, 0, 'sparks expire within about a second');
    const motes = make();
    motes.ambient(0, 0);
    motes.update(1);
    assert.equal(motes.items.length, 1, 'a mote outlives an impact effect');
    assert.ok(aging.progress(aged(0.1)) > 0 && aging.progress(aged(5)) === 1);
    aging.burst('nonexistent', 0, 0);
    assert.equal(aging.items.length, 0, 'an unknown kind is ignored');
    for (const kind of Object.keys(PARTICLE_KINDS) as Array<keyof typeof PARTICLE_KINDS>)
        assert.ok(
            PARTICLE_KINDS[kind].life > 0 &&
                PARTICLE_KINDS[kind].color.every((channel) => channel >= 0 && channel <= 1),
            kind
        );
});

void test('the QA placement helper stands on the surface, keeps the last checkpoint behind it and the music time in step', () => {
    const storm = placePlayer(createSimulation(courseLevel('orage')), 140);
    assert.ok(Math.abs(storm.player.y - 0.4) < 1e-9);
    assert.equal(storm.checkpoint.x, 138);
    const terrace = placePlayer(createSimulation(courseLevel('orage')), 62);
    assert.equal(terrace.player.y, 5.2, 'it stands on the raised terrace, not the ground below');
    const rhythm = placePlayer(createSimulation(courseLevel('cadence-aube')), 96);
    assert.ok(Math.abs(rhythm.time * must(rhythm.level.autoRun).speed - 96) < 1e-9);
    assert.equal(rhythm.checkpoint.x <= 96, true);
});

void test('loading progress is weighted by phase, only ever moves forward, and resets cleanly for a new level', () => {
    const seen: Array<[number, string]> = [];
    const phases = createPhases(
        { models: 0.3, art: 0.5, warm: 0.2 },
        (fraction, phase) => seen.push([fraction, phase]),
        { art: 'Peinture' }
    );
    phases.report('models', 0.5);
    assert.ok(Math.abs(phases.fraction - 0.15) < 1e-9, 'half of a 0.3 phase');
    phases.report('models', 0.2);
    assert.ok(Math.abs(phases.fraction - 0.15) < 1e-9, 'a lower report never moves the bar back');
    phases.done('models');
    phases.report('art', 0.5);
    assert.ok(Math.abs(phases.fraction - 0.55) < 1e-9);
    phases.report('unknown', 1);
    phases.report('art', Number.NaN);
    phases.report('warm', 7);
    assert.ok(
        phases.fraction <= 1 && Math.abs(phases.fraction - 0.75) < 1e-9,
        'garbage is ignored, overshoot is clamped'
    );
    phases.done('art');
    phases.done('warm');
    assert.equal(phases.fraction, 1);
    for (let index = 1; index < seen.length; index++)
        assert.ok(seen[index][0] >= seen[index - 1][0] || seen[index][0] === 0, 'monotonic within a session');
    assert.ok(seen.some(([, phase]) => phase === 'art'));
    phases.reset();
    assert.equal(phases.fraction, 0, 'a new session starts from zero');
    assert.equal(createPhases({}, () => {}).fraction, 0, 'no phases is safe');
});

void test('trackAll reports the share settled, counts a failure as settled and still rejects', async () => {
    const reports: number[] = [];
    const values = await trackAll(
        [Promise.resolve(1), new Promise((resolve) => setTimeout(() => resolve(2), 5)), Promise.resolve(3)],
        (fraction) => reports.push(fraction)
    );
    assert.deepEqual(values, [1, 2, 3]);
    assert.equal(reports.at(-1), 1);
    assert.deepEqual(
        [...reports].sort((a, b) => a - b),
        reports.slice().sort((a, b) => a - b)
    );
    const failures: number[] = [];
    await assert.rejects(
        trackAll([Promise.resolve(1), Promise.reject(new Error('missing'))], (fraction) => failures.push(fraction)),
        /missing/
    );
    assert.equal(failures.length, 2, 'the failed file still moved the bar');
    const empty: number[] = [];
    assert.deepEqual(await trackAll([], (fraction) => empty.push(fraction)), []);
    assert.deepEqual(empty, [1]);
});

void test('a stalled load times out to its fallback instead of holding the game', async () => {
    const started = Date.now();
    assert.equal(await withTimeout(new Promise(() => {}), 30, 'fallback'), 'fallback');
    assert.ok(Date.now() - started < 500);
    assert.equal(await withTimeout(Promise.resolve('fast'), 1000, 'fallback'), 'fast');
    await assert.rejects(withTimeout(Promise.reject(new Error('boom')), 1000), /boom/);
});

void test('a shared load task starts once, lets late listeners join with the current progress and ends at 1 even on failure', async () => {
    let runs = 0;
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    const task = createLoadTask(async (report) => {
        runs++;
        report(0.4);
        await gate;
        report(0.8);
        return 'done';
    });
    const early: number[] = [];
    task.subscribe((fraction) => early.push(fraction));
    const first = task.start();
    const second = task.start();
    assert.equal(first, second);
    assert.equal(runs, 1);
    await new Promise((resolve) => setTimeout(resolve, 1));
    const late: number[] = [];
    task.subscribe((fraction) => late.push(fraction));
    assert.equal(late[0], 0.4, 'a late listener sees where the load already is');
    release();
    assert.equal(await first, 'done');
    assert.equal(task.fraction, 1);
    assert.equal(early.at(-1), 1);
    const failing = createLoadTask(async () => {
        throw new Error('no network');
    });
    await assert.rejects(failing.start(), /no network/);
    assert.equal(failing.fraction, 1, 'the bar never hangs below 100 on failure');
    const lower = createLoadTask(async (report) => {
        report(0.6);
        report(0.2);
    });
    await lower.start();
});

void test('the loading text is friendly, escalates when slow and the percentage is clamped', () => {
    assert.equal(formatPercent(0.456), '46 %');
    assert.equal(formatPercent(7), '100 %');
    assert.equal(formatPercent(-1), '0 %');
    assert.equal(formatPercent(Number.NaN), '0 %');
    assert.equal(slowHint(2), '');
    assert.match(slowHint(10), /encore un instant/);
    assert.match(slowHint(40), /connexion/);
});

void test('the game blocks input and the simulation while a level is loading, and never lets a stale load win', () => {
    const game = gameSource();
    assert.match(game, /function blocked\(g: GameContext\) \{\s*return g\.busy \|\|/, 'loading blocks the simulation');
    assert.match(game, /async function enter\(/);
    assert.match(game, /view\.warm\(/);
    assert.match(game, /ticket !== g\.loadTicket/);
    assert.match(game, /if \(g\.busy \|\| !view\) return;/, 'a second entry while loading is ignored');
    assert.match(
        game,
        /if \(g\.busy \|\| g\.transition \|\| g\.state\.finished\) return;/,
        'pause is refused while loading'
    );
    const loaderHtml = source('Scripts/echo/game/ShellView.ts');
    assert.equal(
        (loaderHtml.match(/class="jg-load-bar" role="progressbar"/g) ?? []).length,
        2,
        'both loading screens have an accessible progress bar'
    );
    const view = source('Scripts/echo/game/WorldView.ts');
    assert.match(view, /initTexture/, 'textures are uploaded before play');
    assert.match(view, /compileAsync/, 'shaders are compiled before play');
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
    assert.ok(FOES.cage && !FOES.cage.boss && !FOES.cage.armor);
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

void test('progress survives corrupt storage, records bests, and awards arrival/souvenir/flawless stars', () => {
    const memory = new Map<string, string>();
    const storage = {
        getItem: (key: string) => memory.get(key) ?? null,
        setItem: (key: string, value: string) => memory.set(key, value),
    };
    const fresh = loadProgress(storage);
    assert.deepEqual(fresh, { levels: {} });
    assert.equal(starsFor(fresh, 'jardins'), 0);
    assert.equal(totalStars(fresh, ['jardins', 'marees']), 0);
    assert.equal(formatStars(2), '★★☆');
    assert.equal(formatTime(0), '—');
    assert.equal(formatTime(125.4), '2 min 05 s');

    let entry = recordResult(fresh, 'jardins', { score: 1000, time: 120, memories: 2, deaths: 3, memoryTotal: 3 });
    assert.equal(entry.stars, 1, 'arrival only');
    assert.equal(entry.best.score, 1000);
    assert.equal(entry.best.time, 120);
    assert.equal(entry.best.deaths, 3);
    entry = recordResult(fresh, 'jardins', { score: 800, time: 100, memories: 3, deaths: 1, memoryTotal: 3 });
    assert.equal(entry.stars, 2, 'souvenirs on top');
    assert.equal(entry.best.score, 1000, 'best score kept');
    assert.equal(entry.best.time, 100, 'best time improved');
    assert.equal(entry.best.memories, 3);
    entry = recordResult(fresh, 'jardins', { score: 500, time: 200, memories: 1, deaths: 0, memoryTotal: 3 });
    assert.equal(entry.stars, 2, 'flawless without souvenirs');
    assert.equal(entry.best.deaths, 0, 'a flawless run counts');
    entry = recordResult(fresh, 'marees', {
        score: 1,
        time: 10,
        memories: 0,
        deaths: 2,
        memoryTotal: 3,
        letters: ['S', 'I'],
    });
    assert.equal(entry.best.letters, 'SI');
    entry = recordResult(fresh, 'marees', {
        score: 2,
        time: 11,
        memories: 0,
        deaths: 2,
        memoryTotal: 3,
        letters: ['S', 'I', 'L', 'E'],
    });
    assert.equal(entry.best.letters, 'SILE');
    entry = recordResult(fresh, 'marees', {
        score: 3,
        time: 12,
        memories: 0,
        deaths: 2,
        memoryTotal: 3,
        letters: ['S'],
    });
    assert.equal(entry.best.letters, 'SILE', 'the longest set is kept');
    saveProgress(fresh, storage);
    const reloaded = loadProgress(storage);
    assert.equal(starsFor(reloaded, 'jardins'), 2);
    assert.equal(totalStars(reloaded, ['jardins', 'marees', 'orage']), 3);

    memory.set('journey-next:progress:v1', '{broken');
    assert.deepEqual(loadProgress(storage), { levels: {} }, 'corrupt save falls back to empty');
    assert.deepEqual(loadProgress(null), { levels: {} }, 'denied storage falls back to empty');
    const throwing = {
        getItem: () => {
            throw new Error('denied');
        },
        setItem: () => {
            throw new Error('denied');
        },
    };
    assert.deepEqual(loadProgress(throwing), { levels: {} });
    saveProgress(fresh, throwing);

    assert.equal(starsForRun({ memories: 3, deaths: 0, memoryTotal: 3 }), 3);
    const medals = { gold: 65, silver: 80, bronze: 95 };
    assert.equal(medalFor(60, medals), 'or');
    assert.equal(medalFor(70, medals), 'argent');
    assert.equal(medalFor(90, medals), 'bronze');
    assert.equal(medalFor(120, medals), null);
    assert.equal(medalFor(60, null), null, 'levels without medals show none');
    assert.equal(starsForRun({ memories: 0, deaths: 5, memoryTotal: 3 }), 1);
});

void test('the game loads progress, shows stars on frames and results, and totals them in the hub', () => {
    const game = gameSource();
    assert.match(game, /loadProgress\(storage\)/, 'progress loaded with the isolated Next storage');
    assert.match(game, /recordResult\(g\.progress, g\.state\.level\.id/, 'every finish is recorded');
    assert.match(game, /saveProgress\(g\.progress, g\.storage\)/);
    assert.match(game, /setProgress\?\.?\(g\.progress\)/, 'the view refreshes its frame labels');
    assert.match(game, /result-stars/, 'the results dialog shows the stars');
    assert.match(game, /total-stars/, 'the hub totals the stars');
    const shell = source('Scripts/echo/game/ShellView.ts');
    assert.ok(shell.includes('data-field="result-stars"') && shell.includes('data-field="total-stars"'));
    const view = source('Scripts/echo/game/WorldView.ts');
    assert.match(view, /setProgress\(progress(?:: [^)]+)?\) \{\s*progressData = progress;\s*\}/);
    assert.match(
        source('Scripts/echo/game/worldview/Props.ts'),
        /formatStars\(stars\)/,
        'portal labels show the stars'
    );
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

void test('a reed cannon tilts its launch sideways; a straight spring keeps its column', () => {
    const cannon = must((courseLevel('marees').springs ?? []).find((item) => item.angle));
    const tilted = createSimulation(courseLevel('marees'));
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
    must(state.level.hazards[0].jet).phase = 0.7;
    stepSimulation(state, {});
    assert.equal(state.player.health, 2, 'phase shifts the cycle (0.5 + 0.7 is off)');
});

void test('arena gates hold a runner, open when both guardians fall, and stay open through respawn', () => {
    const state = createSimulation(courseLevel('marees'));
    placePlayer(state, 312);
    const gate = must(state.level.gates)[0];
    assert.ok(gate && !gate.open);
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
    assert.equal(state.player.x, 312, 'respawn at the checkpoint right before the gate');
});

void test('a switch opens its gate when a strike lights it, and nothing else does', () => {
    const state = arena();
    state.level.switches = [{ id: 'lamp', x: 19.8, y: 0.5, w: 1, h: 1.2 }];
    state.level.gates = [{ id: 'door', x: 30, y: 0, w: 0.6, h: 6, foes: [], switch: 'lamp' }];
    state.player.x = 19;
    state.player.facing = 1;
    run(state, 0.2, () => ({}));
    assert.equal(state.level.gates[0].open, undefined, 'a switch gate stays shut before the strike');
    const events = run(state, 0.3, (_, index) => ({ attackPressed: index === 0 }));
    assert.equal(state.level.switches[0].on, true, 'the strike lights the switch');
    assert.ok(events.some((event) => event.type === 'switch' && event.id === 'lamp'));
    assert.equal(state.level.gates[0].open, true, 'the door opens with the switch');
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
