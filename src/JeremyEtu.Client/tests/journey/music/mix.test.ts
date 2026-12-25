import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RigNode } from '../support/fake-audio.ts';
import { heard, musicRig, near, type MusicRig } from './rig.ts';

const LEVEL = 0.76;

/** What all the voices play into. */
const busOf = ({ nodes }: MusicRig) => nodes.find(({ kind }) => kind === 'gain')!;
/** The filter at the end of the score, once something has closed it. */
const toneOf = ({ nodes, context }: MusicRig) =>
    nodes.find(({ kind, outputs }) => kind === 'filter' && outputs.includes(context.destination));
const lastTarget = ({ events }: RigNode['gain']) => events.at(-1)?.[1];

void test('the score dips for a rare sound, and comes back; the deepest dip wins', () => {
    const rig = musicRig();
    const { music, run } = rig;
    const { gain } = busOf(rig);
    music.duck(-3, 0.4);
    assert.deepEqual(gain.events, [], 'not on the menu');
    music.start();
    run(11);
    music.duck(-3, 0.45);
    const [low, back] = gain.events.slice(-2);
    assert.ok(near(low![1]!, LEVEL * 10 ** (-3 / 20)) && near(low![2]!, 11));
    assert.ok(near(back![1]!, LEVEL) && near(back![2]!, 11.45));

    run(11.2);
    music.duck(-1, 1);
    const [still, later] = gain.events.slice(-2);
    assert.ok(near(still![1]!, LEVEL * 10 ** (-3 / 20)) && near(later![2]!, 12.2));

    music.pause();
    assert.equal(lastTarget(gain), 0);
    music.resume();
    assert.equal(lastTarget(gain), LEVEL, 'a pause ends the dip');
});

void test('dark weather and a storm close the sound of the score; the darker of the two wins', () => {
    const rig = musicRig();
    const { music, run } = rig;
    music.setMood(0.5, 0.5);
    assert.equal(toneOf(rig), undefined, 'no filter as long as nothing closes it');
    music.start();
    run(11);
    music.setMood(0.12, 0.34);
    const { frequency } = toneOf(rig)!;
    const weather = lastTarget(frequency)!;
    assert.ok(weather > 2900 && weather < 3500, `${weather} Hz`);
    music.setStorm(0.4, 0);
    assert.equal(lastTarget(frequency), weather, 'the storm is still far');
    music.setStorm(1, 2);
    assert.ok(near(lastTarget(frequency)!, 1500));

    const { length } = frequency.events;
    for (let image = 0; image < 30; image++) music.setStorm(1, 2);
    assert.equal(frequency.events.length, length, 'a steady storm asks for nothing');
    music.setStorm(0, 0);
    music.setMood(0.5, 0.5);
    assert.equal(lastTarget(frequency), 20000);
});

void test('the weather colours the melody and the harp, never the violins', () => {
    const playedIn = (brightness: number, density: number) => {
        const rig = musicRig();
        rig.music.setMood(brightness, density);
        rig.music.start();
        rig.run(14);
        const at = (pan: number) => rig.notes.filter((note) => note.pan === pan).map((note) => heard(note));
        return { melody: at(0.2), harp: at(0.42), violins: at(-0.55) };
    };
    const clear = playedIn(0.5, 0.5);
    const sandstorm = playedIn(0.12, 0.34);
    const rain = playedIn(0.44, 0.74);
    assert.ok(sandstorm.melody[0]!.volume < clear.melody[0]!.volume * 0.6);
    assert.deepEqual(
        [clear, sandstorm, rain].map(({ harp }) => harp.length > 0),
        [false, false, true]
    );
    assert.deepEqual(sandstorm.violins, clear.violins);
    assert.deepEqual(rain.violins, clear.violins);
});
