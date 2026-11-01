// Horizons 3.0 Flow V4 (CameraAgent): dynamic orthographic framing — zoom
// bounds, damping stability, landing zone in frame over big airs on seeded
// terrain, hazard look-ahead / telegraph at 5..52 u/s, fork look-ahead, storm
// framing and the catch hold, chasm respawn ease, reduced motion, menu / photo
// framing and the sky / parallax / shadow coverage at every zoom.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    Cam,
    bots,
    SCREENS,
    fakeCamera,
    attach,
    view,
    syntheticLevel,
    scriptedState,
    rideScripted,
    botRun,
    rideBot,
} from './journey-camera-rig.ts';
import type { RigState, ScreenSpec } from './journey-camera-rig.ts';
import type { BotState } from './journey-bots.ts';
import type { CourseSource, Landing } from '../../Scripts/journey/runtime/Camera.ts';
import type { OrthographicCamera, Object3D, Group } from 'three/webgpu';
import type { JourneyAssets } from '../../Scripts/journey/Assets.ts';
import type { JourneyLevel } from '../../Scripts/journey/runtime/State.ts';
import type { ReducedMotionMode } from '../../Scripts/journey/runtime/Settings.ts';
import {
    skyPlaneScale,
    shadowHalfWidth,
    SHADOW_HALF_WIDTH,
    parallaxLayout,
    PARALLAX_FACTORS,
    PARALLAX_TILE,
    PARALLAX_TILES,
} from '../../Scripts/journey/TimeOfDay.ts';

const FRAME = 1 / 60;
const boundsOf = (w: number, h: number) => Cam.viewBounds(Cam.layoutClass(w, h), Cam.frustumViewHeight(w), h);
const PORTRAIT = [390, 844] as const,
    DESKTOP = [1280, 720] as const;

void test('zoom bounds: base / max per layout, readability floor, frustum and sky base agree', () => {
    assert.deepEqual({ ...boundsOf(...DESKTOP) }, { base: 18, max: 26 });
    assert.deepEqual({ ...boundsOf(...PORTRAIT) }, { base: 17.25, max: 23 });
    for (const [name, w, h] of SCREENS) {
        const layout = Cam.layoutClass(w, h),
            bounds = boundsOf(w, h);
        assert.ok(bounds.max >= bounds.base && bounds.max <= Math.max(26, bounds.base * 1.4), name);
        assert.ok(
            h / bounds.max >= Cam.MIN_PX_PER_UNIT - 1e-9 || bounds.max === bounds.base,
            `${name}: ${h / bounds.max} px/u`
        );
        // Resting view = Environment.resize's sky size = photo mode's base.
        assert.equal(bounds.base, layout === 'portrait' ? 17.25 : Cam.skyViewHeight(w, h), name);
        assert.equal(Cam.frustumViewHeight(w), w < 700 ? 15 : 18);
    }
    // The look-ahead need, the lean and the air need are monotonic and bounded.
    let previous = 0;
    for (let v = 0; v <= 60; v += 2) {
        const need = Cam.lookAheadViewHeight(v, 0.3, 16 / 9);
        assert.ok(need >= previous);
        previous = need;
        const fraction = Cam.speedFraction(Cam.FRAME_PROFILES.desktop, v);
        assert.ok(fraction >= Cam.FRAME_PROFILES.desktop.band[0] && fraction <= Cam.FRAME_PROFILES.desktop.x);
    }
    assert.equal(Cam.airViewHeight(5, 8), 0, 'a rider under the ground reference asks nothing');
    assert.ok(Cam.airViewHeight(16, 0) > 26, '16 u of clearance asks more than the desktop max');
});

void test('zoom stays inside its bounds on real runs (every layout), and the zoom matches the view height', () => {
    for (const [name, w, h] of SCREENS) {
        const bounds = boundsOf(w, h);
        const state = botRun('les-falaises-roses', 4, w, h);
        let low = Infinity,
            high = 0;
        rideBot(state, 'tricks', 40, (s) => {
            const frame = s.cameraFrame!,
                height = view(s).height;
            low = Math.min(low, height);
            high = Math.max(high, height);
            assert.ok(Math.abs(height - frame.viewHeight) < 1e-3, `${name}: ${height} vs ${frame.viewHeight}`);
            assert.ok(frame.layout === Cam.layoutClass(w, h));
        });
        assert.ok(low >= bounds.base - 1e-6, `${name}: ${low}`);
        // V6 (ISS-043): only the big-air need may pass max × VIEW_OVERSHOOT, up to
        // airViewCap, and never below the readability floor it did not already break.
        const cap = Cam.airViewCap(bounds, h);
        assert.ok(high <= cap + 1e-6, `${name}: ${high} > ${cap}`);
        assert.ok(
            cap === bounds.max * Cam.VIEW_OVERSHOOT || h / cap >= Cam.AIR_MIN_PX_PER_UNIT - 1e-9,
            `${name}: ${h / cap} px/u`
        );
        assert.ok(cap <= bounds.max * Cam.AIR_OVERSHOOT + 1e-9);
        assert.ok(high > bounds.base + 0.5, `${name}: the zoom is actually used (${high})`);
    }
});

