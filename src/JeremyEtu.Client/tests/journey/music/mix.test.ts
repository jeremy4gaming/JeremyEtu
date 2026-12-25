import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RigNode } from '../support/fake-audio.ts';
import { musicRig, near, type MusicRig } from './rig.ts';

const LEVEL = 0.45;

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
    music.start(false);
    run(11);
    music.duck(-3, 0.45);
    const [low, back] = gain.events.slice(-2);
    assert.ok(near(low![1]!, LEVEL * 10 ** (-3 / 20)) && near(low![2]!, 11));
    assert.ok(near(back![1]!, LEVEL) && near(back![2]!, 11.45));

    run(11.2);
    music.duck(-1, 1);
    const [still, later] = gain.events.slice(-2);
    assert.ok(near(still![1]!, LEVEL * 10 ** (-3 / 20)) && near(later![2]!, 12.2));
});

void test('the held notes make room for each kick, the others do not', () => {
    const rig = musicRig();
    const { music, run, nodes, heardOn } = rig;
    music.start(false);
    run(14, () => ({ speed: 30 }));
    const kicks = heardOn('kick').map(({ at }) => at);
    assert.ok(kicks.length > 4);
    const breaths = nodes.filter(({ gain }) =>
        kicks.every((kick) => gain.events.some(([kind, level, at]) => kind === 'target' && level! < 0.9 && at === kick))
    );
    assert.equal(breaths.length, 1);
    assert.deepEqual(breaths[0]!.outputs, [busOf(rig)]);
});

void test('dark weather and a storm close the sound of the score; the darker of the two wins', () => {
    const rig = musicRig();
    const { music, run } = rig;
    music.setMood(0.5);
    assert.equal(toneOf(rig), undefined, 'no filter as long as nothing closes it');
    music.start(false);
    run(11);
    music.setMood(0.12);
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
    music.setMood(0.5);
    assert.equal(lastTarget(frequency), 20000);
});
