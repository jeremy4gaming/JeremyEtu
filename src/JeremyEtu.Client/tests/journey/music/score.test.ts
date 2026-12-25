import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { fanfareLift } from '../../../Scripts/journey/music/cues.ts';
import type { Timbre } from '../../../Scripts/journey/music/instruments.ts';
import { isRecorded, nearestSample, SAMPLE_NOTES } from '../../../Scripts/journey/music/samples.ts';
import { chordAt, driveOf, notesAt, pulseOf } from '../../../Scripts/journey/music/score.ts';
import { themeOf, THEMES } from '../../../Scripts/journey/music/themes.ts';
import { required } from '../../../Scripts/shared/required.ts';
import { pitch } from './rig.ts';

void test('every landscape has a score of its own: a melody in its key, a harp and answers in the chord of the bar', () => {
    const phrases = new Set<string>();
    for (const theme of THEMES) {
        assert.deepEqual([theme.chords.length, theme.melody.length, theme.answer.length], [8, 32, 32], theme.id);
        const key = new Set(theme.chords.flat().map(pitch));
        for (let step = 0; step < 64; step++) {
            const { chord, lead, offbeat, arpeggio, descant, fill } = notesAt(theme, step);
            if (lead !== null) {
                assert.ok(key.has(pitch(lead)), `${theme.id}, step ${step}: ${lead} is out of key`);
                assert.ok(
                    isRecorded(theme.lead, lead),
                    `${theme.id}, step ${step}: the timbre would change on ${lead}`
                );
            }
            const tones = new Set(chord.map(pitch));
            for (const note of [offbeat, arpeggio, descant, fill])
                assert.ok(note === null || tones.has(pitch(note)), `${theme.id}, step ${step}: ${note}`);
            assert.ok(fill === null || lead === null, 'an answer never covers the melody');
        }
        phrases.add(theme.melody.join(' ')).add(theme.answer.join(' '));
    }
    assert.equal(phrases.size, THEMES.length * 2);
});

void test('each recording that the score asks for is there', async () => {
    const files = await readdir(new URL('../../../Scripts/journey/music/samples', import.meta.url));
    const names = Object.entries(SAMPLE_NOTES).flatMap(([instrument, notes]) =>
        Object.keys(notes).map((name) => `${instrument}-${name}.mp3`)
    );
    assert.deepEqual(files.filter((file) => file.endsWith('.mp3')).sort(), names.sort());
});

void test('a note plays the nearest recording that is loaded, or none when they are all too far', () => {
    const buffer = {} as AudioBuffer;
    const bank = new Map(['violin-C4', 'violin-C5', 'harp-C5'].map((name) => [name, buffer]));
    assert.equal(nearestSample('strings', 65, bank)?.root, 60);
    assert.equal(nearestSample('strings', 75, bank)?.root, 72, 'E5 is nearer, but not loaded yet');
    assert.equal(nearestSample('harp', 60, bank), null);
    assert.equal(nearestSample('pluck', 60, bank), null, 'never recorded');
});

void test('the fanfare of a combo goes up an octave only when its instrument would miss some notes', () => {
    const lifts = (id: string, timbre: Timbre) => themeOf(id).chords.map((chord) => fanfareLift(timbre, chord));
    assert.deepEqual(lifts('arches-de-lune', 'flute'), [12, 24, 12, 12, 12, 24, 24, 24]);
    assert.ok(lifts('les-falaises-roses', 'trumpet').every((lift) => lift === 12));
});

void test('the speed drives the tempo, and an unknown landscape has the first score', () => {
    assert.deepEqual([0, 7, 12, 17, 52].map(driveOf), [0, 0, 0.5, 1, 1]);
    assert.equal(pulseOf(120, 0), 0.25);
    assert.ok(pulseOf(120, 1) < pulseOf(120, 0.5));
    assert.equal(themeOf('nowhere'), THEMES[0]);
    const theme = required(THEMES[0], 'theme');
    assert.equal(chordAt(theme, 8), theme.chords[0], 'the phrase loops');
});
