import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Landing } from '../../Scripts/journey/runtime/Camera.ts';
import type { ReducedMotionMode } from '../../Scripts/journey/runtime/Settings.ts';
import { Cam, bots, botRun, rideBot, rideScripted, scriptedState, syntheticLevel, view } from './journey-camera-rig.ts';
import type { RigState } from './journey-camera-rig.ts';
import { DESKTOP, FRAME, PORTRAIT } from './journey-camera-helpers.ts';
import type { BotState } from './journey-bots.ts';
import { required } from '../../Scripts/shared/required.ts';

// Pitch constants mirrored from Camera.js (screenFractionY for a past pose).
const PITCH = Math.atan2(1.4, 40),
    PITCH_COS = Math.cos(PITCH),
    PITCH_SHIFT = 31 * Math.sin(PITCH);
const fractionIn = (pose: { camY: number; height: number }, y: number) =>
    0.5 - ((y - pose.camY) * PITCH_COS + PITCH_SHIFT) / pose.height;

// Desktop / portrait: the final second; a 390 px tall landscape phone is capped
// by the readability floor (25 u in the air), so its largest airs (≈ 20 u of
// clearance) show the landing for the final 0.75 s.
void test('big airs on seeded terrain: rider always in frame, landing zone in frame before touchdown', () => {
    const screens: [string, number, number, number][] = [
        ['desktop', ...DESKTOP, 1],
        ['portrait', ...PORTRAIT, 1],
        ['compact 844×390', 844, 390, 0.75],
    ];
    for (const [name, w, h, window] of screens) {
        let airs = 0,
            big = 0,
            checked = 0,
            worst = 0,
            riderTop = 1,
            worstAt = '';
        for (const id of bots.IDS)
            for (const seed of [1, 7]) {
                const state = botRun(id, seed, w, h);
                let air: {
                    poses: { right: number; camY: number; height: number }[];
                    falls: number | undefined;
                } | null = null;
                rideBot(state, 'tricks', 75, (s) => {
                    const v = view(s);
                    const band = Cam.FRAME_PROFILES[s.cameraFrame!.layout].band;
                    if (!s.grounded && !s.rail) {
                        air ??= { poses: [], falls: s.chasmFalls };
                        const rider = v.fy(s.y);
                        riderTop = Math.min(riderTop, rider);
                        assert.ok(
                            rider >= Cam.AIR_TOP_HARD - 0.01 && rider <= required(band[3], 'band[3]') + 1e-4,
                            `${name} ${id}: rider y fraction ${rider}`
                        );
                        const fx = v.fx(s.x);
                        assert.ok(
                            fx >= required(band[0], 'band[0]') - 1e-4 && fx <= required(band[1], 'band[1]') + 1e-4,
                            `${name} ${id}: rider x fraction ${fx}`
                        );
                        air.poses.push({ right: v.right, camY: s.camera!.position.y, height: v.height });
                        return;
                    }
                    if (!air) return;
                    const seconds = air.poses.length * FRAME;
                    if (s.chasmFalls === air.falls && seconds >= 1.2) {
                        airs++;
                        if (seconds >= 3) big++;
                        if (seconds <= 4.5) {
                            const landX = s.x,
                                surface = s.y - 0.45;
                            for (
                                let i = Math.max(0, air.poses.length - Math.round(window / FRAME));
                                i < air.poses.length;
                                i++
                            ) {
                                const pose = required(air.poses[i], `air.poses[${i}]`);
                                if (pose.right < landX) continue;
                                checked++;
                                const fy = fractionIn(pose, surface);
                                if (fy > worst) {
                                    worst = fy;
                                    worstAt = `${id}#${seed} ${seconds.toFixed(2)} s air, ${((air.poses.length - i) * FRAME).toFixed(2)} s before touchdown`;
                                }
                            }
                        }
                    }
                    air = null;
                });
            }
        assert.ok(airs >= 60 && big >= 20, `${name}: exercised ${airs} airs, ${big} ≥ 3 s`);
        assert.ok(checked > 1000, `${name}: ${checked} landing frames checked`);
        assert.ok(worst <= 1, `${name}: landing surface at ${worst.toFixed(3)} of the height (${worstAt})`);
        assert.ok(riderTop < Cam.AIR_TOP, `${name}: big airs use the air headroom (${riderTop})`);
    }
});

