import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    DAY_LENGTH,
    dayCycle,
    timeOfDay,
    horizonColor,
    patternOrigin,
    patternPhase,
    PATTERN_WRAP,
    NIGHT_HUE,
    NIGHT_TINT,
    LAYER_LEADS,
    layerBlend,
    TIME_PRESETS,
    TIME_EASE_SECONDS,
    timePreset,
    createTimeOverride,
    setTimeTarget,
    advanceTimeOverride,
    applyTimeOverride,
} from '../../Scripts/journey/TimeOfDay.ts';
import type { DayClock, RgbLike } from '../../Scripts/journey/TimeOfDay.ts';
import type { BufferGeometry } from 'three/webgpu';
import { required } from '../../Scripts/shared/required.ts';

// Reads inside the loops below are in range by construction (sizes come from the same arrays).
const valueAt = (values: ArrayLike<number>, index: number) => required(values[index], 'value');

// The historical Environment.update curve (THREE.MathUtils.smoothstep), kept here verbatim.
function smoothstepThree(x: number, min: number, max: number) {
    if (x <= min) return 0;
    if (x >= max) return 1;
    x = (x - min) / (max - min);
    return x * x * (3 - 2 * x);
}
function historical(distance: number, sunsetCap = 1, nightCap = 1) {
    const t = (distance / 3500) % 1;
    return {
        sunset: Math.min(sunsetCap, smoothstepThree(t, 0.32, 0.56) * (1 - smoothstepThree(t, 0.67, 0.82))),
        night: Math.min(nightCap, smoothstepThree(t, 0.62, 0.85)),
    };
}

const CAPS = [
    [1, 1],
    [0.15, 0.35],
]; // default biomes, ruins

void test('first 3255 u are bit-identical to the historical curve, with no dawn', () => {
    const out = {} as DayClock;
    for (const [sunsetCap, nightCap] of CAPS) {
        for (let d = 0; d < 0.93 * DAY_LENGTH; d += 0.37) {
            const old = historical(d, sunsetCap, nightCap);
            dayCycle(d, sunsetCap, nightCap, out);
            assert.equal(out.sunset, old.sunset, `sunset at ${d}`);
            assert.equal(out.night, old.night, `night at ${d}`);
            assert.equal(out.dawn, 0, `dawn at ${d}`);
        }
    }
});

void test('clock matches the historical (x / 3500) % 1 and counts cycles', () => {
    for (const d of [0, 2, 1234.5, 3499.9, 3500, 7000.25, 123456]) {
        assert.equal(timeOfDay(d), (d / 3500) % 1);
        assert.equal(dayCycle(d).cycle, Math.floor(d / 3500));
    }
    assert.ok(timeOfDay(-10) >= 0 && timeOfDay(-10) < 1);
});

void test('no factor jumps anywhere over four full cycles (the old 3500 u snap is gone)', () => {
    const out = {} as DayClock;
    for (const [sunsetCap, nightCap] of CAPS) {
        let previous = { ...dayCycle(0, sunsetCap, nightCap, out) };
        let worst = 0;
        for (let d = 1; d <= 4 * DAY_LENGTH + 10; d += 1) {
            dayCycle(d, sunsetCap, nightCap, out);
            for (const key of ['sunset', 'night', 'dawn'] as const)
                worst = Math.max(worst, Math.abs(out[key] - previous[key]));
            previous = { ...out };
        }
        // Steepest ramp: dawn fade-in over 0.06 cycles = 210 u -> max slope 1.5 / 210 per u.
        assert.ok(worst < 0.0075, `max per-unit step ${worst} with caps ${sunsetCap}/${nightCap}`);
    }
});

void test('deep night, then dawn across the wrap, then full day again', () => {
    const deep = dayCycle(0.88 * DAY_LENGTH);
    assert.equal(deep.night, 1);
    assert.equal(deep.dawn, 0);
    const wrap = dayCycle(DAY_LENGTH);
    assert.equal(wrap.night, 0);
    assert.equal(wrap.dawn, 1);
    const justBefore = dayCycle(DAY_LENGTH - 0.5);
    assert.ok(justBefore.night < 0.01 && justBefore.dawn > 0.99);
    const morning = dayCycle(DAY_LENGTH * 1.1);
    assert.deepEqual([morning.night, morning.dawn, morning.sunset], [0, 0, 0]);
    // The run itself opens in plain daylight (no dawn without a preceding night).
    const start = dayCycle(2);
    assert.deepEqual([start.night, start.dawn, start.sunset], [0, 0, 0]);
    // Second night is as deep as the first.
    assert.equal(dayCycle(1.88 * DAY_LENGTH).night, 1);
});

