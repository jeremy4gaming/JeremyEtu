import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { StingKind } from '../../../Scripts/journey/music/cues.ts';
import { THEMES } from '../../../Scripts/journey/music/themes.ts';
import { musicRig, near } from './rig.ts';

void test('a sting starts on a step that has not been heard, in its chord', () => {
    for (const kind of ['comboBank', 'wipeout', 'flow'] satisfies StingKind[]) {
        const { music, engine, notes, run, context } = musicRig();
        music.start(false);
        run(13.3);
        const played = notes.length;
        music.sting(kind);
        const sting = notes.slice(played);
        assert.ok(sting.length > 4, kind);
        const at = Math.min(...sting.map((note) => note.at));
        const step = engine.queue.find(({ before }) => near(before.time, at));
        assert.ok(step && at > context.currentTime + 0.1, kind);
        assert.ok(
            sting.every(({ note }) => note === null || [...step.chord.tones, step.chord.bass].includes(note % 12)),
            kind
        );

        const count = notes.length;
        music.sting(kind);
        assert.equal(notes.length, count, 'never one over the other');
    }
});

void test('nothing answers on the menu, during a pause or once muted', () => {
    const { music, notes, run } = musicRig();
    const silent = () => {
        const played = notes.length;
        music.sting('comboBank');
        music.accent();
        music.resolve();
        assert.equal(notes.length, played);
    };
    silent();
    music.start(false);
    run(11);
    music.pause();
    silent();
    music.resume();
    run(12, () => ({}), true);
    silent();
});

void test('the Voyage ends on the tonic of its landscape, whenever it is asked to', () => {
    for (const { id, home } of THEMES) {
        const { music, notes, engine, run } = musicRig(id);
        music.start(false);
        run(14);
        const played = notes.length;
        music.resolve();
        const basses = notes.slice(played).filter(({ desk }) => desk === 'basses.short');
        assert.deepEqual(
            basses.map(({ note }) => note! % 12),
            [home, home]
        );
        assert.equal(engine.phase, 'stopped');
    }
});
