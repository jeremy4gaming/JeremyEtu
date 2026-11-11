import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import type { JourneyLevel, JourneyState } from '../../Scripts/journey/runtime/State.ts';
import { bag } from './journey-particles-stubs.ts';
import { floatAt } from './journey-particles-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

const { createFeedback, updateFeedback } = await import('../../Scripts/journey/runtime/Feedback.ts');
const { createEventBus } = await import('../../Scripts/journey/meta/Events.ts');
const { createStorm } = await import('../../Scripts/journey/Storm.ts');
const { createFlow } = await import('../../Scripts/journey/FlowMode.ts');
const { seededLevel } = await import('../../Scripts/journey/Terrain.ts');
const { actLayout } = await import('../../Scripts/journey/WorldSequence.ts');
const { EFFECT_TIERS } = await import('../../Scripts/journey/RenderQuality.ts');
const { STORM_STREAK_Z, RIDER_Z, ENGULF_TIME } = await import('../../Scripts/journey/VfxRules.ts');
const { Mesh: WebGpuMesh, Color } = (await import('three/webgpu')) as unknown as {
    Mesh: new (geometry: unknown, material: unknown) => StubMesh;
    Color: new (r: number, g: number, b: number) => { b: number };
};

// Runtime smoke test (stubbed three): Feedback + StormFx wiring over the real
// event bus, Storm / Flow shapes and a seeded Libre level.
interface StubMesh {
    isMesh: boolean;
    children: StubMesh[];
}
interface StubInstanced {
    visible: boolean;
    count: number;
    isInstancedMesh: boolean;
    instanceMatrix: { array: Float32Array };
}
type LiveState = { -readonly [K in keyof JourneyState]-?: NonNullable<JourneyState[K]> } & {
    t?: number;
    stormWall: { wall: unknown };
};
const ACCENT_LEVEL = { accentColor: 0xffe1a0 } as unknown as JourneyLevel;
interface FakeChild {
    parent: unknown;
}

async function setupV4Runtime() {
    const base = JSON.parse(
        await readFile(
            new URL('../../../MudBlazorWebAppJeremyEtu/App_Data/journey-levels/aube-des-dunes.json', import.meta.url),
            'utf8'
        )
    );
    const level = seededLevel(base, 2026, 'libre');
    assert.ok(level);
    const scene = {
        children: [] as FakeChild[],
        add(...objects: FakeChild[]) {
            for (const o of objects) {
                o.parent = this;
                this.children.push(o);
            }
        },
        remove(o: FakeChild) {
            this.children.splice(this.children.indexOf(o), 1);
            o.parent = null;
        },
    };
    const streakSource = new WebGpuMesh({}, {});
    const streakAsset = new WebGpuMesh(null, null);
    streakAsset.isMesh = false;
    streakAsset.children.push(streakSource);
    // A rock of a generated act (for the « AU RAS ! » flash) and a chasm on screen.
    let rock = null,
        gap = null;
    for (let act = 1; act < 40 && (!rock || !gap); act++) {
        const layout = actLayout(level, act);
        rock ??= layout?.rocks?.[0] ?? null;
        gap ??= layout?.gaps?.[0] ?? null;
    }
    assert.ok(rock && gap, 'seeded Libre level has rocks and chasms');
    const state = {
        scene,
        level,
        sequence: null,
        mode: 'libre',
        x: 500,
        y: 3,
        speed: 22,
        playing: true,
        paused: false,
        finished: false,
        grounded: true,
        route: 'ground',
        wipeout: 0,
        events: createEventBus(),
        settings: { reducedMotion: 'off' },
        performance: { tier: EFFECT_TIERS.full },
        environment: { shared: { nightFactor: { value: 0 } } },
        trailMaterial: { color: new Color(0.9, 0.8, 0.5) },
        lastLaunch: { t: -1, x: 0, perfect: false, speed: 0, route: 'ground' },
        assets: { scenery: { getObjectByName: (name: string) => (name === 'WindStreak' ? streakAsset : null) } },
        camera: {
            position: { x: 506, y: 6, z: 32 },
            left: -16,
            right: 16,
            top: 9,
            bottom: -9,
            zoom: 1,
            quaternion: { x: 0, y: 0, z: 0, w: 1 },
            updateMatrixWorld() {},
            matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
        },
    } as unknown as LiveState;
    state.storm = createStorm(true, state.x);
    state.flow = createFlow(true);
    createFeedback(state, ACCENT_LEVEL);
    const vfx = state.vfx,
        storm = vfx.storm;
    const streak = () => required(state.speedStreaks[0], 'speedStreaks[0]') as unknown as StubInstanced;
    assert.equal(state.speedStreaks.length, 1, 'speed streaks: one InstancedMesh');
    assert.ok(streak().isInstancedMesh);
    assert.equal(state.stormWall.wall, storm.body);
    assert.equal(vfx.keeperMeshes.length, 4);
    const made = bag.__v4Made?.objects;
    const frame = (n = 1, dt = 1 / 60) => {
        for (let i = 0; i < n; i++) {
            state.t = (state.t ?? 0) + dt * 1000;
            updateFeedback(state, dt, state.t);
        }
    };
    const draws = () =>
        [vfx.pool.mesh, vfx.ribbon.mesh, storm.body, storm.streaks, storm.overlay, streak()].filter(
            (mesh) => mesh.visible
        ).length;
    return { level, state, storm, vfx, streak, frame, draws, rock, gap, made };
}
type V4Runtime = Awaited<ReturnType<typeof setupV4Runtime>>;

