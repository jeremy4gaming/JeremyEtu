import assert from 'node:assert/strict';
import test from 'node:test';
import type { RemotePlayer } from '../../Scripts/immersive/meshes.ts';

Object.assign(globalThis, {
    window: Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false }) }),
});
const { state } = await import('../../Scripts/immersive/runtime/context.ts');
const { holdSync, pushState, syncRace } = await import('../../Scripts/immersive/runtime/sync.ts');
const { crashRace, completeRace, resetRace, togglePauseRace } =
    await import('../../Scripts/immersive/race-transitions.ts');

interface Message {
    hud: { progress: number; isGameOver: boolean };
    onlinePlayers: { playerName: string; progress: number }[];
}
let time = 1000;
performance.now = () => time;
const received: Message[] = [];
state.bridge.dotNet = {
    invokeMethodAsync: (_: string, message: string) => Promise.resolve(received.push(JSON.parse(message) as Message)),
} as unknown as typeof state.bridge.dotNet;

/** Draws images for this long, and gives the messages that the page got in the meantime. */
function messagesDuring(milliseconds: number, each?: () => void) {
    received.length = 0;
    for (const end = time + milliseconds; time < end; time += 16) {
        each?.();
        syncRace();
    }
    return [...received];
}
/** Another player of the course, without their cube: nothing is drawn here. */
const rivalAt = (progress: number) =>
    state.presence.remotePlayers.set('a', {
        presence: { playerName: 'Nour', progress, isAlive: true },
    } as unknown as RemotePlayer);

void test('in the lobby, the page hears of nothing by itself', () => {
    assert.equal(messagesDuring(3000).length, 0);
});

void test('in a race, it hears of each percent at once', () => {
    resetRace(state.race, true);
    messagesDuring(1000);
    state.race.progress = 7;
    assert.deepEqual(
        messagesDuring(16).map(({ hud }) => hud.progress),
        [7]
    );
});

void test('in a pause, it hears of the others only when they move on', () => {
    togglePauseRace(state.race);
    pushState();
    assert.equal(messagesDuring(5000).length, 0, 'nobody else');
    rivalAt(10);
    messagesDuring(1000);
    let progress = 10;
    const messages = messagesDuring(5200, () => rivalAt(Math.floor((progress += 0.1))));
    assert.ok(messages.length >= 9 && messages.length <= 10, `${messages.length} messages in 5 s`);
    assert.deepEqual(
        messagesDuring(1000).map(({ onlinePlayers }) => onlinePlayers[1]!.progress),
        [Math.floor(progress)],
        'where they stopped'
    );
    togglePauseRace(state.race);
});

void test('a crash is seen before the page covers it, then the others go on', () => {
    messagesDuring(1000);
    state.race.progress = 8;
    crashRace(state.race);
    holdSync();
    assert.equal(messagesDuring(500).length, 0);
    assert.deepEqual(
        messagesDuring(100).map(({ hud }) => hud.isGameOver),
        [true]
    );
    rivalAt(70);
    assert.equal(messagesDuring(1000).at(-1)!.onlinePlayers[1]!.progress, 70);
});

void test('the menu covers a finished race', () => {
    resetRace(state.race, true);
    completeRace(state.race);
    rivalAt(90);
    assert.equal(messagesDuring(3000).length, 0);
});

void test('a message that was lost is sent again', async () => {
    const { dotNet } = state.bridge;
    resetRace(state.race, true);
    messagesDuring(1000);
    state.bridge.dotNet = { invokeMethodAsync: () => Promise.reject(new Error('offline')) };
    pushState();
    await new Promise(setImmediate);
    state.bridge.dotNet = dotNet;
    assert.equal(messagesDuring(1000).length, 1);
});
