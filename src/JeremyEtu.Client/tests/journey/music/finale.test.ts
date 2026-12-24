import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCombo } from '../../../Scripts/journey/combo.ts';
import { audioRig, musicResolve, stub, updateMusic } from './rig.ts';
import { assertPitchesIn, lastOf, pitchClasses, run, sampleRanges, themeOf, voiceList, near } from './score.ts';
import { required } from '../../../Scripts/shared/required.ts';
import { THEMES } from '../../../Scripts/journey/music/themes.ts';
import { inSampleRange } from '../../../Scripts/journey/music/instruments.ts';
import { scoreAt } from '../../../Scripts/journey/music/score.ts';
import type { SwitchHook } from '../../../Scripts/journey/music/types.ts';

const FINALE = themeOf('aube-retrouvee');

void test('aube-retrouvee: an original G-major finale related to the dunes, in key and within the recorded ranges', () => {
    const dunes = themeOf('aube-des-dunes');
    assert.equal(FINALE.lead, 'flute');
    assert.equal(FINALE.counter, 'harp');
    assert.ok(FINALE.tempo < dunes.tempo && FINALE.tempo > themeOf('arches-de-lune').tempo, 'slower than the dunes');
    // Related: the dunes' tonic chord returns as the dominant, and the loop closes on the tonic (V-I).
    assert.deepEqual(required(FINALE.chords[6], 'FINALE.chords[6]'), required(dunes.chords[0], 'dunes.chords[0]'));
    assert.deepEqual(required(FINALE.chords[7], 'FINALE.chords[7]'), required(FINALE.chords[0], 'FINALE.chords[0]'));
    // Own material: no bar of melody or answer is borrowed from any other theme.
    const bars = (motif: readonly (number | null)[]) =>
        Array.from({ length: 4 }, (_, bar) => JSON.stringify(motif.slice(bar * 8, bar * 8 + 8)));
    const own = [...bars(FINALE.melody), ...bars(FINALE.answer)];
    for (const other of Object.values(THEMES).filter((item) => item !== FINALE)) {
        for (const bar of [...bars(other.melody), ...bars(other.answer)])
            assert.ok(!own.includes(bar), `shared bar ${bar}`);
    }
    const G_MAJOR = new Set([7, 9, 11, 0, 2, 4, 6]);
    assert.deepEqual(new Set(FINALE.chords.flat().map((note) => note % 12)), G_MAJOR);
    const lead: number[] = [];
    for (let step = 0; step < 64; step++) {
        const event = scoreAt(FINALE, step, 11);
        const { chord, beat, note } = event;
        if (note !== null) {
            lead.push(note);
            assert.ok(G_MAJOR.has(note % 12), `lead ${note} at step ${step}`);
            assert.ok(
                pitchClasses(chord).has(note % 12) || beat % 2 === 1 || [2, 6].includes(beat),
                `strong-beat lead ${note} is a chord tone at step ${step}`
            );
        }
        assertPitchesIn(event, G_MAJOR);
    }
    for (const [timbre, pitch] of sampleRanges(FINALE)) {
        assert.ok(
            pitch === null || inSampleRange(timbre, pitch),
            `${timbre} ${pitch} needs a recorded sample within 10 semitones`
        );
    }
    assert.deepEqual([Math.min(...lead), Math.max(...lead)], [62, 79], 'flute D4-G5');
    assert.equal(lastOf(lead) % 12, 7, 'the answer comes to rest on G');
    assert.ok(
        FINALE.melody.filter((note) => note === null).length > dunes.melody.filter((note) => note === null).length,
        'more space than the dunes'
    );
});

