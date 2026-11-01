import test from 'node:test';
import assert from 'node:assert/strict';
import { EXPERIENCES, getExperience } from '../../Scripts/echo/Catalog.ts';
import { beatPosition } from '../../Scripts/echo/BeatClock.ts';
import {
    DEFAULT_SETTINGS,
    DEFAULT_BINDINGS,
    SETTINGS_KEY,
    normalizeSettings,
    loadSettings,
    saveSettings,
    normalizeBindings,
    bindingConflict,
    CONTROL_PRESETS,
} from '../../Scripts/echo/Settings.ts';
import { createPreviewInput, joystickVector, keyToken, keyAction } from '../../Scripts/echo/PreviewInput.ts';

void test('five intended experiences: three original musical sketches, one infinite, one story', () => {
    assert.equal(EXPERIENCES.length, 5);
    assert.equal(new Set(EXPERIENCES.map((experience) => experience.id)).size, 5);
    assert.deepEqual(
        EXPERIENCES.map((experience) => experience.kind),
        ['musical', 'musical', 'musical', 'infini', 'histoire']
    );
    const tracks = EXPERIENCES.filter((experience) => experience.kind === 'musical');
    assert.deepEqual(
        tracks.map((track) => track.bpm),
        [96, 112, 128]
    );
    assert.equal(new Set(tracks.map((track) => JSON.stringify(track.melody))).size, 3);
    for (const track of tracks) {
        const { pattern, melody, roots, theme } = track;
        assert.ok(pattern && melody && roots && theme);
        assert.equal(pattern.length, 8);
        assert.equal(pattern.at(-1), 'repos');
        assert.equal(melody.length, 32);
        assert.ok(melody.every((note) => Number.isInteger(note) && (note === -1 || (note >= 45 && note <= 90))));
        assert.equal(roots.length, 4);
    }
    assert.equal(getExperience('../../../journey').id, 'jardins');
});

void test('beat positions are correct and safely normalize invalid time / tempo', () => {
    assert.deepEqual(beatPosition(2.5, 96), { seconds: 2.5, bpm: 96, beats: 4, whole: 4, beat: 0, bar: 2, phase: 0 });
    assert.equal(beatPosition(1.25, 96).beat, 2);
    assert.equal(beatPosition(1.25, 96).phase, 0);
    assert.equal(beatPosition(NaN, NaN).seconds, 0);
    assert.equal(beatPosition(-100, 0).bpm, 40);
    assert.equal(beatPosition(1, 500).bpm, 200);
});

void test('settings are namespaced, normalized, OS-motion-aware and do not mutate Horizons storage', () => {
    const values = new Map<string, string>([
        ['journey-settings-v1', 'legacy-settings'],
        ['journey-best-aube-des-dunes', '1234'],
    ]);
    const storage = {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => {
            values.set(key, value);
        },
    };
    // The storage key keeps its historical prefix so saved settings and progress survive the rename.
    assert.match(SETTINGS_KEY, /^journey-next:/);
    assert.deepEqual(loadSettings(storage), DEFAULT_SETTINGS);
    assert.equal(loadSettings(storage, true).reducedMotion, true);
    const next = saveSettings(
        { master: -5, music: 200, effects: 42.6, ambient: NaN, highContrast: true, reducedMotion: false, guides: true },
        storage
    );
    assert.deepEqual(next, {
        ...DEFAULT_SETTINGS,
        master: 0,
        music: 100,
        effects: 43,
        ambient: 20,
        reducedMotion: false,
        highContrast: true,
        guides: true,
    });
    assert.deepEqual(loadSettings(storage), next);
    assert.equal(values.get('journey-settings-v1'), 'legacy-settings');
    assert.equal(values.get('journey-best-aube-des-dunes'), '1234');
    assert.equal(values.size, 3);
    assert.deepEqual(normalizeSettings({ master: '90', highContrast: 'true' }), DEFAULT_SETTINGS);
    assert.deepEqual(normalizeSettings([]), DEFAULT_SETTINGS);
});

void test('corrupt or denied storage falls back to usable in-memory settings', () => {
    const denied = {
        getItem() {
            throw new Error('denied');
        },
        setItem() {
            throw new Error('denied');
        },
    };
    assert.deepEqual(loadSettings(denied), DEFAULT_SETTINGS);
    assert.equal(saveSettings({ music: 12 }, denied).music, 12);
    assert.deepEqual(loadSettings({ getItem: () => '{broken' }), DEFAULT_SETTINGS);
    assert.deepEqual(loadSettings(null), DEFAULT_SETTINGS);
});

