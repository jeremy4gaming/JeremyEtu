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
    document: { fullscreenElement: null },
    requestAnimationFrame: (next: () => void) => setTimeout(next),
});
let time = 0;
performance.now = () => time;
const answers = new Map<string, () => Promise<Response>>();
const posted: unknown[] = [];
globalThis.fetch = (input, init) => {
    if (init?.method === 'POST') posted.push(JSON.parse(init.body as string));
    const path = (input as string).replace('/api/immersive/', '');
    return answers.get(path)?.() ?? Promise.resolve(Response.json([]));
};

const { state } = await import('../../Scripts/immersive/runtime/context.ts');
const { loadLevel, stepCourse } = await import('../../Scripts/immersive/runtime/level.ts');
const { press, release, restartLevel, retryAfterCrash, returnToLobby, togglePause } =
    await import('../../Scripts/immersive/runtime/controls.ts');
const { playImage } = await import('../../Scripts/immersive/runtime/run.ts');
const { wakeSound } = await import('../../Scripts/immersive/runtime/audio.ts');

// Node has no sound.
state.settings.soundEnabled = false;
interface Message {
    notice: string | null;
    run: { levelId: string; phase: string; isStarting: boolean; place: number };
}
const sent: Message[] = [];
state.bridge.dotNet = {
    invokeMethodAsync: (_, message) => Promise.resolve(sent.push(JSON.parse(message as string) as Message)),
};
state.level.catalog = ['nebula-run', 'sunrise-hop', 'sky-garden'].map((id) => ({ id, name: id, difficulty: 1 }));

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

    const found = slow('storm-line');
    press(0);
    assert.equal(sent.at(-1)?.run.isStarting, true, 'Play asks for it again');
    found.finish();
    await state.level.opening;
    assert.deepEqual([...shown(), state.notice], ['storm-line', 'running', null]);
    returnToLobby();

    const silent = slow('without-song');
    const silentLoad = loadLevel('without-song');
    silent.finish();
    await silentLoad;
    assert.deepEqual([...shown(), sent.at(-1)?.notice], ['storm-line', 'lobby', 'course']);
});

void test('the arrows go round the courses of the menu, and only there', async () => {
    slow('nebula-run').finish();
    slow('sky-garden').finish();
    await loadLevel('nebula-run');
    stepCourse(-1);
    assert.equal(sent.at(-1)?.run.levelId, 'sky-garden', 'the page hears of it before the download');
    await state.level.opening;
    slow('nebula-run').finish();
    stepCourse(1);
    await state.level.opening;
    assert.deepEqual(shown(), ['nebula-run', 'lobby']);
    restartLevel();
    stepCourse(1);
    assert.equal(state.level.chosen, 'nebula-run');
    returnToLobby();
});

/** Images until the run is over. Nobody jumps: the cube falls after the ground. */
function fall() {
    const open = required(state.level.open, 'course');
    while (state.race.phase === 'running') playImage(open, 0.02);
}

void test('after a crash, the next try starts by itself, or with a press that was not meant for the obstacle', () => {
    const { race } = state;
    race.attempts = 0;
    restartLevel();
    press(10);
    release(20);
    fall();
    assert.equal(race.phase, 'crashed');
    time += 400;
    press(time);
    retryAfterCrash();
    assert.equal(race.phase, 'crashed', 'too early');
    time += 800;
    retryAfterCrash();
    assert.deepEqual([race.phase, race.attempts], ['running', 2]);

    press(10);
    fall();
    time += 500;
    press(time);
    assert.deepEqual([race.phase, race.attempts, race.button], ['running', 3, []]);
});

void test('the game waits for a player who has not touched anything, or who has asked for a pause', () => {
    const { race } = state;
    fall();
    assert.deepEqual([race.phase, sent.at(-1)?.run.phase], ['stopped', 'stopped']);
    time += 5000;
    retryAfterCrash();
    assert.equal(race.phase, 'stopped');
    // The first press starts the run, the second one jumps.
    press(time);
    press(time);
    fall();
    togglePause();
    time += 5000;
    retryAfterCrash();
    assert.equal(race.phase, 'stopped');
    returnToLobby();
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
    assert.equal(sent.at(-1)?.run.place, 1);
    assert.deepEqual(race.button, button);
    await new Promise(setImmediate);
    assert.deepEqual(posted.at(-1), {
        playerName: 'Invité',
        levelId: 'mellow-circuit',
        attempts: race.attempts,
        button,
    });
});

void test('at the finish, a press goes to the next course; after the last one, it is played again', async () => {
    const { race, level } = state;
    level.catalog = ['mellow-circuit', 'sky-garden'].map((id) => ({ id, name: id, difficulty: 1 }));
    slow('sky-garden').finish();
    press(time);
    assert.equal(race.phase, 'finished', 'the last presses of the run do nothing');
    time += 1000;
    press(time);
    press(time);
    await level.opening;
    assert.deepEqual([...shown(), race.attempts], ['sky-garden', 'running', 1]);

    race.phase = 'finished';
    press(time);
    assert.deepEqual([...shown(), race.attempts], ['sky-garden', 'running', 2]);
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
    press(1000);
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
