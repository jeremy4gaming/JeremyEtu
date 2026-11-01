import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scoreAt } from '../../Scripts/journey/Music.ts';
import { audioRig } from './journey-music-rig.ts';
import type { AudioRig } from './journey-music-rig.ts';
import {
    ARCHES,
    AUBE,
    ARPEGGIO_PAN,
    PULSE,
    bloomTimes,
    cellos,
    downbeats,
    envelopesOf,
    heard,
    lastOf,
    loudness,
    midRunTransition,
    near,
    padsOf,
    run,
    stepOf,
    transitionOf,
    voiceList,
    JARDINS,
    type HeardVoice,
} from './journey-music-score.ts';
import { required } from '../../Scripts/shared/required.ts';

void test('transitionTo: thins to the pads, switches on one bar downbeat, glides tempo and blooms, keeping intensity', () => {
    const rig = audioRig();
    const { music } = rig;
    const switches: [string, number][] = [];
    const { next, lead, switchStep, switchTime } = midRunTransition(rig, 'arches-de-lune', {
        onSwitch: (id, time) => switches.push([id, time]),
    });
    assert.equal(switchStep % 8, 0, 'the switch is a bar line of the running phrase');
    assert.equal(switchStep, 24, 'the second bar line after a request in bar 1');
    const phases: (string | null)[] = [];
    run(rig, 25, () => {
        const state = music.getTransition();
        const phase = state?.phase ?? null;
        if (phases.at(-1) !== phase) phases.push(phase);
        if (state) assert.ok(state.thin >= 0 && state.thin <= 1 && state.tempo >= 128 && state.tempo <= 144);
    });
    assert.deepEqual(phases, [null, 'thin', 'bloom', null]);
    assert.equal(music.getBiome(), 'arches-de-lune');
    assert.equal(switches.length, 1);
    const reported = required(switches[0], 'switches[0]');
    assert.equal(reported[0], 'arches-de-lune');
    assert.ok(near(reported[1], switchTime), 'onSwitch reports the downbeat on the audio clock');

    const voices = heard(rig);
    const bars = downbeats(voices);
    const times = bloomTimes(AUBE, ARCHES, switchTime, 60);
    for (const { time, pads } of bars) {
        if (time < switchTime - 1e-6) {
            assert.equal(stepOf(time) % 8, 0);
            assert.deepEqual(pads, padsOf(AUBE, stepOf(time) / 8), 'the old theme keeps its own bars until the switch');
        } else {
            const local = times.findIndex((item) => near(item, time));
            assert.ok(local >= 0 && local % 8 === 0, `new downbeat ${time} on the glided grid`);
            assert.deepEqual(pads, padsOf(ARCHES, local / 8), 'the new theme starts on its tonic, bar 1');
        }
        assert.equal(pads.length, 3, `one pad chord per downbeat at ${time}`);
        assert.equal(cellos(voices).filter((voice) => near(voice.start, time)).length, 1);
    }
    assert.ok(
        bars.some((bar) => near(bar.time, switchTime)),
        'the switch downbeat sounds'
    );
    assert.equal(
        voices.filter((voice) => near(voice.start, switchTime) && near(voice.pan, 0.2, 1e-9)).length,
        0,
        'no old or new lead on the switch downbeat'
    );
    // Tempo glide: bar lengths move monotonically from 144 to 128 BPM, then settle.
    const lengths = bars.slice(1).map((bar, index) => bar.time - required(bars[index], 'bars[index]').time);
    const aubeBar = (8 * 60) / AUBE.tempo / 2;
    const archesBar = (8 * 60) / ARCHES.tempo / 2;
    assert.ok(
        lengths.every(
            (length, index) => index === 0 || length >= required(lengths[index - 1], 'lengths[index - 1]') - 1e-5
        ),
        'no tempo jump'
    );
    assert.ok(near(required(lengths[0], 'lengths[0]'), aubeBar, 1e-5) && near(lastOf(lengths), archesBar, 1e-5));
    assert.ok(
        lengths.some((length) => length > aubeBar + 1e-3 && length < archesBar - 1e-3),
        'a real glide'
    );

    // Lead: a linear fade over the steps to the switch, then a linear return over two bars.
    const leads = voices.filter((voice) => near(voice.pan, 0.2, 1e-9));
    for (const voice of leads) {
        if (voice.start < 10.05 + next * PULSE - 1e-6) assert.ok(near(voice.volume, 0.053, 1e-12));
        else if (voice.start < switchTime) {
            const step = stepOf(voice.start);
            assert.ok(
                near(voice.volume, 0.053 * (1 - (step - next + 1) / lead), 1e-12),
                `thinning lead at step ${step}`
            );
            assert.equal(voice.midi, scoreAt(AUBE, step, 7).note);
        } else {
            const local = times.findIndex((item) => near(item, voice.start));
            assert.ok(local > 0, 'new lead notes lie on the glided grid');
            assert.equal(voice.midi, scoreAt(ARCHES, local, 7).note, 'the new phrase starts at its first bar');
            assert.ok(near(voice.volume, 0.053 * Math.min(1, local / 16), 1e-12), `bloom at step ${local}`);
        }
    }
    assert.ok(leads.some((voice) => voice.start > switchTime && voice.volume < 0.04));
    assert.ok(leads.filter((voice) => voice.start > switchTime + 4).every((voice) => near(voice.volume, 0.053, 1e-12)));
    // Intensity is preserved: the layer thins with the lead, then returns in the new key at full level.
    assert.equal(music.getIntensity(), 1);
    const arpeggio = voices.filter((voice) => near(voice.pan, ARPEGGIO_PAN, 1e-9));
    assert.ok(
        arpeggio.some((voice) => voice.start > switchTime - 2 && voice.start < switchTime && voice.volume < 0.036 / 2)
    );
    const settled = arpeggio.filter((voice) => voice.start > switchTime + 4);
    assert.ok(
        settled.length > 8 &&
            settled.every(
                (voice) =>
                    near(voice.volume, 0.036, 1e-12) &&
                    voice.midi ===
                        scoreAt(
                            ARCHES,
                            times.findIndex((item) => near(item, voice.start)),
                            7
                        ).arpeggio
            )
    );
    // Nothing is cut: no envelope was cancelled during the whole transition.
    assert.ok(envelopesOf(rig).every((item) => !item.gain.events.some((event) => event[0] === 'cancel')));
    music.stop();
    rig.tick(60);
    assert.ok(rig.sources.every((item) => item.ended));
    assert.ok(rig.nodes.filter((item) => ['filter', 'panner'].includes(item.kind)).every((item) => item.disconnected));
    music.dispose();
});

