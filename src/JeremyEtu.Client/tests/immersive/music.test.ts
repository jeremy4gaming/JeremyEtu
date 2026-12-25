import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writeBar } from '../../Scripts/immersive/music/arrangement.ts';
import { renderSong } from '../../Scripts/immersive/music/renderer.ts';
import {
    BEATS_PER_BAR,
    barsOf,
    placeOf,
    readPattern,
    semitones,
    tonicFrom,
} from '../../Scripts/immersive/music/song.ts';
import type { Song } from '../../Scripts/immersive/music/song.ts';
import { SONGS, songOf } from '../../Scripts/immersive/music/songs.ts';

const songs: [string, Song][] = Object.entries(SONGS);
const barNumbers = (song: Song) => Array.from({ length: barsOf(song) }, (_, bar) => bar);

void test('a pattern holds one sign per sixteenth, notes that last and silences', () => {
    assert.deepEqual(readPattern('1-..A---........ F...............'), [
        [
            { sign: '1', at: 0, beats: 0.5 },
            { sign: 'A', at: 1, beats: 1 },
        ],
        [{ sign: 'F', at: 0, beats: 0.25 }],
    ]);
    for (const [id, { verse, hook, arpeggio }] of songs) {
        for (const pattern of [verse, hook, arpeggio]) {
            assert.ok(
                pattern.split(' ').every((bar) => /^[1-9A-F.-]{16}$/.test(bar)),
                `${id}: ${pattern}`
            );
        }
    }
});

void test('every note of every song belongs to its scale', () => {
    for (const [id, song] of songs) {
        const scale = new Set([1, 2, 3, 4, 5, 6, 7].map((degree) => semitones(song, degree)));
        const tonic = tonicFrom(song, 0);
        for (const bar of barNumbers(song)) {
            for (const { midi, at, beats } of writeBar(song, bar).tones) {
                assert.ok(scale.has((midi - tonic) % 12), `${id}, bar ${bar}: ${midi}`);
                assert.ok(midi >= 24 && midi <= 108 && at >= 0 && at < BEATS_PER_BAR && beats > 0, `${id}, bar ${bar}`);
            }
        }
    }
});

void test('a drop is the loudest part: it has a kick on its first beat and more notes than what comes before', () => {
    for (const [id, song] of songs) {
        const bars = barNumbers(song).map((bar) => ({ ...placeOf(song, bar), ...writeBar(song, bar) }));
        const busiest = (kind: string) =>
            Math.max(...bars.filter((bar) => bar.kind === kind).map(({ hits, tones }) => hits.length + tones.length));
        assert.ok(busiest('drop') > busiest('verse') && busiest('verse') > busiest('intro'), id);
        for (const { hits } of bars.filter(({ kind, bar }) => kind === 'drop' && bar === 0)) {
            for (const drum of ['kick', 'impact'])
                assert.ok(
                    hits.some((hit) => hit.drum === drum && hit.at === 0),
                    id
                );
        }
    }
});

void test('a rendered song has neither a hole, nor a click between two bars, nor a sample too loud', () => {
    const rate = 12_000;
    const song = SONGS['metro-pulse'];
    const bars = Array.from(renderSong(song, rate));
    assert.equal(bars.length, barsOf(song) + 1);
    const seconds = (barsOf(song) * BEATS_PER_BAR * 60) / song.tempo;
    const played = bars.slice(0, -1).reduce((total, { left }) => total + left.length, 0);
    assert.ok(Math.abs(played / rate - seconds) < 0.001, 'the song ends with the run');

    const loudness = bars.map(({ left }) =>
        Math.sqrt(left.reduce((sum, value) => sum + value * value, 0) / left.length)
    );
    assert.ok(loudness.slice(0, -1).every((level) => level > 0.01));
    const drop = barNumbers(song).find((bar) => placeOf(song, bar).kind === 'drop')!;
    assert.ok(loudness[drop]! > 1.5 * loudness[0]!);
    for (const [index, { left, right }] of bars.entries()) {
        for (const side of [left, right]) {
            assert.ok(
                side.every((value) => Math.abs(value) <= 1),
                `bar ${index}`
            );
        }
        const next = bars[index + 1];
        if (next) assert.ok(Math.abs(next.left[0]! - left.at(-1)!) < 0.3, `bar ${index}`);
    }
});

void test('a course without a song is not one', () => {
    assert.equal(songOf('unknown'), null);
    assert.equal(songOf('toString'), null);
});
