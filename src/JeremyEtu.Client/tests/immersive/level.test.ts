import assert from 'node:assert/strict';
import test from 'node:test';
import type { LevelData } from '../../Scripts/immersive/course.ts';
import { findRun } from '../../Scripts/immersive/search.ts';
import { required } from '../../Scripts/shared/required.ts';
import { readLevels } from '../../tools/courses/files.ts';
import { FakeWorker, installAudio, played } from './fake-audio.ts';

// The game without its picture: a course is only kept in the state.
Object.assign(globalThis, {
    window: Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false }) }),
    location: { protocol: 'http:', host: 'localhost' },
    localStorage: { getItem: () => null, setItem: () => undefined },
});
const answers = new Map<string, () => Promise<Response>>();
const posted: unknown[] = [];
globalThis.fetch = (input, init) => {
    if (init?.method === 'POST') posted.push(JSON.parse(init.body as string));
    const path = (input as string).replace('/api/immersive/', '');
    return answers.get(path)?.() ?? Promise.resolve(Response.json([]));
};

const { state } = await import('../../Scripts/immersive/runtime/context.ts');
const { loadLevel } = await import('../../Scripts/immersive/runtime/level.ts');
const { press, release, restartLevel, returnToLobby } = await import('../../Scripts/immersive/runtime/controls.ts');
const { playImage } = await import('../../Scripts/immersive/runtime/run.ts');
const { wakeSound } = await import('../../Scripts/immersive/runtime/audio.ts');

// Node has no sound.
state.settings.soundEnabled = false;
const sent: { notice: string | null }[] = [];
state.bridge.dotNet = {
    invokeMethodAsync: (_, payload) => {
        if (payload) sent.push(JSON.parse(payload as string) as { notice: string | null });
        return Promise.resolve();
    },
};

/** Twenty units of ground, then nothing. */
const short = (id: string): LevelData => ({
    id,
    name: id,
    difficulty: 1,
    length: 300,
    theme: 'neon',
    objects: [{ type: 'Ground', x: -10, y: -5, width: 20, height: 5 }],
});

/** A course whose download ends when the test decides. */
function slow(id: string) {
    const answer = Promise.withResolvers<Response>();
    answers.set(`levels/${id}`, () => answer.promise);
    return {
        finish: () => answer.resolve(Response.json(short(id))),
        fail: () => answer.reject(new Error('offline')),
    };
}

const shown = () => [state.level.open?.id, state.race.phase];

void test('the last course asked wins, whatever the order of the answers', async () => {
    const [first, second] = [slow('nebula-run'), slow('sunrise-hop')];
    const loads = [loadLevel('nebula-run'), loadLevel('sunrise-hop')];
    second.finish();
    await loads[1];
    first.finish();
    await loads[0];
    assert.deepEqual(shown(), ['sunrise-hop', 'lobby']);
});

void test('Play during a download starts the chosen course, not the previous one', async () => {
    const chosen = slow('sky-garden');
    const load = loadLevel('sky-garden');
    restartLevel();
    press(0);
    assert.equal(state.race.phase, 'lobby', 'nothing runs on the previous course');
    chosen.finish();
    await load;
    assert.deepEqual([...shown(), state.race.attempts], ['sky-garden', 'running', 1]);
    returnToLobby();
});

void test('going back to the menu cancels the start that was waiting', async () => {
    const chosen = slow('comet-coast');
    const load = loadLevel('comet-coast');
    restartLevel();
    returnToLobby();
    chosen.finish();
    await load;
    assert.deepEqual(shown(), ['comet-coast', 'lobby']);
});

void test('a course that cannot be downloaded, or has no song, is announced and the previous one stays', async () => {
    const lost = slow('storm-line');
    const load = loadLevel('storm-line');
    restartLevel();
    lost.fail();
    await load;
    assert.deepEqual([...shown(), sent.at(-1)?.notice], ['comet-coast', 'lobby', 'course']);
    restartLevel();
    assert.equal(state.notice, null, 'the message goes away with the next start');
    returnToLobby();

    const silent = slow('without-song');
    const silentLoad = loadLevel('without-song');
    silent.finish();
    await silentLoad;
    assert.deepEqual([...shown(), sent.at(-1)?.notice], ['comet-coast', 'lobby', 'course']);
});

void test('a missing leaderboard does not prevent the course', async () => {
    slow('frost-steps').finish();
    answers.set('scores/level/frost-steps', () => Promise.reject(new Error('offline')));
    await loadLevel('frost-steps');
    assert.deepEqual([...shown(), state.level.leaderboard], ['frost-steps', 'lobby', []]);
});

void test('the presses of a player, whatever the images, give the run that the server plays again', async () => {
    const level = required(
        (await readLevels()).find(({ id }) => id === 'mellow-circuit'),
        'course'
    );
    answers.set('levels/mellow-circuit', () => Promise.resolve(Response.json(level)));
    await loadLevel('mellow-circuit');
    const open = required(state.level.open, 'course');
    const { button } = findRun({ course: open.course, reach: 0.6 });
    const { race } = state;

    // The press on Play is not a move of the run.
    press(0);
    release(1);
    const start = race.clock.shownAt - race.clock.owed * 1000;
    const { stepLength } = race.clock;
    let next = 0;
    // An image lasts from 4 to 28 milliseconds: no two of them are alike.
    for (let image = 0, now = race.clock.shownAt; race.phase === 'running'; image += 1) {
        const elapsed = 4 + ((image * 7) % 25);
        for (; next < button.length; next += 1) {
            const moment = start + (button[next]! + 0.5) * stepLength * 1000;
            if (moment >= now + elapsed) break;
            (next % 2 === 0 ? press : release)(moment);
        }
        now += elapsed;
        playImage(open, elapsed / 1000);
        race.clock.shownAt = now;
    }
    assert.equal(race.phase, 'finished', `${race.progress} %`);
    assert.deepEqual(race.button, button);
    await new Promise(setImmediate);
    assert.deepEqual(posted.at(-1), {
        playerName: 'Invité',
        levelId: 'mellow-circuit',
        attempts: race.attempts,
        button,
    });
});

void test('the song dies away with a crash, and does not start again', async () => {
    installAudio();
    state.settings.soundEnabled = true;
    wakeSound();
    slow('metro-pulse').finish();
    await loadLevel('metro-pulse');
    FakeWorker.last.give(9);
    const open = required(state.level.open, 'course');
    const { race } = state;
    race.clock.shownAt = 1000;
    restartLevel();
    // After the ground, the cube falls out of the course.
    while (race.phase === 'running') {
        race.clock.shownAt += 20;
        playImage(open, 0.02);
    }
    assert.equal(race.phase, 'crashed');
    assert.ok(played.length > 4);
    assert.ok(Math.max(...played.map(({ to }) => to)) < 4);
    state.settings.soundEnabled = false;
});
