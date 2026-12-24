import assert from 'node:assert/strict';
import test from 'node:test';

// The course loader needs no drawing: without a scene, the course is only kept in the state.
Object.assign(globalThis, {
    window: Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false }) }),
    location: { protocol: 'http:', host: 'localhost' },
});
const answers = new Map<string, () => Promise<Response>>();
globalThis.fetch = (input) => {
    const path = (input as string).replace('/api/immersive/', '');
    return answers.get(path)?.() ?? Promise.resolve(Response.json([]));
};
const course = (id: string) =>
    Response.json({ metadata: { id, name: id, difficulty: 1, length: 300, theme: 'Neon' }, objects: [] });

const { state } = await import('../../Scripts/immersive/runtime/context.ts');
const { loadLevel } = await import('../../Scripts/immersive/runtime/level.ts');
const { performPrimaryAction, restartLevel, returnToLobby } =
    await import('../../Scripts/immersive/runtime/controls.ts');

// Node has no sound.
state.settings.soundEnabled = false;
const sent: { notice: string | null }[] = [];
state.bridge.dotNet = {
    invokeMethodAsync: (_: string, payload?: string) => {
        if (payload) sent.push(JSON.parse(payload) as { notice: string | null });
        return Promise.resolve();
    },
} as unknown as typeof state.bridge.dotNet;

/** A course whose download ends when the test decides. */
function slow(id: string) {
    const answer = Promise.withResolvers<Response>();
    answers.set(`levels/${id}`, () => answer.promise);
    return { finish: () => answer.resolve(course(id)), fail: () => answer.reject(new Error('offline')) };
}

void test('the last course asked wins, whatever the order of the answers', async () => {
    const [first, second] = [slow('one'), slow('two')];
    const loads = [loadLevel('one'), loadLevel('two')];
    second.finish();
    await loads[1];
    first.finish();
    await loads[0];
    assert.deepEqual([state.level.id, state.level.current?.metadata.id], ['two', 'two']);
});

void test('Play during a download starts the chosen course, not the previous one', async () => {
    const chosen = slow('three');
    const load = loadLevel('three');
    restartLevel();
    performPrimaryAction(0);
    assert.equal(state.race.phase, 'lobby', 'nothing runs on the previous course');
    chosen.finish();
    await load;
    assert.deepEqual([state.level.id, state.race.phase, state.race.attempts], ['three', 'running', 1]);
    returnToLobby();
});

void test('going back to the menu cancels the start that was waiting', async () => {
    const chosen = slow('four');
    const load = loadLevel('four');
    restartLevel();
    returnToLobby();
    chosen.finish();
    await load;
    assert.deepEqual([state.level.id, state.race.phase], ['four', 'lobby']);
});

void test('a course that cannot be downloaded is announced and the previous one stays', async () => {
    const lost = slow('five');
    const load = loadLevel('five');
    restartLevel();
    lost.fail();
    await load;
    assert.deepEqual([state.level.id, state.race.phase, sent.at(-1)?.notice], ['four', 'lobby', 'course']);
    restartLevel();
    assert.equal(state.notice, null, 'the message goes away with the next start');
    returnToLobby();
});

void test('a missing leaderboard does not prevent the course', async () => {
    answers.set('levels/six', () => Promise.resolve(course('six')));
    answers.set('scores/level/six', () => Promise.reject(new Error('offline')));
    await loadLevel('six');
    assert.deepEqual([state.level.id, state.level.leaderboard], ['six', []]);
});
