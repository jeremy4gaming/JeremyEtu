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
} from '../../Scripts/journey/runtime/Settings.ts';
import type { Settings, SettingsRuntime } from '../../Scripts/journey/runtime/Settings.ts';
import type { InputOwner, InputState } from '../../Scripts/journey/runtime/Input.ts';
import type { CameraState } from '../../Scripts/journey/runtime/Camera.ts';
import type { JourneyState } from '../../Scripts/journey/runtime/State.ts';
import type { Hud, StoryChapter, StoryItem } from '../../Scripts/journey/runtime/HudView.ts';
import type { CalloutInput, StormInput, StormView } from '../../Scripts/journey/runtime/HudModel.ts';
import type { LayoutSource } from '../../Scripts/journey/WorldSequence.ts';

function memoryStorage(entries: Record<string, string> = {}) {
    const map = new Map<string, string>(Object.entries(entries));
    return {
        map,
        writes: 0,
        getItem(key: string) {
            return map.get(key) ?? null;
        },
        setItem(key: string, value: string) {
            this.writes++;
            map.set(key, String(value));
        },
    };
}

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
    assert.equal(state.hud?.root.dataset.touch, 'hidden');
    assert.equal(state.settings?.touchButton, 'hidden');
});

// ---------------------------------------------------------------- R2 UI (UiAgent)
import { prefersReducedMotion } from '../../Scripts/journey/runtime/Settings.ts';
import {
    beginTitleHold,
    cancelTitleHold,
    titleHoldAvailable,
    TITLE_HOLD_MS,
} from '../../Scripts/journey/runtime/Input.ts';
import { collectionView, unlockHint } from '../../Scripts/journey/runtime/MetaView.ts';
import { mock } from 'node:test';
import { registerHooks } from 'node:module';

// Camera.js imports three from the browser import map: a tiny stub is enough for
// its pure helpers (cameraMode, titleDrift, profiles).
const threeStub = `
export const MathUtils = {
    clamp: (v, a, b) => Math.max(a, Math.min(b, v)),
    lerp: (a, b, t) => a + (b - a) * t,
    smoothstep: (x, a, b) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }
};
export class OrthographicCamera {}`;
registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier === 'three/webgpu')
            return { url: `data:text/javascript,${encodeURIComponent(threeStub)}`, shortCircuit: true };
        return nextResolve(specifier, context);
    },
});
const {
    cameraMode,
    titleDrift,
    TITLE_DRIFT,
    MENU_PROFILES,
    FRAME_PROFILES,
    airFraming,
    AIR_FRAME_CLEARANCE,
    SPEED_LEAN_MAX,
    speedFraction,
    viewBounds,
    frustumViewHeight,
    layoutClass: cameraLayout,
    skyViewHeight: restingSky,
} = await import('../../Scripts/journey/runtime/Camera.ts');

// Horizons 3.0 Flow V1: big airs frame the rider higher in its band (more landing
// visible); grounded and low hops keep the profile framing.
void test('flow camera: air framing eases toward the band top with clearance, stays inside the band', () => {
    const track = { terrainHeight: () => 0, pathHeight: () => 0 };
    const frame = (fields: Partial<Pick<CameraState, 'grounded' | 'y' | 'x' | 'track'>>) =>
        fields as unknown as CameraState;
    for (const profile of Object.values(FRAME_PROFILES)) {
        assert.equal(airFraming(frame({ grounded: true, y: 30, x: 0, track }), profile), profile.y);
        assert.equal(
            airFraming(frame({ grounded: false, y: AIR_FRAME_CLEARANCE[0], x: 0, track }), profile),
            profile.y
        );
        let previous = profile.y;
        for (let y = AIR_FRAME_CLEARANCE[0]; y <= 20; y += 0.5) {
            const fraction = airFraming(frame({ grounded: false, y, x: 0, track }), profile);
            assert.ok(fraction <= previous + 1e-12 && fraction >= profile.band[2] - 0.08, `${y}: ${fraction}`);
            previous = fraction;
        }
        assert.ok(previous < profile.y - 0.1, 'high air shows clearly more ground below');
    }
    assert.ok(SPEED_LEAN_MAX > 0.04 && SPEED_LEAN_MAX <= 0.08);
});

// Horizons 3.0 Flow V4 (CameraAgent): the speed lean is a rider x-fraction shift
// inside the band; the resting view (photo / sky base) is unchanged per layout
// and only the play follow zooms out from it (tests/journey-camera.test.ts).
void test('flow V4 camera: lean stays in the band, resting view heights unchanged', () => {
    for (const profile of Object.values(FRAME_PROFILES)) {
        assert.equal(speedFraction(profile, 0), profile.x);
        for (let speed = 0; speed <= 60; speed += 4) {
            const fraction = speedFraction(profile, speed);
            assert.ok(fraction <= profile.x && fraction >= profile.band[0], `${speed}: ${fraction}`);
        }
        assert.ok(profile.x - speedFraction(profile, 40) <= SPEED_LEAN_MAX + 1e-12);
    }
    for (const [w, h] of [
        [1280, 720],
        [1920, 1080],
        [844, 390],
        [667, 375],
        [390, 844],
        [360, 800],
        [768, 1024],
    ]) {
        const bounds = viewBounds(cameraLayout(w, h), frustumViewHeight(w), h);
        assert.equal(bounds.base, restingSky(w, h), `${w}×${h}`);
        assert.ok(bounds.max > bounds.base, `${w}×${h} zooms out at speed`);
    }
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

function titleState(screen = 'title') {
    const host = { dataset: { screen, busy: 'false' } as DOMStringMap };
    const calls: string[] = [];
    return {
        calls,
        host,
        state: {
            stage: { parentElement: host },
            playing: false,
            levelReady: true,
            disposed: false,
            titleHold: null,
            dotnet: {
                invokeMethodAsync(name: string) {
                    calls.push(name);
                    return Promise.resolve();
                },
            },
        } as unknown as InputState,
    };
}

void test('R2 title hold: 0.6 s hold invokes OnTitleHold once; early release or another screen never does', () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
        const { state, host, calls } = titleState();
        assert.equal(beginTitleHold(state, 'Space'), true);
        assert.equal(host.dataset.hold, 'on');
        assert.equal(beginTitleHold(state, 7), false, 'one hold at a time');
        mock.timers.tick(TITLE_HOLD_MS - 1);
        assert.deepEqual(calls, []);
        mock.timers.tick(1);
        assert.deepEqual(calls, ['OnTitleHold']);
        assert.equal(host.dataset.hold, 'done');
        assert.equal(cancelTitleHold(state, 'Space'), false, 'release after completion is not a cancel');
        assert.equal(host.dataset.hold, undefined);

        const early = titleState();
        beginTitleHold(early.state, 3);
        mock.timers.tick(300);
        assert.equal(cancelTitleHold(early.state, 99), false, 'another pointer does not cancel');
        assert.equal(cancelTitleHold(early.state, 3), true);
        mock.timers.tick(1000);
        assert.deepEqual(early.calls, []);

        const blocked: [string, Partial<InputState>][] = [
            ['modes', {}],
            ['title', { playing: true }],
            ['title', { levelReady: false }],
        ];
        for (const [screen, patch] of blocked) {
            const other = titleState(screen);
            Object.assign(other.state, patch);
            assert.equal(titleHoldAvailable(other.state), false);
            assert.equal(beginTitleHold(other.state, 'Space'), false);
        }
        const busy = titleState();
        busy.host.dataset.busy = 'true';
        assert.equal(beginTitleHold(busy.state, 'Space'), false, 'settings open / level loading');
    } finally {
        mock.timers.reset();
    }
});