// Front plume quad (z > rider) must end ≥ 0.5 u left of the rider; the vignette
// stops short of the rider.
function clearOf({ state, storm }: V4Runtime) {
    const pos = required(storm.body.geometry.attributes['position'], 'storm position attribute').array;
    for (let i = 0; i < pos.length / 12; i++) {
        if (floatAt(pos, i * 12 + 2) < RIDER_Z) continue; // behind the rider: the depth test keeps it
        for (let v = 0; v < 4; v++) {
            const x = storm.body.position.x + floatAt(pos, i * 12 + v * 3);
            assert.ok(x <= state.x - 0.5 + 1e-6, `quad ${i} vertex at ${x - state.x} u from the rider`);
        }
    }
    const riderFx = (state.x - state.camera.position.x - state.camera.left) / (state.camera.right - state.camera.left);
    assert.ok(storm.uniforms.clear.value <= riderFx - 0.05, 'the vignette stops short of the rider');
}

function countOvertakingStreaks({ state, storm }: V4Runtime, m: ArrayLike<number>) {
    let overtaking = 0;
    for (let i = 0; i < storm.streaks.count; i++) {
        const z = floatAt(m, i * 16 + 14),
            x = storm.streaks.position.x + floatAt(m, i * 16 + 12);
        assert.ok(z >= STORM_STREAK_Z.min - 1e-6 && z < RIDER_Z, 'streak behind the rider');
        if (x > state.x - 1.5 + 1e-6) overtaking++;
    }
    return overtaking;
}

function checkNoOvertaking({ state, storm }: V4Runtime, m: ArrayLike<number>) {
    for (let i = 0; i < storm.streaks.count; i++) {
        assert.ok(
            storm.streaks.position.x + floatAt(m, i * 16 + 12) <= state.x - 1.5 + 1e-6,
            'reduced motion: no overtaking streaks'
        );
    }
}

