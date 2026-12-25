// The settings of the player: what the browser keeps of them, and what they change in the run.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { chooseEffects, EFFECT_TIERS } from '../../../Scripts/journey/effects-tier.ts';
import type { Hud } from '../../../Scripts/journey/runtime/hud-view.ts';
import { applySettings, changeSettings, prefersReducedMotion } from '../../../Scripts/journey/runtime/settings.ts';
import { SETTINGS_KEY, loadSettings, readSettings } from '../../../Scripts/journey/runtime/settings/stored.ts';
import { createState } from '../../../Scripts/journey/runtime/state.ts';
import { memoryStorage } from '../support/memory-storage.ts';

const FIRST = readSettings(null);
const REFUSED = {
    getItem(): string | null {
        throw new Error('SecurityError');
    },
    setItem() {
        throw new Error('QuotaExceededError');
    },
};
const kept = (settings: object) => memoryStorage({ [SETTINGS_KEY]: JSON.stringify(settings) });

/** The answer of the system to every media query, for one test. */
function systemSays(t: TestContext, matches: boolean) {
    const system = { matches };
    const asked = t.mock.fn(() => system);
    Object.assign(globalThis, { matchMedia: asked });
    t.after(() => Reflect.deleteProperty(globalThis, 'matchMedia'));
    return { asked, system };
}

void test('a first visit has them all, and writes nothing', () => {
    const storage = memoryStorage();
    assert.deepEqual(loadSettings(storage), {
        sound: true,
        volumes: { master: 100, music: 100, sfx: 100, ambient: 35 },
        touchButton: 'right',
        reducedMotion: 'system',
        lastMode: 'libre',
        lastLevel: null,
        lastChapter: null,
        premiseSeen: false,
        textSize: 100,
        hudContrast: 'standard',
        palette: 'standard',
        subtitleSize: 'm',
        jumpMode: 'hold',
        graphics: 'auto',
    });
    assert.equal(storage.writes, 0);
});

void test('each one is read on its own: a wrong one takes its first value', () => {
    const read = loadSettings(
        kept({
            sound: 'no',
            volumes: { master: 180, music: -4, sfx: 33.6, ambient: '80' },
            touchButton: 'top',
            lastMode: 'story',
            lastLevel: 7,
            premiseSeen: 'yes',
            textSize: 130,
            jumpMode: 'toggle',
            graphics: 'ultra',
        })
    );
    assert.deepEqual(read, {
        ...FIRST,
        volumes: { master: 100, music: 0, sfx: 34, ambient: 35 },
        jumpMode: 'toggle',
    });
    for (const text of ['{not json', 'null', '[]', '"libre"'])
        assert.deepEqual(loadSettings(memoryStorage({ [SETTINGS_KEY]: text })), FIRST, text);
});

void test('a change is written with what another tab has stored since', () => {
    const storage = memoryStorage(),
        state = createState();
    changeSettings(state, { volumes: { music: 10 }, touchButton: 'left' }, storage);
    changeSettings(createState(), { textSize: 150, volumes: { sfx: 0 } }, storage);
    changeSettings(state, { lastMode: 'zen', lastLevel: 'arches-de-lune' }, storage);
    const here = {
        ...FIRST,
        volumes: { ...FIRST.volumes, music: 10 },
        touchButton: 'left',
        lastMode: 'zen',
        lastLevel: 'arches-de-lune',
    };
    assert.deepEqual(state.settings, here);
    assert.deepEqual(loadSettings(storage), { ...here, volumes: { ...here.volumes, sfx: 0 }, textSize: 150 });
});

void test('without a storage they last as long as the visit', () => {
    for (const storage of [null, REFUSED]) {
        const state = createState();
        assert.deepEqual(loadSettings(storage), FIRST);
        changeSettings(state, { sound: false }, storage);
        changeSettings(state, { textSize: 125 }, storage);
        assert.deepEqual([state.settings.sound, state.settings.textSize], [false, 125]);
    }
});

void test('they reach the run: the sound before it starts, the button, the effects', (t) => {
    systemSays(t, false);
    const state = createState();
    state.hud = { root: { dataset: {} }, refs: {} } as unknown as Hud;
    const volumes = { master: 50, music: 0, sfx: 100, ambient: 35 };
    applySettings(state, { ...FIRST, sound: false, volumes, touchButton: 'hidden', graphics: 'reduced' });
    assert.equal(state.sound, false);
    assert.deepEqual(state.volumes, { master: 0.5, music: 0, sfx: 1, ambient: 0.35 });
    assert.equal(state.hud.root.dataset['touch'], 'hidden');
    state.size.width = 1920;
    assert.equal(chooseEffects(state), EFFECT_TIERS.reduced);
    state.size.width = 400;
    applySettings(state, { ...FIRST, graphics: 'full' });
    assert.equal(chooseEffects(state), EFFECT_TIERS.full);
});

void test('calmer movement: as the player asks, or else as the system does', (t) => {
    const { asked, system } = systemSays(t, true);
    const calm = (reducedMotion: 'system' | 'on' | 'off') => prefersReducedMotion({ ...FIRST, reducedMotion });
    assert.deepEqual([calm('on'), calm('off')], [true, false]);
    assert.equal(calm('system'), true);
    system.matches = false;
    assert.equal(calm('system'), false);
    assert.equal(asked.mock.callCount(), 1, 'asked at every image: the page is questioned once');
});
