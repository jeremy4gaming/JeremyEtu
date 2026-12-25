// The effects of a run on real objects: the storm in depth and at the catch, the ribbon of Flow, the bursts of the events.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color, OrthographicCamera, Scene } from 'three/webgpu';
import { EFFECT_TIERS } from '../../../Scripts/journey/effects-tier.ts';
import { createFlow } from '../../../Scripts/journey/flow-mode.ts';
import { createTrailPool } from '../../../Scripts/journey/particles/trail.ts';
import { createFeedback, resetVfx, updateFeedback } from '../../../Scripts/journey/runtime/feedback.ts';
import { createState } from '../../../Scripts/journey/runtime/state.ts';
import { createStorm } from '../../../Scripts/journey/storm.ts';
import { seededLevel } from '../../../Scripts/journey/terrain.ts';
import { ENGULF_TIME, RIDER_Z, STORM_STREAK_Z } from '../../../Scripts/journey/vfx-rules.ts';
import { actLayout } from '../../../Scripts/journey/world-sequence.ts';
import { required } from '../../../Scripts/shared/required.ts';
import { happened } from '../support/events.ts';
import { instancesOf, quadsOf } from '../support/instances.ts';
import { readLevel } from '../support/level-files.ts';
import { readModel } from '../support/models.ts';

const scenery = await readModel('scenery');
const level = seededLevel(await readLevel('aube-des-dunes'), 2026, 'libre');

/** The first rock and the first chasm of the generated acts. */
function firstHazards() {
    const layouts = Array.from({ length: 40 }, (_, act) => required(actLayout(level, act + 1), 'layout'));
    const rock = layouts.flatMap(({ rocks }) => rocks)[0],
        gap = layouts.flatMap(({ gaps }) => gaps)[0];
    return { rock: required(rock, 'rock'), gap: required(gap, 'gap') };
}

function setupRun() {
    const scene = new Scene();
    const camera = new OrthographicCamera(-16, 16, 9, -9);
    camera.position.set(506, 6, 32);
    const trailColor = new Color(0.9, 0.8, 0.5);
    const state = Object.assign(createState(), {
        scene,
        camera,
        level,
        x: 500,
        y: 3,
        speed: 22,
        playing: true,
        storm: createStorm(true, 500),
        flow: createFlow(true),
        trailColor,
        trailPool: createTrailPool(scene, trailColor),
        assets: { scenery } as never,
    });
    state.settings.reducedMotion = 'off';
    createFeedback(state, level);
    const vfx = required(state.vfx, 'vfx');
    const streaks = required(vfx.streaks, 'speed streaks').mesh;
    let time = 0;
    const frame = (count = 1) => {
        for (let i = 0; i < count; i++) {
            time += 1000 / 60;
            updateFeedback(state, 1 / 60, time);
        }
    };
    const draws = () =>
        [vfx.pool.mesh, vfx.ribbon.mesh, vfx.storm.body, vfx.storm.streaks, vfx.storm.overlay, streaks].filter(
            (mesh) => mesh.visible
        ).length;
    return { state, camera, vfx, storm: vfx.storm, streaks, frame, draws, ...firstHazards() };
}
type RunSetup = ReturnType<typeof setupRun>;

// Front plume quad (z > rider) must end ≥ 0.5 u left of the rider; the vignette
// stops short of the rider.
function clearOf({ state, camera, storm }: RunSetup) {
    const corners = storm.body.geometry.getAttribute('position');
    for (let i = 0; i < corners.count; i++) {
        if (corners.getZ(i) < RIDER_Z) continue; // behind the rider: the depth test keeps it
        const x = storm.body.position.x + corners.getX(i);
        assert.ok(x <= state.x - 0.5 + 1e-6, `corner ${i} at ${x - state.x} u from the rider`);
    }
    const riderFx = (state.x - camera.position.x - camera.left) / (camera.right - camera.left);
    assert.ok(storm.uniforms.clear.value <= riderFx - 0.05, 'the vignette stops short of the rider');
}

/** The dust that is already ahead of the rider, and behind them in depth. */
function overtakingStreaks({ state, storm }: RunSetup) {
    const streaks = instancesOf(storm.streaks);
    for (const { position } of streaks)
        assert.ok(position.z >= STORM_STREAK_Z.min - 1e-6 && position.z < RIDER_Z, 'streak behind the rider');
    return streaks.filter(({ position }) => position.x > state.x - 1.5 + 1e-6).length;
}

