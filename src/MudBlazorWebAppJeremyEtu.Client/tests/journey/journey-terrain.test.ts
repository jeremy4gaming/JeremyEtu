// Terrain procédural V2 : déterminisme, continuité C1 aux jointures, bornes des hauteurs,
// requêtes de phrases et de chasms, et benchmark du chemin chaud.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TerrainPoint } from '../../Scripts/journey/Terrain.ts';
import { required } from '../../Scripts/shared/required.ts';
import type { Surface } from './journey-terrain-helpers.ts';
import {
    F,
    IDS,
    ORIGINAL,
    actLayout,
    seededLevel,
    rawLevel,
    MODES,
    SEEDS,
    ACTS,
    slopeOf,
    inVoid,
    terrainHeight,
    ACT_LENGTH,
    gapAt,
    hazardAt,
    phraseAt,
} from './journey-terrain-helpers.ts';

void test('seeded terrain: deterministic, order-independent, re-seedable; act 0 stays the authored intro', () => {
    for (const id of IDS) {
        const a = seededLevel(rawLevel(id), 4242),
            b = seededLevel(rawLevel(id), 4242),
            other = seededLevel(rawLevel(id), 4243);
        for (let act = 40; act >= 0; act--) actLayout(b, act); // reverse build order
        let differs = false;
        for (let act = 0; act <= 40; act++) {
            assert.equal(JSON.stringify(actLayout(a, act)), JSON.stringify(actLayout(b, act)), `${id} act ${act}`);
            assert.ok(Object.isFrozen(actLayout(a, act)) && Object.isFrozen(actLayout(a, act).phrases));
        }
        for (let x = 0; x < 40 * ACT_LENGTH; x += 3.7) {
            assert.equal(terrainHeight(a, x), terrainHeight(b, x), `${id} at ${x}`);
            if (x > ACT_LENGTH + 20 && terrainHeight(a, x) !== terrainHeight(other, x)) differs = true;
        }
        assert.ok(differs, `${id}: another seed gives another land`);
        // Cache eviction (64 acts) rebuilds identically.
        const before = JSON.stringify(actLayout(a, 5));
        for (let act = 70; act < 200; act++) actLayout(a, act);
        assert.equal(JSON.stringify(actLayout(a, 5)), before);
        // Re-seeding a seeded level starts from its authored base.
        const again = seededLevel(a, 4242);
        assert.equal(again.base, rawLevel(id));
        assert.equal(terrainHeight(again, 3000.5), terrainHeight(a, 3000.5));
        // Act 0: the authored profile (outside the C1-fixed lap blend), fork 62–174, authored relics.
        const blendStart = Math.min((rawLevel(id).terrain.at(-1) as TerrainPoint).x - 8, rawLevel(id).length - 8);
        for (let x = 0; x < ACT_LENGTH; x += 0.5) {
            if (x % rawLevel(id).length <= blendStart)
                assert.equal(terrainHeight(a, x), terrainHeight(rawLevel(id), x), `${id} intro ${x}`);
        }
        const intro = actLayout(a, 0);
        assert.ok(intro.fork);
        assert.deepEqual(
            [intro.fork.start, intro.fork.end, intro.relics, intro.gaps.length, intro.rocks.length],
            [62, 174, null, 0, 0]
        );
        assert.equal(actLayout(a, 3).procedural, true);
        // Modes: unknown mode → libre; the plain level keeps the historical path.
        assert.equal(seededLevel(rawLevel(id), 1, 'nope').mode, 'libre');
        assert.equal(actLayout(rawLevel(id), 3).procedural, false);
    }
});

void test('seeded terrain: continuous and C1 at every knot, act and chunk seam over 20 km (all biomes, modes, seeds)', () => {
    let knotsChecked = 0,
        worstSlope = 0;
    for (const id of IDS) {
        for (const mode of MODES) {
            for (const seed of SEEDS) {
                const level = seededLevel(rawLevel(id), seed, mode),
                    h: Surface = (x) => terrainHeight(level, x);
                const e = 1e-5;
                for (let act = 1; act < ACTS; act++) {
                    const knots = level.plan.knots(act);
                    assert.ok(knots);
                    assert.equal(knots[0], act * ACT_LENGTH);
                    assert.equal(knots.at(-3), (act + 1) * ACT_LENGTH);
                    for (let i = 0; i < knots.length; i += 3) {
                        const x: number = required(knots[i], 'knots[i]');
                        if (i > 0)
                            assert.ok(
                                x > required(knots[i - 3], 'knots[i - 3]') + 0.05,
                                `${id} ${mode} act ${act}: knots increase`
                            );
                        const left = h(x - e),
                            mid = h(x),
                            right = h(x + e);
                        assert.ok(Math.abs(mid - required(knots[i + 1], 'knots[i + 1]')) < 1e-9, 'height on the knot');
                        assert.ok(Math.abs(right - left) < 1e-3, `${id} ${mode} ${seed}: C0 at ${x}`);
                        const dL = (mid - left) / e,
                            dR = (right - mid) / e;
                        assert.ok(
                            Math.abs(dL - dR) < 0.02,
                            `${id} ${mode} ${seed}: C1 at ${x} (${dL.toFixed(4)} vs ${dR.toFixed(4)})`
                        );
                        knotsChecked++;
                    }
                }
                // Act 1 joins the authored intro with its own height and slope.
                const x1 = ACT_LENGTH;
                assert.ok(Math.abs(h(x1 - 1e-7) - h(x1)) < 1e-5);
                assert.ok(
                    Math.abs((h(x1) - h(x1 - e)) / e - (h(x1 + e) - h(x1)) / e) < 0.02,
                    `${id} ${mode}: intro seam slope`
                );
                // Chunk seams: the same function on both sides of every 48 u boundary.
                for (let c = 1; c * 48 < ACTS * ACT_LENGTH; c++) {
                    const x = c * 48;
                    if (inVoid(level, x, 0.5)) continue;
                    assert.ok(Math.abs(h(x - 1e-6) - h(x + 1e-6)) < 1e-4, `${id} chunk seam ${x}`);
                }
                // Dense sweep outside voids: moderate slope, no jumps.
                for (let x = 0; x < ACTS * ACT_LENGTH; x += 0.2) {
                    if (inVoid(level, x, 0.6)) continue;
                    const slope = Math.abs(slopeOf(h, x));
                    worstSlope = Math.max(worstSlope, slope);
                    assert.ok(slope <= 1.15, `${id} ${mode} ${seed}: slope ${slope.toFixed(3)} at ${x}`);
                    assert.ok(Math.abs(h(x + 0.2) - h(x)) <= 0.25, `${id} ${mode}: jump at ${x}`);
                }
            }
        }
    }
    assert.ok(knotsChecked > 50000, `knots checked ${knotsChecked}`);
    assert.ok(worstSlope > 0.5, 'the sweep sees real relief');
});