void test('ruins caps hold for night, sunset and dawn', () => {
    const out = {} as DayClock;
    for (let d = 0; d < 3 * DAY_LENGTH; d += 7) {
        dayCycle(d, 0.15, 0.35, out);
        assert.ok(out.night <= 0.35 && out.sunset <= 0.15 && out.dawn <= 0.15, `at ${d}`);
    }
    assert.equal(dayCycle(0.88 * DAY_LENGTH, 0.15, 0.35).night, 0.35);
});

void test('dayCycle writes into the given object (no per-frame allocation)', () => {
    const out = {} as DayClock;
    assert.equal(dayCycle(100, 1, 1, out), out);
});

void test('fog/horizon colour: day is exactly the sky bottom, night goes to the night sky', () => {
    const bottom = { r: 0.8, g: 0.6, b: 0.4 };
    const day = horizonColor({} as RgbLike, bottom, 0, 0, 0);
    assert.deepEqual(day, bottom);
    const night = horizonColor({} as RgbLike, bottom, 0, 0, 1);
    for (const [index, key] of (['r', 'g', 'b'] as const).entries()) {
        const expected = bottom[key] + (required(NIGHT_HUE[index], 'NIGHT_HUE[index]') - bottom[key]) * NIGHT_TINT;
        assert.ok(Math.abs(night[key] - expected) < 1e-12);
    }
    assert.ok(night.r < 0.2 && night.b < night.r + 0.2);
    // `out` may alias `bottom`.
    const alias = { ...bottom };
    horizonColor(alias, alias, 1, 0, 0);
    assert.notDeepEqual(alias, bottom);
});

void test('pattern re-basing keeps sin(f * x) identical at large x and across origin steps', () => {
    assert.equal(patternOrigin(0), 0);
    assert.equal(patternOrigin(PATTERN_WRAP - 0.01), 0);
    assert.equal(patternOrigin(PATTERN_WRAP), PATTERN_WRAP);
    for (const frequency of [33, 9, Math.fround(2.1) * Math.fround(2.14), 0.17, Math.fround(0.31)]) {
        for (const x of [5, 2047.9, 2048.1, 10000.3, 50001.7, 100003.9]) {
            const origin = patternOrigin(x);
            const rebased = Math.sin(frequency * (x - origin) + patternPhase(frequency, origin));
            assert.ok(Math.abs(rebased - Math.sin(frequency * x)) < 1e-6, `f ${frequency} x ${x}`);
            // Same point evaluated from the previous origin (seam when the origin steps).
            const before = origin - PATTERN_WRAP;
            if (before >= 0) {
                const other = Math.sin(frequency * (x - before) + patternPhase(frequency, before));
                assert.ok(Math.abs(other - rebased) < 1e-6);
            }
        }
        assert.equal(patternPhase(frequency, 0), 0);
    }
});

void test('layer blend: exact endpoints, monotonic, far layers ahead of near ones', () => {
    const order = ['sky', 'ridgeFar', 'ridgeMid', 'light', 'ridgeNear', 'ground'] as const;
    for (const key of order) {
        assert.equal(layerBlend(0, LAYER_LEADS[key]), 0);
        assert.equal(layerBlend(1, LAYER_LEADS[key]), 1);
        assert.equal(layerBlend(-3, LAYER_LEADS[key]), 0);
        assert.equal(layerBlend(7, LAYER_LEADS[key]), 1);
    }
    assert.equal(layerBlend(0.37, LAYER_LEADS.ground), 0.37);
    for (let b = 0.01; b < 1; b += 0.01) {
        for (let i = 1; i < order.length; i++) {
            const previous = required(order[i - 1], `order[${i - 1}]`);
            const current = required(order[i], `order[${i}]`);
            assert.ok(
                layerBlend(b, LAYER_LEADS[previous]) >= layerBlend(b, LAYER_LEADS[current]),
                `${previous} at ${b}`
            );
        }
        assert.ok(layerBlend(b, LAYER_LEADS.sky) > layerBlend(b - 0.01, LAYER_LEADS.sky));
    }
    // The sky is past halfway when the ground has barely started.
    assert.ok(layerBlend(0.3, LAYER_LEADS.sky) > 0.55);
});

