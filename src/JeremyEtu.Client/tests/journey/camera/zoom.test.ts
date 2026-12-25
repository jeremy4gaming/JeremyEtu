import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    Cam,
    SCREENS,
    attach,
    bots,
    botRun,
    rideBot,
    rideScripted,
    scriptedState,
    syntheticLevel,
    view,
} from './rig.ts';
import { DESKTOP, FRAME, PORTRAIT, boundsOf } from './helpers.ts';
import { required } from '../../../Scripts/shared/required.ts';
import {
    AIR_MIN_PX_PER_UNIT,
    AIR_OVERSHOOT,
    FRAME_PROFILES,
    MIN_PX_PER_UNIT,
    VIEW_OVERSHOOT,
} from '../../../Scripts/journey/runtime/camera/tuning.ts';
import {
    airViewCap,
    airViewHeight,
    lookAheadViewHeight,
    speedFraction,
} from '../../../Scripts/journey/runtime/camera/framing.ts';
import { TURN } from '../../../Scripts/shared/math.ts';

void test('zoom bounds: base / max per layout, readability floor, frustum and sky base agree', () => {
    assert.deepEqual({ ...boundsOf(...DESKTOP) }, { base: 18, max: 26 });
    assert.deepEqual({ ...boundsOf(...PORTRAIT) }, { base: 17.25, max: 23 });
    for (const [name, w, h] of SCREENS) {
        const layout = Cam.layoutClass(w, h),
            bounds = boundsOf(w, h);
        assert.ok(bounds.max >= bounds.base && bounds.max <= Math.max(26, bounds.base * 1.4), name);
        assert.ok(
            h / bounds.max >= MIN_PX_PER_UNIT - 1e-9 || bounds.max === bounds.base,
            `${name}: ${h / bounds.max} px/u`
        );
        // Resting view = the size of the sky in environment.ts = photo mode's base.
        assert.equal(bounds.base, layout === 'portrait' ? 17.25 : Cam.skyViewHeight(w, h), name);
        assert.equal(Cam.frustumViewHeight(w), w < 700 ? 15 : 18);
    }
    // The look-ahead need, the lean and the air need are monotonic and bounded.
    let previous = 0;
    for (let v = 0; v <= 60; v += 2) {
        const need = lookAheadViewHeight(v, 0.3, 16 / 9);
        assert.ok(need >= previous);
        previous = need;
        const fraction = speedFraction(FRAME_PROFILES.desktop, v);
        assert.ok(
            fraction >= required(FRAME_PROFILES.desktop.band[0], 'desktop band[0]') &&
                fraction <= FRAME_PROFILES.desktop.x
        );
    }
    assert.equal(airViewHeight(5, 8), 0, 'a rider under the ground reference asks nothing');
    assert.ok(airViewHeight(16, 0) > 26, '16 u of clearance asks more than the desktop max');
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
        // Only the big-air need may pass max × VIEW_OVERSHOOT, up to
        // airViewCap, and never below the readability floor it did not already break.
        const cap = airViewCap(bounds, h);
        assert.ok(high <= cap + 1e-6, `${name}: ${high} > ${cap}`);
        assert.ok(
            cap === bounds.max * VIEW_OVERSHOOT || h / cap >= AIR_MIN_PX_PER_UNIT - 1e-9,
            `${name}: ${h / cap} px/u`
        );
        assert.ok(cap <= bounds.max * AIR_OVERSHOOT + 1e-9);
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
            (t) => 24 + 3 * Math.sin(TURN * t) + 1.5 * Math.sin(TURN * 2.7 * t),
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
    const at = (index: number) => required(offsets[index], `offsets[${index}]`);
    let reversals = 0;
    for (let i = 2; i < offsets.length; i++) {
        const a = at(i - 1) - at(i - 2),
            b = at(i) - at(i - 1);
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
    state.stage!.parentElement!.dataset['screen'] = 'results';
    Cam.followRider(state, FRAME, 0);
    assert.ok(state.cameraFrame!.viewHeight < zoomed && state.cameraFrame!.viewHeight > 18);
    for (let i = 0; i < 400; i++) Cam.followRider(state, FRAME, 0);
    assert.equal(state.camera!.zoom, 1);
    const still = scriptedState(syntheticLevel(), ...DESKTOP, 'on');
    Cam.snapCameraToSpawn(still);
    rideScripted(still, 6, 40);
    still.playing = false;
    still.finished = true;
    still.stage!.parentElement!.dataset['screen'] = 'results';
    Cam.followRider(still, FRAME, 0);
    assert.equal(still.camera!.zoom, 1, 'reduced motion: a cut');
    Cam.frameLevelPreview(state);
    assert.deepEqual([state.camera!.zoom, state.camera!.position.x, state.camera!.position.y], [1, 9, 7]);
    assert.equal(state.cameraFrame!.offX, 0);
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
