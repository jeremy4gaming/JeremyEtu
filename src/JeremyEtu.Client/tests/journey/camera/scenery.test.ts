import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { JourneyAssets } from '../../../Scripts/journey/assets.ts';
import type { JourneyLevel } from '../../../Scripts/journey/runtime/state.ts';
import { Group, type Object3D, type OrthographicCamera } from 'three/webgpu';
import { SCREENS, bots, botRun, cameraOf, rideBot } from './rig.ts';
import type { ScreenSpec } from './rig.ts';
import { DESKTOP, FRAME, PORTRAIT, boundsOf } from './helpers.ts';
import { required } from '../../../Scripts/shared/required.ts';
import {
    skyPlaneScale,
    shadowHalfWidth,
    SHADOW_HALF_WIDTH,
    parallaxLayout,
    PARALLAX_FACTORS,
    PARALLAX_TILE,
    PARALLAX_TILES,
} from '../../../Scripts/journey/time-of-day.ts';
import { BALLOON } from '../../../Scripts/journey/scenery/animate.ts';
import { airViewCap } from '../../../Scripts/journey/runtime/camera/framing.ts';
import { PHOTO_ZOOM_MAX, VIEW_OVERSHOOT } from '../../../Scripts/journey/runtime/camera/tuning.ts';

void test('sky plane, parallax strips and sun shadow cover the view at every zoom', () => {
    for (const [name, w, h] of [...SCREENS, ['superwide 3840×1080', 3840, 1080]] as ScreenSpec[]) {
        const camera = cameraOf(w, h),
            bounds = boundsOf(w, h),
            frustum = camera.top - camera.bottom;
        // Rest: exactly the first size of the sky in environment.ts (portrait 17.25 u).
        const rest = skyPlaneScale(camera.left, camera.right, camera.top, camera.bottom, frustum / bounds.base);
        assert.ok(
            Math.abs(rest.y - bounds.base / 2) < 1e-9 && Math.abs(rest.x - (bounds.base * w) / h / 2) < 1e-9,
            name
        );
        for (const height of [
            bounds.base,
            bounds.max,
            bounds.max * VIEW_OVERSHOOT,
            airViewCap(bounds, h),
            bounds.base / PHOTO_ZOOM_MAX,
        ]) {
            const zoom = frustum / height;
            const sky = skyPlaneScale(camera.left, camera.right, camera.top, camera.bottom, zoom);
            assert.ok(sky.y * 2 >= height - 1e-9 && sky.x * 2 >= (height * w) / h - 1e-9, `${name}: sky at ${height}`);
            const half = shadowHalfWidth((height * w) / h);
            assert.ok(
                half >= required(SHADOW_HALF_WIDTH[0], 'SHADOW_HALF_WIDTH[0]') &&
                    half <= required(SHADOW_HALF_WIDTH[1], 'SHADOW_HALF_WIDTH[1]')
            );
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

const Scenery = await import('../../../Scripts/journey/scenery.ts');
/** Each model is an empty group with its name. */
function fakeAssets(): JourneyAssets {
    const model = (name: string) => Object.assign(new Group(), { name });
    const file = () => Object.assign(new Group(), { getObjectByName: model });
    return { scenery: file(), landscape: file() } as unknown as JourneyAssets;
}
const balloonOf = (chunk: Object3D) =>
    (chunk.userData['scenery'] as Group).children.find((child) => child.name === 'DesertBalloon');
// Balloon envelope top as a fraction of the view height from the top (pitch
// and depth included), and whether its ±1.3 u envelope is horizontally in view.
function balloonFraction(camera: OrthographicCamera, balloon: Object3D) {
    const q = camera.quaternion,
        upY = 1 - 2 * (q.x * q.x + q.z * q.z),
        upZ = 2 * (q.y * q.z + q.w * q.x);
    const height = (camera.top - camera.bottom) / camera.zoom;
    const s =
        (balloon.position.y + balloon.userData['top'] - camera.position.y) * upY +
        (balloon.position.z - camera.position.z) * upZ;
    return 0.5 - s / height;
}
const inView = (camera: OrthographicCamera, x: number) =>
    x + 1.3 > camera.position.x + camera.left / camera.zoom && x - 1.3 < camera.position.x + camera.right / camera.zoom;

// Camera heights ±16 u around the balloon at one zoom: the envelope stays inside the frame and the lift
// moves at most 1 u per u of camera move.
function sweepBalloonHeight(
    name: string,
    camera: OrthographicCamera,
    balloon: Object3D,
    chunk: Object3D,
    height: number
) {
    camera.zoom = (camera.top - camera.bottom) / height;
    let previousLift: number | null = null;
    for (let dy = -16; dy <= 16; dy += 0.25)
        for (const t of [0, 1.3, 2.9]) {
            camera.position.x = balloon.position.x;
            camera.position.y = balloon.userData['baseY'] + dy;
            Scenery.animateScenery([chunk], t, camera);
            const fraction = balloonFraction(camera, balloon);
            assert.ok(
                fraction >= BALLOON.margin - 1e-9,
                `${name} @${height.toFixed(1)} u, dy ${dy}: top at ${fraction.toFixed(3)}`
            );
            if (t === 0 && previousLift !== null)
                assert.ok(
                    Math.abs(balloon.userData['lift'] - previousLift) <= 0.25 + 1e-9,
                    'lift is continuous (≤ 1 u per u of camera move)'
                );
            if (t === 0) previousLift = balloon.userData['lift'];
        }
}

void test('Dunes balloon: smaller, lower, and its envelope never leaves the top of the frame at any zoom', () => {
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
    assert.equal(first.userData['float'], true);
    assert.ok(Math.abs(first.userData['top'] - BALLOON.top * BALLOON.scale) < 1e-9);
    // Envelope top over its own ground, before any sky-band lift: ≤ 11 u (was 13.6).
    assert.ok(first.userData['baseY'] + first.userData['top'] + BALLOON.bob - heightAt(first.position.x) <= 11);
    // Synthetic sweep: every layout's zoom range (rest → max × overshoot, plus a
    // photo-style zoom-in), camera heights ±16 u around the balloon, bob phases.
    for (const [name, w, h] of SCREENS) {
        const camera = cameraOf(w, h),
            bounds = boundsOf(w, h);
        for (const height of [
            bounds.base,
            (bounds.base + bounds.max) / 2,
            bounds.max,
            bounds.max * VIEW_OVERSHOOT,
            airViewCap(bounds, h),
        ]) {
            sweepBalloonHeight(name, camera, first, chunkAt(1), height);
        }
    }
    // Photo mode (camera null) keeps the last lift: a photo pan never drags it.
    const kept = first.userData['lift'];
    Scenery.animateScenery([chunkAt(1)], 0, null);
    assert.equal(first.userData['lift'], kept);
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
                Scenery.animateScenery([chunk], t, s.camera);
                const balloon = balloonOf(chunk);
                if (!balloon || !inView(required(s.camera, 'camera'), balloon.position.x)) continue;
                seen++;
                worst = Math.min(worst, balloonFraction(required(s.camera, 'camera'), balloon));
            }
        });
        assert.ok(seen > 60, `${w}×${h}: balloon in view on ${seen} frames`);
        assert.ok(worst >= BALLOON.margin - 1e-9, `${w}×${h}: envelope top at ${worst.toFixed(3)} of the height`);
    }
});
