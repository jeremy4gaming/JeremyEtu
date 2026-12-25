import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import type { Song } from '../../Scripts/immersive/music/song.ts';
import { SONGS } from '../../Scripts/immersive/music/songs.ts';
import { applyVolumes, closeAudio, openBus, wakeAudio } from '../../Scripts/immersive/sound/engine.ts';
import { playSfx } from '../../Scripts/immersive/sound/sfx.ts';
import type { SfxKind } from '../../Scripts/immersive/sound/sfx.ts';
import { SongPlayer } from '../../Scripts/immersive/music/player.ts';
import { FakeWorker, installAudio, played } from './fake-audio.ts';
import type { FakeContext } from './fake-audio.ts';

const settings = { soundEnabled: true, musicVolume: 0.4, sfxVolume: 0.7 };
const song: Song = SONGS['nebula-run'];
const onScreen = { shownAt: 1000, volume: 1 };

beforeEach(installAudio);
afterEach(closeAudio);

function openMusic() {
    wakeAudio(settings);
    const bus = openBus(settings, 'music');
    assert.ok(bus);
    return { bus, clock: bus.context as unknown as FakeContext };
}

void test('nothing is heard before a gesture, nor without sound; then each volume has its own bus', () => {
    assert.equal(openBus(settings, 'sfx'), null);
    wakeAudio({ ...settings, soundEnabled: false });
    assert.equal(openBus(settings, 'sfx'), null);
    wakeAudio(settings);
    const volumes = () => (['music', 'sfx'] as const).map((name) => openBus(settings, name)?.output.gain.value);
    assert.deepEqual(volumes(), [0.4, 0.7]);
    applyVolumes({ ...settings, soundEnabled: false });
    assert.deepEqual(volumes(), [0, 0]);
});

void test('every effect is heard at once, and has ended within a second', () => {
    wakeAudio(settings);
    const bus = openBus(settings, 'sfx');
    assert.ok(bus);
    for (const kind of ['pad', 'ring', 'coin', 'bigCoin', 'portal', 'crash', 'win'] satisfies SfxKind[]) {
        played.length = 0;
        playSfx(bus, kind, song);
        assert.equal(Math.min(...played.map(({ from }) => from)), 3, kind);
        assert.ok(Math.max(...played.map(({ to }) => to)) < 4, kind);
    }
});

void test('the bars follow each other without a gap, on the first beat of the run', () => {
    const { bus } = openMusic();
    const player = new SongPlayer(song);
    assert.equal(FakeWorker.last.asked, song);
    FakeWorker.last.give(3);
    // The first beat comes in half a second. What leaves the context now is heard in a tenth of a second.
    player.follow(bus, { seconds: -0.5, ...onScreen });
    assert.deepEqual(
        played.map(({ from, skipped, to }) => [from, skipped, to].map((time) => Number(time.toFixed(6)))),
        [
            [3.4, 0, 4.4],
            [4.4, 0, 5.4],
            [5.4, 0, 6.4],
        ]
    );
    player.follow(bus, { seconds: -0.5, ...onScreen });
    assert.equal(played.length, 3, 'a bar is laid once');
});

void test('the song only catches up with the run when the gap can be heard', () => {
    const { bus, clock } = openMusic();
    const player = new SongPlayer(song);
    FakeWorker.last.give(6);
    player.follow(bus, { seconds: 0, ...onScreen });
    const laid = played.length;
    clock.currentTime += 0.5;
    player.follow(bus, { seconds: 0.47, ...onScreen });
    assert.equal(played.length, laid, 'three hundredths of a second');
    player.follow(bus, { seconds: 0.3, ...onScreen });
    const [caught] = played.slice(laid);
    assert.ok(caught && Math.abs(caught.skipped - 0.41) < 0.001, `it starts again at ${caught?.skipped} s`);
    assert.ok(
        played.slice(0, laid).every(({ to }) => to <= 3.6),
        'the first take is over'
    );
});

void test('a pause stops the song, a crash lets it die away', () => {
    const { bus } = openMusic();
    const player = new SongPlayer(song);
    FakeWorker.last.give(3);
    player.follow(bus, { seconds: 0.5, ...onScreen });
    player.stop();
    assert.ok(played.every(({ to }) => to < 3.1));
    played.length = 0;
    player.follow(bus, { seconds: 0.5, ...onScreen });
    player.crash();
    const ends = played.map(({ to }) => to);
    assert.deepEqual(
        ends.toSorted((a, b) => a - b),
        [3, 3, 3.4],
        'the bar that plays goes on, the next ones never start'
    );
});
