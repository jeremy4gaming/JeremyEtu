import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    SETTINGS_KEY,
    defaultSettings,
    normalizeSettings,
    mergeSettings,
    loadSettings,
    saveSettings,
    updateSettings,
    applySettings,
    prefersReducedMotion,
    TEXT_SIZES,
} from '../../Scripts/journey/runtime/Settings.ts';
import type { Settings } from '../../Scripts/journey/runtime/Settings.ts';
import type { JourneyState } from '../../Scripts/journey/runtime/State.ts';
import { memoryStorage } from './journey-settings-helpers.ts';

function storedSettings(storage: ReturnType<typeof memoryStorage>): Settings {
    return JSON.parse(storage.map.get(SETTINGS_KEY) ?? 'null');
}

void test('defaults when storage is empty and nothing is written', () => {
    const storage = memoryStorage();
    assert.deepEqual(loadSettings(storage), defaultSettings());
    assert.equal(storage.writes, 0);
});

void test('legacy journey-volume-* keys migrate once into journey-settings-v1 and stay in place', () => {
    const storage = memoryStorage({
        'journey-volume-master': '40',
        'journey-volume-ambient': '0',
        'journey-volume-sfx': 'x',
    });
    const settings = loadSettings(storage);
    assert.deepEqual(settings.volumes, { master: 40, music: 100, sfx: 100, ambient: 0 });
    assert.deepEqual(storedSettings(storage).volumes, settings.volumes);
    assert.equal(storage.map.get('journey-volume-master'), '40', 'legacy keys are left read-only');
    // Once the v1 key exists, legacy keys are ignored.
    storage.map.set('journey-volume-master', '5');
    assert.equal(loadSettings(storage).volumes.master, 40);
});

void test('corrupt or out-of-range values normalize safely', () => {
    const storage = memoryStorage({ [SETTINGS_KEY]: '{not json' });
    assert.deepEqual(loadSettings(storage), defaultSettings());
    const normalized = normalizeSettings({
        sound: 'yes',
        volumes: { master: 180, music: -4, sfx: 33.6 },
        touchButton: 'top',
    });
    assert.equal(normalized.sound, true);
    assert.deepEqual(normalized.volumes, { master: 100, music: 0, sfx: 34, ambient: 35 });
    assert.equal(normalized.touchButton, 'right');
});

void test('merge keeps untouched volume channels and persists', () => {
    const storage = memoryStorage();
    saveSettings({ ...defaultSettings(), volumes: { master: 60, music: 50, sfx: 70, ambient: 20 } }, storage);
    const updated = updateSettings({ sound: false, volumes: { music: 10 }, touchButton: 'left' }, storage);
    assert.deepEqual(updated.volumes, { master: 60, music: 10, sfx: 70, ambient: 20 });
    assert.equal(updated.sound, false);
    assert.equal(updated.touchButton, 'left');
    assert.deepEqual(loadSettings(storage), updated);
    assert.deepEqual(mergeSettings(updated, null), updated);
});

void test('disabled storage never throws', () => {
    const throwing = {
        getItem() {
            throw new Error('denied');
        },
        setItem() {
            throw new Error('denied');
        },
    };
    assert.deepEqual(loadSettings(throwing), defaultSettings());
    assert.doesNotThrow(() => updateSettings({ sound: false }, throwing));
    assert.deepEqual(loadSettings(null), defaultSettings());
});

void test('applySettings writes runtime volumes (0..1) and sound before audio exists', () => {
    const state = {
        sound: true,
        audio: null,
        volumes: { master: 1, music: 1, sfx: 1, ambient: 0.35 },
        hud: { root: { dataset: {} } },
    } as unknown as JourneyState;
    applySettings(state, {
        sound: false,
        volumes: { master: 50, music: 0, sfx: 100, ambient: 35 },
        touchButton: 'hidden',
    });
    assert.equal(state.sound, false);
    assert.deepEqual(state.volumes, { master: 0.5, music: 0, sfx: 1, ambient: 0.35 });
    assert.equal(state.hud?.root.dataset['touch'], 'hidden');
    assert.equal(state.settings?.touchButton, 'hidden');
});

