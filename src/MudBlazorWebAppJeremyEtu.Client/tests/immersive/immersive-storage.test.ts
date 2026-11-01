import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseEconomy, parseGameSettings, serializeGameSettings } from '../../Scripts/immersive/storage.ts';
import type { GameSettings } from '../../Scripts/immersive/storage.ts';

void test('missing settings fall back to the defaults', () => {
    assert.deepEqual(parseGameSettings(null), {
        enabled: true,
        musicVolume: 0.62,
        sfxVolume: 0.82,
        quality: 'balanced',
        reducedEffects: false,
    });
});

void test('invalid quality and out-of-range volumes are corrected', () => {
    const parsed = parseGameSettings(
        JSON.stringify({ quality: 'ultra', musicVolume: 9, sfxVolume: -3, soundEnabled: false, reducedEffects: true })
    );
    assert.equal(parsed.quality, 'balanced');
    assert.equal(parsed.musicVolume, 1);
    assert.equal(parsed.sfxVolume, 0);
    assert.equal(parsed.enabled, false);
    assert.equal(parsed.reducedEffects, true);
});

void test('settings round-trip through the storage format', () => {
    const settings: GameSettings = {
        enabled: false,
        musicVolume: 0.3,
        sfxVolume: 0.7,
        quality: 'high',
        reducedEffects: true,
    };
    assert.deepEqual(parseGameSettings(serializeGameSettings(settings)), settings);
});

void test('economy always owns the default colour and ignores unknown colours', () => {
    const economy = parseEconomy(
        JSON.stringify({ ownedColors: ['#f472b6', '#000000'], selectedColor: '#000000', bigCoinsByLevel: { a: 2 } })
    );
    assert.ok(economy.ownedColors.has('#22d3ee'));
    assert.ok(economy.ownedColors.has('#f472b6'));
    assert.ok(!economy.ownedColors.has('#000000'));
    assert.equal(economy.selectedColor, '#22d3ee');
    assert.deepEqual(economy.bigCoinsByLevel, { a: 2 });
});
