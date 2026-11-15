import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import {
    AUTO_QUALITY,
    LIGHT_THEMES,
    POSTFX_THEMES,
    SHADOW,
    autoQuality,
    configureRenderer,
    createLightRig,
    createQualityGovernor,
    lightBasis,
    mixParams,
    msaaSamples,
    snapToTexel,
    themeParams,
} from '../../Scripts/echo/game/PostFx.ts';
import type { ParamKey, ThemeParams, Vec3 } from '../../Scripts/echo/game/PostFx.ts';

const run = (value: number, count: number) => Array.from({ length: count }, () => value);

void test('autoQuality steps down on a slow median, never on spikes', () => {
    assert.equal(autoQuality({ current: 'high', frameMs: run(25, 30) }), 'medium');
    assert.equal(autoQuality({ current: 'medium', frameMs: run(30, 40) }), 'low');
    assert.equal(autoQuality({ current: 'low', frameMs: run(60, 60) }), 'low');
    // 10 spikes among 30 frames: the median stays low
    assert.equal(autoQuality({ current: 'high', frameMs: [...run(10, 20), ...run(90, 10)] }), 'high');
    // 16 slow frames of the last 30 push the median over the limit
    assert.equal(autoQuality({ current: 'high', frameMs: [...run(10, 14), ...run(40, 16)] }), 'medium');
    assert.equal(autoQuality({ current: 'high', frameMs: run(25, 29) }), 'high');
    assert.equal(autoQuality({ current: 'high', frameMs: run(AUTO_QUALITY.downMs, 30) }), 'high');
});

void test('autoQuality steps up only after 120 calm frames and clamps', () => {
    assert.equal(autoQuality({ current: 'low', frameMs: run(8, 120) }), 'medium');
    assert.equal(autoQuality({ current: 'medium', frameMs: run(8, 120) }), 'high');
    assert.equal(autoQuality({ current: 'high', frameMs: run(8, 200) }), 'high');
    assert.equal(autoQuality({ current: 'low', frameMs: run(8, 119) }), 'low');
    const oneSlow = run(8, 120);
    oneSlow[40] = AUTO_QUALITY.upMs;
    assert.equal(autoQuality({ current: 'low', frameMs: oneSlow }), 'low');
    // 60 Hz vsync frames (16.7 ms) are neither slow nor calm
    assert.equal(autoQuality({ current: 'medium', frameMs: run(16.7, 300) }), 'medium');
});

void test('autoQuality never touches off and ignores bad input', () => {
    assert.equal(autoQuality({ current: 'off', frameMs: run(80, 60) }), 'off');
    assert.equal(autoQuality({ current: 'off', frameMs: run(5, 200) }), 'off');
    assert.equal(autoQuality({ current: 'high', frameMs: [] }), 'high');
    assert.equal(autoQuality({ current: 'high' }), 'high');
    assert.equal(autoQuality({ current: 'ultra', frameMs: run(80, 60) }), 'ultra');
    assert.equal(autoQuality({ current: 'high', frameMs: run(NaN, 30) }), 'high');
});

void test('quality governor clears its window and does not flap', () => {
    const changes: string[] = [];
    const governor = createQualityGovernor({ quality: 'high', onChange: (quality) => changes.push(quality) });
    let frames = 0;
    const feed = (ms: number, count: number) => {
        for (let i = 0; i < count; i++) {
            governor.push(ms);
            frames++;
        }
    };
    feed(30, 40); // heavy: down
    assert.deepEqual(changes, ['medium']);
    feed(30, 10); // not enough fresh frames to judge again
    assert.equal(governor.quality, 'medium');
    feed(30, 40);
    assert.deepEqual(changes, ['medium', 'low']);
    feed(8, 130); // calm: up one step
    assert.deepEqual(changes, ['medium', 'low', 'medium']);
    feed(30, 40); // that step up failed: back down, and further steps up are blocked for a while
    assert.deepEqual(changes, ['medium', 'low', 'medium', 'low']);
    feed(8, 1500);
    assert.equal(governor.quality, 'low', 'blocked after a failed step up');
    feed(8, 2500);
    assert.notEqual(governor.quality, 'low', 'allowed again later');
    assert.ok(changes.length <= 6, `${changes.length} changes in ${frames} frames`);
});

