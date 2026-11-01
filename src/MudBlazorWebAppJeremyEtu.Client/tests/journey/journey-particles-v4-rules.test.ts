import assert from 'node:assert/strict';
import { test } from 'node:test';
import { required } from '../../Scripts/shared/required.ts';

void test('V4 rules: tiers only degrade, the storm never covers the rider, engulf and pulse timing', async () => {
    const rules = await import('../../Scripts/journey/VfxRules.ts');
    const { EFFECT_TIERS } = await import('../../Scripts/journey/RenderQuality.ts');
    const { full, reduced } = rules.VFX_TIERS;
    assert.equal(rules.vfxTier(EFFECT_TIERS.full), full);
    assert.equal(rules.vfxTier(EFFECT_TIERS.reduced), reduced);
    assert.equal(rules.vfxTier(undefined), full);
    for (const key of [
        'burst',
        'ribbon',
        'speedStreaks',
        'flowStreaks',
        'stormStreaks',
        'stormDetail',
        'chasmRate',
        'stormLiftRate',
    ] as const) {
        assert.ok(reduced[key] <= full[key], `reduced ${key} ≤ full`);
    }
    assert.ok(reduced.stormLayerStart >= full.stormLayerStart, 'reduced drops storm layers');
    assert.equal(reduced.chromatic, false);
    for (const key of ['burst', 'ribbon', 'stormStreaks'] as const)
        assert.ok(full[key] <= rules.VFX_CAPACITY[key], `capacity ≥ ${key}`);
    assert.ok(full.flowStreaks <= rules.VFX_CAPACITY.speedStreaks);
    // Depth ordering: front layers end behind the front; the layers are sorted back to front.
    assert.deepEqual(rules.stormLayerViolations(), []);
    assert.ok(
        rules.STORM_LAYERS.some((layer) => layer.z > rules.RIDER_Z),
        'a veil passes in front of the dunes'
    );
    assert.ok(
        rules.STORM_LAYERS.some((layer) => layer.z < rules.RIDER_Z && rules.stormLayerExtent(layer) > 0),
        'layers behind the rider may lean past the front (depth test keeps the rider)'
    );
    const bad = [{ ...required(rules.STORM_LAYERS[3], 'STORM_LAYERS[3]'), name: 'bad', front: 0 }];
    assert.deepEqual(rules.stormLayerViolations(bad), ['bad'], 'a front layer reaching the front is flagged');
    assert.ok(rules.STORM_STREAK_Z.max < rules.RIDER_Z, 'storm streaks stay behind the rider');
    // Vignette: nothing before the first warning, monotonic, capped.
    assert.equal(rules.stormVignette(0.3), 0);
    let last = 0;
    for (let d = 0.45; d <= 1; d += 0.05) {
        const v = rules.stormVignette(d);
        assert.ok(v >= last);
        last = v;
    }
    assert.ok(rules.stormVignette(1, true) > rules.stormVignette(1, false) && rules.stormVignette(1, true) <= 0.72);
    // Pulse ≤ 3 Hz, steady under reduced motion, none outside last chance.
    assert.ok(rules.STORM_PULSE_HZ < 3);
    assert.equal(rules.stormPulse(1.3, false), 0);
    assert.equal(rules.stormPulse(1.3, true, true), 0.5);
    // Engulf: 0 → 1 over ENGULF_TIME, eased, and the rest veil is partial.
    assert.equal(rules.engulfAmount(0), 0);
    assert.equal(rules.engulfAmount(rules.ENGULF_TIME), 1);
    assert.ok(rules.engulfAmount(rules.ENGULF_TIME / 2) === 0.5);
    assert.ok(rules.ENGULF_TIME <= 0.8 && rules.ENGULF_REST > 0 && rules.ENGULF_REST < 1);
    // Streak counts follow danger and the tier capacity.
    assert.equal(rules.stormStreakCount(24, 0.3), 0);
    assert.equal(rules.stormStreakCount(24, 1), 24);
    assert.equal(rules.stormStreakCount(reduced.stormStreaks, 1), 12);
});