void test('seeded terrain: heights stay bounded (shadows / parallax) and biomes keep their character', () => {
    const stats = {} as Record<(typeof ORIGINAL)[number], { slope: number; steps: number }>;
    for (const id of ORIGINAL) {
        let low = Infinity,
            high = -Infinity,
            slopeSum = 0,
            n = 0,
            steps = 0;
        for (const seed of SEEDS) {
            const level = seededLevel(rawLevel(id), seed),
                h: Surface = (x) => terrainHeight(level, x);
            for (let x = 0; x < 60 * ACT_LENGTH; x += 0.5) {
                if (inVoid(level, x)) continue;
                low = Math.min(low, h(x));
                high = Math.max(high, h(x));
                slopeSum += Math.abs(slopeOf(h, x));
                n++;
            }
            for (let act = 1; act < 60; act++)
                steps += actLayout(level, act).phrases.filter((p) => p.type === 'step').length;
        }
        assert.ok(low > -16 && high < 10, `${id}: height range ${low.toFixed(1)}..${high.toFixed(1)}`);
        stats[id] = { slope: slopeSum / n, steps };
    }
    // Canyon steeper than the oasis; terraces (steps) are a ruins / canyon signature.
    assert.ok(stats['les-falaises-roses'].slope > stats['jardins-du-ciel'].slope * 1.2, JSON.stringify(stats));
    assert.ok(stats['arches-de-lune'].steps > stats['jardins-du-ciel'].steps * 2, JSON.stringify(stats));
    assert.ok(stats['les-falaises-roses'].steps > stats['aube-des-dunes'].steps, JSON.stringify(stats));
});

void test('hazard / phrase queries for later waves (storm, HUD) and a benchmark of the hot path', (t) => {
    const level = seededLevel(rawLevel('les-falaises-roses'), 5);
    let seen = 0;
    for (let act = 2; act < 30; act++) {
        const layout = actLayout(level, act);
        for (const gap of layout.gaps) {
            assert.equal(hazardAt(level, (gap.x0 + gap.x1) / 2), gap);
            assert.equal(gapAt(level, gap.x0), null, 'the lip itself is ground');
            seen++;
        }
        for (const rock of layout.rocks) assert.equal(hazardAt(level, rock.x), rock);
        for (const phrase of layout.phrases)
            assert.equal(phraseAt(level, (phrase.x0 + phrase.x1) / 2)?.type, phrase.type);
    }
    assert.ok(seen > 0);
    assert.equal(hazardAt(rawLevel('les-falaises-roses'), 500), null);
    assert.equal(phraseAt(level, 100), null, 'the authored intro has no phrases');
    // Benchmark: height queries on warm plans, and cold act builds.
    const warm = seededLevel(rawLevel('aube-des-dunes'), 1);
    for (let x = 0; x < 10 * ACT_LENGTH; x += 1) terrainHeight(warm, x);
    let sink = 0;
    const calls = 2e6;
    let start = performance.now();
    for (let i = 0; i < calls; i++) sink += terrainHeight(warm, 480 + (i % 1900) * 1.13);
    const perCall = ((performance.now() - start) * 1e6) / calls;
    const cold = seededLevel(rawLevel('les-falaises-roses'), 2);
    start = performance.now();
    for (let act = 1; act <= 60; act++) actLayout(cold, act);
    const perAct = (performance.now() - start) / 60;
    start = performance.now();
    for (let act = 1; act <= 60; act++) F.actFeatures(cold, act);
    const featuresPerAct = (performance.now() - start) / 60;
    t.diagnostic(
        `terrainHeight ${perCall.toFixed(0)} ns/call, act plan ${perAct.toFixed(2)} ms, features ${featuresPerAct.toFixed(2)} ms/act (sink ${sink.toFixed(0)})`
    );
    assert.ok(perCall < 1000, `terrainHeight ${perCall} ns`);
    assert.ok(perAct < 10 && featuresPerAct < 10, `plan ${perAct} ms, features ${featuresPerAct} ms`);
});