void test('time override: named presets, smooth ease in, retarget without a jump, fade back to the clock', () => {
    assert.equal(timePreset('crépuscule'), TIME_PRESETS['crépuscule']);
    assert.equal(timePreset('Aube retrouvée'), TIME_PRESETS['aube retrouvée']);
    assert.equal(timePreset('midi'), null);
    assert.equal(timePreset(null), null);
    const state = createTimeOverride();
    const clock = { sunset: 0, night: 0, dawn: 0 };
    const frame = 1 / 60;
    const run = (seconds: number, check?: () => void) => {
        let previous = state.mix + state.night + state.sunset + state.dawn;
        for (let t = 0; t < seconds; t += frame) {
            advanceTimeOverride(state, frame);
            const now = state.mix + state.night + state.sunset + state.dawn;
            // Smoothstep over 3.5 s: max step ~1.5 * frame / 3.5 per factor.
            assert.ok(
                Math.abs(now - previous) < (4 * 1.5 * frame) / TIME_EASE_SECONDS + 1e-9,
                `jump ${now - previous}`
            );
            previous = now;
            check?.();
        }
    };
    assert.equal(setTimeTarget(state, 'nuit'), true);
    assert.equal(setTimeTarget(state, 'nuit'), false, 'unchanged target is a no-op');
    assert.equal(state.mix, 0, 'not instant');
    run(TIME_EASE_SECONDS / 2);
    assert.ok(state.mix > 0.3 && state.mix < 0.7);
    run(TIME_EASE_SECONDS);
    assert.equal(state.mix, 1);
    assert.equal(applyTimeOverride(state, clock, 1, 0.35), clock);
    assert.equal(clock.night, 0.35, 'biome caps still apply');
    // Retarget mid-way: continuous, reaches the new preset.
    setTimeTarget(state, 'aube retrouvée');
    run(TIME_EASE_SECONDS / 3);
    setTimeTarget(state, 'jour');
    run(TIME_EASE_SECONDS + 0.1);
    assert.deepEqual([state.mix, state.sunset, state.night, state.dawn], [1, 0, 0, 0]);
    // Back to the distance clock: the weight fades out, the clock returns untouched.
    setTimeTarget(state, null);
    run(TIME_EASE_SECONDS + 0.1);
    assert.equal(state.mix, 0);
    const free = { sunset: 0.4, night: 0.2, dawn: 0 };
    assert.deepEqual(applyTimeOverride(state, { ...free }), free);
    // Run start snaps.
    setTimeTarget(state, 'aube', true);
    assert.equal(state.mix, 1);
    assert.equal(state.dawn, required(TIME_PRESETS['aube'], 'TIME_PRESETS.aube').dawn);
});

void test('parallax layers: tiles always cover the view, scroll at their factor, stay within capacity', async () => {
    const { PARALLAX_FACTORS, PARALLAX_TILE, PARALLAX_TILES, parallaxLayout } =
        await import('../../Scripts/journey/TimeOfDay.ts');
    const out = { offset: 0, count: 0 };
    const viewSpans: [number, number][] = [
        [-16, 16],
        [-21, 21],
        [-8, 8],
    ];
    for (const factor of PARALLAX_FACTORS) {
        for (const [left, right] of viewSpans) {
            let previousShift = null;
            for (let camera = 0; camera < 5000; camera += 3.7) {
                parallaxLayout(camera, left, right, factor, out);
                assert.ok(out.count >= 1 && out.count <= PARALLAX_TILES);
                // Tiles span [offset, offset + count * 48): the whole view is covered.
                assert.ok(out.offset <= camera + left + 1e-9);
                assert.ok(out.offset + out.count * PARALLAX_TILE >= camera + right - 1e-9);
                // Tile boundaries (the ridge pattern) move by `factor` x camera on screen.
                const shift = (((out.offset - camera) % PARALLAX_TILE) + PARALLAX_TILE) % PARALLAX_TILE;
                const expected = (((-camera * factor) % PARALLAX_TILE) + PARALLAX_TILE) % PARALLAX_TILE;
                assert.ok(
                    Math.abs(shift - expected) < 1e-6 || Math.abs(Math.abs(shift - expected) - PARALLAX_TILE) < 1e-6
                );
                previousShift = shift;
            }
            assert.ok(previousShift !== null);
        }
    }
});

