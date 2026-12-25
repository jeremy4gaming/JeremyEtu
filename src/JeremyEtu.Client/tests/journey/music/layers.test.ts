import assert from 'node:assert/strict';
import { test } from 'node:test';
import { INTENSITY_SPEED, intensityLevel } from '../../../Scripts/journey/music/intensity.ts';
import { notesAt } from '../../../Scripts/journey/music/score.ts';
import { themeOf } from '../../../Scripts/journey/music/themes.ts';
import { musicRig, near, type MusicRig } from './rig.ts';

const ROLL = 0.42;
const DESCANT = -0.5;

const volumesAt = ({ notes }: MusicRig, pan: number, full: number) =>
    notes.filter((note) => note.pan === pan).map(({ volume }) => Number((volume / full).toFixed(3)));
/** The step that the score has reached. */
const stepOf = ({ engine }: MusicRig) => engine.cursor.step - 1;

function runWith(each: (rig: MusicRig) => void, until = 18) {
    const rig = musicRig();
    rig.music.start();
    rig.run(until, () => each(rig));
    return rig;
}

void test('the speed and the chain choose the level, which does not flicker around a threshold', () => {
    const { enter, leave } = INTENSITY_SPEED;
    assert.equal(intensityLevel(enter - 0.1, 1, 0), 0);
    assert.equal(intensityLevel(enter, 1, 0), 1);
    assert.equal(intensityLevel(leave, 1, 1), 1);
    assert.equal(intensityLevel(leave - 0.1, 1, 1), 0);
    assert.equal(intensityLevel(9, 2, 0), 2, 'a chain, however slow');
});

void test('a rise comes on the next beat and swells; a fall waits for a bar, then for a bar line, and fades', () => {
    const rig = musicRig();
    const { music, engine, run, notes } = rig;
    music.start();
    run(10.5);
    const asked = engine.cursor.step;
    music.setIntensity(30, 1);
    run(13);
    assert.deepEqual(volumesAt(rig, ROLL, 0.036).slice(0, 4), [0.25, 0.75, 1, 1]);
    const first = notes.find(({ pan }) => pan === ROLL)!;
    const step = Math.round((first.at - rig.stepAt(0)) / rig.pulse);
    assert.ok(step % 2 === 0 && step - asked <= 2, `asked at step ${asked}, heard at ${step}`);

    const [played, request] = [notes.length, engine.cursor.step];
    music.setIntensity(0, 1);
    let fell = 0;
    run(20, () => {
        if (!fell && engine.cursor.level === 0) fell = stepOf(rig);
    });
    assert.ok(fell % 8 === 0 && fell - request >= 8, `asked at step ${request}, fell at ${fell}`);
    const fading = notes.slice(played).filter(({ pan, volume }) => pan === ROLL && volume < 0.036);
    assert.deepEqual(
        fading.map(({ volume }) => Number((volume / 0.036).toFixed(3))),
        [0.875, 0.625, 0.375, 0.125]
    );
    music.dispose();
});

void test('a speed or a chain that flickers does not move the score', () => {
    let image = 0;
    const rig = runWith(({ music }) => music.setIntensity(30, image++ % 9 ? 2 : 0));
    assert.deepEqual([...new Set(volumesAt(rig, DESCANT, 0.026).slice(4))], [1]);
});

void test('a fall of the rider calms the score on the next beat', () => {
    const rig = runWith(({ music }) => music.setIntensity(30, 2), 14);
    const { music, engine, run } = rig;
    const asked = engine.cursor.step;
    music.sting('wipeout');
    let calm = 0;
    run(15, () => {
        if (!calm && engine.cursor.level === 0) calm = stepOf(rig);
    });
    assert.ok(calm % 2 === 0 && calm - asked <= 2, `asked at step ${asked}, calm at ${calm}`);
});

void test('Flow adds the hats, then the plucks, then the high strings; softer in the Voyage', () => {
    const heardAt = (level: number, gentle = false) => {
        const { hits, notes } = runWith(({ music }) => music.setFlow(level, gentle));
        const loudest = (kind: string) =>
            Math.max(0, ...hits.filter((hit) => hit.kind === kind).map((hit) => hit.volume));
        return {
            hat: loudest('hat'),
            thump: loudest('thump'),
            plucks: notes.filter(({ timbre }) => timbre === 'pluck').length > 0,
            strings: notes.some(({ timbre, pan }) => timbre === 'strings' && pan === 0.72),
        };
    };
    assert.deepEqual(heardAt(0), { hat: 0, thump: 0, plucks: false, strings: false });
    assert.deepEqual(heardAt(1), { hat: 0.02, thump: 0.085, plucks: false, strings: false });
    assert.deepEqual(heardAt(2), { hat: 0.02, thump: 0.085, plucks: true, strings: false });
    assert.deepEqual(heardAt(3), { hat: 0.02, thump: 0.085, plucks: true, strings: true });
    assert.deepEqual(heardAt(3, true), { hat: 0.012, thump: 0, plucks: true, strings: true });
});

void test('a storm that closes in brings a cello, then a heartbeat, and softens the melody', () => {
    const calm = runWith(() => {});
    const close = runWith(({ music }) => music.setStorm(0.9, 1));
    const last = runWith(({ music }) => music.setStorm(1, 2));
    const melody = ({ notes }: MusicRig) => notes.findLast(({ pan }) => pan === 0.2)!.volume;
    const cello = ({ notes }: MusicRig) => notes.filter(({ timbre, pan }) => timbre === 'cello' && pan === -0.12);
    const thumps = ({ hits }: MusicRig) => hits.filter(({ kind }) => kind === 'thump');

    assert.deepEqual(
        [calm, close, last].map((rig) => cello(rig).length > 0),
        [false, true, true]
    );
    assert.deepEqual(
        [calm, close, last].map((rig) => thumps(rig).length > 0),
        [false, false, true]
    );
    assert.ok(melody(calm) > melody(close) && melody(close) > melody(last));
    const theme = themeOf('aube-des-dunes');
    for (const { at, note } of cello(close)) {
        const step = Math.round((at - close.stepAt(0)) / close.pulse);
        assert.ok(near(at, close.stepAt(step)));
        assert.equal(note, notesAt(theme, step).chord[0]);
    }
});
