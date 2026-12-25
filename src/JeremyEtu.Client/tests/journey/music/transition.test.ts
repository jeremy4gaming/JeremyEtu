import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Theme } from '../../../Scripts/journey/music/themes.ts';
import { themeOf } from '../../../Scripts/journey/music/themes.ts';
import { heard, musicRig, near, type MusicRig } from './rig.ts';

const DUNES = themeOf('aube-des-dunes');
const ARCHES = themeOf('arches-de-lune');
const GARDENS = themeOf('jardins-du-ciel');

/** The first note of the violins and the time of each bar that has been played. */
function barsOf({ notes }: MusicRig) {
    const roots = notes.filter(({ timbre, pan }) => timbre === 'cello' && pan === -0.4);
    return roots.map(({ at, note }) => ({ at, root: note }));
}
const rootOf = ({ chords }: Theme, bar: number) => chords[bar % 8]![0];

/** A run in the dunes that asks for another landscape in the middle of its second bar. */
function crossing(to = ARCHES) {
    const rig = musicRig();
    rig.music.start();
    rig.run(rig.stepAt(11));
    rig.music.setBiome(to.id);
    return rig;
}

void test('the next landscape comes on the second bar line, without a cut, and brings its tempo', () => {
    const rig = crossing();
    const { music, notes, sources, switches, run, stepAt } = rig;
    const turn = stepAt(24);
    run(turn - 1);
    assert.equal(music.getBiome(), DUNES.id);
    run(30);
    assert.equal(music.getBiome(), ARCHES.id);
    assert.deepEqual(switches, [ARCHES.id], 'told once');

    const bars = barsOf(rig);
    const [before, after] = [bars.filter(({ at }) => at < turn - 0.01), bars.filter(({ at }) => at >= turn - 0.01)];
    assert.deepEqual(
        before.map(({ root }) => root),
        [0, 1, 2].map((bar) => rootOf(DUNES, bar))
    );
    assert.ok(near(after[0]!.at, turn));
    assert.deepEqual(
        after.map(({ root }) => root),
        after.map((_, bar) => rootOf(ARCHES, bar)),
        'from its first bar'
    );

    const lengths = after.slice(1).map(({ at }, bar) => at - after[bar]!.at);
    const [fast, slow] = [DUNES, ARCHES].map(({ tempo }) => (8 * 60) / tempo / 2) as [number, number];
    assert.ok(lengths[0]! > fast && lengths[0]! < lengths[1]! && lengths[1]! < slow, 'the tempo glides over two bars');
    assert.ok(near(lengths[2]!, slow));

    const melody = notes.filter(({ pan }) => pan === 0.2);
    const thinnest = melody.reduce((least, note) => (note.volume < least.volume ? note : least));
    assert.ok(Math.abs(thinnest.at - turn) < 0.6, 'the melody fades out and in around the turn');
    assert.ok(near(melody.at(-1)!.volume, 0.053));
    assert.ok(sources.every(({ stopped }) => stopped !== undefined));
    assert.ok(rig.engine.cursor.transition === null);
});

void test('a landscape asked for during a transition waits for its end', () => {
    const rig = crossing();
    rig.run(rig.stepAt(18));
    rig.music.setBiome(GARDENS.id);
    rig.run(40);
    assert.deepEqual(rig.switches, [ARCHES.id, GARDENS.id]);
    const roots = barsOf(rig).map(({ root }) => root);
    const arches = roots.slice(3, roots.indexOf(rootOf(GARDENS, 0), 4));
    assert.deepEqual(
        arches,
        arches.map((_, bar) => rootOf(ARCHES, bar))
    );
    assert.ok(arches.length >= 4, 'two bars to fill up, two to thin out');
});

void test('a pause on the turn takes it back: it comes once, with the same notes', () => {
    const plain = crossing();
    plain.run(24);

    const rig = crossing();
    const { music, notes, run, tick, context } = rig;
    run(20, () => {
        if (music.getBiome() === DUNES.id || rig.switches.length > 1) return;
        // The turn is handed over, and not heard yet.
        const { currentTime } = context;
        const handed = notes.findIndex(({ at }) => at > currentTime);
        music.pause();
        assert.equal(music.getBiome(), DUNES.id);
        notes.splice(handed);
        tick(currentTime);
        music.resume();
        rig.switches.push('paused');
    });
    run(24);
    assert.deepEqual(rig.switches, [ARCHES.id, 'paused', ARCHES.id]);
    assert.deepEqual(
        notes.map((note) => heard(note)),
        plain.notes.map((note) => heard(note))
    );
});

void test('the landscape of the run changes nothing, and before a run there is no transition', () => {
    const rig = musicRig();
    rig.music.setBiome(GARDENS.id);
    rig.music.start();
    rig.run(16, () => rig.music.setBiome(GARDENS.id));
    assert.deepEqual(rig.switches, []);
    assert.deepEqual(
        barsOf(rig).map(({ root }) => root),
        barsOf(rig).map((_, bar) => rootOf(GARDENS, bar))
    );
});
