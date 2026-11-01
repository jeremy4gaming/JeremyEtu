import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import type { CameraState } from '../../Scripts/journey/runtime/Camera.ts';
import type { JourneyState } from '../../Scripts/journey/runtime/State.ts';
import { required } from '../../Scripts/shared/required.ts';

// Camera.js imports three from the browser import map: a tiny stub is enough for
// its pure helpers (cameraMode, titleDrift, profiles).
const threeStub = `
export const MathUtils = {
    clamp: (v, a, b) => Math.max(a, Math.min(b, v)),
    lerp: (a, b, t) => a + (b - a) * t,
    smoothstep: (x, a, b) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
};
export class OrthographicCamera {}`;
registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier === 'three/webgpu')
            return { url: `data:text/javascript,${encodeURIComponent(threeStub)}`, shortCircuit: true };
        return nextResolve(specifier, context);
    },
});
const {
    cameraMode,
    titleDrift,
    TITLE_DRIFT,
    MENU_PROFILES,
    FRAME_PROFILES,
    airFraming,
    AIR_FRAME_CLEARANCE,
    SPEED_LEAN_MAX,
    speedFraction,
    viewBounds,
    frustumViewHeight,
    layoutClass: cameraLayout,
    skyViewHeight: restingSky,
} = await import('../../Scripts/journey/runtime/Camera.ts');

const AIR_CLEARANCE_LOW = required(AIR_FRAME_CLEARANCE[0], 'AIR_FRAME_CLEARANCE[0]');

// Horizons 3.0 Flow V1: big airs frame the rider higher in its band (more landing
// visible); grounded and low hops keep the profile framing.
void test('flow camera: air framing eases toward the band top with clearance, stays inside the band', () => {
    const track = { terrainHeight: () => 0, pathHeight: () => 0 };
    const frame = (fields: Partial<Pick<CameraState, 'grounded' | 'y' | 'x' | 'track'>>) =>
        fields as unknown as CameraState;
    for (const profile of Object.values(FRAME_PROFILES)) {
        assert.equal(airFraming(frame({ grounded: true, y: 30, x: 0, track }), profile), profile.y);
        assert.equal(airFraming(frame({ grounded: false, y: AIR_CLEARANCE_LOW, x: 0, track }), profile), profile.y);
        let previous = profile.y;
        for (let y = AIR_CLEARANCE_LOW; y <= 20; y += 0.5) {
            const fraction = airFraming(frame({ grounded: false, y, x: 0, track }), profile);
            assert.ok(
                fraction <= previous + 1e-12 && fraction >= required(profile.band[2], 'profile band[2]') - 0.08,
                `${y}: ${fraction}`
            );
            previous = fraction;
        }
        assert.ok(previous < profile.y - 0.1, 'high air shows clearly more ground below');
    }
    assert.ok(SPEED_LEAN_MAX > 0.04 && SPEED_LEAN_MAX <= 0.08);
});

// Horizons 3.0 Flow V4 (CameraAgent): the speed lean is a rider x-fraction shift
// inside the band; the resting view (photo / sky base) is unchanged per layout
// and only the play follow zooms out from it (tests/journey/journey-camera-zoom.test.ts).
void test('flow V4 camera: lean stays in the band, resting view heights unchanged', () => {
    for (const profile of Object.values(FRAME_PROFILES)) {
        assert.equal(speedFraction(profile, 0), profile.x);
        for (let speed = 0; speed <= 60; speed += 4) {
            const fraction = speedFraction(profile, speed);
            assert.ok(
                fraction <= profile.x && fraction >= required(profile.band[0], 'profile band[0]'),
                `${speed}: ${fraction}`
            );
        }
        assert.ok(profile.x - speedFraction(profile, 40) <= SPEED_LEAN_MAX + 1e-12);
    }
    const sizes: [number, number][] = [
        [1280, 720],
        [1920, 1080],
        [844, 390],
        [667, 375],
        [390, 844],
        [360, 800],
        [768, 1024],
    ];
    for (const [w, h] of sizes) {
        const bounds = viewBounds(cameraLayout(w, h), frustumViewHeight(w), h);
        assert.equal(bounds.base, restingSky(w, h), `${w}×${h}`);
        assert.ok(bounds.max > bounds.base, `${w}×${h} zooms out at speed`);
    }
});

void test('R2 camera: title drift is slow and bounded; mode follows the run and data-screen', () => {
    assert.ok(TITLE_DRIFT.periodX >= 10 && TITLE_DRIFT.periodY >= 10);
    let maxX = 0,
        maxY = 0;
    for (let t = 0; t < 60; t += 0.05) {
        const d = titleDrift(t);
        maxX = Math.max(maxX, Math.abs(d.x));
        maxY = Math.max(maxY, Math.abs(d.y));
    }
    assert.ok(maxX <= TITLE_DRIFT.ax + 1e-9 && maxY <= TITLE_DRIFT.ay + 1e-9);
    const dataset = { screen: 'title' };
    const state = { playing: false, finished: false, stage: { parentElement: { dataset } } } as unknown as CameraState;
    assert.equal(cameraMode(state), 'title');
    dataset.screen = 'collection';
    assert.equal(cameraMode(state), 'title');
    dataset.screen = 'results';
    assert.equal(cameraMode(state), 'results');
    state.playing = true;
    assert.equal(cameraMode(state), 'follow');
    for (const profile of Object.values(MENU_PROFILES))
        assert.ok(profile.x > profile.cover, 'rider composed outside the sheet');
});