void test('ballistic landing prediction matches the runtime touchdown', () => {
    const errors: number[] = [];
    for (const id of bots.IDS.slice(0, 3)) {
        const state = botRun(id, 1, ...DESKTOP);
        let prediction: (Landing & { falls: number | undefined; from: number }) | null = null;
        rideBot(state, 'crest', 60, (s) => {
            if (!s.grounded && !s.rail && !s.wing && s.airTime > 0.05 && s.airTime < 0.1 && !prediction) {
                prediction = { ...Cam.predictLanding(s), falls: s.chasmFalls, from: s.x };
            }
            if (s.grounded && prediction) {
                if (s.chasmFalls === prediction.falls && !s.rail) {
                    errors.push(Math.abs(prediction.x - s.x) / Math.max(1, s.x - prediction.from));
                }
                prediction = null;
            }
        });
    }
    errors.sort((a, b) => a - b);
    assert.ok(errors.length >= 20, `${errors.length} airs`);
    // V6 (ISS-043): the prediction mirrors the runtime air step (was an approximation:
    // p90 < 8 %, median < 3 %). Measured p90 0.4 %, median 0: tightened to 1 % / 0.2 %.
    const p90 = required(errors[Math.floor(errors.length * 0.9)], 'errors p90');
    assert.ok(p90 < 0.01, `90th percentile ${p90}`);
    const median = required(errors[Math.floor(errors.length / 2)], 'errors median');
    assert.ok(median < 0.002, `median ${median}`);
});

// V6 (ISS-043): predictLanding mirrors the runtime air step, so a held
// « plongée » (gravity × DIVE_GRAVITY past a grab tap) is predicted exactly, and
// the mirrored constants cannot drift from Simulation.js.
const hits = (state: BotState) =>
    state.recorded.reduce((n, [name]) => n + (name === 'obstacle:hit' || name === 'wipeout' ? 1 : 0), 0);

type DivePrediction = Landing & { falls: number | undefined; from: number; hits: number };

function setPressed(state: BotState, pressed: boolean) {
    state.pressed = pressed;
    state.inputOwner = pressed ? 'Space' : null;
}

// Au sol : tient le saut pendant la descente, relâche à la remontée.
function groundPolicy(state: BotState) {
    const slope = bots.W.gapAt(state.level, state.x) ? 0 : bots.T.terrainSlope(state.level, state.x);
    if (slope < -0.05 && !state.pressed && state.wipeout === 0) {
        setPressed(state, true);
    } else if (slope >= 0 && state.pressed) {
        bots.Sim.jump(state);
        setPressed(state, false);
    }
}

// A late air press (well under DIVE_WINDOW from touchdown): a dive, held to the ground.
function airDivePress(state: BotState) {
    const landing = Cam.predictLanding(state);
    if (landing.valid && landing.t > 0.3 && landing.t < 0.6) {
        setPressed(state, true);
        return true;
    }
    return false;
}

function startsPrediction(state: BotState) {
    return state.diving && state.pressed && state.holdTime > 0.2;
}

// Rails, rock hits and wipeouts are not ballistic touchdowns.
function settleDive(state: BotState, prediction: DivePrediction, tally: { dives: number; worst: number }) {
    const clean = !state.rail && hits(state) === prediction.hits;
    if (clean && state.chasmFalls === prediction.falls) {
        tally.dives++;
        tally.worst = Math.max(tally.worst, Math.abs(prediction.x - state.x));
    }
    setPressed(state, false);
}

void test('ballistic prediction: held plongée dives land where predicted; mirrored dive constants match the runtime', () => {
    assert.equal(Cam.DIVE_GRAVITY, bots.Sim.DIVE_GRAVITY);
    const tally = { dives: 0, worst: 0 };
    for (const id of bots.IDS) {
        const state = botRun(id, 2, ...DESKTOP);
        let prediction: DivePrediction | null = null,
            dived = false;
        for (let i = 0; i < 120 * 60; i++) {
            if (state.grounded) {
                dived = false;
                groundPolicy(state);
            } else if (!state.rail && !state.wing && !dived && state.vy < 0) {
                dived = airDivePress(state);
            }
            if (dived && !prediction && startsPrediction(state)) {
                prediction = {
                    ...Cam.predictLanding(state),
                    falls: state.chasmFalls,
                    from: state.x,
                    hits: hits(state),
                };
            }
            bots.Sim.step(state, bots.DT);
            if (state.grounded && prediction) {
                settleDive(state, prediction, tally);
                prediction = null;
            }
        }
    }
    console.log(`V6 plongée: ${tally.dives} held dives, worst landing error ${tally.worst.toFixed(3)} u`);
    assert.ok(tally.dives >= 20, `${tally.dives} held dives`);
    // One runtime step at ≤ 52 u/s is 0.43 u: the dive landing is predicted to the step.
    assert.ok(tally.worst <= 0.45, `dive landing error ${tally.worst.toFixed(3)} u`);
});

// The first real chasm (≥ 8 u) of the seeded run, from act 2 on.
function findChasm(w: number, h: number) {
    const probe = botRun('aube-des-dunes', 7, w, h);
    let gap = null;
    for (let act = 2; act < 40 && !gap; act++)
        gap = bots.W.actLayout(probe.level!, act)!.gaps.find((g) => g.x1 - g.x0 >= 8) ?? null;
    assert.ok(gap, 'a real chasm');
    return gap;
}

