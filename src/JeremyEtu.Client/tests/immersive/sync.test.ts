import assert from 'node:assert/strict';
import test from 'node:test';
import { required } from '../../Scripts/shared/required.ts';

Object.assign(globalThis, {
    window: Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false }) }),
    document: { fullscreenElement: null },
});
const { state } = await import('../../Scripts/immersive/runtime/context.ts');
const { pushState } = await import('../../Scripts/immersive/runtime/sync.ts');

void test('the page hears where the game is, and what the player owns', () => {
    const received: { run: object; levels: object[]; settings: { musicVolume: number } }[] = [];
    state.bridge.dotNet = {
        invokeMethodAsync: (_, message) => Promise.resolve(received.push(JSON.parse(message as string))),
    };
    state.level.catalog = [
        { id: 'nebula-run', name: 'Nebula Run', difficulty: 1 },
        { id: 'storm-line', name: 'Storm Line', difficulty: 6 },
    ];
    state.level.chosen = 'storm-line';
    state.records = { 'nebula-run': 42 };
    state.economy.bigCoinsByLevel = { 'nebula-run': ['0', '2'] };
    Object.assign(state.race, { phase: 'finished', progress: 100, attempts: 7, isRecord: true, beatenBy: 1 });
    state.settings.musicVolume = 0.4;
    pushState();

    const message = required(received[0], 'message');
    assert.deepEqual(message.run, {
        levelId: 'storm-line',
        phase: 'finished',
        isStarting: false,
        progress: 100,
        attempts: 7,
        isRecord: true,
        place: 2,
    });
    assert.deepEqual(message.levels, [
        { id: 'nebula-run', name: 'Nebula Run', difficulty: 1, best: 42, coins: 2 },
        { id: 'storm-line', name: 'Storm Line', difficulty: 6, best: 0, coins: 0 },
    ]);
    assert.equal(message.settings.musicVolume, 40);
});

void test('a page that is gone does not stop the game', async () => {
    state.bridge.dotNet = { invokeMethodAsync: () => Promise.reject(new Error('offline')) };
    pushState();
    await new Promise(setImmediate);
    state.bridge.dotNet = null;
    pushState();
});