void test('damping: speed wobble and bumps never make the frame breathe; the follow settles without oscillating', () => {
    const bumpy = syntheticLevel({ height: (x) => 0.6 * Math.sin(x * 0.7) + 0.3 * Math.sin(x * 1.9) });
    for (const [name, w, h] of SCREENS) {
        const state = scriptedState(bumpy, w, h);
        Cam.snapCameraToSpawn(state);
        let low = Infinity,
            high = -Infinity,
            step = 0,
            last = state.cameraFrame!.viewHeight;
        // ±3 u/s at 1 Hz + ±1.5 u/s at 2.7 Hz around 24 u/s (pumping over bumps).
        rideScripted(
            state,
            30,
            (t) => 24 + 3 * Math.sin(2 * Math.PI * t) + 1.5 * Math.sin(2 * Math.PI * 2.7 * t),
            (s, t) => {
                const height = s.cameraFrame!.viewHeight;
                step = Math.max(step, Math.abs(height - last));
                last = height;
                if (t > 12) {
                    low = Math.min(low, height);
                    high = Math.max(high, height);
                }
            }
        );
        assert.ok(high - low < 0.05, `${name}: view height breathes ${high - low}`);
        assert.ok(step < 0.2, `${name}: max step ${step}`);
    }
    // Flat, constant speed: the pose converges monotonically (no ringing).
    const flat = scriptedState(syntheticLevel(), ...DESKTOP);
    Cam.snapCameraToSpawn(flat);
    const offsets: number[] = [];
    rideScripted(flat, 10, 30, (s) => offsets.push(s.camera!.position.x - s.x));
    let reversals = 0;
    for (let i = 2; i < offsets.length; i++) {
        const a = offsets[i - 1] - offsets[i - 2],
            b = offsets[i] - offsets[i - 1];
        if (a * b < 0 && Math.abs(b) > 1e-4) reversals++;
    }
    assert.equal(reversals, 0);
    assert.ok(Math.abs(offsets.at(-1)! - offsets.at(-2)!) < 1e-3);
    // Real runs holding over bumpy seeded terrain (no intentional jumps).
    for (const [w, h] of [DESKTOP, PORTRAIT]) {
        let flips = 0,
            seconds = 0,
            jump = 0;
        for (const id of bots.IDS) {
            const state = botRun(id, 3, w, h);
            let direction = 0,
                extreme = state.cameraFrame!.viewHeight,
                last = extreme;
            rideBot(state, 'hold', 60, (s) => {
                const height = s.cameraFrame!.viewHeight;
                seconds += FRAME;
                jump = Math.max(jump, Math.abs(height - last));
                last = height;
                if (direction >= 0 && height < extreme - 0.25) {
                    if (direction > 0) flips++;
                    direction = -1;
                    extreme = height;
                } else if (direction <= 0 && height > extreme + 0.25) {
                    if (direction < 0) flips++;
                    direction = 1;
                    extreme = height;
                } else
                    extreme =
                        direction > 0 ? Math.max(extreme, height) : direction < 0 ? Math.min(extreme, height) : extreme;
            });
        }
        assert.ok(
            (flips / seconds) * 60 <= 6,
            `${w}×${h}: ${((flips / seconds) * 60).toFixed(1)} zoom reversals / min`
        );
        assert.ok(jump < 0.25, `${w}×${h}: view height step ${jump}`);
    }
});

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
                            rider >= Cam.AIR_TOP_HARD - 0.01 && rider <= band[3] + 1e-4,
                            `${name} ${id}: rider y fraction ${rider}`
                        );
                        const fx = v.fx(s.x);
                        assert.ok(
                            fx >= band[0] - 1e-4 && fx <= band[1] + 1e-4,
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
                                const pose = air.poses[i];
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
    assert.ok(
        errors[Math.floor(errors.length * 0.9)] < 0.01,
        `90th percentile ${errors[Math.floor(errors.length * 0.9)]}`
    );
    assert.ok(errors[Math.floor(errors.length / 2)] < 0.002, `median ${errors[Math.floor(errors.length / 2)]}`);
});

// V6 (ISS-043): predictLanding mirrors the runtime air step, so a held
// « plongée » (gravity × DIVE_GRAVITY past a grab tap) is predicted exactly, and
// the mirrored constants cannot drift from Simulation.js.
const hits = (state: BotState) =>
    state.recorded.reduce((n, [name]) => n + (name === 'obstacle:hit' || name === 'wipeout' ? 1 : 0), 0);
