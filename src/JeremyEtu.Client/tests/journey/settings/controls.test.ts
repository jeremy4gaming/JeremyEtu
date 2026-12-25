import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { applySettings } from '../../../Scripts/journey/runtime/settings.ts';
import { readSettings } from '../../../Scripts/journey/runtime/settings/stored.ts';
import { togglePress, jumpToggles, TOGGLE_OWNER, resetInput } from '../../../Scripts/journey/runtime/input.ts';
import type { InputOwner } from '../../../Scripts/journey/runtime/input.ts';
import {
    beginTitleHold,
    endTitleHold,
    moveTitleHold,
    TITLE_HOLD_MS,
} from '../../../Scripts/journey/runtime/input/title-hold.ts';
import type { Hud } from '../../../Scripts/journey/runtime/hud-view.ts';
import { showControls } from '../../../Scripts/journey/runtime/hud-view.ts';
import { CHAPTERS } from '../../../Scripts/journey/meta/catalog.ts';
import { chapterOf } from '../../../Scripts/journey/meta/save.ts';
import { createMetaBridge } from '../../../Scripts/journey/runtime/meta-bridge.ts';
import { followStory } from '../../../Scripts/journey/runtime/hud/voyage.ts';
import { createState, type JourneyState } from '../../../Scripts/journey/runtime/state.ts';
import { happened } from '../support/events.ts';
import { required } from '../../../Scripts/shared/required.ts';
import {
    createStory,
    STAY,
    storyChapterEnd,
    storyEnterChapter,
    storyTick,
} from '../../../Scripts/journey/runtime/hud/story.ts';

/** The page: whether one of its panels is open. */
let panel: object | null = null;
Object.assign(globalThis, { document: { querySelector: () => panel } });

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
            titleHold: null,
            dotnet: {
                invokeMethodAsync(name: string) {
                    calls.push(name);
                    return Promise.resolve();
                },
            },
        } as unknown as JourneyState,
    };
}

void test('Title hold: 0.6 s hold invokes OnTitleHold once; early release or another screen never does', () => {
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
        endTitleHold(state, 'Space');
        assert.equal(host.dataset['hold'], undefined);

        const early = titleState();
        beginTitleHold(early.state, 3);
        mock.timers.tick(300);
        endTitleHold(early.state, 99);
        assert.equal(early.host.dataset['hold'], 'on', 'another finger has let go');
        endTitleHold(early.state, 3);
        mock.timers.tick(1000);
        assert.deepEqual([early.calls, early.host.dataset['hold']], [[], undefined]);

        beginTitleHold(early.state, 4, 100, 100);
        moveTitleHold(early.state, 4, 105, 105);
        assert.equal(early.host.dataset['hold'], 'on', 'a finger is never quite still');
        moveTitleHold(early.state, 4, 100, 140);
        assert.equal(early.host.dataset['hold'], undefined, 'it scrolls');

        const blocked: [string, Partial<JourneyState>][] = [
            ['results', {}],
            ['title', { playing: true }],
        ];
        for (const [screen, patch] of blocked) {
            const other = titleState(screen);
            Object.assign(other.state, patch);
            assert.equal(beginTitleHold(other.state, 'Space'), false);
        }
        const busy = titleState();
        busy.host.dataset['busy'] = 'true';
        assert.equal(beginTitleHold(busy.state, 'Space'), false, 'the page is not ready, or the place is closed');
        panel = {};
        assert.equal(beginTitleHold(titleState().state, 'Space'), false, 'the keys are for the panel');
    } finally {
        panel = null;
        mock.timers.reset();
    }
});

const chapterAt = (index: number) => required(CHAPTERS[index], `CHAPTERS[${index}]`);

void test('Story of the Voyage: the name of a chapter, its last line, then the name of the next one', () => {
    const story = createStory();
    storyEnterChapter(story, chapterAt(0));
    const title = storyTick(story, 0);
    assert.deepEqual(title, { kind: 'chapter', lead: `Chapitre I · ${chapterAt(0).time}`, text: chapterAt(0).title });
    assert.equal(storyTick(story, STAY.chapter - 0.1), title);
    assert.equal(storyTick(story, STAY.chapter), null);

    storyChapterEnd(story, chapterAt(0));
    storyEnterChapter(story, chapterAt(1));
    assert.equal(storyTick(story, 95)?.text, chapterAt(0).arrival);
    assert.equal(storyTick(story, 95 + STAY.line)?.text, chapterAt(1).title);

    // The ending screen has the last word.
    storyChapterEnd(story, chapterAt(4));
    assert.equal(story.queue.length, 0);
});

void test('Story of the Voyage: what the simulation tells is shown, chapter after chapter', () => {
    const state = createState();
    const { events } = state;
    const hud = { story: createStory() };
    const stop = followStory(state, hud);
    const waiting = () => hud.story.queue.splice(0).map(({ text }) => text);

    events.emit(happened('memory:found', { index: 1 }));
    assert.deepEqual(waiting(), ['Souvenir retrouvé · 1 sur 3']);
    state.metaBridge = createMetaBridge(state, null);
    chapterOf(state.metaBridge.save, 'ch1').memories = [true, false, true];
    events.emit(happened('memory:found', { index: 1 }));
    assert.deepEqual(waiting(), ['Souvenir retrouvé · 3 sur 3'], 'with those of an earlier run');

    events.emit(happened('chapter:end', { chapterId: 'ch1' }));
    assert.deepEqual(waiting(), [chapterAt(0).arrival, chapterAt(1).title]);
    events.emit(happened('chapter:end', { chapterId: 'ch5' }));
    assert.deepEqual(waiting(), [], 'nothing comes after the last chapter');

    stop();
    events.emit(happened('memory:found'));
    assert.deepEqual(waiting(), []);
});

const FIRST = readSettings(null);

/** A run under way, for a player who toggles the charge instead of holding it. */
const toggleState = () =>
    Object.assign(createState(), { playing: true, settings: { ...FIRST, jumpMode: 'toggle' as const } });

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
    assert.equal(jumpToggles(createState()), false, 'hold is the default');
});

void test('toggle charge: cancels (blur, pause) and switching back to hold never launch', () => {
    const state = toggleState();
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
});

void test('the button that jumps says how it works, and goes where the player wants it', () => {
    let label = '';
    const root = { dataset: {} as DOMStringMap };
    const touch = { setAttribute: (_: string, value: string) => (label = value) };
    const hud = { root, refs: { touch } } as unknown as Hud;
    showControls(hud, { ...FIRST, touchButton: 'left' });
    assert.equal(root.dataset['touch'], 'left');
    assert.match(label, /maintenir pour plonger .* relâcher au sommet/);
    showControls(hud, { ...FIRST, jumpMode: 'toggle' });
    assert.match(label, /toucher encore pour sauter/);
});