function checkStormApproach(rt: V4Runtime) {
    const { state, storm, frame, draws } = rt;
    // Run start (gap 60, danger 0.5): nothing of the storm is drawn.
    state.speed = 8;
    frame(3);
    assert.equal(storm.body.visible || storm.streaks.visible || storm.overlay.visible, false, 'storm far: 0 draws');
    // Grace period (V6, Storm.js active false): a close front still reads as danger 0.
    state.storm.active = false;
    state.storm.x = state.x - 30;
    state.storm.gap = 30;
    state.storm.danger = 0.75;
    frame(2);
    assert.equal(storm.body.visible || storm.streaks.visible || storm.overlay.visible, false, 'grace: 0 draws');
    // Closing in (gap 30, off screen): the left-edge plume (body mesh, wall quads off
    // screen), forward streaks and the edge vignette, all clear of the rider.
    state.storm.active = true;
    frame(2);
    assert.equal(storm.body.visible, true, 'V6: the plume shows through the body mesh');
    assert.ok(state.storm.x + 7 < state.camera.position.x + state.camera.left, 'the wall itself is off screen');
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
    const m = storm.streaks.instanceMatrix.array;
    const overtaking = countOvertakingStreaks(rt, m);
    // V6: from danger 0.6 a share of the dust overtakes the rider (behind it in depth).
    assert.ok(
        overtaking > 0 && overtaking <= Math.round(storm.streaks.count * 0.4) + 1,
        `${overtaking} overtaking streaks`
    );
    clearOf(rt);
    state.settings.reducedMotion = 'on';
    frame(2);
    checkNoOvertaking(rt, m);
    state.settings.reducedMotion = 'off';
    frame(2);
    assert.ok(draws() <= 4, `storm on screen: body + streaks + overlay (+ speed streaks): ${draws()}`);
}

function checkCatchAndReplay(rt: V4Runtime) {
    const { state, storm, frame, level } = rt;
    // Catch: the bus event sets the hold; the results wait ENGULF_TIME.
    state.storm.caught = true;
    state.storm.gap = 0;
    state.storm.x = state.x;
    state.events.emit('storm:caught', { t: 0, x: state.x, seconds: 90, distance: 500 });
    assert.equal(state.stormHold, ENGULF_TIME);
    const ended = () => state.storm.caught && state.playing && !(state.stormHold > 0); // Render.js condition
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
    assert.equal(storm.body.visible, true, 'the storm stays behind the results card (CameraAgent hold)');
    assert.ok(storm.body.position.x > state.storm.x + 3, 'the front keeps rolling over the caught rider');
    assert.equal(storm.overlay.visible, true);
    // Replay: run:start clears everything.
    state.playing = true;
    state.finished = false;
    state.storm = createStorm(true, state.x);
    state.events.emit('run:start', { t: 0, x: state.x, mode: 'libre', levelId: level.id, chapterId: null });
    frame();
    assert.equal(state.stormHold, 0);
    assert.equal(storm.overlay.visible, false);
}

// Air-wide spread of the speed streaks' heights (1 / zoom scales it).
function streakSpread(streak: () => StubInstanced) {
    const a = streak().instanceMatrix.array;
    let lo = Infinity,
        hi = -Infinity;
    for (let i = 0; i < streak().count; i++) {
        lo = Math.min(lo, floatAt(a, i * 16 + 13));
        hi = Math.max(hi, floatAt(a, i * 16 + 13));
    }
    return hi - lo;
}

function checkFlowRibbon(rt: V4Runtime) {
    const { state, vfx, streak, frame } = rt;
    // Flow: ribbon + aura while active, a burst ring on flow:start, eased out after.
    state.speed = 30;
    state.flow.active = true;
    state.flow.level = 2;
    state.events.emit('flow:start', { t: 0, x: state.x, level: 1, trigger: 'gauge', count: 1, multiplier: 1 });
    for (let i = 0; i < 40; i++) {
        state.x += 0.5;
        frame();
    }
    assert.equal(vfx.ribbon.mesh.visible, true);
    assert.ok(vfx.ribbon.points > 10);
    assert.ok(state.trailMaterial.color.b < 0.5, 'trail flecks warm up in Flow');
    assert.ok(streak().count > 12, `Flow: denser speed streaks (${streak().count} > 12)`);
    const atRest = streakSpread(streak);
    state.camera.zoom = 0.6;
    frame();
    const zoomed = streakSpread(streak);
    state.camera.zoom = 1;
    assert.ok(Math.abs(zoomed - atRest / 0.6) < 1e-3, 'speed streaks spread with 1 / zoom (CameraAgent V4 zoom)');
    state.flow.active = false;
    for (let i = 0; i < 240; i++) {
        state.x += 0.5;
        frame();
    }
    assert.equal(vfx.ribbon.mesh.visible, false, 'Flow fades out');
    assert.ok(Math.abs(state.trailMaterial.color.b - 0.5) < 0.01, 'trail colour restored');
}

