import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { SAMPLE_NOTES, nearestSample } from '../../../Scripts/journey/instrument-samples.ts';
import { themeOf } from './score.ts';
import { required } from '../../../Scripts/shared/required.ts';
import { THEMES } from '../../../Scripts/journey/music/themes.ts';
import { inSampleRange, stingLift } from '../../../Scripts/journey/music/instruments.ts';
import { scoreAt } from '../../../Scripts/journey/music/score.ts';

void test('each biome has a distinct, pitched theme with playable phrasing', () => {
    const themes = Object.values(THEMES);
    assert.equal(themes.length, 5);
    for (const theme of themes) {
        assert.equal(theme.chords.length, 8);
        assert.equal(theme.melody.length, 32);
        assert.equal(theme.answer.length, 32);
        assert.ok(theme.melody.some((note) => note === null));
        assert.equal(theme.bass.length, 8);
        assert.equal(theme.offbeat.length, 4);
        for (let step = 0; step < 64; step++) {
            const event = scoreAt(theme, step, 11);
            assert.ok(event.note === null || Number.isFinite(event.note));
            assert.ok(Number.isFinite(event.bassNote));
            assert.ok(event.chord.includes(event.rhythmNote));
            assert.ok(event.pulse > 0);
        }
    }
    assert.notDeepEqual(required(themes[0], 'themes[0]').melody, required(themes[1], 'themes[1]').melody);
    assert.notDeepEqual(required(themes[1], 'themes[1]').melody, required(themes[2], 'themes[2]').melody);
    for (const [index, theme] of themes.entries()) {
        for (const other of themes.slice(index + 1)) {
            assert.notDeepEqual(theme.melody, other.melody);
            assert.notDeepEqual(theme.answer, other.answer);
            assert.notDeepEqual(theme.chords, other.chords);
        }
    }
    assert.equal(
        new Set(themes.map((theme) => `${theme.lead}/${theme.counter}`)).size,
        themes.length,
        'distinct lead/counter pairs'
    );
    assert.equal(new Set(themes.map((theme) => theme.tempo)).size, themes.length, 'distinct tempi');
});
void test('combo-bank sting moves up an octave only when the counter would leave its samples', () => {
    const arches = themeOf('arches-de-lune');
    // Am, C, G stay put. F, Dm and E would drop below the flute's C5-10 floor.
    assert.deepEqual(
        arches.chords.map((chord) => stingLift('flute', chord)),
        [0, 12, 0, 0, 0, 12, 12, 12]
    );
    for (const theme of Object.values(THEMES)) {
        for (const chord of theme.chords) {
            const lift = stingLift(theme.counter, chord);
            assert.ok(lift === 0 || lift === 12);
            // A lift only when needed, and only to a register where every note is sampled.
            const figure = chord.slice(1, 5).map((note) => note + 12 + lift);
            if (lift) assert.ok(figure.every((note) => inSampleRange(theme.counter, note)));
            else
                assert.ok(
                    !figure.every((note) => inSampleRange(theme.counter, note + 12)) ||
                        figure.every((note) => inSampleRange(theme.counter, note))
                );
        }
    }
    assert.equal(
        stingLift('trumpet', required(themeOf('jardins-du-ciel').chords[6], 'chords[6]')),
        0,
        'trumpet counters never move'
    );
});

void test('tempo responds to travel speed without changing the harmonic phrase', () => {
    const theme = themeOf('aube-des-dunes');
    const quiet = scoreAt(theme, 18, 7);
    const fast = scoreAt(theme, 18, 18);
    assert.equal(quiet.note, fast.note);
    assert.equal(quiet.bassNote, fast.bassNote);
    assert.deepEqual(quiet.chord, fast.chord);
    assert.ok(fast.pulse < quiet.pulse);
    assert.ok(fast.intensity > quiet.intensity);
});

void test('recorded instruments cover lead and ensemble ranges with the nearest available pitch', async () => {
    const bank = new Map<string, AudioBuffer>();
    for (const [instrument, notes] of Object.entries(SAMPLE_NOTES)) {
        for (const name of Object.keys(notes)) {
            const filename = `${instrument}-${name}.mp3`;
            const sample = await readFile(new URL(`../../../Scripts/journey/samples/${filename}`, import.meta.url));
            assert.ok(sample.length > 1000, `${filename} must contain a recorded sample`);
            bank.set(`${instrument}-${name}`, filename as unknown as AudioBuffer);
        }
    }
    assert.equal(nearestSample('horn', 73, bank)?.root, 74);
    assert.equal(nearestSample('strings', 75, bank)?.root, 76);
    assert.equal(nearestSample('trumpet', 68, bank)?.root, 70);
    assert.equal(nearestSample('flute', 78, bank)?.root, 76);
    assert.equal(nearestSample('harp', 100, bank), null);
});
