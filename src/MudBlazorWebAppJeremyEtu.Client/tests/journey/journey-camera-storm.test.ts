import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReducedMotionMode } from '../../Scripts/journey/runtime/Settings.ts';
import { required } from '../../Scripts/shared/required.ts';
import { Cam, botRun, rideBot, rideScripted, scriptedState, syntheticLevel, view } from './journey-camera-rig.ts';
import type { RigState, ScreenSpec } from './journey-camera-rig.ts';
import { DESKTOP, FRAME, PORTRAIT } from './journey-camera-helpers.ts';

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
        state.stage!.parentElement!.dataset['screen'] = 'results';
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
                assert.ok(
                    p.fx <= required(band[1], 'band[1]') - 0.03 + 1e-6,
                    `${name}: rider stays in its band (${p.fx})`
                );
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
