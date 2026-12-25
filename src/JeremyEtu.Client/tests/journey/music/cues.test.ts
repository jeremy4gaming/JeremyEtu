import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { StingKind } from '../../../Scripts/journey/music/cues.ts';
import { chordAt } from '../../../Scripts/journey/music/score.ts';
import { themeOf, THEMES } from '../../../Scripts/journey/music/themes.ts';
import { musicRig, near, pitch } from './rig.ts';

const STINGS: Readonly<Record<StingKind, number>> = { comboBank: 5, wipeout: 5, flow: 9 };

void test('a sting starts on the next step, in the chord of its bar', () => {
    for (const [kind, count] of Object.entries(STINGS) as [StingKind, number][]) {
        const { music, notes, run, pulse, stepAt, context } = musicRig();
        music.start();
        run(13.3);
        const played = notes.length;
        music.sting(kind);
        const sting = notes.slice(played);
        assert.equal(sting.length, count, kind);
        const at = Math.min(...sting.map((note) => note.at));
        const step = Math.round((at - stepAt(0)) / pulse);
        assert.ok(near(at, stepAt(step)) && at > context.currentTime && at - context.currentTime < pulse + 0.02, kind);
        const tones = chordAt(themeOf('aube-des-dunes'), Math.floor(step / 8)).map(pitch);
        assert.ok(
            sting.every(({ note }) => tones.includes(pitch(note))),
            kind
        );

        music.sting(kind);
        assert.equal(notes.length, played + count, 'never one over the other');
    }
});

void test('nothing answers on the menu, during a pause or once muted', () => {
    const { music, notes, run } = musicRig();
    const silent = () => {
        const played = notes.length;
        music.sting('comboBank');
        music.accent();
        assert.equal(notes.length, played);
    };
    silent();
    music.start();
    run(11);
    music.pause();
    silent();
    music.resume();
    run(12, undefined, { muted: true });
    silent();
});

void test('three horns mark a great moment at once', () => {
    const { music, notes, run, context } = musicRig();
    music.start();
    run(12);
    const played = notes.length;
    music.accent();
    const horns = notes.slice(played);
    assert.deepEqual(
        horns.map(({ timbre }) => timbre),
        ['horn', 'horn', 'horn']
    );
    assert.ok(horns[0]!.at - context.currentTime < 0.02);
});

void test('the Voyage ends on the tonic of its landscape, then nothing more is heard', () => {
    for (const { id, chords } of THEMES) {
        const { music, notes, sources, run, tick, pulse } = musicRig(id);
        music.start();
        run(14);
        const played = notes.length;
        music.resolve();
        const coda = notes.slice(played);
        assert.equal(coda.length, 10);
        assert.ok(coda[0]!.at - 14 < pulse + 0.02, 'on the next step');
        const tonic = chords[0]!.map(pitch);
        assert.ok(coda.every(({ note }) => tonic.includes(pitch(note))));
        assert.ok(
            sources.some(({ stopped }) => stopped! > 16),
            'its last chord rings'
        );

        run(18);
        assert.equal(notes.length, played + coda.length);
        tick(30);
        assert.ok(sources.every(({ ended }) => ended));
        music.resolve();
        assert.equal(notes.length, played + coda.length, 'once');
    }
});