function checkStormApproach(rt: RunSetup) {
    const { state, camera, storm, frame, draws } = rt;
    // Run start, the front only forms (danger 0): nothing of the storm is drawn.
    state.speed = 8;
    frame(3);
    assert.equal(storm.body.visible || storm.streaks.visible || storm.overlay.visible, false, 'storm far: 0 draws');
    // Closing in (gap 30, off screen): the left-edge plume (body mesh, wall quads off
    // screen), forward streaks and the edge vignette, all clear of the rider.
    Object.assign(state.storm, { active: true, x: state.x - 30, gap: 30, danger: 0.75 });
    frame(2);
    assert.equal(storm.body.visible, true, 'V6: the plume shows through the body mesh');
    assert.ok(state.storm.x + 7 < camera.position.x + camera.left, 'the wall itself is off screen');
    assert.ok(storm.plume.strength > 0.9 && storm.plume.edge > 1, `plume ${JSON.stringify(storm.plume)}`);
    assert.equal(storm.overlay.visible, true);
    assert.ok(storm.streaks.visible && storm.streaks.count > 0);
    clearOf(rt);
    // Front on screen (gap 5, last chance).
    state.storm.x = state.x - 5;
    state.storm.gap = 5;
    state.storm.danger = 0.96;
    state.storm.lastChance = true;
    frame(2);
    assert.equal(storm.body.visible, true);
    assert.ok(Math.abs(storm.body.position.x - state.storm.x) <= 0.3);
    const overtaking = overtakingStreaks(rt);
    // From danger 0.6 a share of the dust overtakes the rider (behind it in depth).
    assert.ok(
        overtaking > 0 && overtaking <= Math.round(storm.streaks.count * 0.4) + 1,
        `${overtaking} overtaking streaks`
    );
    clearOf(rt);
    state.settings.reducedMotion = 'on';
    frame(2);
    assert.equal(overtakingStreaks(rt), 0, 'reduced motion: no overtaking streaks');
    state.settings.reducedMotion = 'off';
    frame(2);
    assert.ok(draws() <= 4, `storm on screen: body + streaks + overlay (+ speed streaks): ${draws()}`);
}

function checkCatchAndReplay(rt: RunSetup) {
    const { state, storm, frame } = rt;
    // Catch: the bus event sets the hold; the results wait ENGULF_TIME.
    state.storm.caught = true;
    state.storm.gap = 0;
    state.storm.x = state.x;
    state.events.emit(happened('storm:caught'));
    assert.equal(state.stormHold, ENGULF_TIME);
    const ended = () => state.storm.caught && state.playing && !(state.stormHold > 0); // render.ts condition
    let frames = 0;
    while (!ended() && frames < 200) {
        frame();
        frames++;
    }
    assert.ok(frames >= 47 && frames <= 50, `results after ~0.8 s (${frames} frames)`);
    assert.equal(storm.overlay.visible, true);
    assert.equal(storm.overlay.scale.x, 32 * 1.002, 'engulf covers the full view width');
    state.playing = false;
    state.finished = true;
    frame(200);
    assert.equal(storm.body.visible, true, 'the storm stays behind the results card');
    assert.ok(storm.body.position.x > state.storm.x + 3, 'the front keeps rolling over the caught rider');
    assert.equal(storm.overlay.visible, true);
    // A new run: nothing is left of it.
    state.playing = true;
    state.finished = false;
    state.storm = createStorm(true, state.x);
    resetVfx(state);
    frame();
    assert.equal(state.stormHold, 0);
    assert.equal(storm.overlay.visible, false);
}

/** Between the lowest speed streak and the highest. */
function spreadOf(streaks: RunSetup['streaks']) {
    const heights = instancesOf(streaks).map(({ position }) => position.y);
    return Math.max(...heights) - Math.min(...heights);
}

function checkFlowRibbon(rt: RunSetup) {
    const { state, camera, vfx, streaks, frame } = rt;
    const trail = required(state.trailPool, 'trail').mesh.material.color;
    // Flow: ribbon + aura while active, a burst ring on flow:start, eased out after.
    state.speed = 30;
    state.flow.active = true;
    state.flow.level = 2;
    state.events.emit(happened('flow:start'));
    for (let i = 0; i < 40; i++) {
        state.x += 0.5;
        frame();
    }
    assert.equal(vfx.ribbon.mesh.visible, true);
    assert.ok(vfx.ribbon.points > 10);
    assert.ok(trail.b < 0.5, 'trail flecks warm up in Flow');
    assert.ok(streaks.count > 12, `Flow: denser speed streaks (${streaks.count} > 12)`);
    const atRest = spreadOf(streaks);
    camera.zoom = 0.6;
    frame();
    const zoomed = spreadOf(streaks);
    camera.zoom = 1;
    assert.ok(Math.abs(zoomed - atRest / 0.6) < 1e-3, 'speed streaks spread with 1 / zoom');
    state.flow.active = false;
    for (let i = 0; i < 240; i++) {
        state.x += 0.5;
        frame();
    }
    assert.equal(vfx.ribbon.mesh.visible, false, 'Flow fades out');
    assert.ok(Math.abs(trail.b - 0.5) < 0.01, 'trail colour restored');
}