void test('R2 settings: reduced motion, last mode and last level normalize and persist', () => {
    const storage = memoryStorage();
    assert.equal(loadSettings(storage).reducedMotion, 'system');
    const updated = updateSettings({ reducedMotion: 'on', lastMode: 'zen', lastLevel: 'arches-de-lune' }, storage);
    assert.deepEqual([updated.reducedMotion, updated.lastMode, updated.lastLevel], ['on', 'zen', 'arches-de-lune']);
    const bad = normalizeSettings({
        reducedMotion: 'maybe',
        lastMode: 'story',
        lastLevel: '../../x',
        lastChapter: '../../ch',
        premiseSeen: 'yes',
    });
    assert.deepEqual(
        [bad.reducedMotion, bad.lastMode, bad.lastLevel, bad.lastChapter, bad.premiseSeen],
        ['system', 'libre', null, null, false]
    );
    const voyage = updateSettings({ lastMode: 'voyage', lastChapter: 'ch3', premiseSeen: true }, storage);
    assert.deepEqual(
        [voyage.lastMode, voyage.lastChapter, voyage.premiseSeen, voyage.lastLevel],
        ['voyage', 'ch3', true, 'arches-de-lune']
    );
    assert.equal(prefersReducedMotion({ reducedMotion: 'on' }), true);
    assert.equal(prefersReducedMotion({ reducedMotion: 'off' }, { matches: true }), false);
    assert.equal(prefersReducedMotion({ reducedMotion: 'system' }, { matches: true }), true);
    assert.equal(prefersReducedMotion({ reducedMotion: 'system' }, null), false);
});

void test('accessibility settings default, normalize and persist in journey-settings-v1', () => {
    const defaults = defaultSettings();
    assert.deepEqual(
        [defaults.textSize, defaults.hudContrast, defaults.palette, defaults.jumpMode, defaults.subtitleSize],
        [100, 'standard', 'standard', 'hold', 'm']
    );
    const bad = normalizeSettings({
        textSize: 130,
        hudContrast: 'max',
        palette: 'rgb',
        jumpMode: 'tap',
        subtitleSize: 'xl',
    });
    assert.deepEqual(
        [bad.textSize, bad.hudContrast, bad.palette, bad.jumpMode, bad.subtitleSize],
        [100, 'standard', 'standard', 'hold', 'm']
    );
    assert.equal(normalizeSettings({ textSize: '150' }).textSize, 150, 'string sizes from older writers are accepted');
    assert.deepEqual(TEXT_SIZES, [100, 125, 150]);
    const storage = memoryStorage();
    updateSettings(
        { textSize: 125, hudContrast: 'high', palette: 'colorblind', jumpMode: 'toggle', subtitleSize: 'l' },
        storage
    );
    const stored = storedSettings(storage);
    assert.deepEqual(
        [stored.textSize, stored.hudContrast, stored.palette, stored.jumpMode, stored.subtitleSize],
        [125, 'high', 'colorblind', 'toggle', 'l']
    );
    assert.equal(
        updateSettings({ sound: false }, storage).jumpMode,
        'toggle',
        'other writes keep the accessibility keys'
    );
});

void test('graphics (effects tier) setting normalizes to GRAPHICS_MODES and reaches state.settings', async () => {
    const { GRAPHICS_MODES, resolveEffectsTier, createRenderQuality } =
        await import('../../Scripts/journey/RenderQuality.ts');
    assert.equal(defaultSettings().graphics, 'auto');
    for (const mode of GRAPHICS_MODES) assert.equal(normalizeSettings({ graphics: mode }).graphics, mode);
    assert.equal(normalizeSettings({ graphics: 'ultra' }).graphics, 'auto');
    assert.equal(normalizeSettings({ graphics: 7 }).graphics, 'auto');
    const storage = memoryStorage();
    assert.equal(updateSettings({ graphics: 'reduced' }, storage).graphics, 'reduced');
    assert.equal(loadSettings(storage).graphics, 'reduced', 'persisted');
    assert.equal(
        mergeSettings(loadSettings(storage), { jumpMode: 'toggle' }).graphics,
        'reduced',
        'kept by unrelated merges'
    );
    // Render.js calls resolveEffectsTier(state.performance, state.settings, width) every frame.
    const state = {
        sound: true,
        audio: null,
        volumes: { master: 1, music: 1, sfx: 1, ambient: 0.35 },
        performance: createRenderQuality(),
    } as unknown as JourneyState;
    applySettings(state, loadSettings(storage));
    assert.equal(resolveEffectsTier(state.performance, state.settings, 1920).name, 'reduced');
    applySettings(state, mergeSettings(state.settings, { graphics: 'full' }));
    assert.equal(resolveEffectsTier(state.performance, state.settings, 400).name, 'full');
});