void test('R2b camera: premise frames like the title, the Voyage ending like the results', () => {
    const dataset = { screen: 'premise' };
    const state = { playing: false, finished: false, stage: { parentElement: { dataset } } } as unknown as CameraState;
    assert.equal(cameraMode(state), 'title');
    dataset.screen = 'ending';
    assert.equal(cameraMode(state), 'results');
});

// ---------------------------------------------------------------- R3 photo mode (UiAgent)
const { photoLimits, clampPhotoView, zoomPhotoView, loadedRange, skyViewHeight, PHOTO_PAN, PHOTO_ZOOM_MAX } =
    await import('../../Scripts/journey/runtime/Camera.ts');
const { photoFileName, canEnterPhoto, gradeById } = await import('../../Scripts/journey/runtime/PhotoMode.ts');

void test('photo limits: pan ±PHOTO_PAN around the entry view, cut to the streamed chunks, zoom in only', () => {
    const frustum = { width: 32, height: 18 };
    const entry = { x: 200, y: 6, zoom: 1 };
    const loaded = loadedRange([2, 3, 4, 5, 6], 48);
    assert.deepEqual(loaded, { min: 96, max: 336 });
    const limits = photoLimits(entry, frustum, skyViewHeight(1280, 720), loaded);
    assert.equal(limits.minZoom, 1, 'desktop: the sky plane forbids zooming out');
    assert.equal(limits.maxZoom, PHOTO_ZOOM_MAX);
    assert.equal(limits.left, 200 - 16 - PHOTO_PAN.x);
    assert.equal(limits.top, 6 + 9 + PHOTO_PAN.y);
    const view = clampPhotoView({ x: 1e4, y: -1e4, zoom: 0.2 }, limits, frustum);
    assert.deepEqual(view, { x: 200 + PHOTO_PAN.x, y: 6 - PHOTO_PAN.y, zoom: 1 });
    // Zoomed in, the whole grown rectangle is reachable but never exceeded.
    const zoomed = clampPhotoView({ x: 1e4, y: 0, zoom: 2 }, limits, frustum);
    assert.equal(zoomed.x + frustum.width / 4, limits.right);
    // Portrait: the play zoom (15 / 17.25) is already the sky limit.
    const portrait = photoLimits(
        { x: 200, y: 6, zoom: 15 / 17.25 },
        { width: 8, height: 15 },
        skyViewHeight(390, 844),
        loaded
    );
    assert.ok(Math.abs(portrait.minZoom - 15 / 17.25) < 1e-9);
});

void test('photo limits never pan past unbuilt terrain, but keep what the entry view already showed', () => {
    const frustum = { width: 32, height: 18 };
    // Spawn: the play frame shows x < 0 (no chunk there); panning left adds nothing.
    const spawn = photoLimits({ x: 7, y: 6, zoom: 1 }, frustum, 18, loadedRange([0, 1, 2], 48));
    assert.equal(spawn.left, 7 - 16);
    assert.equal(clampPhotoView({ x: -50, y: 6, zoom: 1 }, spawn, frustum).x, 7);
    // Near the streamed edge: the right bound stops at the last chunk.
    const edge = photoLimits({ x: 128, y: 6, zoom: 1 }, frustum, 18, loadedRange([0, 1, 2], 48));
    assert.equal(edge.right, 144);
    assert.equal(clampPhotoView({ x: 999, y: 6, zoom: 1 }, edge, frustum).x, 128);
    assert.equal(loadedRange([], 48), null);
});

void test('zoom about a focus point keeps that point under the cursor and respects the limits', () => {
    const frustum = { width: 32, height: 18 };
    const limits = photoLimits({ x: 200, y: 6, zoom: 1 }, frustum, 18, null);
    const view = zoomPhotoView({ x: 200, y: 6, zoom: 1 }, 2, limits, frustum, 204, 8);
    assert.equal(view.zoom, 2);
    assert.equal(view.x, 202);
    assert.equal(view.y, 7);
    assert.equal(zoomPhotoView(view, 100, limits, frustum).zoom, PHOTO_ZOOM_MAX);
    assert.equal(zoomPhotoView(view, 0.001, limits, frustum).zoom, 1);
});

void test('photo file name, entry guard and grade fallback', () => {
    const date = new Date(2026, 8, 5, 7, 3, 9);
    assert.equal(photoFileName('aube-des-dunes', date), 'horizons-aube-des-dunes-20260905-070309.png');
    assert.equal(photoFileName('Canyon Éclaté!', date), 'horizons-canyon-eclate-20260905-070309.png');
    assert.equal(photoFileName(null, date), 'horizons-voyage-20260905-070309.png');
    const ready = {
        playing: true,
        userPaused: true,
        finished: false,
        level: {},
        camera: {},
        renderer: {},
        stage: {},
    } as unknown as JourneyState;
    assert.equal(canEnterPhoto(ready), true);
    assert.equal(canEnterPhoto({ ...ready, userPaused: false }), false, 'only from pause');
    assert.equal(canEnterPhoto({ ...ready, finished: true }), false);
    assert.equal(gradeById('nope').id, 'naturelle');
});

void test('photo mode camera: cameraMode reports photo only while active', () => {
    const photo = { active: true, view: { x: 0, y: 0, zoom: 1 } };
    const state = { playing: true, photo } as unknown as CameraState;
    assert.equal(cameraMode(state), 'photo');
    photo.active = false;
    assert.equal(cameraMode(state), 'follow');
});