// --- R4: surface bump maps (ISS-015) and the effects tier -------------------

// Verbatim port of the historical canvas generator (RGBA, row 0 = canvas top,
// Uint8ClampedArray store), returning the red channel per canvas row.
function historicalSurface(kind: string, size: number) {
    const data = new Uint8ClampedArray(size * size * 4);
    const rock = kind === 'rock';
    const waveX = new Float32Array(size);
    const waveY = new Float32Array(size);
    for (let i = 0; i < size; i++) {
        const angle = (i * Math.PI * 2) / size;
        waveX[i] = Math.sin(angle * (rock ? 7 : 12)) * 16 + Math.sin(angle * (rock ? 23 : 37)) * 9;
        waveY[i] = Math.sin(angle * (rock ? 15 : 22)) * 18 + Math.cos(angle * (rock ? 31 : 41)) * 7;
    }
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const hash = Math.imul(x ^ (y * 65537), 0x45d9f3b) >>> 0;
            const grain = ((hash ^ (hash >>> 13)) & 255) - 128;
            const strata = rock
                ? valueAt(waveY, y) * 1.8 + valueAt(waveX, (x + y * 3) % size) * 0.3
                : valueAt(waveX, x) * 0.8 + valueAt(waveY, (y + x * 2) % size) * 0.6;
            const value = Math.max(0, Math.min(255, 128 + strata + grain * (rock ? 0.2 : 0.28)));
            const index = (y * size + x) * 4;
            data[index] = data[index + 1] = data[index + 2] = value;
            data[index + 3] = 255;
        }
    }
    const red = new Uint8Array(size * size);
    for (let i = 0; i < size * size; i++) red[i] = valueAt(data, i * 4);
    return red;
}

async function surfaceModule() {
    const { registerHooks } = await import('node:module');
    const stub = `export class DataTexture { constructor(data, width, height, format, type) {
        Object.assign(this, { image: { data, width, height }, format, type, repeat: { set(x, y) { this.x = x; this.y = y; } } }); } }
        export const RedFormat = 1028, UnsignedByteType = 1009, RepeatWrapping = 1000, LinearFilter = 1006, LinearMipmapLinearFilter = 1008;`;
    registerHooks({
        resolve(specifier, context, nextResolve) {
            if (specifier === 'three/webgpu')
                return { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true };
            return nextResolve(specifier, context);
        },
    });
    return import('../../Scripts/journey/SurfaceTextures.ts');
}

// Box-filtered mip chain level `levels` below `size` (what the GPU samples when minified).
function mip(values: ArrayLike<number>, size: number, levels: number) {
    let current = Float32Array.from(values),
        edge = size;
    for (let level = 0; level < levels; level++) {
        const half = edge >> 1,
            next = new Float32Array(half * half);
        for (let y = 0; y < half; y++)
            for (let x = 0; x < half; x++) {
                const i = 2 * y * edge + 2 * x;
                next[y * half + x] =
                    (valueAt(current, i) +
                        valueAt(current, i + 1) +
                        valueAt(current, i + edge) +
                        valueAt(current, i + edge + 1)) /
                    4;
            }
        current = next;
        edge = half;
    }
    return { values: current, size: edge };
}

void test('surface maps: R8 heights reproduce the historical canvas (flipped rows) at the reference grain', async () => {
    const { surfaceHeights } = await surfaceModule();
    for (const kind of ['sand', 'rock']) {
        const size = 256;
        const heights = surfaceHeights(kind, size, undefined, 1);
        const canvas = historicalSurface(kind, size);
        let worst = 0;
        for (let y = 0; y < size; y++)
            for (let x = 0; x < size; x++) {
                // CanvasTexture flipY: canvas row y is texture row size - 1 - y.
                worst = Math.max(
                    worst,
                    Math.abs(valueAt(heights, (size - 1 - y) * size + x) - valueAt(canvas, y * size + x))
                );
            }
        // Only round-half-even (clamped array) vs Math.round ties may differ.
        assert.ok(worst <= 1, `${kind}: ${worst}`);
    }
});