void test('ballistic prediction: held plongée dives land where predicted; mirrored dive constants match the runtime', () => {
    assert.equal(Cam.DIVE_GRAVITY, bots.Sim.DIVE_GRAVITY);
    let dives = 0,
        worst = 0;
    for (const id of bots.IDS) {
        const state = botRun(id, 2, ...DESKTOP);
        let prediction: (Landing & { falls: number | undefined; from: number; hits: number }) | null = null,
            dived = false;
        for (let i = 0; i < 120 * 60; i++) {
            if (state.grounded) {
                dived = false;
                const slope = bots.W.gapAt(state.level, state.x) ? 0 : bots.T.terrainSlope(state.level, state.x);
                if (slope < -0.05 && !state.pressed && state.wipeout === 0) {
                    state.pressed = true;
                    state.inputOwner = 'Space';
                } else if (slope >= 0 && state.pressed) {
                    bots.Sim.jump(state);
                    state.pressed = false;
                    state.inputOwner = null;
                }
            } else if (!state.rail && !state.wing && !dived && state.vy < 0) {
                // A late air press (well under DIVE_WINDOW from touchdown): a dive, held to the ground.
                const landing = Cam.predictLanding(state);
                if (landing.valid && landing.t > 0.3 && landing.t < 0.6) {
                    state.pressed = true;
                    state.inputOwner = 'Space';
                    dived = true;
                }
            }
            if (dived && !prediction && state.diving && state.pressed && state.holdTime > 0.2)
                prediction = {
                    ...Cam.predictLanding(state),
                    falls: state.chasmFalls,
                    from: state.x,
                    hits: hits(state),
                };
            bots.Sim.step(state, bots.DT);
            if (state.grounded && prediction) {
                // Rails, rock hits and wipeouts are not ballistic touchdowns.
                const clean = !state.rail && hits(state) === prediction.hits;
                if (clean && state.chasmFalls === prediction.falls) {
                    dives++;
                    worst = Math.max(worst, Math.abs(prediction.x - state.x));
                }
                prediction = null;
                state.pressed = false;
                state.inputOwner = null;
            }
        }
    }
    console.log(`V6 plongée: ${dives} held dives, worst landing error ${worst.toFixed(3)} u`);
    assert.ok(dives >= 20, `${dives} held dives`);
    // One runtime step at ≤ 52 u/s is 0.43 u: the dive landing is predicted to the step.
    assert.ok(worst <= 0.45, `dive landing error ${worst.toFixed(3)} u`);
});

void test('hazards: seen in frame as early as the zoom bounds allow, telegraphed ≥ 1.2 s ahead at 5..52 u/s', () => {
    for (const [name, w, h] of SCREENS) {
        const layout = Cam.layoutClass(w, h),
            bounds = boundsOf(w, h);
        const band = Cam.FRAME_PROFILES[layout].band;
        const reach = (1 - (band[0] + 0.005)) * bounds.max * (w / h); // best case: rider at the band's left edge
        for (const speed of [5, 8, 12, 20, 28, 34, 40, 46, 52]) {
            const rock = { x0: 2 + speed * 7 + 40, x1: 3 + speed * 7 + 40, kind: 'rock' };
            const state = scriptedState(syntheticLevel({ rocks: [rock] }), w, h);
            Cam.snapCameraToSpawn(state);
            let seen = null as number | null,
                told = null as number | null;
            rideScripted(state, (rock.x0 - 2) / speed + 0.2, speed, (s) => {
                if (s.x >= rock.x0) return;
                const lead = (rock.x0 - s.x) / speed,
                    hazard = s.cameraFrame!.hazard;
                if (seen === null && view(s).right >= rock.x0) seen = lead;
                if (
                    told === null &&
                    ((hazard.kind === 'rock' && hazard.inView) || (hazard.cue && hazard.cueKind === 'rock'))
                )
                    told = lead;
            });
            const expected = Math.min(Cam.LOOK_AHEAD_SECONDS, (0.97 * reach) / speed);
            assert.ok(
                seen! >= expected - FRAME,
                `${name} @${speed}: in frame ${seen?.toFixed(2)} s ahead, expected ≥ ${expected.toFixed(2)}`
            );
            assert.ok(told! >= Cam.LOOK_AHEAD_SECONDS, `${name} @${speed}: telegraphed ${told?.toFixed(2)} s ahead`);
        }
    }
    // Desktop 16:9 shows the full 1.2 s in frame up to ~28 u/s; portrait (ISS-023)
    // now shows ≥ 8 u of route ahead at speed (was ≈ 5 u at 17.25 u / fixed lead).
    const desktop = scriptedState(syntheticLevel(), ...DESKTOP);
    Cam.snapCameraToSpawn(desktop);
    rideScripted(desktop, 8, 28);
    assert.ok((view(desktop).right - desktop.x) / 28 >= Cam.LOOK_AHEAD_SECONDS);
    const portrait = scriptedState(syntheticLevel(), ...PORTRAIT);
    Cam.snapCameraToSpawn(portrait);
    rideScripted(portrait, 8, 30);
    assert.ok(view(portrait).right - portrait.x >= 8, `portrait ahead ${view(portrait).right - portrait.x}`);
});

