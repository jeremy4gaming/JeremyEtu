import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseEffects, EFFECT_TIERS, effectsTier, surfaceTextureSize } from '../../Scripts/journey/effects-tier.ts';
import { createState } from '../../Scripts/journey/runtime/state.ts';

void test('the effects follow the setting, or the screen, the pointer and the machine', () => {
    const { full, reduced, minimal } = EFFECT_TIERS;
    const desktop = { narrow: false, coarsePointer: false, strain: 'none' } as const;
    assert.equal(effectsTier('auto', desktop), full);
    assert.equal(effectsTier('auto', { ...desktop, narrow: true }), reduced);
    assert.equal(effectsTier('auto', { ...desktop, coarsePointer: true }), reduced);
    assert.equal(effectsTier('auto', { ...desktop, strain: 'slow' }), reduced);
    assert.equal(effectsTier('auto', { ...desktop, strain: 'overwhelmed' }), minimal);
    assert.equal(effectsTier('reduced', desktop), reduced);
    assert.equal(effectsTier('reduced', { ...desktop, strain: 'overwhelmed' }), minimal);
    assert.equal(effectsTier('full', { narrow: true, coarsePointer: true, strain: 'overwhelmed' }), full);
    assert.ok(reduced.reducedEffects && !full.reducedEffects);
    assert.ok(reduced.streaks < full.streaks && reduced.banks < full.banks && reduced.wildlife < full.wildlife);
    assert.deepEqual({ ...minimal, name: 'reduced', finish: true }, reduced);
    assert.equal(surfaceTextureSize(full, 1280), 2048);
    assert.equal(surfaceTextureSize(full, 1100), 1024);
    assert.equal(surfaceTextureSize(reduced, 1920), 1024);
});

void test('the effects are chosen again only when something has changed', (t) => {
    let asked = 0;
    Object.assign(globalThis, { matchMedia: () => ({ matches: asked++ < 0 }) });
    t.after(() => Reflect.deleteProperty(globalThis, 'matchMedia'));
    const state = createState();
    const chosen = (graphics: typeof state.settings.graphics, width: number) => {
        state.settings.graphics = graphics;
        state.size.width = width;
        return chooseEffects(state);
    };
    assert.equal(chosen('auto', 1280), EFFECT_TIERS.full);
    assert.equal(chosen('auto', 1290), EFFECT_TIERS.full);
    assert.equal(asked, 1);
    assert.equal(chosen('auto', 390), EFFECT_TIERS.reduced);
    assert.equal(chosen('full', 390), EFFECT_TIERS.full);
    state.performance.strain = 'overwhelmed';
    assert.equal(chosen('auto', 390), EFFECT_TIERS.minimal);
    assert.equal(state.effects.tier, EFFECT_TIERS.minimal);
});