void test('R2 collection view: read-only fallback lists cosmetics with unlock hints and never writes', () => {
    const storage = memoryStorage();
    const view = collectionView(null, { storage: storage as unknown as Storage });
    assert.equal(view.source, 'save');
    assert.equal(storage.writes, 0);
    assert.ok(view.cosmetics.length > 0 && view.achievements.length > 0);
    const defaults = view.cosmetics.filter((item) => item.owned);
    assert.ok(defaults.length >= 4 && defaults.every((item) => item.hint === null));
    const locked = view.cosmetics.filter((item) => !item.owned);
    assert.ok(locked.length > 0 && locked.every((item) => typeof item.hint === 'string' && item.hint.length > 0));
    assert.ok(locked.some((item) => item.hint?.startsWith('Atteindre le niveau')));
    assert.equal(unlockHint({ type: 'level', level: 6 }), 'Atteindre le niveau 6.');
    assert.equal(
        collectionView({
            collection: () => {
                throw new Error('boom');
            },
        }).source,
        'none'
    );
});

void test('R2 camera: title drift is slow and bounded; mode follows the run and data-screen', () => {
    assert.ok(TITLE_DRIFT.periodX >= 10 && TITLE_DRIFT.periodY >= 10);
    let maxX = 0,
        maxY = 0;
    for (let t = 0; t < 60; t += 0.05) {
        const d = titleDrift(t);
        maxX = Math.max(maxX, Math.abs(d.x));
        maxY = Math.max(maxY, Math.abs(d.y));
    }
    assert.ok(maxX <= TITLE_DRIFT.ax + 1e-9 && maxY <= TITLE_DRIFT.ay + 1e-9);
    const dataset = { screen: 'title' };
    const state = { playing: false, finished: false, stage: { parentElement: { dataset } } } as unknown as CameraState;
    assert.equal(cameraMode(state), 'title');
    dataset.screen = 'collection';
    assert.equal(cameraMode(state), 'title');
    dataset.screen = 'results';
    assert.equal(cameraMode(state), 'results');
    state.playing = true;
    assert.equal(cameraMode(state), 'follow');
    for (const profile of Object.values(MENU_PROFILES))
        assert.ok(profile.x > profile.cover, 'rider composed outside the sheet');
});

void test('R2b camera: premise frames like the title, the Voyage ending like the results', () => {
    const dataset = { screen: 'premise' };
    const state = { playing: false, finished: false, stage: { parentElement: { dataset } } } as unknown as CameraState;
    assert.equal(cameraMode(state), 'title');
    dataset.screen = 'ending';
    assert.equal(cameraMode(state), 'results');
});

const { createStory, storyEvent, storyTick, storyEnterChapter, storyPause, storyResume, beatText, STORY_MS } =
    await import('../../Scripts/journey/runtime/HudView.ts');
const { CHAPTERS: CATALOG_CHAPTERS } = await import('../../Scripts/journey/meta/Catalog.ts');
const CHAPTERS: readonly StoryChapter[] = CATALOG_CHAPTERS;
function cardOf(item: StoryItem | null | undefined) {
    assert.equal(item?.kind, 'card');
    return item as Extract<StoryItem, { kind: 'card' }>;
}

void test('R2b story layer: wordless beats, one arrival line then the next chapter card', () => {
    const story = createStory();
    storyEnterChapter(story, CHAPTERS[0]);
    assert.equal(storyTick(story, 0)?.kind, 'card');
    assert.equal(cardOf(story.active).title, CHAPTERS[0].title);
    // A catalogue beat has no text: soft cue only, nothing queued.
    storyEvent(story, 'chapter:beat', { chapterId: 'ch1', beat: 'B1' }, 100, CHAPTERS);
    assert.equal(story.beats, 1);
    assert.ok(story.beatUntil > 100);
    assert.equal(story.queue.length, 0);
    assert.equal(beatText(CHAPTERS[0], { id: 'B9', text: ' Une cloche. ' }), 'Une cloche.');
    storyEvent(story, 'chapter:beat', { chapterId: 'ch1', beat: { id: 'B9', text: 'Une cloche.' } }, 200, CHAPTERS);
    assert.equal(story.queue[0].text, 'Une cloche.');
    story.queue.length = 0;
    storyTick(story, STORY_MS.card + 1);
    assert.equal(story.active, null);
    storyEvent(story, 'chapter:end', { chapterId: 'ch1', memories: [true, false, false], seconds: 90 }, 5000, CHAPTERS);
    assert.equal(storyTick(story, 5000)?.text, CHAPTERS[0].arrival);
    assert.equal(story.chapter, 'ch2');
    const card = cardOf(storyTick(story, 5000 + STORY_MS.line + 601));
    assert.deepEqual([card.kind, card.numeral, card.time], ['card', 'II', CHAPTERS[1].time]);
    // Final chapter: no arrival line (the ending screen carries it), no next card.
    storyEvent(story, 'chapter:end', { chapterId: 'ch5' }, 20000, CHAPTERS);
    assert.equal(story.queue.length, 0);
});