void test('hazard telegraph on real terrain names real hazards and precedes every rock / chasm', () => {
    const state = botRun('jardins-du-ciel', 5, ...PORTRAIT);
    let told = 0,
        reached = 0,
        lastKind: number | null = null;
    const early = new Map();
    rideBot(state, 'crest', 90, (s) => {
        const hazard = s.cameraFrame!.hazard;
        if (hazard.kind && hazard.kind !== 'deck') {
            assert.ok(bots.W.hazardAt(s.level, hazard.x + 0.02), `hazard at ${hazard.x} exists`);
            if (hazard.inView && !early.has(hazard.x)) early.set(hazard.x, hazard.distance / Math.max(1, s.speed));
            told++;
        }
        if (hazard.cue && hazard.cueKind !== 'deck' && !early.has(hazard.cueX)) {
            assert.ok(bots.W.hazardAt(s.level, hazard.cueX + 0.02), `cued hazard at ${hazard.cueX} exists`);
            early.set(hazard.cueX, hazard.cueSeconds);
        }
        const here = bots.W.hazardAt(s.level, s.x);
        if (here && here.x0 !== lastKind) {
            lastKind = here.x0;
            reached++;
            assert.ok(early.has(here.x0), `hazard at ${here.x0} was telegraphed`);
        }
    });
    assert.ok(told > 0 && reached >= 3, `${reached} hazards reached`);
    // ≥ 1.2 s at the speed of the moment (a rider accelerating on the approach
    // arrives a little sooner).
    for (const [x, seconds] of early) assert.ok(seconds >= 1, `hazard ${x}: ${seconds.toFixed(2)} s`);
});

void test('fork look-ahead still leans the portrait frame toward the ramp (forkLook(x, course))', async () => {
    const { readFile } = await import('node:fs/promises');
    const raw = JSON.parse(
        await readFile(
            new URL('../../../MudBlazorWebAppJeremyEtu/App_Data/journey-levels/aube-des-dunes.json', import.meta.url),
            'utf8'
        )
    );
    const state = scriptedState(
        {
            ...raw,
            plan: { height: (x) => bots.T.terrainHeight(raw, x), actPlan: (act) => bots.W.legacyLayout(raw, act) },
        },
        ...PORTRAIT
    );
    state.x = 20;
    Cam.snapCameraToSpawn(state);
    rideScripted(state, (50 - 20) / 10, 10);
    assert.ok(Cam.forkLook(state.x, raw) > 0.99);
    assert.ok(
        Math.abs(view(state).fx(state.x) - Cam.FRAME_PROFILES.portrait.forkX) < 0.02,
        `fx ${view(state).fx(state.x)}`
    );
    // The skyway ramp (fork start, x 62) is on screen ≥ 8 u before it (ISS-023: a faint edge line at 1.7 u of lead).
    rideScripted(state, (62 - 8 - state.x) / 10, 10);
    assert.ok(view(state).right >= 62, `right edge ${view(state).right} at x ${state.x}`);
    assert.equal(Cam.forkLook(100, syntheticLevel() as unknown as CourseSource), 0, 'no fork in the act: no lean');
});

function stormRun(w: number, h: number, reducedMotion: ReducedMotionMode) {
    const state = botRun('aube-des-dunes', 3, w, h, { storm: true, reducedMotion });
    const log = { offset: 0, punch: 0, lastChance: 0, wall: 0, storm: 0 };
    const result = rideBot(state, 'passive', 400, (s) => {
        const frame = s.cameraFrame!;
        log.offset = Math.max(log.offset, Math.hypot(frame.offX, frame.offY));
        log.punch = Math.max(log.punch, frame.punch);
        log.storm = Math.max(log.storm, frame.storm);
        if (s.storm!.lastChance) {
            log.lastChance++;
            if (s.storm!.x >= view(s).left) log.wall++;
        }
    });
    return { state, log, result };
}

void test('storm framing: danger backs off to show the wall, last chance punches and shakes; reduced motion disables both', () => {
    const moving = stormRun(...DESKTOP, 'off');
    assert.ok(moving.result.caughtAt! > 0, 'the passive rider is caught');
    assert.ok(moving.log.storm > 0.9 && moving.log.lastChance > 60);
    assert.equal(moving.log.wall, moving.log.lastChance, 'desktop: the wall is on screen for the whole last chance');
    assert.ok(
        moving.log.punch > 0.04 && moving.log.offset > 0.05 && moving.log.offset < 0.25,
        JSON.stringify(moving.log)
    );
    const still = stormRun(...DESKTOP, 'on');
    assert.equal(still.log.offset, 0, 'reduced motion: no shake, no kick');
    assert.equal(still.log.punch, 0, 'reduced motion: no zoom punch');
    assert.equal(still.log.wall, still.log.lastChance, 'the framing itself (slow) stays');
    // Shake helper is bounded by its amplitude.
    const out = { x: 0, y: 0 };
    for (let t = 0; t < 3; t += 0.01) {
        Cam.shakeOffset(t, 0.1, out);
        assert.ok(Math.abs(out.x) <= 0.1 + 1e-9 && Math.abs(out.y) <= 0.1 + 1e-9);
    }
});

