import assert from 'node:assert/strict';
import { test } from 'node:test';
import './stubs.ts';
import { weatherThree } from './mocks.ts';
import type { WeatherFrame, WeatherFx } from '../../../Scripts/journey/particles/types.ts';
import { scrollPhase, weatherCount } from '../../../Scripts/journey/particles/weather.ts';

void test('weather particles: wrapped scroll phases and live counts', () => {
    const cases: [number, number, number, number, number][] = [
        [-13, 1e5, 123456.7, 1.3, 38],
        [4, 0, -50, 0.75, 22],
        [-15, 12.5, 9e5, 1, 66],
    ];
    for (const [v, t, cam, f, box] of cases) {
        const phase = scrollPhase(v, t, cam, f, box);
        assert.ok(phase >= 0 && phase < 1);
        const exact = ((v * t - cam) * f) / box;
        assert.ok(Math.abs(phase - (exact - Math.floor(exact))) < 1e-9);
    }
    // World-anchored: moving the camera by one box width at factor 1 returns to the same phase.
    assert.ok(Math.abs(scrollPhase(-13, 3, 100, 1, 40) - scrollPhase(-13, 3, 140, 1, 40)) < 1e-9);
    assert.equal(weatherCount(220, 0), 0);
    assert.equal(weatherCount(220, NaN), 0);
    assert.equal(weatherCount(220, 0.5), 110);
    assert.equal(weatherCount(220, 3), 220);
});

void test('weather particles: the effects tier limits live counts without rebuilding; idle meshes are never drawable', async () => {
    const { createWeatherParticles } = await import('../../../Scripts/journey/particles.ts');
    const { hasDrawRange } = await import('../../../Scripts/journey/draw-range.ts');
    const { EFFECT_TIERS } = await import('../../../Scripts/journey/effects-tier.ts');
    const { threeMock, created, Color } = weatherThree();
    const { full, reduced } = EFFECT_TIERS;
    const particles = createWeatherParticles(threeMock, { streaks: full.streaks, banks: full.banks });
    const before = { ...created };
    const fx: WeatherFx = { thin: 1, drizzle: 0, sandstorm: 1, breeze: 0, dusty: 1, mist: 0 };
    const frame: WeatherFrame = {
        camX: 1e5,
        camY: 4,
        viewW: 32,
        viewH: 18,
        delta: 1 / 60,
        ground: 0,
        weather: { gust: 0.5, headwind: 0.2 },
        fx,
        colors: { rain: new Color(), dust: new Color(), haze: new Color() } as unknown as WeatherFrame['colors'],
    };
    const check = () => {
        for (const mesh of particles.meshes)
            assert.ok(!mesh.visible || hasDrawRange(mesh), `${mesh.name} visible with an empty range`);
    };
    particles.update(frame);
    check();
    assert.equal(particles.streaks.geometry.drawRange.count, full.streaks * 6);
    assert.equal(particles.banks.geometry.drawRange.count, full.banks * 6);
    particles.setLimits(reduced.streaks, reduced.banks);
    particles.update(frame);
    check();
    assert.equal(particles.streaks.geometry.drawRange.count, reduced.streaks * 6);
    assert.equal(particles.banks.geometry.drawRange.count, reduced.banks * 6);
    assert.deepEqual(particles.limits, { streaks: reduced.streaks, banks: reduced.banks });
    fx.sandstorm = 0.5;
    particles.update(frame);
    assert.equal(particles.streaks.geometry.drawRange.count, Math.round(reduced.streaks * 0.5) * 6);
    // Above capacity or unset: back to the capacity.
    particles.setLimits(1e6, NaN);
    particles.update(frame);
    assert.equal(particles.banks.geometry.drawRange.count, full.banks * 6);
    // Clear weather / no fx: hidden, empty range, not drawable.
    frame.fx = null;
    particles.update(frame);
    check();
    for (const mesh of particles.meshes) {
        assert.equal(mesh.visible, false);
        assert.equal(hasDrawRange(mesh), false);
    }
    assert.deepEqual(created, before, 'limits never rebuild geometry or meshes');
    particles.dispose();
});