void test('surface maps: 2048² matches the 4096² reference at every mip level gameplay samples', async () => {
    const { surfaceHeights, SURFACE_REFERENCE_SIZE } = await surfaceModule();
    // Sand tile = 1 world unit (u = x / 5, repeat 5): ~40 px/unit at 1280×720, <= ~180 px
    // at photo zoom 2.2 on DPR 2, so the sampled footprint is <= 128 texels/unit.
    for (const kind of ['sand', 'rock']) {
        const reference = surfaceHeights(kind, SURFACE_REFERENCE_SIZE, undefined, 1);
        const candidate = surfaceHeights(kind, 2048);
        for (const texels of [128, 64]) {
            const a = mip(reference, SURFACE_REFERENCE_SIZE, Math.log2(SURFACE_REFERENCE_SIZE / texels));
            const b = mip(candidate, 2048, Math.log2(2048 / texels));
            let height = 0,
                gradient = 0,
                gradientRef = 0;
            for (let y = 0; y < texels; y++)
                for (let x = 0; x < texels; x++) {
                    const i = y * texels + x,
                        right = y * texels + ((x + 1) % texels),
                        up = ((y + 1) % texels) * texels + x;
                    height += (valueAt(a.values, i) - valueAt(b.values, i)) ** 2;
                    const ax = valueAt(a.values, right) - valueAt(a.values, i),
                        bx = valueAt(b.values, right) - valueAt(b.values, i);
                    const ay = valueAt(a.values, up) - valueAt(a.values, i),
                        by = valueAt(b.values, up) - valueAt(b.values, i);
                    gradient += (ax - bx) ** 2 + (ay - by) ** 2;
                    gradientRef += ax * ax + ay * ay;
                }
            const rmsHeight = Math.sqrt(height / (texels * texels));
            const gradientError = Math.sqrt(gradient / gradientRef);
            // < 0.6 of 255 levels and < 7 % of the bump slope (8-bit rounding and aliasing of the 37-cycle term).
            assert.ok(rmsHeight < 0.6, `${kind} @${texels}: rms height ${rmsHeight}`);
            assert.ok(gradientError < 0.07, `${kind} @${texels}: gradient error ${gradientError}`);
        }
    }
});

void test('surface maps: single-channel DataTexture with mipmapped linear sampling', async () => {
    const { createSurfaceTextures } = await surfaceModule();
    const sand = createSurfaceTextures('sand', 64);
    assert.equal(sand.format, 1028);
    assert.equal(sand.type, 1009);
    assert.equal(sand.image.data?.length, 64 * 64, '1 byte per texel');
    assert.equal(sand.minFilter, 1008);
    assert.equal(sand.magFilter, 1006);
    assert.equal(sand.generateMipmaps, true);
    assert.equal(sand.wrapS, 1000);
    assert.deepEqual([sand.repeat.x, sand.repeat.y], [5, 3]);
    const rock = createSurfaceTextures('rock', 64);
    assert.deepEqual([rock.repeat.x, rock.repeat.y], [2, 2]);
});

void test('effects tier: graphics setting, narrow / coarse / low-FPS auto rules, surface sizes', async () => {
    const { effectsTier, graphicsMode, surfaceTextureSize, EFFECT_TIERS, GRAPHICS_MODES } =
        await import('../../Scripts/journey/RenderQuality.ts');
    assert.deepEqual([...GRAPHICS_MODES], ['auto', 'full', 'reduced']);
    assert.equal(graphicsMode(undefined), 'auto');
    assert.equal(graphicsMode({ graphics: 'bogus' }), 'auto');
    assert.equal(graphicsMode({ graphics: 'reduced' }), 'reduced');
    const desktop = { width: 1280, coarsePointer: false, lowFps: false };
    assert.equal(effectsTier('auto', desktop).tier, EFFECT_TIERS.full);
    assert.equal(effectsTier('auto', { ...desktop, width: 390 }).reason, 'narrow');
    assert.equal(effectsTier('auto', { ...desktop, coarsePointer: true }).reason, 'coarse-pointer');
    assert.equal(effectsTier('auto', { ...desktop, lowFps: true }).reason, 'low-fps');
    assert.equal(effectsTier('full', { width: 390, coarsePointer: true, lowFps: true }).tier, EFFECT_TIERS.full);
    assert.equal(effectsTier('reduced', desktop).tier, EFFECT_TIERS.reduced);
    const { full, reduced } = EFFECT_TIERS;
    assert.ok(reduced.reducedEffects && !full.reducedEffects);
    assert.ok(reduced.streaks < full.streaks && reduced.banks < full.banks && reduced.wildlife < full.wildlife);
    assert.equal(reduced.visibilityFloor, 0.5);
    assert.equal(surfaceTextureSize(full, 1280), 2048);
    assert.equal(surfaceTextureSize(full, 1100), 1024);
    assert.equal(surfaceTextureSize(reduced, 1920), 1024);
});

