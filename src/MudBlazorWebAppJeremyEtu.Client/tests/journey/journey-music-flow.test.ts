import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FLOW_LEVELS, STORM_SHAPE, flowShape, scoreAt, stormShape } from '../../Scripts/journey/Music.ts';
import { audioRig } from './journey-music-rig.ts';
import type { AudioRig } from './journey-music-rig.ts';
import { PULSE, lastOf, midiOf, pitchClasses, run, stepOf, synthVoices, themeOf } from './journey-music-score.ts';
import { required } from '../../Scripts/shared/required.ts';

const HAT = 7200;
const hatsOf = (rig: Pick<AudioRig, 'sources'>, from = 0) =>
    rig.sources
        .slice(from)
        .filter((item) => item.kind === 'buffer' && item.to?.frequency?.value === HAT)
        .map((item) => ({
            start: item.started,
            volume: required(required(item.to.to.gain.events[0], 'hat envelope')[1], 'hat volume'),
        }));
const thumpsOf = (rig: Pick<AudioRig, 'sources'>, hz: number, from = 0) =>
    rig.sources
        .slice(from)
        .filter((item) => item.kind === 'oscillator' && item.frequency.events[0]?.[1] === hz)
        .map((item) => item.started);
const onGrid = (time: number, division = 1) =>
    Math.abs((time - 10.05) / (PULSE / division) - Math.round((time - 10.05) / (PULSE / division))) < 1e-6;
const FLOW_PLUCK = 0.28;
const FLOW_PADS = [-0.72, 0.08, 0.72];
void test('Flow V4 shapes: tiers per Flow level, gentle Voyage, storm tone closes monotonically with danger', () => {
    assert.equal(FLOW_LEVELS, 3);
    assert.deepEqual(flowShape(0), { level: 0, gentle: false, drums: 0, thumps: 0, arp: 0, pad: 0 });
    assert.deepEqual(flowShape(1), { level: 1, gentle: false, drums: 1, thumps: 1, arp: 0, pad: 0 });
    assert.deepEqual(flowShape(2), { level: 2, gentle: false, drums: 1, thumps: 1, arp: 1, pad: 0 });
    assert.deepEqual(flowShape(3), { level: 3, gentle: false, drums: 1, thumps: 1, arp: 1, pad: 1 });
    assert.deepEqual(flowShape(9), flowShape(3));
    assert.deepEqual(flowShape(NaN), flowShape(0));
    const gentle = flowShape(3, true);
    assert.ok(gentle.thumps === 0 && gentle.drums < 1 && gentle.arp < 1 && gentle.pad < 1, 'Voyage is gentler');
    let previous = stormShape(0);
    assert.equal(previous.tone, 20000);
    assert.equal(previous.lead, 1);
    for (let danger = 0; danger <= 1.0001; danger += 0.02) {
        const shape = stormShape(danger);
        assert.ok(shape.tone <= previous.tone && shape.lead <= previous.lead, `monotonic at ${danger.toFixed(2)}`);
        if (danger <= STORM_SHAPE.from) assert.equal(shape.tone, 20000, 'a distant storm leaves the score open');
        previous = shape;
    }
    assert.ok(Math.abs(stormShape(1).tone - STORM_SHAPE.tone) < 1e-6);
    assert.ok(Math.abs(stormShape(1).lead - (1 - STORM_SHAPE.lead)) < 1e-9);
    assert.deepEqual(
        [0, 1, 2, 5, NaN].map((level) => [stormShape(0.5, level).ostinato, stormShape(0.5, level).heartbeat]),
        [
            [0, 0],
            [1, 0],
            [1, 1],
            [1, 1],
            [0, 0],
        ]
    );
});

