import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { FIRST, heard, musicRig, near } from './rig.ts';
import { stop } from '../../../Scripts/journey/music/engine.ts';

void test('each step is heard once and on time, whatever the rhythm of the images', () => {
    const steady = musicRig();
    steady.music.start();
    steady.run(20);

    const slow = musicRig();
    slow.music.start();
    let image = 0;
    while (slow.context.currentTime < 20) {
        slow.tick(slow.context.currentTime + [0.004, 0.06, 0.15][image++ % 3]!);
        slow.music.update(7, false, false);
    }
    const count = Math.min(steady.notes.length, slow.notes.length);
    assert.ok(count > 100);
    assert.deepEqual(
        slow.notes.slice(0, count).map((note) => heard(note)),
        steady.notes.slice(0, count).map((note) => heard(note))
    );
    assert.ok(near(steady.notes[0]!.at, FIRST));
});

void test('a pause takes back the steps that nobody has heard, and picks up the long notes where they were', () => {
    const { music, notes, sources, run, tick } = musicRig('arches-de-lune');
    music.start();
    run(10.2);
    const unheard = notes.filter(({ at }) => at > 10.2);
    assert.ok(unheard.length > 0);
    const [played, started] = [notes.length, sources.length];

    music.pause();
    tick(900);
    assert.ok(sources.every(({ ended }) => ended));
    music.update(7, false, false);
    assert.equal(notes.length, played, 'nothing during the pause');

    music.resume();
    const again = sources.slice(started);
    // Three oscillators each.
    assert.equal(again.length, 5 * 3, 'three violins, the cello and the melody, which is a violin here');
    assert.ok(again.every(({ started: at, stopped }) => at === 900 && stopped! < 902));
    run(902);
    assert.deepEqual(
        notes.slice(played, played + unheard.length).map((note) => heard(note, 900)),
        unheard.map((note) => heard(note, 10.2)),
        'as late as they were'
    );
    music.dispose();
});

void test('a pause on the very time of a step plays it again, instead of holding it too', () => {
    const { music, notes, sources, run, tick } = musicRig();
    music.start();
    run(FIRST);
    const first = notes.filter(({ at }) => near(at, FIRST));
    const [played, started] = [notes.length, sources.length];
    music.pause();
    tick(50);
    music.resume();
    assert.equal(sources.length, started);
    music.update(7, false, false);
    assert.equal(notes.slice(played).filter(({ at }) => near(at, 50)).length, first.length);
    music.dispose();
});

void test('a recording is picked up in its middle', async () => {
    const { music, sources, run, tick } = musicRig('aube-des-dunes', true);
    await setTimeout(0); // The recordings load.
    music.start();
    run(10.5);
    const started = sources.length;
    music.pause();
    tick(60);
    music.resume();
    const again = sources.slice(started);
    assert.equal(again.length, 4, 'three violins and the cello');
    assert.ok(again.every(({ kind, offset }) => kind === 'buffer' && offset! > 0.2 && offset! < 0.8));
    music.dispose();
});

void test('muted, the score goes on without a sound', () => {
    const plain = musicRig();
    plain.music.start();
    plain.run(16);

    const muted = musicRig();
    muted.music.start();
    muted.run(12);
    const played = muted.notes.length;
    muted.run(14, undefined, { muted: true });
    assert.equal(muted.notes.length, played);
    assert.ok(muted.sources.every(({ ended }) => ended));
    muted.run(16);
    const back = muted.notes.slice(played).map((note) => heard(note));
    assert.ok(back.length > 10);
    assert.deepEqual(back, plain.notes.map((note) => heard(note)).slice(-back.length));
});

void test('after a page that stood still, the phrase goes on from now', () => {
    const { music, notes, run, tick } = musicRig();
    music.start();
    run(12);
    const played = notes.length;
    tick(30);
    music.update(7, false, false);
    const times = new Set(notes.slice(played).map(({ at }) => at));
    assert.ok(times.size <= 2 && Math.min(...times) > 30, 'no burst of late steps');
});

void test('in the air, the harp between the beats goes up an octave', () => {
    const [ground, air] = [false, true].map((airborne) => {
        const { music, notes, run } = musicRig();
        music.start();
        run(12, undefined, { airborne });
        return notes.filter(({ timbre }) => timbre === 'harp').map(({ note }) => note);
    });
    assert.deepEqual(
        air,
        ground!.map((note) => note + 12)
    );
});

void test('the end of a run leaves nothing behind, and the next one starts from the top, calm', () => {
    const { music, engine, notes, nodes, sources, run, tick } = musicRig();
    const still = nodes.length;
    music.start();
    run(14, () => {
        music.setIntensity(30, 3);
        music.setFlow(3, false);
        music.setStorm(1, 2);
    });
    stop(engine);
    tick(20);
    assert.ok(sources.every(({ ended }) => ended));
    assert.ok(nodes.slice(still).filter(({ disconnected }) => !disconnected).length <= 1, 'at most the tone filter');
    const played = notes.length;
    music.update(7, false, false);
    music.resume();
    assert.equal(notes.length, played, 'nothing on the menu');

    const fresh = musicRig('jardins-du-ciel');
    fresh.music.start();
    fresh.run(14);
    music.setBiome('jardins-du-ciel');
    music.start();
    run(24);
    assert.deepEqual(
        notes.slice(played).map((note) => heard(note, 20)),
        fresh.notes.map((note) => heard(note))
    );
    music.dispose();
    tick(40);
    assert.ok(nodes.slice(1).every(({ disconnected }) => disconnected));
});