void test('effects tier: low FPS latches only at the pixel-ratio floor; resolve is cached until an input changes', async () => {
    const { createRenderQuality, measureRenderQuality, resolveEffectsTier, LOW_FPS_MEASUREMENTS, EFFECT_TIERS } =
        await import('../../Scripts/journey/RenderQuality.ts');
    const quality = createRenderQuality();
    let timestamp = 0;
    const measure = (fps: number, seconds: number) => {
        for (let t = 0; t < seconds; t += 1 / fps) {
            timestamp += 1000 / fps;
            measureRenderQuality(quality, 1 / fps, timestamp, 2);
        }
    };
    quality.pixelRatio = 1.5;
    measure(60, 3);
    // Slow at a high ratio: the ratio steps down first, no latch.
    measure(30, 2.6 * LOW_FPS_MEASUREMENTS);
    assert.equal(quality.lowFps, false);
    // Walk down to the floor, then stay slow.
    for (let i = 0; i < 10 && quality.pixelRatio > 0.801; i++) {
        timestamp += 7100;
        measure(30, 2.6);
    }
    assert.ok(quality.pixelRatio <= 0.801, `ratio ${quality.pixelRatio}`);
    quality.slowMeasurements = 0;
    measure(30, 2.6 * (LOW_FPS_MEASUREMENTS - 1));
    assert.equal(quality.lowFps, false, 'needs consecutive slow measurements');
    measure(30, 2.6 * 2);
    assert.equal(quality.lowFps, true);
    // Latched for the session.
    measure(60, 10);
    assert.equal(quality.lowFps, true);

    const fresh = createRenderQuality();
    const settings = { graphics: 'auto' };
    assert.equal(resolveEffectsTier(fresh, settings, 1280), EFFECT_TIERS.full);
    assert.equal(fresh.tierReason, 'auto');
    settings.graphics = 'reduced';
    assert.equal(resolveEffectsTier(fresh, settings, 1280), EFFECT_TIERS.reduced);
    assert.equal(fresh.tierReason, 'setting');
    settings.graphics = 'auto';
    assert.equal(resolveEffectsTier(fresh, settings, 390), EFFECT_TIERS.reduced);
    assert.equal(fresh.tierReason, 'narrow');
    fresh.tierReason = 'unchanged';
    resolveEffectsTier(fresh, settings, 391);
    assert.equal(fresh.tierReason, 'unchanged', 'no re-resolve without a changed input');
    fresh.lowFps = true;
    resolveEffectsTier(fresh, settings, 1280);
    assert.equal(fresh.tierReason, 'low-fps');
});

void test('ISS-032: meshes with an empty draw range are detected (warm-up never forces them visible)', async () => {
    const { hasDrawRange } = await import('../../Scripts/journey/RenderQuality.ts');
    const geometry = (indexCount: number | null, positions: number, start = 0, count = Infinity) =>
        ({
            index: indexCount === null ? null : { count: indexCount },
            attributes: { position: { count: positions } },
            drawRange: { start, count },
        }) as unknown as BufferGeometry;
    assert.equal(hasDrawRange({ geometry: geometry(6, 4) }), true);
    assert.equal(hasDrawRange({ geometry: geometry(1320, 880, 0, 0) }), false, 'idle weather streaks');
    assert.equal(hasDrawRange({ geometry: geometry(0, 4) }), false, 'zero-index geometry');
    assert.equal(hasDrawRange({ geometry: geometry(null, 0) }), false, 'no vertices');
    assert.equal(hasDrawRange({ geometry: geometry(6, 4, 6, 6) }), false, 'range past the end');
    assert.equal(hasDrawRange({ geometry: geometry(6, 4), count: 0 }), true, 'instanced count 0: three skips the draw');
    assert.equal(hasDrawRange({}), true);
});