void test('Flow V4 layer: on the grid and in key, deeper per level, gentle in Voyage, fades out over a bar, idempotent', () => {
    const theme = themeOf('aube-des-dunes');
    const withFlow = (level: number, gentle: boolean, calls = 1) => {
        const rig = audioRig();
        rig.music.start();
        run(rig, 10.6);
        const from = rig.sources.length;
        run(rig, 13.5, () => {
            for (let index = 0; index < calls; index++) rig.music.setFlow(level, gentle);
        });
        return { rig, from };
    };
    const once = withFlow(1, false);
    const often = withFlow(1, false, 50);
    assert.deepEqual(
        often.rig.sources.map((item) => item.started),
        once.rig.sources.map((item) => item.started),
        'setFlow every frame schedules exactly the same score'
    );
    const hats = hatsOf(once.rig, once.from);
    assert.ok(hats.length >= 16, `sixteenth hats (${hats.length})`);
    assert.ok(
        hats.every((hat) => onGrid(hat.start, 2)),
        'hats sit on the sixteenth grid'
    );
    assert.ok(
        required(hats[0], 'hats[0]').volume < required(hats[hats.length - 2], 'hats[length - 2]').volume,
        'the kit fades in'
    );
    const kicks = thumpsOf(once.rig, 116, once.from);
    assert.ok(
        kicks.length >= 3 && kicks.every((time) => onGrid(time) && [3, 6].includes(stepOf(time) % 8)),
        `syncopated thumps ${kicks.map(stepOf).join(',')}`
    );
    assert.equal(synthVoices(once.rig, { pan: FLOW_PLUCK }).length, 0, 'level I: no arpeggio yet');
    // Level II: sixteenth plucks, chord tones of their bar; level III: a high string pad on each bar.
    const two = withFlow(2, false);
    const plucks = [...synthVoices(two.rig, { pan: FLOW_PLUCK }), ...synthVoices(two.rig, { pan: -FLOW_PLUCK })];
    assert.ok(plucks.length >= 16);
    for (const voice of plucks) {
        const step = Math.floor(stepOf(voice.start - PULSE / 4));
        const chord = scoreAt(theme, step, 7).chord;
        assert.ok(pitchClasses(chord).has(midiOf(voice.frequency) % 12), 'pluck is a chord tone');
        assert.ok(onGrid(voice.start, 2));
    }
    assert.equal(FLOW_PADS.flatMap((pan) => synthVoices(two.rig, { pan })).length, 0);
    const three = withFlow(3, false);
    const pads = FLOW_PADS.flatMap((pan) => synthVoices(three.rig, { pan }));
    assert.ok(pads.length >= 3 && pads.every((voice) => stepOf(voice.start) % 8 === 0), 'pads on bar downbeats');
    for (const voice of pads)
        assert.ok(pitchClasses(scoreAt(theme, stepOf(voice.start), 7).chord).has(midiOf(voice.frequency) % 12));
    // Voyage: gentle (no thumps, softer kit).
    const voyage = withFlow(3, true);
    assert.equal(thumpsOf(voyage.rig, 116, voyage.from).length, 0);
    const loud = Math.max(...hats.map((hat) => hat.volume));
    assert.ok(Math.max(...hatsOf(voyage.rig, voyage.from).map((hat) => hat.volume)) < loud * 0.7);
    // Exit: the layer decrescendos for a bar, then nothing more is scheduled.
    const { rig } = once;
    const exitFrom = rig.sources.length;
    run(rig, 17, () => rig.music.setFlow(0));
    const tail = hatsOf(rig, exitFrom);
    assert.ok(tail.length >= 4 && tail.length <= 20, `a one-bar fade (${tail.length} hats)`);
    for (let index = 2; index < tail.length; index += 2)
        assert.ok(required(tail[index], 'tail[index]').volume < required(tail[index - 2], 'tail[index - 2]').volume);
    assert.ok(lastOf(tail).start < 17 - PULSE * 8, 'silent after the fade');
    assert.deepEqual(rig.music.getFlow(), { level: 0, drums: 0, arp: 0, pad: 0 });
    // A new run starts without the layer.
    rig.music.setFlow(3);
    rig.music.start();
    const restart = rig.sources.length;
    run(rig, 18);
    assert.equal(hatsOf(rig, restart).length, 0);
    for (const item of [once, often, two, three, voyage]) item.rig.music.dispose();
});

