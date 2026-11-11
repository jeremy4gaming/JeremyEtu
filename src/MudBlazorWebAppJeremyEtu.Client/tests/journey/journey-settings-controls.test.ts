import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { applySettings, jumpButtonLabel, normalizeSettings } from '../../Scripts/journey/runtime/Settings.ts';
import type { SettingsRuntime } from '../../Scripts/journey/runtime/Settings.ts';
import {
    beginTitleHold,
    cancelTitleHold,
    titleHoldAvailable,
    TITLE_HOLD_MS,
    togglePress,
    jumpToggles,
    TOGGLE_OWNER,
    resetInput,
} from '../../Scripts/journey/runtime/Input.ts';
import type { InputOwner, InputState } from '../../Scripts/journey/runtime/Input.ts';
import { collectionView, unlockHint } from '../../Scripts/journey/runtime/MetaView.ts';
import type { JourneyState } from '../../Scripts/journey/runtime/State.ts';
import type { StoryChapter, StoryItem } from '../../Scripts/journey/runtime/HudView.ts';
import { memoryStorage } from './journey-settings-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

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
        assert.equal(host.dataset['hold'], 'on');
        assert.equal(beginTitleHold(state, 7), false, 'one hold at a time');
        mock.timers.tick(TITLE_HOLD_MS - 1);
        assert.deepEqual(calls, []);
        mock.timers.tick(1);
        assert.deepEqual(calls, ['OnTitleHold']);
        assert.equal(host.dataset['hold'], 'done');
        assert.equal(cancelTitleHold(state, 'Space'), false, 'release after completion is not a cancel');
        assert.equal(host.dataset['hold'], undefined);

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
        busy.host.dataset['busy'] = 'true';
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

const { createStory, storyEvent, storyTick, storyEnterChapter, storyPause, storyResume, beatText, STORY_MS } =
    await import('../../Scripts/journey/runtime/HudView.ts');
const { CHAPTERS: CATALOG_CHAPTERS } = await import('../../Scripts/journey/meta/Catalog.ts');
const CHAPTERS: readonly StoryChapter[] = CATALOG_CHAPTERS;
const chapterAt = (index: number) => required(CHAPTERS[index], `CHAPTERS[${index}]`);
function cardOf(item: StoryItem | null | undefined) {
    assert.ok(item?.kind === 'card');
    return item;
}

void test('R2b story layer: wordless beats, one arrival line then the next chapter card', () => {
    const story = createStory();
    storyEnterChapter(story, chapterAt(0));
    assert.equal(storyTick(story, 0)?.kind, 'card');
    assert.equal(cardOf(story.active).title, chapterAt(0).title);
    // A catalogue beat has no text: soft cue only, nothing queued.
    storyEvent(story, 'chapter:beat', { chapterId: 'ch1', beat: 'B1' }, 100, CHAPTERS);
    assert.equal(story.beats, 1);
    assert.ok(story.beatUntil > 100);
    assert.equal(story.queue.length, 0);
    assert.equal(beatText(chapterAt(0), { id: 'B9', text: ' Une cloche. ' }), 'Une cloche.');
    storyEvent(story, 'chapter:beat', { chapterId: 'ch1', beat: { id: 'B9', text: 'Une cloche.' } }, 200, CHAPTERS);
    assert.equal(required(story.queue[0], 'story queue[0]').text, 'Une cloche.');
    story.queue.length = 0;
    storyTick(story, STORY_MS.card + 1);
    assert.equal(story.active, null);
    storyEvent(story, 'chapter:end', { chapterId: 'ch1', memories: [true, false, false], seconds: 90 }, 5000, CHAPTERS);
    assert.equal(storyTick(story, 5000)?.text, chapterAt(0).arrival);
    assert.equal(story.chapter, 'ch2');
    const card = cardOf(storyTick(story, 5000 + STORY_MS.line + 601));
    assert.deepEqual([card.kind, card.numeral, card.time], ['card', 'II', chapterAt(1).time]);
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
