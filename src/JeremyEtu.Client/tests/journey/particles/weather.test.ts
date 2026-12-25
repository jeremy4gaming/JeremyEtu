import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Color } from 'three/webgpu';
import { hasDrawRange } from '../../../Scripts/journey/draw-range.ts';
import { EFFECT_TIERS } from '../../../Scripts/journey/effects-tier.ts';
import type { WeatherFrame } from '../../../Scripts/journey/particles/types.ts';
import { createWeatherParticles, scrollPhase, weatherCount } from '../../../Scripts/journey/particles/weather.ts';
import { createWeatherFx } from '../../../Scripts/journey/weather.ts';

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
    assert.equal(weatherCount(220, 0.5), 110);
    assert.equal(weatherCount(220, 3), 220);
});

void test('weather particles: the effects tier limits live counts without rebuilding; idle meshes are never drawable', () => {
    const { full, reduced } = EFFECT_TIERS;
    const particles = createWeatherParticles(full);
    const [banks, streaks] = particles.meshes;
    const fx = Object.assign(createWeatherFx(), { thin: 1, sandstorm: 1, dusty: 1 });
    const frame: WeatherFrame = {
        camX: 1e5,
        camY: 4,
        viewW: 32,
        viewH: 18,
        delta: 1 / 60,
        ground: 0,
        weather: { gust: 0.5, headwind: 0.2 },
        fx,
        colors: { rain: new Color(), dust: new Color(), haze: new Color() },
        limits: full,
    };
    const check = () => {
        for (const mesh of particles.meshes)
            assert.ok(!mesh.visible || hasDrawRange(mesh), `${mesh.name} visible with an empty range`);
    };
    particles.update(frame);
    check();
    assert.equal(streaks.geometry.drawRange.count, full.streaks * 6);
    assert.equal(banks.geometry.drawRange.count, full.banks * 6);
    frame.limits = reduced;
    particles.update(frame);
    check();
    assert.equal(streaks.geometry.drawRange.count, reduced.streaks * 6);
    assert.equal(banks.geometry.drawRange.count, reduced.banks * 6);
    fx.sandstorm = 0.5;
    particles.update(frame);
    assert.equal(streaks.geometry.drawRange.count, Math.round(reduced.streaks * 0.5) * 6);
    // Clear weather / no fx: hidden, empty range, not drawable.
    frame.fx = null;
    particles.update(frame);
    check();
    for (const mesh of particles.meshes) {
        assert.equal(mesh.visible, false);
        assert.equal(hasDrawRange(mesh), false);
    }
});