void test('quality governor caps stalls and ignores invalid samples', () => {
    const governor = createQualityGovernor({ quality: 'low' });
    for (let i = 0; i < 200; i++) governor.push(i % 2 ? NaN : -4);
    assert.equal(governor.quality, 'low');
    for (let i = 0; i < 130; i++) governor.push(i === 60 ? 5000 : 8);
    assert.equal(governor.quality, 'low', 'one stall blocks the calm window');
    for (let i = 0; i < 130; i++) governor.push(8);
    assert.equal(governor.quality, 'medium');
    governor.reset('high');
    assert.equal(governor.quality, 'high');
});

type PostFxTheme = (typeof POSTFX_THEMES)[keyof typeof POSTFX_THEMES];
type LightTheme = (typeof LIGHT_THEMES)[keyof typeof LIGHT_THEMES];

function assertPostFxTuned(name: string, theme: PostFxTheme) {
    const { bloom, grade } = theme;
    assert.ok(bloom.strength >= 0.35 && bloom.strength <= 0.6, `${name} bloom strength`);
    assert.ok(bloom.threshold >= 0.85 && bloom.threshold <= 0.95, `${name} bloom threshold`);
    assert.ok(bloom.radius >= 0.5 && bloom.radius <= 0.7, `${name} bloom radius`);
    // Les mondes de jeu ne relèvent plus la saturation : le décor est lavé vers sa teinte (TerrainSkinLook.ts) et
    // seuls le héros, les ennemis et les éclats restent vifs. Jamais de baisse globale (le héros se ternirait).
    assert.ok(grade.saturation >= 1 && grade.saturation <= 1.2, `${name} saturation`);
    assert.ok(grade.contrast > 0 && grade.contrast <= 0.4, `${name} contrast`);
    assert.ok(theme.vignette > 0 && theme.vignette <= 0.5, `${name} vignette`);
    assert.ok(theme.blur > 0 && theme.blur < 0.01 && theme.band >= 0.3 && theme.band < 1, `${name} blur`);
    for (const value of [...grade.lift, ...grade.gain]) assert.ok(Number.isFinite(value));
    assert.ok(
        grade.gain.every((value) => value > 0.7 && value < 1.3) && grade.lift.every((value) => Math.abs(value) < 0.05)
    );
    assert.ok(Object.isFrozen(theme) && Object.isFrozen(grade.lift));
}