void test('V4 rules: speed streaks (legacy numbers, Flow boost, reduced motion), Flow levels, trick poses', async () => {
    const rules = await import('../../Scripts/journey/VfxRules.ts');
    // Without boost / reduced motion: the pre-V4 formula over 12 clones.
    for (const speed of [8, 10, 11, 14, 19, 23, 28, 40]) {
        const rush = Math.max(0, (speed - 10) / 18);
        let legacy = 0;
        for (let i = 0; i < 12; i++) if (rush > 0.05 && i < Math.ceil(rush * 12)) legacy++;
        assert.equal(rules.speedStreakCount(speed, 12), Math.min(12, legacy), `speed ${speed}`);
    }
    assert.ok(rules.speedStreakCount(14, 18, 0.4) > rules.speedStreakCount(14, 12), 'Flow: denser');
    assert.ok(rules.speedStreakCount(30, 12, 0, true) <= 6, 'reduced motion halves the streaks');
    const v1 = rules.flowVisual(1, 1),
        v3 = rules.flowVisual(3, 1),
        off = rules.flowVisual(2, 0);
    for (const key of ['ribbon', 'width', 'aura', 'streakBoost'] as const)
        assert.ok(v3[key] > v1[key], `level III > I: ${key}`);
    assert.equal(off.ribbon, 0);
    assert.equal(off.aura, 0);
    assert.equal(rules.flowVisual(9, 1).ribbon, v3.ribbon, 'level clamps to III');
    const air = {
        grounded: false,
        wing: false,
        pressed: true,
        spinDir: -1,
        wipeout: 0,
        grab: 0,
        grabTotal: 0.4,
        grabBase: 0.4,
    };
    assert.deepEqual(rules.trickPoseTargets(air), { tuck: 1, layout: 0, stretch: 0 }, 'Salto: tuck');
    assert.deepEqual(
        rules.trickPoseTargets({ ...air, spinDir: 1 }),
        { tuck: 0, layout: 1, stretch: 0 },
        'Salto arrière: layout'
    );
    assert.deepEqual(
        rules.trickPoseTargets({ ...air, pressed: false, spinDir: 0, grab: 1, grabTotal: 0.55 }),
        { tuck: 0, layout: 0, stretch: 1 },
        'Saisie tendue: stretch'
    );
    assert.deepEqual(
        rules.trickPoseTargets({ ...air, pressed: false, spinDir: 1, grab: 1 }),
        { tuck: 0.65, layout: 0, stretch: 0 },
        'flip then grab: tucked grab'
    );
    assert.deepEqual(rules.trickPoseTargets({ ...air, grounded: true }), { tuck: 0, layout: 0, stretch: 0 });
    assert.deepEqual(rules.trickPoseTargets({ ...air, wing: true }), { tuck: 0, layout: 0, stretch: 0 });
    assert.deepEqual(rules.trickPoseTargets({ ...air, wipeout: 0.3 }), { tuck: 0, layout: 0, stretch: 0 });
    let value = 0;
    for (let i = 0; i < 30; i++) value = rules.easeToward(value, 1, 1 / 120);
    assert.ok(value > 0.95, 'eases in within ~0.25 s');
});

void test('V6 rules (ISS-036): grace reads as danger 0, the plume reaches in with danger and never covers the rider', async () => {
    const rules = await import('../../Scripts/journey/VfxRules.ts');
    assert.equal(rules.stormDanger(null), 0);
    assert.equal(rules.stormDanger({ enabled: false, danger: 0.9 }), 0, 'Voyage / Zen');
    assert.equal(rules.stormDanger({ enabled: true, active: false, danger: 0.9 }), 0, 'grace period');
    assert.equal(rules.stormDanger({ enabled: true, active: true, danger: 0.7 }), 0.7);
    assert.equal(rules.stormDanger({ enabled: true, danger: 0.7 }), 0.7, 'no `active` field: legacy shape');
    assert.equal(rules.stormDanger({ enabled: true, active: false, caught: true, danger: 0 }), 1);
    const P = rules.STORM_PLUME;
    // Nothing at or below the run-start danger; monotonic in danger; layout-scaled.
    assert.equal(rules.stormPlume(0.5, 'portrait', 11, 4).strength, 0);
    let last = -Infinity;
    for (let d = 0.5; d <= 1.0001; d += 0.02) {
        const plume = rules.stormPlume(d, 'portrait', 11, 20);
        assert.ok(plume.edge >= last - 1e-9, `monotonic at ${d}`);
        last = plume.edge;
    }
    assert.ok(rules.stormPlume(0.6, 'portrait', 11, 20).strength > 0.9, 'danger 0.6 already shows at full strength');
    assert.ok(rules.stormPlume(0.9, 'desktop', 46, 30).edge / 46 < rules.stormPlume(0.9, 'portrait', 46, 30).edge / 46);
    // Depth contract: the front quad (z > rider) always ends ≥ frontClear left of
    // the rider; the back quad (z < rider) is depth-safe and keeps its 0.5 contour
    // ≥ backClear left of it. Over every width / rider offset / danger.
    assert.ok(P.backZ < rules.RIDER_Z && P.frontZ > rules.RIDER_Z);
    for (const width of [6, 11, 12, 24, 46, 60])
        for (let offset = 0.5; offset < width; offset += 0.5)
            for (let d = 0.5; d <= 1; d += 0.05) {
                const plume = rules.stormPlume(d, 'portrait', width, offset);
                if (plume.front.strength > 0)
                    assert.ok(
                        plume.front.extent <= offset - P.frontClear + 1e-9,
                        `front at w ${width} o ${offset} d ${d}`
                    );
                if (plume.strength > 0)
                    assert.ok(plume.edge <= offset - P.backClear + 1e-9, `back at w ${width} o ${offset} d ${d}`);
            }
    // Vignette reach stops short of the rider; overtaking dust from danger 0.6, none under reduced motion.
    const vignetteCases: [number, number][] = [
        [0.2, 11],
        [0.38, 12],
        [0.44, 46],
    ];
    for (const [fx, w] of vignetteCases) {
        assert.ok(
            rules.stormVignetteReach(fx, w) + 0.055 <= fx - 1.2 / w + 1e-9 || rules.stormVignetteReach(fx, w) === 0.1
        );
    }
    assert.equal(rules.stormOvertakeCount(24, 0.59), 0);
    assert.ok(rules.stormOvertakeCount(24, 0.9) >= 8);
    assert.equal(rules.stormOvertakeCount(24, 0.95, true), 0);
});