void test('R2b story layer: memory cue counts saved + this run, pause freezes timers', () => {
    const story = createStory();
    const saved = (id: string) => (id === 'ch2' ? [false, false, true] : null);
    storyEnterChapter(story, CHAPTERS[1], saved, false);
    assert.equal(story.mask, 4);
    storyEvent(story, 'memory:found', { chapterId: 'ch2', index: 0, memoryId: 'ch2:m0' }, 1000, CHAPTERS, saved);
    assert.equal(story.memory, 'Souvenir 2/3');
    assert.equal(story.mask, 5);
    storyPause(story, 1500);
    storyTick(story, 1000 + STORY_MS.memory + 5000);
    assert.equal(story.memory, 'Souvenir 2/3', 'paused: the cue waits');
    storyResume(story, 1000 + STORY_MS.memory + 5000);
    const left = 1000 + STORY_MS.memory - 1500; // what was left when paused
    storyTick(story, 1000 + STORY_MS.memory + 5000 + left - 100);
    assert.equal(story.memory, 'Souvenir 2/3');
    storyTick(story, 1000 + STORY_MS.memory + 5000 + left + 100);
    assert.equal(story.memory, null);
    assert.equal(storyEvent(story, 'memory:found', { chapterId: 'nope', index: 0 }, 0, CHAPTERS), false);
});

// ---------------------------------------------------------------- R3 photo mode (UiAgent)
const { photoLimits, clampPhotoView, zoomPhotoView, loadedRange, skyViewHeight, PHOTO_PAN, PHOTO_ZOOM_MAX } =
    await import('../../Scripts/journey/runtime/Camera.ts');
const { photoFileName, canEnterPhoto, gradeById } = await import('../../Scripts/journey/runtime/PhotoMode.ts');

void test('photo limits: pan ±PHOTO_PAN around the entry view, cut to the streamed chunks, zoom in only', () => {
    const frustum = { width: 32, height: 18 };
    const entry = { x: 200, y: 6, zoom: 1 };
    const loaded = loadedRange([2, 3, 4, 5, 6], 48);
    assert.deepEqual(loaded, { min: 96, max: 336 });
    const limits = photoLimits(entry, frustum, skyViewHeight(1280, 720), loaded);
    assert.equal(limits.minZoom, 1, 'desktop: the sky plane forbids zooming out');
    assert.equal(limits.maxZoom, PHOTO_ZOOM_MAX);
    assert.equal(limits.left, 200 - 16 - PHOTO_PAN.x);
    assert.equal(limits.top, 6 + 9 + PHOTO_PAN.y);
    const view = clampPhotoView({ x: 1e4, y: -1e4, zoom: 0.2 }, limits, frustum);
    assert.deepEqual(view, { x: 200 + PHOTO_PAN.x, y: 6 - PHOTO_PAN.y, zoom: 1 });
    // Zoomed in, the whole grown rectangle is reachable but never exceeded.
    const zoomed = clampPhotoView({ x: 1e4, y: 0, zoom: 2 }, limits, frustum);
    assert.equal(zoomed.x + frustum.width / 4, limits.right);
    // Portrait: the play zoom (15 / 17.25) is already the sky limit.
    const portrait = photoLimits(
        { x: 200, y: 6, zoom: 15 / 17.25 },
        { width: 8, height: 15 },
        skyViewHeight(390, 844),
        loaded
    );
    assert.ok(Math.abs(portrait.minZoom - 15 / 17.25) < 1e-9);
});

void test('photo limits never pan past unbuilt terrain, but keep what the entry view already showed', () => {
    const frustum = { width: 32, height: 18 };
    // Spawn: the play frame shows x < 0 (no chunk there); panning left adds nothing.
    const spawn = photoLimits({ x: 7, y: 6, zoom: 1 }, frustum, 18, loadedRange([0, 1, 2], 48));
    assert.equal(spawn.left, 7 - 16);
    assert.equal(clampPhotoView({ x: -50, y: 6, zoom: 1 }, spawn, frustum).x, 7);
    // Near the streamed edge: the right bound stops at the last chunk.
    const edge = photoLimits({ x: 128, y: 6, zoom: 1 }, frustum, 18, loadedRange([0, 1, 2], 48));
    assert.equal(edge.right, 144);
    assert.equal(clampPhotoView({ x: 999, y: 6, zoom: 1 }, edge, frustum).x, 128);
    assert.equal(loadedRange([], 48), null);
});

void test('zoom about a focus point keeps that point under the cursor and respects the limits', () => {
    const frustum = { width: 32, height: 18 };
    const limits = photoLimits({ x: 200, y: 6, zoom: 1 }, frustum, 18, null);
    const view = zoomPhotoView({ x: 200, y: 6, zoom: 1 }, 2, limits, frustum, 204, 8);
    assert.equal(view.zoom, 2);
    assert.equal(view.x, 202);
    assert.equal(view.y, 7);
    assert.equal(zoomPhotoView(view, 100, limits, frustum).zoom, PHOTO_ZOOM_MAX);
    assert.equal(zoomPhotoView(view, 0.001, limits, frustum).zoom, 1);
});

void test('photo file name, entry guard and grade fallback', () => {
    const date = new Date(2026, 8, 5, 7, 3, 9);
    assert.equal(photoFileName('aube-des-dunes', date), 'horizons-aube-des-dunes-20260905-070309.png');
    assert.equal(photoFileName('Canyon Éclaté!', date), 'horizons-canyon-eclate-20260905-070309.png');
    assert.equal(photoFileName(null, date), 'horizons-voyage-20260905-070309.png');
    const ready = {
        playing: true,
        userPaused: true,
        finished: false,
        level: {},
        camera: {},
        renderer: {},
        stage: {},
    } as unknown as JourneyState;
    assert.equal(canEnterPhoto(ready), true);
    assert.equal(canEnterPhoto({ ...ready, userPaused: false }), false, 'only from pause');
    assert.equal(canEnterPhoto({ ...ready, finished: true }), false);
    assert.equal(gradeById('nope').id, 'naturelle');
});

