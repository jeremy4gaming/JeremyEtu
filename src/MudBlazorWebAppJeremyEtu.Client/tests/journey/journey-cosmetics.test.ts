// R3 cosmetics (AssetAgent): catalog id -> readable linear colour, defaults,
// unknown ids, and the applier contract (local rider + trail, safe before the rider).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COSMETICS, COSMETIC_SLOTS, DEFAULT_EQUIPPED } from '../../Scripts/journey/meta/Catalog.ts';
import {
    COSMETIC_LUMA,
    applyCosmetics,
    clampLuminance,
    cosmeticColor,
    hexToLinear,
    luminance,
    resolveCosmetics,
} from '../../Scripts/journey/runtime/Cosmetics.ts';
import type { CosmeticSlot, CosmeticsState, LinearColor } from '../../Scripts/journey/runtime/Cosmetics.ts';
import { required } from '../../Scripts/shared/required.ts';

type Colors = Parameters<NonNullable<NonNullable<NonNullable<CosmeticsState['rider']>['userData']>['setCosmetics']>>[0];
type TestState = CosmeticsState & { remote: Map<string, unknown> };

const close = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≉ ${b}`);
const edge = (band: readonly number[], index: number) => required(band[index], `luma[${index}]`);

function linear(color: LinearColor | null): LinearColor {
    assert.ok(color);
    return color;
}

function fakeColor(r: number, g: number, b: number) {
    return {
        r,
        g,
        b,
        setRGB(nr: number, ng: number, nb: number) {
            this.r = nr;
            this.g = ng;
            this.b = nb;
            return this;
        },
    };
}

void test('hex -> linear follows the sRGB transfer (three ColorManagement)', () => {
    const white = linear(hexToLinear('#ffffff'));
    close(white.r, 1);
    close(white.g, 1);
    close(white.b, 1);
    const mid = linear(hexToLinear('#808080'));
    close(mid.r, 0.2158605, 1e-6);
    assert.deepEqual(hexToLinear('#abc'), hexToLinear('#aabbcc'));
    assert.equal(hexToLinear('nope'), null);
    assert.equal(hexToLinear(null), null);
});

void test('every catalog colour resolves inside its slot band; in-band colours keep their value', () => {
    for (const item of COSMETICS) {
        const found = cosmeticColor(item.id, item.slot);
        if (!item.color) {
            assert.equal(found, null, item.id);
            continue;
        }
        const color = linear(found);
        const band = COSMETIC_LUMA[item.slot as CosmeticSlot];
        const lo = edge(band, 0),
            hi = edge(band, 1);
        const y = luminance(color);
        assert.ok(y >= lo - 1e-9 && y <= hi + 1e-9, `${item.id} luminance ${y}`);
        const raw = linear(hexToLinear(item.color));
        const rawY = luminance(raw);
        if (rawY >= lo && rawY <= hi) {
            close(color.r, raw.r);
            close(color.g, raw.g);
            close(color.b, raw.b);
        } else {
            // Hue kept: channel ratios unchanged (no channel saturates in the catalog).
            close(color.r * raw.g, color.g * raw.r, 1e-9);
            close(color.g * raw.b, color.b * raw.g, 1e-9);
        }
    }
    // Known clamps (ArtDirection): ivory scarf, ink scarf, nacre/obsidian boards, pale outfit.
    close(luminance(linear(cosmeticColor('S6', 'scarf'))), edge(COSMETIC_LUMA.scarf, 1));
    close(luminance(linear(cosmeticColor('S8', 'scarf'))), edge(COSMETIC_LUMA.scarf, 0));
    close(luminance(linear(cosmeticColor('B5', 'board'))), edge(COSMETIC_LUMA.board, 1));
    close(luminance(linear(cosmeticColor('B4', 'board'))), edge(COSMETIC_LUMA.board, 0));
    close(luminance(linear(cosmeticColor('O5', 'outfit'))), edge(COSMETIC_LUMA.outfit, 1));
    // Unchanged example: Laiton board.
    const brass = linear(hexToLinear('#c9a24a'));
    close(linear(cosmeticColor('B3', 'board')).g, brass.g);
});

void test('clampLuminance handles black and unknown slots', () => {
    const black = clampLuminance({ r: 0, g: 0, b: 0 }, 'scarf');
    close(luminance(black), edge(COSMETIC_LUMA.scarf, 0));
    const same = { r: 0.9, g: 0.9, b: 0.9 };
    assert.equal(clampLuminance(same, 'hat'), same);
    close(same.r, 0.9);
});

void test('defaults resolve to null colours (current look)', () => {
    const resolved = resolveCosmetics(DEFAULT_EQUIPPED);
    assert.deepEqual(resolved.ids, { ...DEFAULT_EQUIPPED });
    for (const slot of COSMETIC_SLOTS as CosmeticSlot[]) assert.equal(resolved[slot], null, slot);
    assert.deepEqual(resolveCosmetics(undefined).ids, { ...DEFAULT_EQUIPPED });
    assert.deepEqual(resolveCosmetics(null).ids, { ...DEFAULT_EQUIPPED });
});

void test('unknown, missing and wrong-slot ids fall back to the slot default', () => {
    const resolved = resolveCosmetics({ scarf: 'S999', board: 'S2', outfit: 42, trail: undefined });
    assert.deepEqual(resolved.ids, { ...DEFAULT_EQUIPPED });
    for (const slot of COSMETIC_SLOTS as CosmeticSlot[]) assert.equal(resolved[slot], null, slot);
    assert.equal(cosmeticColor('S2', 'board'), null);
    assert.equal(cosmeticColor('??', 'scarf'), null);
    const mixed = resolveCosmetics({ scarf: 'S4', board: 'B3', outfit: 'O2', trail: 'T3' });
    assert.deepEqual(mixed.ids, { scarf: 'S4', board: 'B3', outfit: 'O2', trail: 'T3' });
    for (const slot of COSMETIC_SLOTS as CosmeticSlot[])
        assert.ok(mixed[slot] && Number.isFinite(mixed[slot]?.r), slot);
});

void test('applyCosmetics: safe before the rider, tints local rider and trail, restores trail default', () => {
    assert.equal(applyCosmetics(null, DEFAULT_EQUIPPED), null);
    const state: TestState = { rider: null, trailMaterial: null, remote: new Map() };
    const early = applyCosmetics(state, { scarf: 'S5', board: 'B2', outfit: 'O3', trail: 'T2' });
    assert.equal(early?.ids.scarf, 'S5');

    // Level scene created later: re-apply the remembered set.
    const calls: Colors[] = [];
    const remoteCalls: Colors[] = [];
    state.rider = {
        userData: {
            setCosmetics: (value: Colors) => {
                calls.push(value);
            },
        },
    };
    state.remote.set('peer', { group: { userData: { setCosmetics: (value: Colors) => remoteCalls.push(value) } } });
    state.trailMaterial = { color: fakeColor(1, 0.75, 0.35), userData: {} } as unknown as NonNullable<
        TestState['trailMaterial']
    >;
    const trailColor = () => state.trailMaterial?.color as LinearColor;
    applyCosmetics(state);
    assert.equal(calls.length, 1);
    const applied = required(calls[0], 'calls[0]');
    assert.deepEqual(Object.keys(applied).sort(), ['board', 'outfit', 'scarf']);
    assert.deepEqual(applied.scarf, cosmeticColor('S5', 'scarf'));
    assert.deepEqual(applied.outfit, cosmeticColor('O3', 'outfit'));
    const petals = linear(cosmeticColor('T2', 'trail'));
    close(trailColor().r, petals.r);
    close(trailColor().b, petals.b);
    assert.equal(remoteCalls.length, 0);

    // Back to defaults: rider gets nulls, trail gets the captured level accent.
    applyCosmetics(state, DEFAULT_EQUIPPED);
    assert.deepEqual(calls[1], { scarf: null, board: null, outfit: null });
    assert.equal(trailColor().r, 1);
    assert.equal(trailColor().g, 0.75);
    assert.equal(trailColor().b, 0.35);

    // Rider without the hook (older template) is ignored.
    state.rider = { userData: {} };
    assert.doesNotThrow(() => applyCosmetics(state, { scarf: 'S2' }));
});