void test('storm catch: the camera holds for the engulf, then eases (slowly) to the results pose', () => {
    for (const reducedMotion of ['off', 'on'] as const) {
        const { state } = stormRun(...DESKTOP, reducedMotion);
        const frame = state.cameraFrame!;
        const baseX = state.camera!.position.x - frame.offX,
            baseY = state.camera!.position.y - frame.offY;
        state.playing = false; // Journey.razor.js endRun('storm')
        state.finished = true;
        state.stage!.parentElement!.dataset.screen = 'results';
        let held = 0;
        for (let i = 0; i < 150; i++) {
            Cam.followRider(state, FRAME, 0);
            if (Math.abs(state.camera!.position.x - baseX) < 1e-9 && Math.abs(state.camera!.position.y - baseY) < 1e-9)
                held++;
        }
        assert.ok(held >= Math.floor(Cam.STORM_HOLD / FRAME) - 1, `${reducedMotion}: held ${held} frames`);
        assert.ok(held < 150, 'then the results blend starts');
    }
});

void test('chasm respawn: a fast ease instead of a cut (reduced motion: a cut); no landing kick from the teleport', () => {
    for (const [w, h] of [DESKTOP, PORTRAIT])
        for (const reducedMotion of ['off', 'on'] as const) {
            const probe = botRun('aube-des-dunes', 7, w, h);
            let gap = null;
            for (let act = 2; act < 40 && !gap; act++)
                gap = bots.W.actLayout(probe.level!, act)!.gaps.find((g) => g.x1 - g.x0 >= 8) ?? null;
            assert.ok(gap, 'a real chasm');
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
            let steps = 0,
                fellAt = -1,
                frames = 0,
                biggest = 0,
                settledAt = -1,
                px = state.camera!.position.x,
                py = state.camera!.position.y;
            for (let i = 0; i < 120 * 12 && state.x < gap.x1 + 25; i++) {
                const before = state.chasmFalls;
                bots.Sim.step(state, bots.DT);
                if (state.chasmFalls > before) fellAt = frames + 1;
                if (++steps % 2) continue;
                Cam.followRider(state, FRAME, FRAME);
                frames++;
                const move = Math.hypot(state.camera!.position.x - px, state.camera!.position.y - py);
                px = state.camera!.position.x;
                py = state.camera!.position.y;
                if (fellAt > 0 && frames - fellAt < 60) {
                    biggest = Math.max(biggest, move);
                    if (settledAt < 0 && state.cameraFrame!.respawnT >= 1) settledAt = frames - fellAt;
                    assert.equal(state.cameraFrame!.kick, 0, 'the respawn is not a landing');
                }
            }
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

void test('menus and photo mode: the zoom eases back to rest, previews reset, photo exit keeps the pose', () => {
    const state = scriptedState(syntheticLevel(), ...DESKTOP);
    Cam.snapCameraToSpawn(state);
    rideScripted(state, 6, 40);
    const zoomed = state.cameraFrame!.viewHeight;
    assert.ok(zoomed > 24);
    // Photo: entry / restore keep the zoomed pose; the follow resumes from it.
    const pose = { x: state.camera!.position.x, y: state.camera!.position.y, zoom: state.camera!.zoom };
    state.camera!.zoom = 1.6;
    Cam.restoreCameraPose(state, pose);
    assert.ok(Math.abs(state.cameraFrame!.viewHeight - zoomed) < 1e-9 && state.camera!.zoom === pose.zoom);
    // Results: eases toward the resting frustum (zoom 1), a cut with reduced motion.
    state.playing = false;
    state.finished = true;
    state.stage!.parentElement!.dataset.screen = 'results';
    Cam.followRider(state, FRAME, 0);
    assert.ok(state.cameraFrame!.viewHeight < zoomed && state.cameraFrame!.viewHeight > 18);
    for (let i = 0; i < 400; i++) Cam.followRider(state, FRAME, 0);
    assert.equal(state.camera!.zoom, 1);
    const still = scriptedState(syntheticLevel(), ...DESKTOP, 'on');
    Cam.snapCameraToSpawn(still);
    rideScripted(still, 6, 40);
    still.playing = false;
    still.finished = true;
    still.stage!.parentElement!.dataset.screen = 'results';
    Cam.followRider(still, FRAME, 0);
    assert.equal(still.camera!.zoom, 1, 'reduced motion: a cut');
    Cam.frameLevelPreview(state);
    assert.deepEqual([state.camera!.zoom, state.camera!.position.x, state.camera!.position.y], [1, 9, 7]);
    assert.equal(state.cameraFrame!.offX, 0);
});

void test('sky plane, parallax strips and sun shadow cover the view at every zoom', () => {
    for (const [name, w, h] of [...SCREENS, ['superwide 3840×1080', 3840, 1080]] as ScreenSpec[]) {
        const camera = fakeCamera(w, h),
            bounds = boundsOf(w, h),
            frustum = camera.top - camera.bottom;
        // Rest: exactly the historical Environment.resize size (portrait 17.25 u).
        const rest = skyPlaneScale(camera.left, camera.right, camera.top, camera.bottom, frustum / bounds.base);
        assert.ok(
            Math.abs(rest.y - bounds.base / 2) < 1e-9 && Math.abs(rest.x - (bounds.base * w) / h / 2) < 1e-9,
            name
        );
        for (const height of [
            bounds.base,
            bounds.max,
            bounds.max * Cam.VIEW_OVERSHOOT,
            Cam.airViewCap(bounds, h),
            bounds.base / Cam.PHOTO_ZOOM_MAX,
        ]) {
            const zoom = frustum / height;
            const sky = skyPlaneScale(camera.left, camera.right, camera.top, camera.bottom, zoom);
            assert.ok(sky.y * 2 >= height - 1e-9 && sky.x * 2 >= (height * w) / h - 1e-9, `${name}: sky at ${height}`);
            const half = shadowHalfWidth((height * w) / h);
            assert.ok(half >= SHADOW_HALF_WIDTH[0] && half <= SHADOW_HALF_WIDTH[1]);
            for (const factor of PARALLAX_FACTORS)
                for (const x of [0, 137.5, 5000.25]) {
                    const left = camera.left / zoom,
                        right = camera.right / zoom;
                    const layout = parallaxLayout(x, left, right, factor);
                    assert.ok(layout.count <= PARALLAX_TILES);
                    // Strip [offset, offset + count·tile) covers the view [x + left, x + right].
                    assert.ok(
                        layout.offset <= x + left + 1e-6 &&
                            layout.offset + layout.count * PARALLAX_TILE >= x + right - 1e-6,
                        `${name}: parallax ${factor} at zoom ${zoom.toFixed(2)}`
                    );
                }
        }
    }
    assert.equal(shadowHalfWidth(32), 18, 'rest: the historical ±18');
});

void test('camera frame is reset per run: snap clears storm, kick, respawn and filters', () => {
    const state = scriptedState(syntheticLevel(), ...PORTRAIT);
    attach(state, ...PORTRAIT);
    Cam.snapCameraToSpawn(state);
    Object.assign(state.cameraFrame!, { storm: 1, shake: 1, punch: 0.05, kick: -0.3, respawnT: 0.2, caughtTime: 1 });
    state.speed = 30;
    Cam.snapCameraToSpawn(state);
    const frame = state.cameraFrame!;
    assert.deepEqual(
        [frame.storm, frame.shake, frame.punch, frame.kick, frame.respawnT, frame.caughtTime, frame.speed],
        [0, 0, 0, 0, 1, 0, 30]
    );
    assert.ok(frame.viewHeight >= 17.25 && frame.viewHeight <= 23);
});

// ---------------------------------------------------------------- V6 (ISS-036, ISS-041)
const Rules = await import('../../Scripts/journey/VfxRules.ts');
const { STORM } = await import('../../Scripts/journey/Storm.ts');
const BODY_LAYER = Rules.STORM_LAYERS.find((layer) => layer.name === 'body');

// A scripted rider with a storm held `gap` u behind it (danger = 1 − gap / 120).
function stormHeld(
    w: number,
    h: number,
    danger: number,
    speed: number,
    { active = true, seconds = 6 }: { active?: boolean; seconds?: number } = {}
) {
    const state = scriptedState(syntheticLevel(), w, h);
    const gap = (1 - danger) * STORM.dangerRange;
    state.storm = {
        enabled: true,
        active,
        caught: false,
        x: state.x - gap,
        gap,
        danger,
        lastChance: gap <= STORM.lastChanceGap,
        speed: speed,
        params: STORM,
    } as unknown as RigState['storm'];
    Cam.snapCameraToSpawn(state);
    rideScripted(state, seconds, speed, (s) => {
        s.storm!.x = s.x - gap;
    });
    return state;
}

// Storm presence (CSS px from the left edge): the true wall body (density edge +
// its reach) and the StormFx plume's density-0.5 edge, as StormFx computes it.
function presence(state: RigState) {
    const v = view(state),
        px = state.stage!.clientWidth / v.width;
    const wall = Math.max(0, state.storm!.x + Rules.stormLayerExtent(BODY_LAYER!) - v.left) * px;
    const plume = Rules.stormPlume(
        Rules.stormDanger(state.storm),
        state.cameraFrame!.layout,
        v.width,
        state.x - v.left
    );
    return {
        wall,
        plume: plume.strength > 0.5 ? Math.max(0, plume.edge) * px : 0,
        total: Math.max(wall, plume.strength > 0.5 ? plume.edge * px : 0),
        fx: v.fx(state.x),
        ahead: v.right - state.x,
        plumeData: plume,
        px,
    };
}

void test('V6 storm in portrait (ISS-036): danger shifts the rider right (more than desktop), the storm reads ≥ N px, look-ahead kept', () => {
    const rows = [];
    const screens: ScreenSpec[] = [
        ['portrait 390×844', 390, 844],
        ['portrait 360×800', 360, 800],
        ['compact 844×390', 844, 390],
        ['desktop 1280×720', 1280, 720],
    ];
    for (const [name, w, h] of screens) {
        const layout = Cam.layoutClass(w, h);
        for (const speed of [12, 24]) {
            const calm = stormHeld(w, h, 0.3, speed);
            const base = view(calm).fx(calm.x);
            for (const danger of [0.6, 0.9]) {
                const state = stormHeld(w, h, danger, speed);
                const p = presence(state);
                rows.push(
                    `${name} @${speed} d${danger}: rider x ${base.toFixed(3)}→${p.fx.toFixed(3)}, wall ${p.wall.toFixed(0)} px, plume ${p.plume.toFixed(0)} px, ahead ${p.ahead.toFixed(1)} u`
                );
                const band = Cam.FRAME_PROFILES[layout].band;
                assert.ok(p.fx <= band[1] - 0.03 + 1e-6, `${name}: rider stays in its band (${p.fx})`);
                if (layout === 'portrait') {
                    // Thresholds (× the stage width): V5 showed 0 px of storm here at d .6
                    // and 0 px of wall at d .9 (the front 12 u behind, ≈ 8 u off screen).
                    assert.ok(
                        p.total >= (danger < 0.8 ? 0.11 : 0.26) * w,
                        `${name} @${speed} d${danger}: storm ${p.total.toFixed(0)} px`
                    );
                    assert.ok(p.fx - base >= (danger < 0.8 ? 0.01 : 0.15), `${name}: shift ${p.fx - base}`);
                    // Look-ahead cost ≤ 18 % (and ≥ 6.8 u of route ahead).
                    const calmAhead = view(calm).right - calm.x;
                    assert.ok(
                        p.ahead >= Math.max(6.8, 0.82 * calmAhead),
                        `${name} @${speed} d${danger}: ${p.ahead.toFixed(2)} u ahead (calm ${calmAhead.toFixed(2)})`
                    );
                    // The plume's front quad (in front of the rider) ends ≥ frontClear left of it.
                    assert.ok(
                        p.plumeData.front.strength === 0 ||
                            p.plumeData.front.extent <= state.x - view(state).left - Rules.STORM_PLUME.frontClear + 1e-9
                    );
                } else {
                    assert.ok(
                        p.total >= (danger < 0.8 ? 0.08 : 0.15) * w,
                        `${name} @${speed} d${danger}: storm ${p.total.toFixed(0)} px`
                    );
                }
            }
        }
    }
    // Portrait leans further than desktop at the same danger.
    const portrait = stormHeld(390, 844, 0.9, 24),
        desk = stormHeld(1280, 720, 0.9, 24);
    const portraitCalm = stormHeld(390, 844, 0.3, 24),
        deskCalm = stormHeld(1280, 720, 0.3, 24);
    const dp = view(portrait).fx(portrait.x) - view(portraitCalm).fx(portraitCalm.x);
    const dd = view(desk).fx(desk.x) - view(deskCalm).fx(deskCalm.x);
    assert.ok(dp > dd + 0.03, `portrait shift ${dp.toFixed(3)} vs desktop ${dd.toFixed(3)}`);
    // Desktop last chance is unchanged: the real wall is on screen.
    assert.ok(presence(desk).wall > 0, 'desktop: the wall itself shows at last chance');
    console.log(`V6 storm presence:\n  ${rows.join('\n  ')}`);
});

void test('V6 grace period (storm.active false) reads as danger 0 for the framing', () => {
    for (const [w, h] of [PORTRAIT, DESKTOP]) {
        const calm = stormHeld(w, h, 0.3, 20);
        const grace = stormHeld(w, h, 0.95, 20, { active: false });
        assert.equal(grace.cameraFrame!.storm, 0);
        assert.equal(grace.cameraFrame!.punch, 0);
        assert.ok(Math.abs(view(grace).fx(grace.x) - view(calm).fx(calm.x)) < 1e-6);
        assert.ok(Math.abs(grace.cameraFrame!.viewHeight - calm.cameraFrame!.viewHeight) < 1e-6);
    }
});

const Scenery = await import('../../Scripts/journey/Scenery.ts');
interface FakeNode {
    name: string;
    userData: Record<string, unknown>;
    rotation: { x: number; y: number; z: number };
    position: { x: number; y: number; z: number; set(x: number, y: number, z: number): void };
    scale: { s?: number; set(): void; setScalar(s: number): void };
}
function fakeAssets(): JourneyAssets {
    const node = (name: string) => ({
        name,
        clone(): FakeNode {
            return {
                name,
                userData: {},
                position: {
                    x: 0,
                    y: 0,
                    z: 0,
                    set(x, y, z) {
                        this.x = x;
                        this.y = y;
                        this.z = z;
                    },
                },
                scale: {
                    set() {},
                    setScalar(s) {
                        this.s = s;
                    },
                },
                rotation: { x: 0, y: 0, z: 0 },
            };
        },
    });
    return { scenery: { getObjectByName: node }, landscape: { getObjectByName: node } } as unknown as JourneyAssets;
}
const balloonOf = (chunk: Object3D) =>
    (chunk.userData.scenery as Group).children.find((child) => child.name === 'DesertBalloon');
// Balloon envelope top as a fraction of the view height from the top (pitch
// and depth included), and whether its ±1.3 u envelope is horizontally in view.
function balloonFraction(camera: OrthographicCamera, balloon: Object3D) {
    const q = camera.quaternion,
        upY = 1 - 2 * (q.x * q.x + q.z * q.z),
        upZ = 2 * (q.y * q.z + q.w * q.x);
    const height = (camera.top - camera.bottom) / camera.zoom;
    const s =
        (balloon.position.y + balloon.userData.top - camera.position.y) * upY +
        (balloon.position.z - camera.position.z) * upZ;
    return 0.5 - s / height;
}
const inView = (camera: OrthographicCamera, x: number) =>
    x + 1.3 > camera.position.x + camera.left / camera.zoom && x - 1.3 < camera.position.x + camera.right / camera.zoom;

void test('V6 dunes balloon (ISS-041): smaller, lower, and its envelope never leaves the top of the frame at any zoom', () => {
    const level = bots.T.seededLevel(bots.RAW['aube-des-dunes'], 3, 'libre') as JourneyLevel;
    const heightAt = (x: number) => bots.T.terrainHeight(level, x);
    const assets = fakeAssets();
    const chunks = new Map<number, Object3D>();
    const chunkAt = (act: number): Object3D => {
        if (!chunks.has(act)) {
            const group = Scenery.createSceneryChunk(level, act * 240, act * 240 + 48, heightAt, assets, {
                parallaxMeshes: true,
            });
            chunks.set(act, { userData: { scenery: group } } as unknown as Object3D);
        }
        return chunks.get(act)!;
    };
    const first = balloonOf(chunkAt(1))!;
    assert.ok(first, 'act hero balloon');
    assert.equal(first.userData.float, true);
    assert.ok(Math.abs(first.userData.top - Scenery.BALLOON.top * Scenery.BALLOON.scale) < 1e-9);
    // Envelope top over its own ground, before any sky-band lift: ≤ 11 u (was 13.6).
    assert.ok(first.userData.baseY + first.userData.top + Scenery.BALLOON.bob - heightAt(first.position.x) <= 11);
    // Synthetic sweep: every layout's zoom range (rest → max × overshoot, plus a
    // photo-style zoom-in), camera heights ±16 u around the balloon, bob phases.
    for (const [name, w, h] of SCREENS) {
        const camera = fakeCamera(w, h) as unknown as OrthographicCamera,
            bounds = boundsOf(w, h),
            frustum = camera.top - camera.bottom;
        for (const height of [
            bounds.base,
            (bounds.base + bounds.max) / 2,
            bounds.max,
            bounds.max * Cam.VIEW_OVERSHOOT,
            Cam.airViewCap(bounds, h),
        ]) {
            camera.zoom = frustum / height;
            let previousLift = null;
            for (let dy = -16; dy <= 16; dy += 0.25)
                for (const t of [0, 1.3, 2.9]) {
                    camera.position.x = first.position.x;
                    camera.position.y = first.userData.baseY + dy;
                    Scenery.animateScenery([chunkAt(1)], t, camera);
                    const fraction = balloonFraction(camera, first);
                    assert.ok(
                        fraction >= Scenery.BALLOON.margin - 1e-9,
                        `${name} @${height.toFixed(1)} u, dy ${dy}: top at ${fraction.toFixed(3)}`
                    );
                    if (t === 0 && previousLift !== null)
                        assert.ok(
                            Math.abs(first.userData.lift - previousLift) <= 0.25 + 1e-9,
                            'lift is continuous (≤ 1 u per u of camera move)'
                        );
                    if (t === 0) previousLift = first.userData.lift;
                }
        }
    }
    // Photo mode (camera null) keeps the last lift: a photo pan never drags it.
    const kept = first.userData.lift;
    Scenery.animateScenery([chunkAt(1)], 0, null);
    assert.equal(first.userData.lift, kept);
    // Real follow over seeded dunes with big airs, desktop / portrait / compact / ultrawide.
    for (const [w, h] of [DESKTOP, PORTRAIT, [844, 390], [2560, 1080]]) {
        const state = botRun('aube-des-dunes', 3, w, h);
        state.level = level;
        let seen = 0,
            t = 0,
            worst = 1;
        rideBot(state, 'tricks', 60, (s) => {
            t += FRAME;
            const act = Math.floor((s.x + 30) / 240);
            for (const a of [act - 1, act]) {
                if (a < 1) continue;
                const chunk = chunkAt(a);
                Scenery.animateScenery([chunk], t, s.camera as unknown as OrthographicCamera);
                const balloon = balloonOf(chunk);
                if (!balloon || !inView(s.camera as unknown as OrthographicCamera, balloon.position.x)) continue;
                seen++;
                worst = Math.min(worst, balloonFraction(s.camera as unknown as OrthographicCamera, balloon));
            }
        });
        assert.ok(seen > 60, `${w}×${h}: balloon in view on ${seen} frames`);
        assert.ok(
            worst >= Scenery.BALLOON.margin - 1e-9,
            `${w}×${h}: envelope top at ${worst.toFixed(3)} of the height`
        );
    }
});