// Frame, then the number of live burst quads.
const liveAfterFrame = (rt: RunSetup) => {
    rt.frame();
    return quadsOf(rt.vfx.pool);
};

function checkEventBursts(rt: RunSetup) {
    const { state, camera, vfx, frame, rock, gap } = rt;
    // Event bursts: wipeout debris, close call, perfect launch, boost lines, chasm dust.
    frame(120);
    assert.equal(quadsOf(vfx.pool), 0);
    state.events.emit(happened('wipeout', { cause: 'rock' }));
    assert.ok(liveAfterFrame(rt) >= 8, 'rock wipeout: chips + dust');
    frame(120);
    state.x = rock.x1 + 0.2;
    state.obstacleCursor = rock.id;
    camera.position.x = state.x + 6;
    frame(); // a backward teleport reads as a restart (resetVfx): settle first
    state.events.emit(happened('obstacle:clear', { close: true }));
    assert.equal(liveAfterFrame(rt), 3, 'full tier: white core + 2 chromatic fringes');
    frame(60);
    state.settings.reducedMotion = 'on';
    frame();
    state.events.emit(happened('obstacle:clear', { close: true }));
    assert.equal(liveAfterFrame(rt), 1, 'reduced motion: no chromatic fringes');
    state.settings.reducedMotion = 'off';
    frame(60);
    state.lastLaunch.t = 12;
    state.lastLaunch.x = state.x;
    state.lastLaunch.perfect = true;
    state.lastLaunch.speed = 24;
    assert.equal(liveAfterFrame(rt), 8, 'perfect launch: ring + 3 sparks + 4 dust');
    frame(60);
    state.lastLandingBoost = 2.4;
    state.events.emit(happened('landing'));
    assert.equal(liveAfterFrame(rt), 6, 'down-face boost: 5 speed lines + a puff');
    frame(60);
    state.x = gap.x0 - 4;
    camera.position.x = gap.x0 + 2;
    frame(60);
    assert.ok(quadsOf(vfx.pool) > 0, 'chasm on screen: dust trickles off the lips');
}

function checkReducedTier(rt: RunSetup) {
    const { state, vfx, storm, frame } = rt;
    // Tier: reduced lowers live counts and drops the far storm layer.
    state.effects.tier = EFFECT_TIERS.reduced;
    frame(120); // the new limit applies from the next frame; live bursts just expire
    for (let i = 0; i < 200; i++)
        vfx.pool.spawn(
            {
                life: 1,
                size0: 0.1,
                size1: 0.1,
                stretch: 1,
                gravity: 0,
                drag: 0,
                alpha: 1,
                shape: 0,
                align: 0,
                r: 1,
                g: 1,
                b: 1,
            },
            state.x,
            0,
            0
        );
    assert.ok(liveAfterFrame(rt) <= 32);
    state.storm.x = state.x - 5;
    state.storm.gap = 5;
    state.storm.danger = 0.96;
    state.storm.active = true;
    frame();
    assert.equal(storm.body.geometry.drawRange.start, 6);
    assert.ok(storm.streaks.count <= 12);
}

function checkNextScene(rt: RunSetup) {
    // The listeners of the last scene are replaced, not stacked.
    const { state, camera, vfx, frame, gap } = rt;
    state.storm.enabled = false;
    state.x = gap.x1 + 300;
    camera.position.x = state.x + 6; // nothing ambient on screen
    vfx.stopListening();
    createFeedback(state, level);
    const next = required(state.vfx, 'vfx');
    frame(120);
    assert.equal(quadsOf(next.pool), 0);
    state.events.emit(happened('wipeout', { cause: 'rock' }));
    frame();
    assert.equal(quadsOf(next.pool), 9, 'one listener set per scene (6 chips + 3 dust, not doubled)');
    next.stopListening();
    frame(240);
    const idle = quadsOf(next.pool);
    state.events.emit(happened('wipeout', { cause: 'rock' }));
    frame();
    assert.ok(quadsOf(next.pool) <= idle, 'the scene is gone: nothing listens any more');
}

void test('the storm, its catch, the ribbon of Flow, the bursts of the events and the reduced tier, in one run', () => {
    const rt = setupRun();
    checkStormApproach(rt);
    checkCatchAndReplay(rt);
    checkFlowRibbon(rt);
    checkEventBursts(rt);
    checkReducedTier(rt);
    checkNextScene(rt);
});