function assertLightTuned(light: LightTheme) {
    assert.ok(
        Math.abs(light.hemi.intensity - 1.6) <= 0.4 &&
            Math.abs(light.key.intensity - 2.4) <= 0.4 &&
            Math.abs(light.rim.intensity - 1.2) <= 0.4
    );
    for (const color of [light.hemi.sky, light.hemi.ground, light.key.color, light.rim.color])
        assert.match(color, /^#[0-9a-f]{6}$/);
}

void test('theme tables are complete, tuned and frozen', () => {
    assert.deepEqual(Object.keys(POSTFX_THEMES).sort(), ['galerie', 'jardins', 'marees', 'orage']);
    assert.deepEqual(Object.keys(LIGHT_THEMES).sort(), Object.keys(POSTFX_THEMES).sort());
    for (const [name, theme] of Object.entries(POSTFX_THEMES)) assertPostFxTuned(name, theme);
    // warm highlights / cool shadows where the brief asks for it
    assert.ok(POSTFX_THEMES.jardins.grade.gain[0] > POSTFX_THEMES.jardins.grade.gain[2]);
    assert.ok(POSTFX_THEMES.orage.grade.gain[2] > POSTFX_THEMES.orage.grade.gain[0]);
    assert.ok(POSTFX_THEMES.galerie.grade.gain[0] > POSTFX_THEMES.galerie.grade.gain[2]);
    for (const light of Object.values(LIGHT_THEMES)) assertLightTuned(light);
});

void test('themeParams and mixParams blend without allocating or overshooting', () => {
    const a = themeParams('jardins');
    const b = themeParams('orage');
    assert.deepEqual(themeParams('nope'), a);
    const out = {} as ThemeParams;
    assert.equal(themeParams('marees', out), out);
    const current = { ...a };
    let steps = 0;
    while (mixParams(current, b, 0.3) && steps < 200) steps++;
    assert.ok(steps > 3 && steps < 200);
    assert.deepEqual(current, b);
    assert.equal(mixParams(current, b, 0.3), false);
    const half = { ...a };
    mixParams(half, b, 0.5);
    for (const key of Object.keys(a) as ParamKey[]) assert.ok(Math.abs(half[key] - (a[key] + b[key]) / 2) < 1e-9);
    const snap = { ...a };
    mixParams(snap, b, 1);
    assert.deepEqual(snap, b);
});

void test('light basis is orthonormal and snapToTexel lands on the texel grid', () => {
    const forward = { x: 6, y: -10, z: -14 };
    const { right, up } = lightBasis(forward);
    const dot = (p: Vec3, q: Vec3) => p.x * q.x + p.y * q.y + p.z * q.z;
    assert.ok(
        Math.abs(dot(right, right) - 1) < 1e-9 && Math.abs(dot(up, up) - 1) < 1e-9 && Math.abs(dot(right, up)) < 1e-9
    );
    assert.ok(Math.abs(dot(right, forward)) < 1e-9 && Math.abs(dot(up, forward)) < 1e-9);
    assert.ok(up.y > 0, 'light-space up points up');
    const basis = lightBasis(forward);
    const texel = SHADOW.width / SHADOW.maps.high;
    const texelY = SHADOW.height / SHADOW.maps.high;
    const samples: [number, number][] = [
        [0, 0],
        [12.345, 2.2],
        [-3.3333, 7.77],
        [101.0123, -4.4],
    ];
    for (const [x, y] of samples) {
        const out = snapToTexel({ x, y, z: 0 }, basis, texel, texelY);
        const gx = dot(out, basis.right) / texel;
        const gy = dot(out, basis.up) / texelY;
        assert.ok(Math.abs(gx - Math.round(gx)) < 1e-6 && Math.abs(gy - Math.round(gy)) < 1e-6);
        assert.ok(Math.hypot(out.x - x, out.y - y, out.z) < Math.hypot(texel, texelY));
    }
    // sweeping the focus in sub-texel steps only ever moves the snapped point in whole texels along the light-space axes (no crawling)
    let last = snapToTexel({ x: 0, y: 1, z: 0 }, basis, texel, texelY, { x: 0, y: 0, z: 0 });
    let jumps = 0;
    for (let step = 1; step <= 400; step++) {
        const point = snapToTexel({ x: step * texel * 0.05, y: 1, z: 0 }, basis, texel, texelY);
        const delta = { x: point.x - last.x, y: point.y - last.y, z: point.z - last.z };
        const gx = dot(delta, basis.right) / texel;
        const gy = dot(delta, basis.up) / texelY;
        assert.ok(
            Math.abs(gx - Math.round(gx)) < 1e-6 && Math.abs(gy - Math.round(gy)) < 1e-6,
            `step ${step}: ${gx} ${gy}`
        );
        if (Math.round(gx) || Math.round(gy)) jumps++;
        last = { ...point };
    }
    assert.ok(jumps > 5 && jumps < 400, `${jumps} jumps`);
});

void test('msaaSamples degrades with level and pixel ratio', () => {
    assert.equal(msaaSamples('high', 1), 4);
    assert.equal(msaaSamples('high', 1.5), 2);
    assert.equal(msaaSamples('medium', 1), 2);
    assert.equal(msaaSamples('medium', 2), 0);
    assert.equal(msaaSamples('low', 1), 0);
    assert.equal(msaaSamples('off', 1), 0);
});

void test('configureRenderer sets tone mapping, colour space, shadows and a pixel ratio clamp', () => {
    const calls: number[] = [];
    const renderer = {
        shadowMap: {},
        setPixelRatio: (value: number) => calls.push(value),
    } as unknown as THREE.WebGPURenderer;
    globalThis.devicePixelRatio = 3;
    try {
        assert.equal(configureRenderer(renderer), renderer);
    } finally {
        delete (globalThis as { devicePixelRatio?: number }).devicePixelRatio;
    }
    // Neutral keeps the painted pictures' colours (already display-referred) while rolling highlights off.
    assert.equal(renderer.toneMapping, THREE.NeutralToneMapping);
    assert.equal(renderer.toneMappingExposure, 1.0);
    assert.equal(renderer.outputColorSpace, THREE.SRGBColorSpace);
    assert.equal(renderer.shadowMap.enabled, true);
    assert.equal(renderer.shadowMap.type, THREE.PCFShadowMap);
    assert.deepEqual(calls, [1.5]);
    configureRenderer(renderer);
    assert.equal(calls[1], 1);
});

void test('light rig matches the brief, follows the camera, fades themes and disposes', () => {
    const scene = new THREE.Scene();
    const rig = createLightRig(scene, { theme: 'jardins' });
    assert.equal(scene.children.filter((item) => (item as THREE.Light).isLight).length, 3);
    assert.ok(rig.hemi.isHemisphereLight && rig.key.isDirectionalLight && rig.rim.isDirectionalLight);
    assert.ok(rig.key.castShadow && !rig.rim.castShadow);
    assert.deepEqual(rig.key.position.toArray(), [-6, 10, 14]);
    assert.deepEqual(rig.rim.position.toArray(), [8, 6, -10]);
    const shadow = rig.key.shadow;
    assert.equal(shadow.mapSize.x, 2048);
    assert.equal(shadow.camera.right - shadow.camera.left, 40);
    assert.equal(shadow.camera.top - shadow.camera.bottom, 24);
    assert.ok(
        shadow.camera.near > 0 &&
            shadow.camera.far > shadow.camera.near + 40 &&
            shadow.bias < 0 &&
            shadow.normalBias > 0
    );

    rig.update({ cameraX: 40, cameraY: 5, time: 0 });
    assert.ok(Math.abs(rig.key.target.position.x - 40) < 0.05 && Math.abs(rig.key.target.position.y - 5) < 0.05);
    assert.ok(
        Math.abs(rig.key.position.x - rig.key.target.position.x + 6) < 1e-9 &&
            Math.abs(rig.key.position.z - rig.key.target.position.z - 14) < 1e-9
    );
    const first = rig.key.target.position.clone();
    rig.update({ cameraX: 40.0003, cameraY: 5, time: 0.016 });
    assert.ok(rig.key.target.position.distanceTo(first) < 0.05, 'texel snapping keeps the shadow camera steady');

    const before = rig.key.color.getHex();
    const intensity = rig.hemi.intensity;
    rig.setTheme('orage');
    for (let step = 1; step <= 40; step++) rig.update({ cameraX: 40, cameraY: 5, time: 0.016 + step * 0.05 });
    assert.notEqual(rig.key.color.getHex(), before);
    assert.equal(rig.key.color.getHexString(), new THREE.Color(LIGHT_THEMES.orage.key.color).getHexString());
    assert.ok(
        Math.abs(rig.hemi.intensity - LIGHT_THEMES.orage.hemi.intensity) < 1e-9 && rig.hemi.intensity !== intensity
    );
    rig.setTheme('galerie', true);
    assert.equal(rig.key.color.getHexString(), new THREE.Color(LIGHT_THEMES.galerie.key.color).getHexString());
    rig.setTheme('nope', true);
    assert.equal(rig.hemi.groundColor.getHexString(), new THREE.Color(LIGHT_THEMES.jardins.hemi.ground).getHexString());

    rig.setShadowQuality('medium');
    assert.equal(shadow.mapSize.x, 1024);
    rig.setShadowQuality('off');
    assert.equal(rig.key.castShadow, false);
    rig.setShadowQuality('high');
    assert.equal(rig.key.castShadow, true);
    assert.equal(shadow.mapSize.x, 2048);

    rig.dispose();
    assert.equal(scene.children.length, 0);
});