void test('Flow V4 sting: a rising pluck run through the chord on the grid, then a held string chord', () => {
    const rig = audioRig();
    rig.music.start();
    run(rig, 11);
    const from = rig.sources.length;
    assert.equal(rig.music.sting('flow'), true);
    const pans = [-0.3, -0.15, 0, 0.15, 0.3];
    const run5 = pans.flatMap((pan) => synthVoices({ sources: rig.sources.slice(from) }, { pan }).slice(0, 1));
    assert.equal(run5.length, 5);
    for (let index = 1; index < 5; index++) {
        const voice = required(run5[index], 'run5[index]');
        const previous = required(run5[index - 1], 'run5[index - 1]');
        assert.ok(voice.frequency > previous.frequency, 'rising');
        assert.ok(Math.abs(voice.start - previous.start - PULSE / 2) < 1e-6, 'sixteenths');
    }
    const first = required(run5[0], 'run5[0]');
    assert.ok(onGrid(first.start), 'on the next eighth');
    const chord = scoreAt(themeOf('aube-des-dunes'), stepOf(first.start), 7).chord;
    for (const voice of run5) assert.ok(pitchClasses(chord).has(midiOf(voice.frequency) % 12));
    assert.equal(rig.music.sting('flow'), false, 'no stacked stings');
    rig.music.dispose();
});

void test('Flow V4 storm on the score: tone closes as it approaches, lead dips, ostinato at warn 2, heartbeat at the last chance', () => {
    const rig = audioRig();
    const { music } = rig;
    music.start();
    run(rig, 11);
    const leadBefore = lastOf(synthVoices(rig, { pan: 0.2 })).volume;
    music.setStorm(0.9, 1);
    const tone = rig.nodes.find(
        (item) => item.kind === 'filter' && item.frequency.events.some(([kind]) => kind === 'target')
    );
    assert.ok(tone, 'the tone low-pass is created on demand');
    const target = () =>
        required(lastOf(tone.frequency.events.filter(([kind]) => kind === 'target'))[1], 'target value');
    assert.ok(Math.abs(target() - stormShape(0.9).tone) < 1e-6);
    const events = tone.frequency.events.length;
    for (let frame = 0; frame < 30; frame++) music.setStorm(0.9, 1);
    assert.equal(tone.frequency.events.length, events, 'idempotent');
    const from = rig.sources.length;
    run(rig, 14);
    const lead = synthVoices({ sources: rig.sources.slice(from) }, { pan: 0.2 });
    assert.ok(lead.length && lead.every((voice) => voice.volume < leadBefore * 0.85), 'the lead dips under the storm');
    const ostinato = synthVoices({ sources: rig.sources.slice(from) }, { pan: -0.12 });
    assert.ok(ostinato.length >= 12, `eighth-note ostinato ${ostinato.length}`);
    for (const voice of ostinato)
        assert.equal(
            midiOf(voice.frequency) % 12,
            required(scoreAt(themeOf('aube-des-dunes'), stepOf(voice.start), 7).chord[0], 'chord root') % 12
        );
    assert.equal(thumpsOf(rig, 70, from).length, 0, 'no heartbeat before the last chance');
    const last = rig.sources.length;
    music.setStorm(1, 2);
    run(rig, 17);
    const beats = thumpsOf(rig, 70, last);
    const dubs = thumpsOf(rig, 62, last);
    assert.ok(
        beats.length >= 4 && beats.every((time) => onGrid(time) && stepOf(time) % 4 === 0),
        'lub on beats 0 and 4'
    );
    assert.equal(dubs.length, beats.length);
    dubs.forEach((time, index) =>
        assert.ok(Math.abs(time - required(beats[index], 'beats[index]') - PULSE * 0.62) < 1e-6, 'dub just after')
    );
    assert.deepEqual(music.getStorm().heartbeat, 1);
    // The front recedes: the tone reopens, the tension layers fade out.
    music.setStorm(0.1, 0);
    assert.equal(target(), 20000);
    const calm = rig.sources.length;
    run(rig, 21);
    const tail = thumpsOf(rig, 70, calm);
    assert.ok(tail.length <= 3, 'heartbeat fades within a bar');
    assert.equal(music.getStorm().ostinato, 0);
    music.dispose();
});
