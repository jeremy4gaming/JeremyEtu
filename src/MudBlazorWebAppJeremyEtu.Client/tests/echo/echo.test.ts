import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { BOARDS, EXPERIENCES, PALETTES, STORY, getBoard, getExperience, planSegments } from '../../Scripts/echo/Catalog.ts';
import { beatPosition, createBeatClock } from '../../Scripts/echo/BeatClock.ts';
import { DEFAULT_SETTINGS, DEFAULT_BINDINGS, SETTINGS_KEY, normalizeSettings, loadSettings, saveSettings, normalizeBindings, bindingConflict, CONTROL_PRESETS } from '../../Scripts/echo/Settings.ts';
import { createPreviewInput, joystickVector, keyToken, keyAction } from '../../Scripts/echo/PreviewInput.ts';
import { sequencePose, SEQUENCE_SECONDS } from '../../Scripts/echo/Choreography.ts';
import { createIslandGeometry, createLeafGeometry } from '../../Scripts/echo/PreviewArt.ts';
import type { ViewModel } from '../../Scripts/echo/Views.ts';
import { labView, menuView, gameplayView, musicView, infiniteView, storyView, resultsView, variantsView, interactionView, annotationsView } from '../../Scripts/echo/Views.ts';

const client = new URL('../../', import.meta.url);
const source = (path: string) => readFileSync(new URL(path, client), 'utf8');

test('seven concrete boards cover every requested screen, with three actionable design notes', () => {
    assert.deepEqual(BOARDS.map(board => board.id), ['menu', 'desktop', 'mobile', 'musical', 'infini', 'histoire', 'bilan']);
    assert.equal(new Set(BOARDS.map(board => board.number)).size, 7);
    for (const board of BOARDS) {
        assert.ok(board.title && board.subtitle && board.description);
        assert.equal(board.notes.length, 3);
        assert.ok(board.notes.every(note => note.length === 2 && note[1].length > 40));
    }
    assert.equal(getBoard('not-a-board').id, 'menu');
});

test('five intended experiences: three original musical sketches, one infinite, one story', () => {
    assert.equal(EXPERIENCES.length, 5);
    assert.equal(new Set(EXPERIENCES.map(experience => experience.id)).size, 5);
    assert.deepEqual(EXPERIENCES.map(experience => experience.kind), ['musical', 'musical', 'musical', 'infini', 'histoire']);
    const tracks = EXPERIENCES.filter(experience => experience.kind === 'musical');
    assert.deepEqual(tracks.map(track => track.bpm), [96, 112, 128]);
    assert.equal(new Set(tracks.map(track => JSON.stringify(track.melody))).size, 3);
    for (const track of tracks) {
        const { pattern, melody, roots, theme } = track;
        assert.ok(pattern && melody && roots && theme);
        assert.equal(pattern.length, 8);
        assert.equal(pattern.at(-1), 'repos');
        assert.equal(melody.length, 32);
        assert.ok(melody.every(note => Number.isInteger(note) && (note === -1 || note >= 45 && note <= 90)));
        assert.equal(roots.length, 4);
        assert.ok(PALETTES[theme as keyof typeof PALETTES]);
    }
    assert.equal(getExperience('../../../journey').id, 'jardins');
    assert.equal(STORY.length, 3);
    assert.deepEqual(STORY.map(chapter => chapter.gate), [0, 0.35, 1]);
});