void test('photo mode camera: cameraMode reports photo only while active', () => {
    const photo = { active: true, view: { x: 0, y: 0, zoom: 1 } };
    const state = { playing: true, photo } as unknown as CameraState;
    assert.equal(cameraMode(state), 'photo');
    photo.active = false;
    assert.equal(cameraMode(state), 'follow');
});

// ---------------------------------------------------------------- R4 UI (UiAgent): accessibility settings
import { TEXT_SIZES, jumpButtonLabel } from '../../Scripts/journey/runtime/Settings.ts';
import { togglePress, jumpToggles, TOGGLE_OWNER, resetInput } from '../../Scripts/journey/runtime/Input.ts';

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

function toggleState(extra: Partial<InputState> = {}) {
    return {
        playing: true,
        finished: false,
        paused: false,
        disposed: false,
        wipeout: 0,
        inputOwner: null,
        pressed: false,
        charge: 0,
        settings: normalizeSettings({ jumpMode: 'toggle' }),
        stage: null,
        touchInput: null,
        ...extra,
    } as unknown as InputState & SettingsRuntime;
}

void test('toggle charge: first press arms, the next press from any source releases once', () => {
    const state = toggleState();
    const released: InputOwner[] = [];
    const release = (owner: InputOwner) => {
        released.push(owner);
        if (state.inputOwner === owner) resetInput(state);
    };
    assert.equal(jumpToggles(state), true);
    assert.equal(togglePress(state, release), 'press');
    assert.equal(state.inputOwner, TOGGLE_OWNER);
    assert.equal(state.pressed, true);
    state.charge = 0.8;
    assert.equal(togglePress(state, release), 'release');
    assert.deepEqual(released, [TOGGLE_OWNER]);
    assert.equal(state.inputOwner, null);
    assert.equal(state.pressed, false);
    // Refused while paused / during a wipeout: nothing arms, nothing launches.
    state.paused = true;
    assert.equal(togglePress(state, release), null);
    state.paused = false;
    state.wipeout = 0.5;
    assert.equal(togglePress(state, release), null);
    assert.equal(released.length, 1);
    assert.equal(
        jumpToggles({ settings: normalizeSettings({}) } as unknown as InputState),
        false,
        'hold is the default'
    );
});