// A passive rider falls into the chasm: records the camera's per-frame moves around the respawn.
function respawnTrace(w: number, h: number, reducedMotion: ReducedMotionMode, gap: { x0: number; x1: number }) {
    const state = botRun('aube-des-dunes', 7, w, h, { reducedMotion });
    Object.assign(state, {
        x: gap.x0 - 40,
        vy: 0,
        grounded: true,
        route: 'ground',
        speed: 8,
        rotation: 0,
        airRotation: 0,
        wipeout: 0,
        charge: 0,
        obstacleCursor: Infinity,
    });
    state.y = bots.T.terrainHeight(state.level!, state.x) + 0.45;
    Cam.snapCameraToSpawn(state);
    const trace = { fellAt: -1, biggest: 0, settledAt: -1 };
    let steps = 0,
        frames = 0,
        px = state.camera!.position.x,
        py = state.camera!.position.y;
    for (let i = 0; i < 120 * 12 && state.x < gap.x1 + 25; i++) {
        const before = state.chasmFalls;
        bots.Sim.step(state, bots.DT);
        if (state.chasmFalls > before) trace.fellAt = frames + 1;
        if (++steps % 2) continue;
        Cam.followRider(state, FRAME, FRAME);
        frames++;
        const move = Math.hypot(state.camera!.position.x - px, state.camera!.position.y - py);
        px = state.camera!.position.x;
        py = state.camera!.position.y;
        if (trace.fellAt > 0 && frames - trace.fellAt < 60) {
            trace.biggest = Math.max(trace.biggest, move);
            if (trace.settledAt < 0 && state.cameraFrame!.respawnT >= 1) trace.settledAt = frames - trace.fellAt;
            assert.equal(state.cameraFrame!.kick, 0, 'the respawn is not a landing');
        }
    }
    return trace;
}

void test('chasm respawn: a fast ease instead of a cut (reduced motion: a cut); no landing kick from the teleport', () => {
    for (const [w, h] of [DESKTOP, PORTRAIT])
        for (const reducedMotion of ['off', 'on'] as const) {
            const gap = findChasm(w, h);
            const { fellAt, biggest, settledAt } = respawnTrace(w, h, reducedMotion, gap);
            assert.ok(fellAt > 0, 'the passive rider fell');
            if (reducedMotion === 'on') {
                assert.ok(biggest > 3, `reduced motion cuts (${biggest})`);
                assert.equal(settledAt, 0);
            } else {
                assert.ok(biggest < 1.2, `${w}×${h}: largest per-frame move ${biggest.toFixed(2)} u`);
                assert.ok(
                    settledAt >= Cam.RESPAWN_SECONDS / FRAME - 2 && settledAt <= Cam.RESPAWN_SECONDS / FRAME + 2,
                    `${settledAt}`
                );
            }
        }
});

void test('landing kick on big airs only, bounded; Flow pulls the frame back slightly', () => {
    const state = scriptedState(syntheticLevel(), ...DESKTOP);
    Cam.snapCameraToSpawn(state);
    rideScripted(state, 12, 20);
    const settled = state.cameraFrame!.viewHeight;
    // A 2.5 s air falling at −24 u/s: kick; a hop: none.
    for (const [vy, air, expectKick] of [
        [-24, 2.5, true],
        [-4, 0.4, false],
    ] as [number, number, boolean][]) {
        state.grounded = false;
        state.vy = vy;
        state.airTime = air;
        state.y = 3;
        Cam.followRider(state, FRAME, FRAME);
        state.grounded = true;
        state.vy = 0;
        state.y = 0.45;
        let peak = 0;
        for (let i = 0; i < 40; i++) {
            Cam.followRider(state, FRAME, FRAME);
            peak = Math.min(peak, state.cameraFrame!.kick);
        }
        if (expectKick) assert.ok(peak < -0.15 && peak > -0.6, `kick ${peak}`);
        else assert.ok(peak > -0.02, `no kick on a hop (${peak})`);
        for (let i = 0; i < 60; i++) Cam.followRider(state, FRAME, FRAME);
        assert.ok(Math.abs(state.cameraFrame!.kick) < 1e-3, 'the kick settles');
    }
    assert.ok(Cam.kickSeverity(-30, 3) === 1 && Cam.kickSeverity(-3, 0.3) === 0);
    state.flow = { active: true } as unknown as RigState['flow'];
    rideScripted(state, 12, 20);
    const flowing = state.cameraFrame!.viewHeight;
    assert.ok(
        flowing / settled > 1 + Cam.FLOW_ZOOM * 0.8 && flowing / settled < 1 + Cam.FLOW_ZOOM * 1.2,
        `${flowing / settled}`
    );
});