void test('transitionTo: no overlap spike and no gap compared with either theme played steadily', () => {
    const peak = (rig: AudioRig, from: number, to: number) => {
        const voices = heard(rig);
        let max = 0;
        for (const voice of voices)
            if (voice.start >= from && voice.start <= to) max = Math.max(max, loudness(voices, voice.start + 1e-7));
        return { max, voices };
    };
    const steady = [AUBE, ARCHES].map((theme) => {
        const rig = audioRig(false, theme === AUBE ? 'aube-des-dunes' : 'arches-de-lune');
        rig.music.start();
        rig.music.setIntensity(2);
        run(rig, 30);
        const result = peak(rig, 12, 30).max;
        rig.music.dispose();
        return result;
    });
    const rig = audioRig();
    const { switchTime } = midRunTransition(rig, 'arches-de-lune', { level: 2 });
    run(rig, 26);
    const { max, voices } = peak(rig, 12.8, 22);
    assert.ok(max <= Math.max(...steady) + 1e-9, `transition peak ${max} vs steady ${steady.join(',')}`);
    for (let time = 12.8; time < 22; time += 0.02) {
        assert.ok(loudness(voices, time) >= 0.04, `the pads keep sounding at ${time.toFixed(2)}`);
    }
    assert.ok(
        loudness(voices, switchTime - 0.05) < loudness(voices, 12.5),
        'the score is thinner just before the switch'
    );
    rig.music.dispose();
});

void test('transitionTo: pausing mid-thin and on a queued switch replays each decision exactly once', () => {
    const plain = audioRig();
    const plan = midRunTransition(plain, 'arches-de-lune');
    run(plain, 24);
    const reference = heard(plain);
    const bloomEnd = lastOf(bloomTimes(AUBE, ARCHES, plan.switchTime, 16));
    const expected = reference
        .filter((voice) => voice.start < bloomEnd + 1)
        .map((voice) => [voice.midi, voice.volume, voice.pan]);

    const rig = audioRig();
    const { music } = rig;
    const switches: [string, number][] = [];
    midRunTransition(rig, 'arches-de-lune', { onSwitch: (id, time) => switches.push([id, time]) });
    run(rig, 13.6);
    assert.equal(transitionOf(music).phase, 'thin');
    music.pause();
    rig.tick(40);
    music.transitionTo('arches-de-lune'); // an idempotent repeat while paused changes nothing
    music.resume();
    let queued = false;
    for (let time = 40.01; time < 45 && !queued; time += 0.01) {
        rig.tick(time);
        music.update(7, false, false);
        queued = music.getBiome() === 'arches-de-lune';
    }
    assert.ok(queued, 'the switch downbeat is queued');
    const pending = lastOf(downbeats(voiceList(rig)));
    assert.deepEqual(pending.pads, padsOf(ARCHES, 0));
    assert.ok(pending.time > rig.context.currentTime, 'but has not sounded');
    music.pause();
    assert.equal(music.getBiome(), 'aube-des-dunes', 'pause rolls the unsounded switch back');
    assert.equal(transitionOf(music).phase, 'thin');
    rig.tick(90);
    music.resume();
    run(rig, 110);
    const result = heard(rig).map((voice) => [voice.midi, voice.volume, voice.pan]);
    assert.ok(result.length > expected.length);
    assert.deepEqual(result.slice(0, expected.length), expected, 'the same notes at the same levels, once each');
    const bars = downbeats(heard(rig));
    assert.equal(
        bars.filter((bar) => JSON.stringify(bar.pads) === JSON.stringify(padsOf(ARCHES, 0))).length >= 1,
        true
    );
    assert.equal(new Set(bars.map((bar) => bar.time)).size, bars.length);
    assert.ok(
        bars.every((bar) => bar.pads.length === 3),
        'no double downbeat'
    );
    assert.equal(switches.length, 2, 'the rolled-back switch is announced again when it is rescheduled');
    const sounded = bars.find((bar) => bar.time > 90 && JSON.stringify(bar.pads) === JSON.stringify(padsOf(ARCHES, 0)));
    assert.ok(sounded);
    assert.ok(near(required(switches[1], 'switches[1]')[1], sounded.time));
    assert.equal(music.getTransition(), null);
    music.stop();
    rig.tick(200);
    assert.ok(rig.sources.every((item) => item.ended));
    assert.ok(rig.nodes.filter((item) => ['filter', 'panner'].includes(item.kind)).every((item) => item.disconnected));
    plain.music.dispose();
    music.dispose();
});

