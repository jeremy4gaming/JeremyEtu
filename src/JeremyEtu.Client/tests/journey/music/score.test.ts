import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { DESK_NAMES, reaches, SHEETS, takesFor } from '../../../Scripts/journey/music/bank.ts';
import { groupOf } from '../../../Scripts/journey/music/form.ts';
import { chordOf, FOUR_FOUR, melodyOf, rhythmOf, TWELVE_EIGHT } from '../../../Scripts/journey/music/notation.ts';
import type { Part, Section } from '../../../Scripts/journey/music/parts.ts';
import type { Theme } from '../../../Scripts/journey/music/theme.ts';
import { themeOf, THEMES } from '../../../Scripts/journey/music/themes.ts';

/** All that a part plays in a section, wherever the rider is. */
const playedBy = ({ play }: Part, section: Section, { meter }: Theme) =>
    section.chords.flatMap((chord, step) =>
        [0, 0.5, 1].flatMap((height) =>
            play({ section, meter, step, height }).map(({ note, length }) => ({ note, length, step, chord }))
        )
    );

void test('every landscape has three sections of its own, in its key', () => {
    const melodies = new Set<string>();
    for (const { id, sections, scale, meter } of THEMES)
        for (const { chords, melody, counter } of sections) {
            assert.equal(chords.length, 8 * meter.bar, id);
            for (const line of [melody, counter])
                for (const [step, written] of line.entries())
                    if (written)
                        assert.ok(
                            [...scale, ...chords[step]!.tones].includes(written.note % 12),
                            `${id}, step ${step}: ${written.note} is out of key`
                        );
            melodies.add(JSON.stringify(melody));
        }
    assert.equal(melodies.size, THEMES.length * 3);
    assert.equal(themeOf('nowhere'), THEMES[0]);
});

void test('each instrument keeps its timbre on all that it plays', () => {
    for (const theme of THEMES)
        for (const part of theme.parts)
            for (const [index, section] of theme.sections.entries()) {
                if (part.in && !part.in.includes('ABC'.charAt(index))) continue;
                for (const { note, length, step } of playedBy(part, section, theme)) {
                    assert.ok(length > 0);
                    assert.ok(
                        note === null || reaches(part.desk, note),
                        `${theme.id}, ${part.desk}, section ${index}, step ${step}: ${note} is too far from a recording`
                    );
                }
            }
});

void test('each recording is there, and each one serves', async () => {
    const files = await readdir(new URL('../../../Scripts/journey/music/bank', import.meta.url));
    assert.deepEqual(files.sort(), [...DESK_NAMES.map((desk) => `${desk}.ogg`), 'bank.json'].sort());
    assert.deepEqual(Object.keys(SHEETS).sort(), [...DESK_NAMES].sort());
});

void test('players of the same desk have a take of their own, and a drum never repeats itself', () => {
    const [first, second] = [0, 1].map((player) => takesFor('horns', 53, player));
    assert.ok(first!.length > 0 && second!.length > 0);
    assert.ok(second!.every((take) => !first!.includes(take)));
    assert.equal(takesFor('snare', null, 0).length, SHEETS.snare.takes.length);
});

void test('a score that is badly written is refused', () => {
    assert.deepEqual(chordOf('F#m7b5'), { tones: [6, 9, 0, 4], bass: 6 });
    assert.deepEqual(chordOf('Bb/D'), { tones: [10, 2, 5], bass: 2 });
    assert.equal(melodyOf('A4:3 _:5', FOUR_FOUR)[0]?.note, 69);
    for (const wrong of [
        () => chordOf('H'),
        () => chordOf('Cmaj9'),
        () => melodyOf('A4:3', FOUR_FOUR),
        () => rhythmOf('X..?'),
    ])
        assert.throws(wrong);
});

void test('a climb is counted in groups that end on the crest', () => {
    const groups = (eighths: number, meter: typeof FOUR_FOUR) => {
        const found: number[] = [];
        for (let left = eighths; left > 0; left -= found.at(-1)!) found.push(groupOf(left, meter));
        return found;
    };
    assert.deepEqual(groups(9, FOUR_FOUR), [3, 2, 2, 2]);
    assert.deepEqual(groups(8, TWELVE_EIGHT), [2, 3, 3]);
});
