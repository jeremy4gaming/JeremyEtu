import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stop } from '../../../Scripts/journey/music/engine.ts';
import { FIRST, heard, musicRig, near } from './rig.ts';

const NOTHING = () => ({});

void test('each step is heard once and on time, whatever the rhythm of the images', () => {
    const steady = musicRig();
    steady.music.start(false);
    steady.run(20);

    const slow = musicRig();
    slow.music.start(false);
    let image = 0;
    while (slow.context.currentTime < 20) slow.run(slow.context.currentTime + [0.004, 0.06, 0.15][image++ % 3]!);
    const count = Math.min(steady.notes.length, slow.notes.length);
    assert.ok(count > 300);
    assert.deepEqual(
        slow.notes.slice(0, count).map((note) => heard(note)),
        steady.notes.slice(0, count).map((note) => heard(note))
    );
    assert.ok(near(steady.notes[0]!.at, FIRST));
});

void test('the score waits for its recordings, then starts from its first bar', () => {
    const { music, notes, recordings, run } = musicRig();
    const { bank } = recordings;
    recordings.bank = null;
    music.start(false);
    run(12);
    assert.equal(notes.length, 0);
    recordings.bank = bank;
    run(12.5);
    const early = musicRig();
    early.music.start(false);
    early.run(10.5);
    assert.deepEqual(
        notes.slice(0, 20).map((note) => heard(note, notes[0]!.at)),
        early.notes.slice(0, 20).map((note) => heard(note, FIRST))
    );
});

void test('a pause takes back the steps that nobody has heard, and picks up the long notes where they were', () => {
    const { music, notes, sources, run, tick } = musicRig('arches-de-lune');
    music.start(false);
    run(11.3);
    const unheard = notes.filter(({ at }) => at > 11.3);
    assert.ok(unheard.length > 0);
    const [played, started] = [notes.length, sources.length];

    music.pause();
    tick(900);
    assert.ok(sources.every(({ ended }) => ended));
    run(901);
    assert.equal(notes.length, played, 'nothing during the pause');

    music.resume();
    const again = sources.slice(started);
    assert.ok(again.length > 0 && again.every(({ started: at, offset }) => at === 901 && offset! > 0));
    run(903);
    assert.deepEqual(
        notes.slice(played, played + unheard.length).map((note) => heard(note, 901)),
        unheard.map((note) => heard(note, 11.3)),
        'as late as they were'
    );
});

void test('muted, the score goes on without a sound', () => {
    const plain = musicRig();
    plain.music.start(false);
    plain.run(16);

    const muted = musicRig();
    muted.music.start(false);
    muted.run(12);
    const played = muted.notes.length;
    muted.run(14, NOTHING, true);
    assert.equal(muted.notes.length, played);
    assert.ok(muted.sources.every(({ ended }) => ended));
    muted.run(16);
    const back = muted.notes.slice(played).map((note) => heard(note));
    assert.ok(back.length > 50);
    assert.deepEqual(back, plain.notes.map((note) => heard(note)).slice(-back.length));
});

void test('after a page that stood still, the phrase goes on from now', () => {
    const { music, notes, run, tick } = musicRig();
    music.start(false);
    run(12);
    const played = notes.length;
    tick(30);
    run(30.01);
    const times = new Set(notes.slice(played).map(({ at }) => at));
    assert.ok(times.size <= 3 && Math.min(...times) > 30, 'no burst of late steps');
});

void test('the end of a run leaves nothing behind, and the next one starts from the top', () => {
    const { music, engine, notes, nodes, sources, run, tick } = musicRig();
    music.start(false);
    run(14, () => ({ flow: true, speed: 30 }));
    stop(engine);
    tick(20);
    assert.ok(sources.every(({ ended, disconnected }) => ended && disconnected));
    const played = notes.length;
    run(20.1);
    music.resume();
    assert.equal(notes.length, played, 'nothing on the menu');

    const fresh = musicRig('jardins-du-ciel');
    fresh.music.start(false);
    fresh.run(14);
    music.setBiome('jardins-du-ciel');
    tick(30);
    music.start(false);
    run(34, () => ({ beyond: 'jardins-du-ciel' }));
    assert.deepEqual(
        notes.slice(played).map((note) => heard(note, 30)),
        fresh.notes.map((note) => heard(note))
    );
    music.dispose();
    tick(50);
    assert.ok(nodes.slice(1).every(({ disconnected }) => disconnected));
});