void test('transitionTo: muting during a transition schedules nothing, keeps its timing and never holds voices', () => {
    const plain = audioRig();
    const plan = midRunTransition(plain, 'arches-de-lune');
    run(plain, 24);
    const rig = audioRig();
    const { music } = rig;
    midRunTransition(rig, 'arches-de-lune');
    run(rig, 13.6);
    const muteAt = rig.context.currentTime;
    run(rig, plan.switchTime + 1, null, true);
    assert.equal(music.getBiome(), 'arches-de-lune', 'the transition advanced while muted');
    // Pause and resume while muted: nothing is held.
    const count = rig.sources.length;
    music.pause();
    music.resume(); // at the same instant, so the reference timing still applies
    assert.equal(rig.sources.length, count);
    const unmuteAt = rig.context.currentTime;
    run(rig, 24);
    const voices = heard(rig);
    assert.equal(voices.filter((voice) => voice.start > muteAt + 0.2 && voice.start < unmuteAt).length, 0);
    const key = (voice: HeardVoice) => `${voice.start.toFixed(6)} ${voice.midi} ${voice.volume} ${voice.pan}`;
    const reference = heard(plain);
    const all = new Set(reference.map(key));
    assert.ok(
        voices.every((voice) => all.has(key(voice))),
        'every heard note is the unmuted score at the same time'
    );
    const firstBack = voices.find((voice) => voice.start >= unmuteAt)?.start ?? NaN;
    assert.deepEqual(
        voices.filter((voice) => voice.start >= firstBack).map(key),
        reference.filter((voice) => voice.start >= firstBack && voice.start < 24.17).map(key),
        'unmuting resumes the new theme at its current bloom level'
    );
    assert.ok(voices.some((voice) => voice.start >= firstBack && voice.volume < 0.053 && near(voice.pan, 0.2, 1e-9)));
    plain.music.dispose();
    music.dispose();
});

void test('transitionTo: a late one-bar request still thins for half a bar, and the phrase-end flourish waits', () => {
    const late = audioRig();
    const plan = midRunTransition(late, 'jardins-du-ciel', { bars: 1 });
    assert.ok(8 - (plan.next % 8) < 4, 'requested less than half a bar before the next bar line');
    assert.ok(plan.lead >= 4 && plan.switchStep === 24, 'the switch moves to the following bar line');
    run(late, 18);
    const bars = downbeats(heard(late));
    assert.deepEqual(
        bars.find((bar) => near(bar.time, 10.05 + 16 * PULSE))?.pads,
        padsOf(AUBE, 2),
        'no switch after one step'
    );
    assert.deepEqual(bars.find((bar) => near(bar.time, plan.switchTime))?.pads, padsOf(JARDINS, 0));
    late.music.dispose();

    // Thinning across bar 8 of the phrase: the horn flourish (beat 6) is left out.
    const flourish = (voices: readonly HeardVoice[]) => voices.filter((voice) => near(voice.volume, 0.025, 1e-12));
    const steady = audioRig();
    steady.music.start();
    run(steady, 10.05 + 64 * PULSE);
    assert.equal(flourish(heard(steady)).length, 3, 'the steady phrase has its flourish');
    const rig = audioRig();
    rig.music.start();
    run(rig, 10.05 + 52 * PULSE);
    rig.music.transitionTo('arches-de-lune');
    run(rig, 10.05 + 64 * PULSE);
    assert.equal(flourish(heard(rig)).length, 0, 'no flourish while thinning');
    steady.music.dispose();
    rig.music.dispose();
});