// Frame, then the number of live burst quads.
const liveAfterFrame = (rt: V4Runtime) => {
    rt.frame();
    return rt.vfx.pool.live;
};

function checkEventBursts(rt: V4Runtime) {
    const { state, vfx, frame, rock, gap } = rt;
    // Event bursts: wipeout debris, close call, perfect launch, boost lines, chasm dust.
    frame(120);
    assert.equal(vfx.pool.live, 0);
    state.events.emit('wipeout', { t: 0, x: state.x, lost: {}, cause: 'rock' });
    assert.ok(liveAfterFrame(rt) >= 8, 'rock wipeout: chips + dust');
    frame(120);
    state.x = rock.x1 + 0.2;
    state.obstacleCursor = rock.id;
    state.camera.position.x = state.x + 6;
    frame(); // a backward teleport reads as a restart (resetVfx): settle first
    state.events.emit('obstacle:clear', {
        t: 0,
        x: state.x,
        kind: rock.kind,
        method: 'jump',
        close: true,
        margin: 0.2,
    });
    assert.equal(liveAfterFrame(rt), 3, 'full tier: white core + 2 chromatic fringes');
    frame(60);
    state.settings.reducedMotion = 'on';
    frame();
    state.events.emit('obstacle:clear', {
        t: 0,
        x: state.x,
        kind: rock.kind,
        method: 'jump',
        close: true,
        margin: 0.2,
    });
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
    state.events.emit('landing', {
        t: 0,
        x: state.x,
        kind: 'clean',
        route: 'ground',
        turns: 1,
        tricks: 1,
        airTime: 1,
        enteredSkyway: false,
    });
    assert.equal(liveAfterFrame(rt), 6, 'down-face boost: 5 speed lines + a puff');
    frame(60);
    state.x = gap.x0 - 4;
    state.camera.position.x = gap.x0 + 2;
    frame(60);
    assert.ok(vfx.pool.live > 0, 'chasm on screen: dust trickles off the lips');
}

function checkReducedTier(rt: V4Runtime) {
    const { state, vfx, storm, frame } = rt;
    // Tier: reduced lowers live counts and drops the far storm layer.
    state.performance.tier = EFFECT_TIERS.reduced;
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

function checkSteadyState(rt: V4Runtime) {
    const { state, frame, gap, made } = rt;
    // Steady state allocates no three objects; the bus listeners are replaced, not stacked.
    assert.equal(bag.__v4Made?.objects, made, 'no three objects constructed per frame');
    state.storm.enabled = false;
    state.x = gap.x1 + 300;
    state.camera.position.x = state.x + 6; // nothing ambient on screen
    createFeedback(state, ACCENT_LEVEL);
    frame(120);
    assert.equal(state.vfx.pool.live, 0);
    state.events.emit('wipeout', { t: 0, x: state.x, lost: {}, cause: 'rock' });
    frame();
    assert.equal(state.vfx.pool.live, 9, 'one listener set per scene (6 chips + 3 dust, not doubled)');
    state.vfxOff();
    frame(240);
    const idle = state.vfx.pool.live;
    state.events.emit('wipeout', { t: 0, x: state.x, lost: {}, cause: 'rock' });
    frame();
    assert.ok(state.vfx.pool.live <= idle, 'unsubscribed (World.clearScene calls vfxOff)');
}

void test('V4 runtime: storm depth and draws, catch engulf holds the results 0.8 s, Flow ribbon, event bursts, tiers, reset', async () => {
    const rt = await setupV4Runtime();
    checkStormApproach(rt);
    checkCatchAndReplay(rt);
    checkFlowRibbon(rt);
    checkEventBursts(rt);
    checkReducedTier(rt);
    checkSteadyState(rt);
});