void test('bindings have ZQSD defaults, keyboard presets, conflict protection and isolated persistence', () => {
    assert.deepEqual(DEFAULT_BINDINGS, {
        left: 'KeyQ',
        right: 'KeyD',
        up: 'KeyZ',
        down: 'KeyS',
        jump: 'Space',
        attack: 'KeyF',
        run: 'ShiftLeft',
    });
    assert.equal(CONTROL_PRESETS.wasd.left, 'KeyA');
    assert.equal(CONTROL_PRESETS.arrows.up, 'ArrowUp');
    assert.equal(bindingConflict(DEFAULT_BINDINGS, 'jump', 'KeyF'), 'attack');
    assert.equal(bindingConflict(DEFAULT_BINDINGS, 'attack', 'KeyK'), null);
    const remapped = { ...DEFAULT_BINDINGS, attack: 'KeyK' };
    assert.deepEqual(normalizeBindings(remapped), remapped);
    assert.deepEqual(normalizeBindings({ ...DEFAULT_BINDINGS, attack: 'Space' }), DEFAULT_BINDINGS);
    assert.deepEqual(normalizeBindings({ attack: 'Escape' }), DEFAULT_BINDINGS);
    let saved: string | null = null;
    const storage = {
        setItem: (key: string, value: string) => {
            assert.equal(key, SETTINGS_KEY);
            saved = value;
        },
        getItem: () => saved,
    };
    saveSettings({ ...DEFAULT_SETTINGS, bindings: remapped, mouseAttack: false }, storage);
    assert.equal(loadSettings(storage).bindings.attack, 'KeyK');
    assert.equal(loadSettings(storage).mouseAttack, false);
});

void test('ZQSD resolves actual letters on AZERTY as well as QWERTY, and remapping is immediate', () => {
    assert.equal(keyToken({ key: 'q', code: 'KeyA' }), 'KeyQ');
    assert.equal(keyToken({ key: 'Z', code: 'KeyW' }), 'KeyZ');
    assert.equal(keyAction({ key: 'q', code: 'KeyA' }), 'left');
    assert.equal(keyAction({ key: 'z', code: 'KeyW' }), 'up');
    assert.equal(keyToken({ key: 'Shift', code: 'ShiftRight' }), 'ShiftLeft');
    assert.equal(keyToken({ key: 'Escape', code: 'Escape' }), null);
    const input = createPreviewInput();
    input.pressKey({ key: 'd', code: 'KeyD' });
    assert.equal(input.sample().x, 1);
    input.pressKey({ key: 'q', code: 'KeyA' });
    assert.equal(input.sample().x, 0);
    input.releaseKey({ key: 'Q', code: 'KeyA' });
    assert.equal(input.sample().x, 1);
    input.setBindings({ ...DEFAULT_BINDINGS, attack: 'KeyK' });
    assert.equal(input.sample().x, 0);
    assert.equal(input.pressKey('KeyF'), null);
    assert.equal(input.pressKey('KeyK'), 'attack');
    assert.equal(input.pressKey('KeyK'), null);
});

void test('virtual joystick clamps diagonals, has a dead zone, supports simultaneous jump/strike and resets cleanly', () => {
    assert.equal(joystickVector(1, 1, 38).magnitude < 0.15, true);
    assert.equal(joystickVector(1, 1, 38).x, 0);
    const diagonal = joystickVector(400, 400, 38);
    assert.ok(Math.abs(Math.hypot(diagonal.x, diagonal.y) - 1) < 0.000001);
    assert.ok(Math.hypot(diagonal.visualX, diagonal.visualY) <= 1.000001);
    assert.equal(joystickVector(NaN, Infinity).x, 0);
    const input = createPreviewInput();
    input.setStick(1, 0);
    input.setButton('jump', true);
    input.setButton('attack', true);
    assert.deepEqual(input.sample(), { x: 1, y: 0, run: true, jumpHeld: true, downHeld: false, attackHeld: true });
    input.setButton('attack', false);
    assert.equal(input.sample().jumpHeld, true);
    input.reset();
    assert.deepEqual(input.sample(), { x: 0, y: 0, run: false, jumpHeld: false, downHeld: false, attackHeld: false });
});

void test('keyboard, touch and standard pad produce the same held-jump / run / down intentions, never a dash', () => {
    const input = createPreviewInput();
    input.pressKey('Space');
    input.pressKey('ShiftLeft');
    input.pressKey('KeyS');
    assert.equal(input.sample().jumpHeld, true);
    assert.equal(input.sample().run, true);
    assert.equal(input.sample().downHeld, true);
    input.reset();
    input.setGamepad({ x: -1, y: 1, jump: true, run: true });
    assert.equal(input.sample().x, -1);
    assert.equal(input.sample().jumpHeld, true);
    assert.equal(input.sample().downHeld, true);
    input.setGamepad(null);
    assert.equal(input.sample().x, 0);
    assert.ok(!('dash' in input.sample()));
});
