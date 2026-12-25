import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    createCombo,
    comboActive,
    comboMultiplier,
    comboValue,
    extendCombo,
    endCombo,
    tickCombo,
    classifyLanding,
    wipeoutSpeed,
    tumbleSpan,
    COMBO_GRACE,
    COMBO_MAX_MULTIPLIER,
    FLIP_LINKS,
    FLIP_POINTS,
    PICKUP_LINKS,
    SKYWAY_LINKS,
} from '../../../Scripts/journey/combo.ts';
import { VOYAGE_FLOW } from '../../../Scripts/journey/world-sequence.ts';

void test('combo chain: flips and relics build a capped multiplier, grounded grace banks pending × multiplier', () => {
    const combo = createCombo();
    assert.equal(comboActive(combo), false);
    assert.equal(comboValue(combo), 0);
    // A single clean flip starts the chain at ×1.
    assert.equal(extendCombo(combo, FLIP_LINKS, FLIP_POINTS), 1);
    assert.equal(combo.grace, COMBO_GRACE);
    // A relic taken while live pushes it to ×2 (3 links).
    assert.equal(extendCombo(combo, PICKUP_LINKS, 100), 2);
    assert.equal(comboValue(combo), (FLIP_POINTS + 100) * 2);
    // Air time never consumes the window; grounded time does.
    assert.equal(tickCombo(combo, 5, false), null);
    assert.equal(combo.grace, COMBO_GRACE);
    let banked = null;
    let elapsed = 0;
    while (!banked && elapsed < 5) {
        banked = tickCombo(combo, 1 / 120, true);
        elapsed += 1 / 120;
    }
    assert.ok(Math.abs(elapsed - COMBO_GRACE) < 0.02, `banked after ${elapsed}s`);
    assert.deepEqual(banked, { points: 700, multiplier: 2, links: 3 });
    assert.equal(comboActive(combo), false);
    // Any action refreshes the window, so steady chaining never banks.
    extendCombo(combo, SKYWAY_LINKS);
    for (let index = 0; index < 20; index++) {
        assert.equal(tickCombo(combo, COMBO_GRACE * 0.9, true), null);
        extendCombo(combo, FLIP_LINKS, FLIP_POINTS);
    }
    assert.equal(comboMultiplier(combo), COMBO_MAX_MULTIPLIER);
    assert.equal(endCombo(combo).points, 20 * FLIP_POINTS * COMBO_MAX_MULTIPLIER);
});

void test('combo loss clears pending points; landing bands keep clean, difficult and wipeout distinct', () => {
    const combo = createCombo();
    extendCombo(combo, FLIP_LINKS * 2, FLIP_POINTS * 2);
    const lost = endCombo(combo);
    assert.equal(lost.points, FLIP_POINTS * 2 * 2);
    assert.equal(comboActive(combo), false);
    assert.equal(tickCombo(combo, 10, true), null);
    assert.equal(classifyLanding(1, 0.2), 'clean');
    assert.equal(classifyLanding(1, 1.2), 'ordinary');
    assert.equal(classifyLanding(0, 0.9), 'ordinary');
    assert.equal(classifyLanding(1, 1.6), 'difficult');
    assert.equal(classifyLanding(0, 2.1), 'difficult');
    assert.equal(classifyLanding(0, 2.4), 'wipeout');
    assert.equal(classifyLanding(2, Math.PI), 'wipeout');
    assert.equal(wipeoutSpeed(20), 11);
    assert.equal(wipeoutSpeed(9), VOYAGE_FLOW.floor);
    // The tumble always continues forward to an upright multiple of 2π.
    for (const angle of [-3.1, -2.3, 2.3, Math.PI]) {
        const end = angle - tumbleSpan(angle);
        assert.ok(tumbleSpan(angle) > 2 && tumbleSpan(angle) < 4.2);
        assert.ok(Math.abs(Math.sin(end)) < 1e-9 && Math.cos(end) > 0.999);
    }
});