void test('toggle charge: cancels (blur, pause) and switching back to hold never launch', () => {
    const state = toggleState({
        sound: true,
        audio: null,
        volumes: { master: 1, music: 1, sfx: 1, ambient: 0.35 },
        hud: null,
    });
    let launches = 0;
    togglePress(state, () => {
        launches++;
    });
    state.charge = 0.6;
    resetInput(state); // what blur / pause / visibility call
    assert.equal(state.inputOwner, null);
    assert.equal(state.charge, 0);
    togglePress(state, () => {
        launches++;
    });
    applySettings(state, { ...state.settings, jumpMode: 'hold' });
    assert.equal(state.inputOwner, null, 'mode switch drops an armed charge');
    assert.equal(state.pressed, false);
    assert.equal(launches, 0);
    assert.match(jumpButtonLabel('toggle'), /toucher encore pour sauter/);
    assert.match(jumpButtonLabel('hold'), /maintenir pour plonger/);
    assert.match(jumpButtonLabel('hold'), /relâcher au sommet/);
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

void test('only one charge hint is visible at a time, independent of the stylesheet', async () => {
    const { setJumpHint } = await import('../../Scripts/journey/runtime/HudView.ts');
    const span = (cls: string) => ({ hidden: false, classList: { contains: (name: string) => name === cls } });
    const hold = span('hz-hint-hold'),
        toggle = span('hz-hint-toggle');
    const controls = { children: [hold, toggle] } as unknown as HTMLElement;
    setJumpHint(controls, 'hold');
    assert.deepEqual([hold.hidden, toggle.hidden], [false, true]);
    const state = {
        sound: true,
        audio: null,
        volumes: { master: 1, music: 1, sfx: 1, ambient: 0.35 },
        hud: { refs: { controls } },
    } as unknown as JourneyState;
    applySettings(state, { jumpMode: 'toggle' });
    assert.deepEqual([hold.hidden, toggle.hidden], [true, false]);
    applySettings(state, { jumpMode: 'hold' });
    assert.deepEqual([hold.hidden, toggle.hidden], [false, true]);
    assert.doesNotThrow(() => setJumpHint(null, 'toggle'));
});

// ---------------------------------------------------------------------------
// Horizons 3.0 Flow V4 (UiAgent): pure HUD view-model (runtime/HudModel.js) and
// a DOM-free smoke test of HudView.renderHud with the model shape Hud.js builds.
const HM = await import('../../Scripts/journey/runtime/HudModel.ts');
const { FLOW_MODE } = await import('../../Scripts/journey/FlowMode.ts');

void test('Flow V4 HUD: speed in m/s, sentence-case trick names', () => {
    assert.equal(HM.speedMs(12.6), 13);
    assert.equal(HM.speedMs(NaN), 0);
    assert.equal(HM.speedMs(-3), 0);
    assert.equal(HM.sentenceCase('DOUBLE SALTO ARRIÈRE SAISI'), 'Double salto arrière saisi');
    assert.equal(HM.sentenceCase('ÉCLAT'), 'Éclat');
    assert.equal(HM.sentenceCase(null), '');
});

void test('Flow V4 HUD: Flow gauge = gauge when idle, time left (level I–III) when active; Voyage quiet, Zen none', () => {
    const idle = HM.flowView({ enabled: true, gauge: 0.42, active: false, timeLeft: 0, level: 0 }, 'libre');
    assert.deepEqual(
        [idle.on, idle.active, idle.bar, idle.label, idle.time, idle.ready],
        [true, false, 0.42, 'Flow', '', false]
    );
    assert.equal(HM.flowView({ enabled: true, gauge: 0.85 }, 'libre').ready, true, 'nearly full');
    const active = HM.flowView({ enabled: true, gauge: 1, active: true, timeLeft: 5.2, level: 2 }, 'libre');
    assert.deepEqual([active.level, active.label, active.time], [2, 'Flow II', '6 s']);
    assert.equal(active.bar, 5.2 / FLOW_MODE.duration);
    assert.equal(
        HM.flowView({ enabled: true, active: true, timeLeft: 13, level: 3 }, 'libre').bar,
        1,
        'extensions read as full'
    );
    const voyage = HM.flowView({ enabled: true, active: true, timeLeft: 4, level: 1 }, 'voyage');
    assert.deepEqual([voyage.on, voyage.label, voyage.time], [true, 'Flow I', ''], 'Voyage: no numbers');
    assert.equal(HM.flowView({ enabled: true, gauge: 1 }, 'zen').on, false);
    assert.equal(HM.flowView(null, 'libre').on, false);
});

void test('Flow V4 HUD: storm meter states 0–3 carry a word, Libre only', () => {
    const view = (storm: Partial<StormInput>) =>
        HM.stormView({ enabled: true, gap: 41.6, danger: 0.66, warn: 0, lastChance: false, ...storm }, 'libre');
    assert.deepEqual([view({}).warn, view({}).label, view({}).gap], [0, 'Tempête', 42]);
    assert.equal(view({ warn: 1 }).label, 'Tempête proche');
    assert.equal(view({ warn: 2 }).label, 'Elle gagne !');
    const last = view({ warn: 2, lastChance: true, gap: 8 });
    assert.deepEqual([last.warn, last.label, last.gap], [3, 'Dernière chance', 8]);
    assert.equal(new Set(HM.STORM_LABELS).size, 4, 'every state has its own word');
    assert.equal(HM.stormView({ enabled: true, danger: 2 }, 'libre').danger, 1);
    assert.equal(HM.stormView({ enabled: true, warn: 2 }, 'voyage').on, false);
    assert.equal(HM.stormView({ enabled: false }, 'libre').warn, 0);
});

void test('V6 HUD (ISS-038): storm meter hidden while storm.active is false, « La tempête se lève » when the chase starts', () => {
    const out = {} as StormView;
    const grace = HM.stormView({ enabled: true, active: false, gap: 73, danger: 0, warn: 0 }, 'libre', out, 3);
    assert.deepEqual([grace.on, grace.active, grace.rising, grace.danger], [true, false, false, 0]);
    // Explicit false wins even over a stale danger.
    assert.equal(
        HM.stormView({ enabled: true, active: false, danger: 0.9, warn: 2 }, 'libre', {} as StormView, 10).active,
        false
    );
    const rise = HM.stormView({ enabled: true, active: true, gap: 60, danger: 0.2, warn: 0 }, 'libre', out, 35.1);
    assert.deepEqual([rise.active, rise.rising, rise.label], [true, true, HM.STORM_RISE_LABEL]);
    assert.equal(
        HM.stormView({ enabled: true, active: true, danger: 0.3, warn: 1 }, 'libre', out, 36).label,
        'Tempête proche',
        'a warning replaces the rise word'
    );
    assert.equal(HM.stormView({ enabled: true, active: true, danger: 0.3, warn: 0 }, 'libre', out, 36.5).rising, true);
    const settled = HM.stormView(
        { enabled: true, active: true, danger: 0.3, warn: 0 },
        'libre',
        out,
        35.1 + HM.STORM_RISE_S + 0.1
    );
    assert.deepEqual([settled.rising, settled.label], [false, 'Tempête']);
    // Fallback without `active`: danger-driven (or past the grace when the run time is known), latched for the run.
    const fb = {} as StormView;
    assert.equal(
        HM.stormView({ enabled: true, danger: 0.36, warn: 0, params: { grace: 35 } }, 'libre', fb, 1).active,
        false,
        'ISS-038: t = 0 no longer reads as danger'
    );
    assert.equal(
        HM.stormView({ enabled: true, danger: 0.36, warn: 0, params: { grace: 35 } }, 'libre', fb, 35).active,
        true,
        'grace over'
    );
    assert.equal(
        HM.stormView({ enabled: true, danger: 0.1, warn: 0, params: { grace: 35 } }, 'libre', fb, 50).active,
        true,
        'latched'
    );
    assert.equal(
        HM.stormView({ enabled: true, danger: 0.36, warn: 0, params: { grace: 35 } }, 'libre', fb, 0.2).active,
        false,
        'a new run resets the latch'
    );
    assert.equal(
        HM.stormView({ enabled: true, danger: 0.6 }, 'libre', {} as StormView).active,
        true,
        'no clock: danger ≥ 0.5'
    );
    assert.equal(HM.stormView({ enabled: true, danger: 0.3 }, 'libre', {} as StormView).active, false);
    assert.equal(
        HM.stormView({ enabled: true, danger: 0.3, warn: 1 }, 'libre', {} as StormView).active,
        true,
        'any warning shows it'
    );
});

void test('V6 HUD: route hints — portrait uses one-line short wording, Zen/Voyage only name the routes', () => {
    for (const hint of Object.values(HM.ROUTE_HINTS))
        assert.ok(hint.short.length <= HM.ROUTE_HINT_SHORT_MAX, hint.short);
    assert.equal(HM.routeHintText('before', false), HM.ROUTE_HINTS.before.libre);
    assert.equal(HM.routeHintText('before', false, true), 'Rampe = haut · sautez avant = bas');
    assert.equal(HM.routeHintText('low', false, true), 'Passage bas · accélérez');
    assert.equal(HM.routeHintText('high', true, true), 'Passage haut', 'quiet modes keep the bare route name');
    assert.equal(HM.routeHintText('before', true, true), HM.ROUTE_HINTS.before.short);
    assert.equal(HM.routeHintText(null, false), null);
});

void test('Flow V4 HUD: one trick callout (name, points from its notice, stacked tags); the duplicate notice is hidden', () => {
    const callout = { text: 'DOUBLE SALTO ARRIÈRE SAISI · ENCHAÎNEMENT ×5 · VARIÉTÉ', t: 10, points: 1300 };
    const notice = `${callout.text} · +1300 ×3 · DÉFI +250`;
    const view = HM.calloutView(callout, 10.4, notice, true, false);
    assert.deepEqual(
        [view.on, view.dup, view.name, view.points],
        [true, true, 'Double salto arrière saisi', '+1300 ×3 · DÉFI +250']
    );
    assert.deepEqual(view.tags, ['ENCHAÎNEMENT ×5', 'VARIÉTÉ']);
    // Past 1.6 s it stays while its notice is still up, then goes.
    assert.equal(HM.calloutView(callout, 11.9, notice, true, false).on, true);
    const gone = HM.calloutView(callout, 11.9, 'ÉCLAT TROUVÉ · +50', true, false);
    assert.deepEqual([gone.on, gone.dup, gone.tags.length], [false, false, 0]);
    // No matching notice: points from the callout (Libre), none in quiet modes.
    assert.equal(HM.calloutView(callout, 10.2, null, false, false).points, '+1300');
    assert.equal(HM.calloutView(callout, 10.2, null, false, true).points, '');
    const zen = HM.calloutView({ text: 'SALTO', t: 3, points: 0 }, 3.1, 'SALTO', true, true);
    assert.deepEqual([zen.on, zen.dup, zen.name, zen.points], [true, true, 'Salto', '']);
    assert.equal(HM.calloutView({ text: null, t: -10 } as unknown as CalloutInput, 0, null, false, false).on, false);
    const many = HM.calloutView({ text: 'SALTO · A · B · C · D', t: 0 }, 0, null, false, true);
    assert.equal(many.tags.length, HM.CALLOUT_TAGS);
});

void test('Flow V4 HUD: « Parfait » after a perfect launch, « Au ras ! » replaces its notice', () => {
    const launch = { perfect: true, t: 20 };
    const perfect = HM.badgeView(launch, 20.3, null, false, 0);
    assert.deepEqual([perfect.on, perfect.kind, perfect.text, perfect.close], [true, 'perfect', 'Parfait', false]);
    assert.equal(HM.badgeView(launch, 20 + HM.BADGE_S + 0.01, null, false, 0).on, false);
    assert.equal(HM.badgeView({ perfect: false, t: 20 }, 20.1, null, false, 0).on, false);
    const close = HM.badgeView(launch, 20.3, 'AU RAS ! · RAVIN · +120 ×2', true, 5000);
    assert.deepEqual(
        [close.on, close.kind, close.text, close.detail, close.close],
        [true, 'close', 'Au ras !', 'RAVIN · +120 ×2', true]
    );
    assert.notEqual(
        close.key,
        HM.badgeView(launch, 20.3, 'AU RAS ! · ROCHER', true, 6000).key,
        'a new close call re-pops'
    );
});

void test('Flow V4 HUD: challenge rows from state.challenges (units, done), else the three run challenges', () => {
    const rows = HM.challengeRows(
        [
            { id: 'C01', label: 'Réussis 3 saltos', progress: 1, target: 3, done: false },
            { id: 'C20', label: 'Atteins 30 m/s', progress: 31, target: 30, done: false, unit: 'm/s' },
            { id: 'C19', label: 'Reste 60 s en Flow', progress: 75.4, target: 60, done: true, unit: 's' },
        ],
        0,
        0
    );
    assert.deepEqual(
        rows.map((row) => [row.label, row.count, row.done]),
        [
            ['Réussis 3 saltos', '1/3', false],
            ['Atteins 30 m/s', '30/30 m/s', true],
            ['Reste 60 s en Flow', '1:00/1:00', true],
        ]
    );
    assert.equal(HM.challengesDone(rows), 2);
    assert.equal(rows[0].ratio, 1 / 3);
    // Reused rows; a short list leaves the missing rows off.
    const again = HM.challengeRows([{ id: 'x', label: 'Seul', progress: 0, target: 1 }], 0, 0, rows);
    assert.equal(again, rows);
    assert.deepEqual(
        again.map((row) => row.on),
        [true, false, false]
    );
    assert.equal(again[0].count, '', 'single-step goals show no count');
    // Absent field: the mastery bits (masteryText compatible).
    const legacy = HM.challengeRows(undefined, 0b001, 1);
    assert.deepEqual(
        legacy.map((row) => [row.done, row.count]),
        [
            [true, ''],
            [false, ''],
            [false, '1/2'],
        ]
    );
    assert.equal(HM.challengesDone(legacy), 1);
    assert.equal(HM.progressText(125, 600, 's'), '2:05/10:00');
});

void test('Flow V4 HUD: hazard telegraph = next lower-line chasm / rock beyond the visible look-ahead', () => {
    const layouts = new Map<number, object>([
        [
            0,
            {
                act: 0,
                gaps: [{ id: 12, x0: 150, x1: 158 }],
                rocks: [
                    { id: 0, kind: 'rock', x0: 60, x1: 61.4 },
                    { id: 1, kind: 'pillar', x0: 200, x1: 203 },
                ],
            },
        ],
        [1, { act: 1, gaps: [], rocks: [{ id: 16, kind: 'rock', x0: 250, x1: 251 }] }],
    ]);
    const source = {
        plan: { actPlan: (act: number) => layouts.get(act) ?? { act, gaps: [], rocks: [] } },
    } as unknown as LayoutSource;
    const next = HM.nextHazard(source, 40, 30);
    assert.deepEqual([next.kind, next.ahead, next.id], ['rock', 20, 0]);
    assert.equal(HM.nextHazard(source, 70, 60).kind, null, 'beyond reach');
    assert.deepEqual([HM.nextHazard(source, 70, 90).kind, HM.nextHazard(source, 70, 90).ahead], ['gap', 80]);
    assert.equal(HM.nextHazard(source, 180, 25).kind, 'pillar');
    assert.equal(HM.nextHazard(source, 230, 30).kind, 'rock', 'crosses into the next act');
    // Portrait: 6.4 u visible ahead, 20 u/s → reach 44 u.
    const view = HM.hazardView(source, 40, 20, 6.4, 'ground', 'libre');
    assert.deepEqual([view.on, view.kind, view.label, view.distance], [true, 'rock', 'Rocher', '20 m']);
    assert.equal(HM.hazardView(source, 57, 20, 6.4, 'ground', 'libre').on, false, 'on screen: no marker');
    assert.equal(HM.hazardView(source, 40, 20, 6.4, 'skyway', 'libre').on, false, 'upper line');
    assert.equal(HM.hazardView(source, 40, 20, 6.4, 'ground', 'zen').on, false);
    const voyage = HM.hazardView(source, 40, 20, 6.4, 'ground', 'voyage');
    assert.deepEqual([voyage.on, voyage.distance], [true, ''], 'Voyage: words only');
    assert.equal(HM.hazardView(source, 120, 8, 6.4, 'ground', 'libre').on, false, 'slow: 24 u reach');
    assert.equal(HM.hazardView(source, 40, 20, 0, 'ground', 'libre').on, false, 'no camera frame yet');
    assert.equal(HM.visibleAhead({ riderScreen: { x: 78, pxPerUnit: 48.75 } }, 390), 6.4);
    assert.equal(HM.visibleAhead(null, 390), 0);
});

// Minimal DOM stand-ins: renderHud only writes textContent / hidden / className /
// dataset / classList / style / setAttribute on cached refs.
interface FakeNode {
    textContent: string;
    hidden: boolean;
    className: string;
    dataset: Record<string, string | undefined>;
    attributes: Record<string, string>;
    props: Record<string, string>;
    classList: { toggle(name: string, on: boolean): void; contains(name: string): boolean };
    style: { transform: string; props?: Record<string, string>; setProperty(name: string, value: string): void };
    setAttribute(name: string, value: string): void;
}

function fakeNode(): FakeNode {
    const classes = new Set<string>();
    return {
        textContent: '',
        hidden: false,
        className: '',
        dataset: {},
        attributes: {},
        props: {},
        classList: {
            toggle(name, on) {
                if (on) classes.add(name);
                else classes.delete(name);
            },
            contains: (name) => classes.has(name),
        },
        style: {
            transform: '',
            setProperty(name, value) {
                this.props ??= {};
                this.props[name] = value;
            },
        },
        setAttribute(name, value) {
            this.attributes[name] = value;
        },
    };
}

void test('Flow V4 HUD: renderHud writes the callout, hides the duplicate notice, drives gauges through --hz-v', async () => {
    const { renderHud } = await import('../../Scripts/journey/runtime/HudView.ts');
    const refs = new Proxy({} as Record<string, FakeNode>, {
        get: (target, key) => (target[key as string] ??= fakeNode()),
    });
    const hud = {
        root: fakeNode(),
        refs,
        format: new Intl.NumberFormat('fr-FR'),
        values: Object.create(null),
        mode: 'libre',
        noticeUntil: 0,
        pulse: false,
        comboPulse: false,
        live: { pending: null, priority: 0, last: -1e9, lastRoute: null, comboOpen: false },
    } as unknown as Hud;
    const callout = { text: 'SALTO ARRIÈRE · ENCHAÎNEMENT ×4', t: 5, points: 550 };
    const notice = `${callout.text} · +550 ×2`;
    const model = {
        biome: 'Dunes',
        distance: 1234,
        coins: 3,
        score: 45678,
        speed: 21,
        online: 2,
        milestone: 0.5,
        mastery: 1,
        masteryText: 'Défis 1/3 · figure',
        challenges: HM.challengeRows(null, 1, 0),
        comboMultiplier: 2,
        comboPoints: 1250,
        comboGrace: 0.3,
        notice,
        noticeUntil: 9000,
        noticePriority: 2,
        routeHint: null,
        showControls: false,
        flowV: HM.flowView({ enabled: true, active: true, timeLeft: 6, level: 2, gauge: 1 }, 'libre'),
        stormV: HM.stormView({ enabled: true, gap: 9, danger: 0.93, warn: 2, lastChance: true }, 'libre'),
        callout: HM.calloutView(callout, 5.2, notice, true, false),
        badge: HM.badgeView({ perfect: true, t: 5 }, 5.2, notice, true, 9000),
        hazard: HM.hazardView(null, 0, 0, 0, 'ground', 'libre'),
        hazardY: 400,
        air: true,
        noticeHidden: false,
    };
    model.noticeHidden = model.callout.dup || model.badge.close;
    renderHud(hud, model, 0);
    assert.equal(refs.score.textContent, hud.format.format(45678));
    assert.equal(refs.speed.textContent, '21');
    assert.equal(refs.combo.dataset.live, 'on');
    assert.equal(refs.comboPoints.textContent, `+${hud.format.format(1250)} en jeu`);
    assert.equal(refs.notice.hidden, true, 'duplicate notice hidden');
    assert.equal(refs.live.textContent, notice, 'still spoken');
    assert.deepEqual(
        [
            refs.trick.dataset.on,
            refs.trickName.textContent,
            refs.trickPoints.textContent,
            refs.tag0.textContent,
            refs.tag1.hidden,
        ],
        ['on', 'Salto arrière', '+550 ×2', 'ENCHAÎNEMENT ×4', true]
    );
    assert.deepEqual([refs.badge.hidden, refs.badgeText.textContent], [false, 'Parfait']);
    assert.deepEqual(
        [refs.flow.dataset.active, refs.flow.dataset.level, refs.flowLabel.textContent, refs.flowTime.textContent],
        ['on', '2', 'Flow II', '6 s']
    );
    assert.equal(refs.flowFill.style.props?.['--hz-v'], '0.75');
    assert.deepEqual(
        [refs.storm.dataset.warn, refs.stormLabel.textContent, refs.stormText.textContent, refs.stormEdge.dataset.warn],
        ['3', 'Dernière chance', '9 m', '3']
    );
    assert.equal(refs.stormFill.style.props?.['--hz-v'], '0.93');
    assert.equal(refs.hazard.hidden, true);
    assert.equal(refs.touch.dataset.air, 'on');
    assert.equal(hud.root.dataset.flow, 'on');
    assert.deepEqual(
        [refs.c0.dataset.done, refs.c1.dataset.done, refs.c0Label.textContent],
        ['on', 'off', 'Une figure propre']
    );
    // Second pass with nothing changed writes nothing (cached values).
    const before = refs.trickName.textContent;
    refs.trickName.textContent = 'sentinel';
    renderHud(hud, model, 1);
    assert.equal(refs.trickName.textContent, 'sentinel', 'no rewrite on an unchanged key');
    refs.trickName.textContent = before;
    // A challenge completing plays its tick once.
    model.challenges = HM.challengeRows(null, 0b011, 0, model.challenges);
    renderHud(hud, model, 2);
    assert.equal(refs.c1.dataset.done, 'on');
    assert.equal(refs.c1.classList.contains('tick'), true);
    assert.equal(refs.c0.classList.contains('tick'), false, 'already done at the first render');
    assert.equal(hud.root.dataset.storm, 'on');
    // V6 (ISS-038): grace → hidden (portrait strip freed); chase start → rise, spoken once.
    const storm = {} as StormView;
    model.stormV = HM.stormView({ enabled: true, active: false, gap: 70, danger: 0, warn: 0 }, 'libre', storm, 5);
    renderHud(hud, model, 3);
    assert.deepEqual([refs.storm.hidden, hud.root.dataset.storm, refs.stormEdge.dataset.warn], [true, 'off', '0']);
    model.stormV = HM.stormView({ enabled: true, active: true, gap: 64, danger: 0.2, warn: 0 }, 'libre', storm, 35.2);
    hud.live.pending = null;
    renderHud(hud, model, 1e6);
    assert.deepEqual(
        [
            refs.storm.hidden,
            hud.root.dataset.storm,
            refs.storm.dataset.rise,
            refs.stormEdge.dataset.rise,
            refs.stormLabel.textContent,
        ],
        [false, 'on', 'on', 'on', HM.STORM_RISE_LABEL]
    );
    assert.equal(refs.live.textContent, HM.STORM_RISE_LABEL, 'spoken');
    model.stormV = HM.stormView({ enabled: true, active: true, gap: 60, danger: 0.25, warn: 0 }, 'libre', storm, 40);
    renderHud(hud, model, 2e6);
    assert.deepEqual([refs.storm.dataset.rise, refs.stormLabel.textContent], ['off', 'Tempête']);
});

// Flow V4 UI onboarding hooks (runtime/Simulation.js): back flip, Flow, storm —
// words only, once per run, silenced by the save like the R4 hints. Real step()
// through the bots harness (presentation stubbed; announce records notices).

void test('Flow V4 onboarding: Flow, storm and back-flip hints show once, on a free notice line, never after the run limit', async () => {
    const { makeRun, Sim, DT } = await import('./journey-bots.ts');
    const { ONBOARD_FLOW, ONBOARD_FLOW_ALL, ONBOARD_FLOW_TEXT, ONBOARD_RUN_LIMIT, onboardingFlowMask } = Sim;
    for (const text of Object.values(ONBOARD_FLOW_TEXT)) {
        assert.doesNotMatch(text, /\d/, text);
        assert.ok(text.length <= 40, text);
    }
    assert.equal(onboardingFlowMask(null, 'libre'), 0);
    assert.equal(onboardingFlowMask({ stats: { runs: ONBOARD_RUN_LIMIT } }, 'libre'), ONBOARD_FLOW_ALL);
    assert.equal(onboardingFlowMask({ stats: { runs: 1 } }, 'zen'), ONBOARD_FLOW_ALL, 'Zen: first run only');
    const texts: string[] = Object.values(ONBOARD_FLOW_TEXT);
    const bag = globalThis as unknown as { __notices?: string[] };
    const hints = () => (bag.__notices ?? []).filter((message) => texts.includes(message));
    bag.__notices = [];
    const state = makeRun('aube-des-dunes', 11, 'libre');
    assert.equal(state.onboardFlow, 0, 'a fresh save teaches');
    assert.ok(state.flow && state.storm && state.achievement);
    state.flow.gauge = 0.5;
    Sim.step(state, DT);
    Sim.step(state, DT);
    assert.deepEqual(hints(), [ONBOARD_FLOW_TEXT.flow]);
    state.runSeconds = state.storm.params.grace - 5;
    Sim.step(state, DT);
    Sim.step(state, DT);
    assert.deepEqual(hints(), [ONBOARD_FLOW_TEXT.flow, ONBOARD_FLOW_TEXT.storm]);
    // Back flip: a real take-off after a landed flip.
    state.achievement.flips = 1;
    state.grounded = true;
    state.charge = 1;
    state.speed = 18;
    Sim.jump(state);
    assert.ok(state.vy >= 9, `vy ${state.vy}`);
    assert.deepEqual(hints(), [ONBOARD_FLOW_TEXT.flow, ONBOARD_FLOW_TEXT.storm, ONBOARD_FLOW_TEXT.back]);
    assert.equal(state.onboardFlow, ONBOARD_FLOW_ALL);
    // Voyage: no storm hint; a back spin found alone silences its hint.
    bag.__notices = [];
    const voyage = makeRun('aube-des-dunes', 11, 'voyage');
    voyage.runSeconds = 40;
    voyage.spinDir = 1;
    Sim.step(voyage, DT);
    assert.deepEqual(hints(), []);
    assert.equal(voyage.onboardFlow & ONBOARD_FLOW.back, ONBOARD_FLOW.back);
    // Libre after the run limit: nothing.
    bag.__notices = [];
    const veteran = makeRun('aube-des-dunes', 11, 'libre');
    veteran.onboardFlow = onboardingFlowMask({ stats: { runs: ONBOARD_RUN_LIMIT } }, 'libre');
    assert.ok(veteran.flow);
    veteran.flow.gauge = 0.9;
    veteran.runSeconds = 34;
    Sim.step(veteran, DT);
    assert.deepEqual(hints(), []);
});
