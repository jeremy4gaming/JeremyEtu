// What ties the score to the level: the speed and the chain, the jumps, the crests, the storm.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { levelFor, SPEEDS } from '../../../Scripts/journey/music/intensity.ts';
import type { Road } from '../../../Scripts/journey/music/road.ts';
import { FIRST, musicRig, near } from './rig.ts';

const LANDING = 14;
const CREST = 22;

void test('the speed and the chain choose the level, which does not flicker around a threshold', () => {
    const road = (change: Partial<Road>) => ({ speed: 10, chain: 0, flow: false, fallen: false, ...change }) as Road;
    const { enter, leave } = SPEEDS[2];
    assert.equal(levelFor(road({ speed: enter - 0.1 }), 1, false), 1);
    assert.equal(levelFor(road({ speed: enter }), 1, false), 2);
    assert.equal(levelFor(road({ speed: leave }), 2, false), 2);
    assert.equal(levelFor(road({ speed: leave - 0.1 }), 2, false), 1);
    assert.equal(levelFor(road({ chain: 2 }), 1, false), 3, 'a chain, however slow');
    assert.equal(levelFor(road({ flow: true }), 1, false), 4);
    assert.equal(levelFor(road({ flow: true, chain: 5 }), 1, true), 3, 'never the whole orchestra in Zen');
    assert.equal(levelFor(road({ speed: 40, flow: true, fallen: true }), 4, false), 1);
});

void test('the orchestra comes in with the speed, and leaves after a fall', () => {
    const { music, run, engine, heardOn } = musicRig('les-falaises-roses');
    music.start(false);
    run(12, () => ({ speed: 9 }));
    assert.equal(heardOn('giant', 'horns', 'trumpets').length, 1, 'a single stroke, for the first beat');
    run(20, () => ({ speed: 30, flow: true }));
    assert.equal(engine.cursor.intensity, 4);
    assert.ok(heardOn('horns').length > 5 && heardOn('trombones.short').length > 5);
    assert.ok(heardOn('kick').length > 10 && heardOn('lead').length > 5, 'and it dances');
    run(22, () => ({ fallen: true, speed: 0 }));
    assert.equal(engine.cursor.intensity, 1);
});

void test('the drums leave the ground with the board, and strike as it touches the sand, on the beat', () => {
    const { music, run, heardOn } = musicRig();
    music.start(false);
    const takeOff = LANDING - 1.9;
    const flight = (now: number) =>
        now < takeOff || now >= LANDING ? {} : { flight: { since: now - takeOff, left: LANDING - now } };
    run(LANDING + 2, flight);
    const drums = heardOn('giant').map(({ at }) => at);
    assert.deepEqual(
        drums.filter((at) => at > takeOff + 0.35 && at < LANDING - 0.001),
        []
    );
    assert.ok(drums.some((at) => near(at, LANDING)));
    const roll = heardOn('snare').filter(({ at }) => at > takeOff && at < LANDING);
    assert.ok(roll.length >= 7 && roll.at(-1)!.gain > roll[0]!.gain + 8, 'a roll that grows');
    assert.ok(
        heardOn('cellos.short').some(({ at }) => near(at, LANDING)),
        'the bar goes on from there'
    );
});

void test('each crest opens the next section on its first beat, after a climb on its dominant', () => {
    const { music, engine, run, heardOn } = musicRig();
    music.start(false);
    run(CREST - 0.5, (now) => ({ crest: CREST - now }));
    assert.ok(engine.cursor.climb);
    const dominant = heardOn('basses.short').filter(({ at }) => at > CREST - 1);
    assert.deepEqual(
        [...new Set(dominant.map(({ note }) => note! % 12))],
        [2],
        'a D, before the G of the second section'
    );
    run(CREST + 1, (now) => ({ crest: now < CREST ? CREST - now : 9 }));
    assert.equal(engine.cursor.section, 1);
    const [start, crest] = heardOn('crash', 'triangle').map(({ at }) => at);
    assert.ok(near(start!, FIRST) && near(crest!, CREST, 0.03));
});

void test('a crest that comes too soon is only marked, and one that moves away gives the climb up', () => {
    const { music, engine, run, heardOn } = musicRig();
    music.start(false);
    run(15, (now) => ({ crest: 13 - now }));
    assert.equal(engine.cursor.section, 0);
    assert.ok(heardOn('bass-drum').some(({ at }) => near(at, 13, 0.06)));

    run(CREST - 1, (now) => ({ crest: CREST - now }));
    assert.ok(engine.cursor.climb);
    run(CREST, () => ({ crest: 9 }));
    assert.deepEqual([engine.cursor.climb, engine.cursor.section], [null, 0]);
});

void test('in the Voyage, the crest between two landscapes changes the theme, and the last one ends the piece', () => {
    const { music, engine, notes, switches, sources, run, tick } = musicRig();
    music.start(false);
    run(CREST + 1, (now) =>
        now < CREST ? { crest: CREST - now, beyond: 'arches-de-lune' } : { beyond: 'arches-de-lune' }
    );
    assert.equal(music.getBiome(), 'arches-de-lune');
    assert.deepEqual(switches, ['arches-de-lune'], 'told once');

    const end = CREST + 12;
    run(end + 0.1, (now) => ({ crest: end - now, beyond: null }));
    assert.equal(engine.phase, 'stopped');
    const played = notes.length;
    assert.ok(
        notes.some(({ desk, at }) => desk === 'trumpets' && at > end + 1),
        'the call of the first bar, a last time'
    );
    music.resolve();
    run(end + 3);
    assert.equal(notes.length, played, 'once');
    tick(end + 20);
    assert.ok(sources.every(({ ended }) => ended));
});

void test('a storm that closes in brings low strings, then a heartbeat', () => {
    const during = (danger: number, tension: number) => {
        const { music, run, heardOn } = musicRig();
        music.start(false);
        music.setStorm(danger, tension);
        run(16, () => ({ speed: 9 }));
        return [heardOn('cellos.short').length > 0, heardOn('tenor').length > 0];
    };
    assert.deepEqual(
        [during(0, 0), during(0.9, 1), during(1, 2)],
        [
            [false, false],
            [true, false],
            [true, true],
        ]
    );
});