void test('updateMusic follows the Voyage sequence only on change; Libre is untouched', () => {
    const calls: [string, { bars?: number; onSwitch?: SwitchHook | null } | undefined][] = [];
    const score = {
        transitionTo: (id: string, options?: { bars?: number; onSwitch?: SwitchHook | null }) =>
            calls.push([id, options]),
        update() {},
        setIntensity() {},
        setFlow() {},
        setStorm() {},
    };
    const sfxKeys: string[] = [];
    const levels = [{ id: 'aube-des-dunes' }, { id: 'aube-retrouvee' }];
    let reads = 0;
    const sequence = {
        levelAt: (x: number) => {
            reads++;
            return levels[x < 100 ? 0 : 1];
        },
    };
    const state = stub({
        scoreMusic: score,
        sfx: { setBiome: (id: string) => sfxKeys.push(id) },
        sequence,
        x: 0,
        speed: 10,
        grounded: true,
        sound: true,
        volumes: { music: 1 },
        wipeout: 0,
        combo: createCombo(),
        musicIntensity: 0,
    });
    for (let frame = 0; frame < 5; frame++) updateMusic(state);
    assert.equal(reads, 5);
    assert.deepEqual(
        calls.map(([id]) => id),
        ['aube-des-dunes']
    );
    state.x = 150;
    for (let frame = 0; frame < 5; frame++) updateMusic(state);
    assert.deepEqual(
        calls.map(([id]) => id),
        ['aube-des-dunes', 'aube-retrouvee']
    );
    const [, options] = required(calls[1], 'calls[1]');
    assert.ok(options);
    assert.equal(options.bars, 2);
    assert.equal(options, required(calls[0], 'calls[0]')[1], 'one options object per sequence: no per-change closure');
    options.onSwitch?.('aube-retrouvee', 0);
    assert.deepEqual(sfxKeys, ['aube-retrouvee']);
    // A new Voyage (new sequence object) acts on its first frame again.
    state.sequence = { levelAt: () => required(levels[1], 'levels[1]') };
    updateMusic(state);
    assert.equal(calls.length, 3);
    // Libre / Zen: no sequence, no transition request.
    state.sequence = null;
    for (let frame = 0; frame < 5; frame++) updateMusic(state);
    assert.equal(calls.length, 3);
});

void test('resolve: a tonic coda on the grid ends the score and rings through stop(); start, mute and repeats are guarded', () => {
    const rig = audioRig(false, 'aube-retrouvee');
    const { music, sources, nodes } = rig;
    const pulse = scoreAt(FINALE, 0, 7).pulse;
    assert.equal(music.resolve(), false, 'not running');
    music.start();
    run(rig, 11.5);
    const from = sources.length;
    assert.equal(music.resolve(), true);
    assert.equal(music.resolve(), false, 'once per run');
    const coda = voiceList(rig, from);
    const at = required(coda[0], 'coda[0]').start;
    const onGrid = (at - 10.05) / pulse;
    assert.ok(Math.abs(onGrid - Math.round(onGrid)) < 1e-6, 'lands on the next eighth');
    assert.ok(at > 11.5 && at < 11.5 + 0.18 + pulse);
    const tonic = required(FINALE.chords[0], 'FINALE.chords[0]');
    assert.ok(
        coda.every((voice) => pitchClasses(tonic).has(voice.midi % 12)),
        'tonic chord only'
    );
    assert.deepEqual(
        coda.filter((voice) => near(voice.pan, 0.2, 1e-9)).map((voice) => voice.midi),
        [required(tonic[2], 'tonic[2]') + 12],
        'flute on the upper G'
    );
    // Nothing more is scheduled.
    const after = sources.length;
    run(rig, 13);
    assert.equal(sources.length, after);
    // stop() lets the coda ring (no cancel on its envelopes, bus left up), then everything ends.
    music.stop();
    assert.ok(coda.every((voice) => !voice.envelope.gain.events.some(([kind]) => kind === 'cancel')));
    rig.tick(20);
    assert.ok(sources.every((item) => item.ended));
    assert.ok(nodes.filter((item) => ['filter', 'panner'].includes(item.kind)).every((item) => item.disconnected));
    // A second stop (menu) and a new start cut normally and play again.
    music.start();
    run(rig, 21);
    assert.ok(sources.length > after, 'the next run schedules again');
    const ringing = sources.length;
    assert.equal(music.resolve(), true);
    const second = voiceList(rig, ringing);
    music.start();
    assert.ok(
        second.every((voice) => voice.envelope.gain.events.some(([kind]) => kind === 'cancel')),
        'start cuts a ringing coda'
    );
    // Muted or paused: no coda.
    run(rig, 22, null, true);
    assert.equal(music.resolve(), false, 'muted');
    run(rig, 22.5);
    music.pause();
    assert.equal(music.resolve(), false, 'paused');
    music.resume();
    assert.equal(musicResolve({ sound: false, volumes: { music: 1 }, scoreMusic: music }), false);
    assert.equal(musicResolve({ sound: true, volumes: { music: 1 }, scoreMusic: music }), true);
    music.dispose();
});