test('palettes distinguish gameplay semantics and contain only normalized hex colours', () => {
    for (const palette of Object.values(PALETTES)) {
        for (const name of ['sky', 'horizon', 'stone', 'moss', 'leaf', 'light', 'accent', 'danger', 'distant', 'ink'] as const) assert.match(palette[name], /^#[0-9a-f]{6}$/i);
        assert.notEqual(palette.danger, palette.moss);
        assert.notEqual(palette.accent, palette.stone);
    }
});

test('infinite visual plans are seeded, bounded and preserve introduction / rest at every tier', () => {
    assert.deepEqual(planSegments(20261002, 1), planSegments(20261002, 1));
    assert.notDeepEqual(planSegments(20261002, 2), planSegments(20268921, 2));
    for (let seed = 1; seed < 300; seed++) for (const tier of [0, 1, 2]) {
        const plan = planSegments(seed, tier);
        assert.equal(plan.length, 4);
        assert.equal(plan[0].label, 'Souffle');
        assert.equal(plan[3].label, 'Repos');
        assert.equal(plan[0].hazards + plan[3].hazards, 0);
        assert.ok(plan.every(segment => segment.beats === 8 && segment.gap >= 1.4 && segment.gap < 3.51 && segment.height >= 0 && segment.height < 2.21));
    }
    assert.deepEqual(planSegments(0, -2), planSegments(1, 0));
    assert.deepEqual(planSegments(1, 99), planSegments(1, 2));
});

test('beat positions are correct and safely normalize invalid time / tempo', () => {
    assert.deepEqual(beatPosition(2.5, 96), { seconds: 2.5, bpm: 96, beats: 4, whole: 4, beat: 0, bar: 2, phase: 0 });
    assert.equal(beatPosition(1.25, 96).beat, 2);
    assert.equal(beatPosition(1.25, 96).phase, 0);
    assert.equal(beatPosition(NaN, NaN).seconds, 0);
    assert.equal(beatPosition(-100, 0).bpm, 40);
    assert.equal(beatPosition(1, 500).bpm, 200);
});

test('visual clock pause/resume, tempo changes, seeking and separate instances never drift or share state', () => {
    let time = 0;
    const clock = createBeatClock({ bpm: 96, now: () => time });
    const other = createBeatClock({ bpm: 128, now: () => time });
    time = 2.5;
    assert.equal(clock.position().beats, 4);
    clock.pause();
    clock.pause();
    time = 602.5;
    assert.equal(clock.position().beats, 4);
    assert.ok(other.position().beats > 1000);
    clock.setTempo(120);
    assert.equal(clock.position().beats, 4);
    clock.resume();
    clock.resume();
    time = 603.5;
    assert.equal(clock.position().beats, 6);
    clock.seek(4);
    assert.equal(clock.position().beats, 8);
    clock.seek(-1);
    assert.equal(clock.position().beats, 0);
    clock.reset(96);
    assert.equal(clock.position().beats, 0);
});

test('settings are namespaced, normalized, OS-motion-aware and do not mutate Horizons storage', () => {
    const values = new Map<string, string>([['journey-settings-v1', 'legacy-settings'], ['journey-best-aube-des-dunes', '1234']]);
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    // The storage key keeps its historical prefix so saved settings and progress survive the rename.
    assert.match(SETTINGS_KEY, /^journey-next:/);
    assert.deepEqual(loadSettings(storage), DEFAULT_SETTINGS);
    assert.equal(loadSettings(storage, true).reducedMotion, true);
    const next = saveSettings({ master: -5, music: 200, effects: 42.6, ambient: NaN, highContrast: true, reducedMotion: false, guides: true }, storage);
    assert.deepEqual(next, { ...DEFAULT_SETTINGS, master: 0, music: 100, effects: 43, ambient: 20, reducedMotion: false, highContrast: true, guides: true });
    assert.deepEqual(loadSettings(storage), next);
    assert.equal(values.get('journey-settings-v1'), 'legacy-settings');
    assert.equal(values.get('journey-best-aube-des-dunes'), '1234');
    assert.equal(values.size, 3);
    assert.deepEqual(normalizeSettings({ master: '90', highContrast: 'true' }), DEFAULT_SETTINGS);
    assert.deepEqual(normalizeSettings([]), DEFAULT_SETTINGS);
});

test('corrupt or denied prototype storage falls back to a usable in-memory atelier', () => {
    const denied = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
    assert.deepEqual(loadSettings(denied), DEFAULT_SETTINGS);
    assert.equal(saveSettings({ music: 12 }, denied).music, 12);
    assert.deepEqual(loadSettings({ getItem: () => '{broken' }), DEFAULT_SETTINGS);
    assert.deepEqual(loadSettings(null), DEFAULT_SETTINGS);
});

test('all seven boards contain actual HTML/SVG controls, not textual-only mockups', () => {
    const model: ViewModel = { board: 'menu', experience: 'jardins', orientation: 'portrait', story: 0, result: 'pause', tier: 0, seed: 20261002 };
    assert.match(labView(), /<dialog/);
    assert.match(labView(), /jn-canvas-host/);
    const views: Record<string, (model: ViewModel) => string> = { menu: menuView, desktop: gameplayView, mobile: gameplayView, musical: musicView, infini: infiniteView, histoire: storyView, bilan: resultsView };
    const handlerSource = source('Scripts/echo/Prototype.ts');
    const handlers = new Set([...handlerSource.matchAll(/action === '([^']+)'/g)].map(match => match[1]));
    let controls = labView();
    for (const board of BOARDS) {
        model.board = board.id;
        const markup = views[board.id](model);
        assert.match(markup, /<button/);
        assert.match(markup, /<svg/);
        assert.ok(annotationsView(board.id, model.orientation).length > 40);
        controls += markup + variantsView(model) + interactionView(model);
    }
    for (const match of controls.matchAll(/data-action="([^"]+)"/g)) assert.ok(handlers.has(match[1]), `Inactive button: ${match[1]}`);
    assert.match(menuView(model), /data-experience="infini"/);
    assert.match(menuView(model), /data-experience="histoire"/);
    assert.match(gameplayView({ ...model, board: 'mobile' }), /data-input="jump"/);
    assert.match(gameplayView({ ...model, board: 'mobile' }), /data-input="attack"/);
    assert.match(gameplayView({ ...model, board: 'mobile' }), /data-joystick/);
    assert.doesNotMatch(gameplayView({ ...model, board: 'mobile' }), /data-input="dash"|Élan/);
    assert.match(labView(), /data-binding="attack"/);
    assert.match(resultsView({ ...model, result: 'fin' }), /aucune progression enregistrée/);
    assert.match(resultsView({ ...model, result: 'pause' }), /Reprendre l’aperçu/);
});

test('bindings have ZQSD defaults, keyboard presets, conflict protection and isolated persistence', () => {
    assert.deepEqual(DEFAULT_BINDINGS, { left: 'KeyQ', right: 'KeyD', up: 'KeyZ', down: 'KeyS', jump: 'Space', attack: 'KeyF', run: 'ShiftLeft' });
    assert.equal(CONTROL_PRESETS.wasd.left, 'KeyA');
    assert.equal(CONTROL_PRESETS.arrows.up, 'ArrowUp');
    assert.equal(bindingConflict(DEFAULT_BINDINGS, 'jump', 'KeyF'), 'attack');
    assert.equal(bindingConflict(DEFAULT_BINDINGS, 'attack', 'KeyK'), null);
    const remapped = { ...DEFAULT_BINDINGS, attack: 'KeyK' };
    assert.deepEqual(normalizeBindings(remapped), remapped);
    assert.deepEqual(normalizeBindings({ ...DEFAULT_BINDINGS, attack: 'Space' }), DEFAULT_BINDINGS);
    assert.deepEqual(normalizeBindings({ attack: 'Escape' }), DEFAULT_BINDINGS);
    let saved: string | null = null;
    const storage = { setItem: (key: string, value: string) => { assert.equal(key, SETTINGS_KEY); saved = value; }, getItem: () => saved };
    saveSettings({ ...DEFAULT_SETTINGS, bindings: remapped, mouseAttack: false }, storage);
    assert.equal(loadSettings(storage).bindings.attack, 'KeyK');
    assert.equal(loadSettings(storage).mouseAttack, false);
});

test('ZQSD resolves actual letters on AZERTY as well as QWERTY, and remapping is immediate', () => {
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

test('virtual joystick clamps diagonals, has a dead zone, supports simultaneous jump/strike and resets cleanly', () => {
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

test('keyboard, touch and standard pad produce the same held-jump / run / down intentions, never a dash', () => {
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

test('original choreography is continuous, bounded and demonstrates strike / jumps / glide / landing', () => {
    for (const portrait of [false, true]) {
        const states = new Set();
        let previous = sequencePose(0, portrait);
        for (let time = 0.002; time <= SEQUENCE_SECONDS; time += 0.002) {
            const pose = sequencePose(time, portrait);
            states.add(pose.state);
            assert.ok(Math.abs(pose.x - previous.x) < 0.05);
            assert.ok(Math.abs(pose.y - previous.y) < 0.05);
            assert.ok(pose.y >= 1 && pose.y < 5.1);
            assert.ok(pose.squash > 0.8 && pose.squash < 1.1);
            previous = pose;
        }
        for (const state of ['course', 'frappe', 'saut', 'plané', 'réception', 'repos']) assert.ok(states.has(state));
        assert.equal(sequencePose(99, portrait).finished, true);
        assert.equal(sequencePose(99, portrait).y, 2.58);
        assert.ok(!states.has('impulsion'));
    }
});

test('organic preview geometry has finite positions/UVs, valid indices and outward top surfaces', () => {
    for (const geometry of [createIslandGeometry(), createIslandGeometry(true), createLeafGeometry()]) {
        const positions = geometry.attributes.position;
        assert.ok(positions.count > 80);
        assert.equal(geometry.attributes.uv.count, positions.count);
        assert.equal(geometry.attributes.normal.count, positions.count);
        assert.ok([...positions.array].every(Number.isFinite));
        assert.ok([...geometry.index!.array].every(index => index < positions.count));
        geometry.computeBoundingBox();
        assert.ok(geometry.boundingBox!.max.y > geometry.boundingBox!.min.y);
        geometry.dispose();
    }
});

test('new page and HTML atelier are independent; old route/entry/layout are not replaced', () => {
    assert.match(source('Pages/Echo/Echo.razor'), /@page "\/echo"/);
    assert.match(source('Pages/Echo/Echo.razor'), /@page "\/echo\/maquettes"/);
    assert.match(source('Pages/Echo/Echo.razor'), /@layout Layout\.EchoLayout/);
    assert.match(source('Pages/Echo/Echo.razor'), /instance\.InvokeVoidAsync\("dispose"\)/);
    assert.match(source('Pages/Journey/Journey.razor'), /@page "\/journey"/);
    assert.match(source('Pages/Immersive/Immersive.razor'), /@page "\/immersive"/);
    const standalone = source('wwwroot/echo/index.html');
    assert.match(standalone, /dist\/echo-standalone\.js/);
    assert.doesNotMatch(standalone, /blazor\.web|dist\/journey\.js|dist\/immersive\.js/);
    const boot = source('Scripts/echo/Standalone.ts');
    assert.doesNotMatch(boot, /importmap|three@/);
    const files = readdirSync(new URL('Scripts/echo/', client)).filter(file => file.endsWith('.js'));
    for (const file of files) {
        const text = source(`Scripts/echo/${file}`);
        assert.doesNotMatch(text, /from\s+['"][^'"]*(?:\/journey\/|Journey\.razor|Immersive\.razor)/, file);
        assert.doesNotMatch(text, /window\.__|document\.body\.(?:style|classList)|\/api\/journey|\/hubs\//, file);
        assert.doesNotMatch(text, /fetch\([^)]*(?:ubisoft|rayman|\.mp3|\.glb)/i, file);
    }
    assert.match(source('Layout/NavMenu.razor'), /Href="jeux"/);
    assert.match(source('Pages/Games.razor'), /Href="echo"/);
    assert.match(source('Pages/Home.razor'), /href="journey"/);
});

test('CSS remains scoped and has accessible touch, contrast and reduced-motion variants', () => {
    const css = source('wwwroot/css/Echo.css').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(css, /(?:^|\n)\s*(?:body|html|:root|\.journey)\s*[{,:]/);
    assert.match(css, /\.jn-lab \[hidden\]/);
    assert.match(css, /min-height: 56px !important/);
    assert.match(css, /data-contrast='high'/);
    assert.match(css, /prefers-reduced-motion/);
    assert.match(css, /safe-area-inset-bottom/);
    const svg = source('wwwroot/echo/art/archipel.svg');
    assert.match(svg, /<title/);
    assert.match(svg, /<desc/);
    assert.doesNotMatch(svg, /<image|https:\/\/|Rayman|Ubisoft/i);
});
