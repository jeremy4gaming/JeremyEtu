import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    FALL_GRACE_STEPS,
    INTENSITY,
    INTENSITY_SPEED,
    MIN_DWELL_STEPS,
    THEMES,
    intensityLevel,
    scoreAt,
} from '../../Scripts/journey/Music.ts';
import { audioRig } from './journey-music-rig.ts';
import {
    ARPEGGIO_PAN,
    DESCANT_PAN,
    PULSE,
    lastOf,
    lastScheduledStep,
    midiOf,
    pitchClasses,
    run,
    stepOf,
    synthVoices,
    themeOf,
} from './journey-music-score.ts';
import { required } from '../../Scripts/shared/required.ts';

void test('intensity layers are chord tones of every biome and bar, clear of the existing voices', () => {
    for (const theme of Object.values(THEMES)) {
        for (let step = 0; step < 64; step++) {
            const event = scoreAt(theme, step, 11);
            const classes = pitchClasses(event.chord);
            for (const note of [event.arpeggio, event.descant, event.fill]) {
                assert.ok(note === null || classes.has(note % 12), `${note} belongs to the bar's chord`);
            }
            assert.equal(event.arpeggio !== null, event.beat % 2 === 0, 'arpeggio fills even eighths only');
            assert.equal(event.descant !== null, event.beat === 0 || event.beat === 4);
            if (event.fill !== null) {
                assert.equal(event.note, null, 'fills answer rests, never double the melody');
                assert.ok(![0, 3, 4, 7].includes(event.beat));
            }
        }
    }
    // Flow V4: thresholds for the Horizons 3.0 speed range (floor 5, cap 40, Flow ~52).
    assert.deepEqual(INTENSITY_SPEED, { enter: 21, exit: 17.5 });
    assert.equal(intensityLevel(8), 0);
    assert.equal(intensityLevel(15), 0, 'the old 14.5 threshold is too low for a 40 cap');
    assert.equal(intensityLevel(22), 1);
    assert.equal(intensityLevel(52), 1);
    assert.equal(intensityLevel(19, 1, 0), 0, 'entering the flowing layer needs 21');
    assert.equal(intensityLevel(19, 1, 1), 1, 'leaving it needs to drop under 17.5');
    assert.equal(intensityLevel(17, 1, 2), 0);
    assert.equal(intensityLevel(8, 2, 0), 2);
    // A passive rider (~9 u/s) never lifts the score; a steady dive (~20) near
    // the threshold does not flap it; a crest rhythm (~26) holds the layer.
    let previous = 0;
    const levels = [];
    for (let frame = 0; frame < 400; frame++) {
        previous = intensityLevel(19.5 + Math.sin(frame * 0.3) * 1.4, 1, previous);
        levels.push(previous);
    }
    assert.ok(
        levels.every((value) => value === 0),
        'a dive jittering under 21 stays calm'
    );
    previous = 1;
    for (let frame = 0; frame < 400; frame++) previous = intensityLevel(26 + Math.sin(frame * 0.3) * 6, 1, previous);
    assert.equal(previous, 1);
    assert.equal(intensityLevel(NaN, NaN, 0), 0);
    assert.deepEqual(INTENSITY, { CALM: 0, FLOWING: 1, COMBO: 2 });
});

void test('setIntensity is idempotent and a rise enters on the next beat with a crescendo', () => {
    const scheduleWith = (calls: number) => {
        const rig = audioRig();
        rig.music.start();
        run(rig, 10.6);
        const called = lastScheduledStep(rig);
        run(rig, 12.5, () => {
            for (let index = 0; index < calls; index++) rig.music.setIntensity(1.4);
        });
        return { rig, called };
    };
    const once = scheduleWith(1);
    const often = scheduleWith(400);
    assert.deepEqual(
        often.rig.sources.map((item) => item.started),
        once.rig.sources.map((item) => item.started),
        'repeated calls every frame schedule exactly the same score'
    );
    const arpeggio = synthVoices(once.rig, { pan: ARPEGGIO_PAN });
    assert.ok(arpeggio.length >= 4);
    const first = stepOf(required(arpeggio[0], 'arpeggio[0]').start);
    assert.equal(first % 2, 0, 'the layer starts on a beat');
    assert.ok(first > once.called && first <= once.called + 2, 'without waiting for the next bar');
    assert.ok(arpeggio.every((voice) => Math.abs(stepOf(voice.start) * PULSE + 10.05 - voice.start) < 1e-6));
    const volumes = arpeggio.map((voice) => voice.volume);
    const volumeAt = (index: number) => required(volumes[index], `volumes[${index}]`);
    assert.ok(Math.abs(volumeAt(0) - 0.036 * 0.25) < 1e-9 && volumeAt(0) < volumeAt(1) && volumeAt(1) < volumeAt(2));
    assert.ok(Math.abs((volumes.at(-1) ?? NaN) - 0.036) < 1e-9, 'crescendo settles at the layer level');
    assert.equal(once.rig.music.getIntensity(), 1);
    once.rig.music.dispose();
    often.rig.music.dispose();
});

void test('a lower request waits a bar of grace, commits on a bar line and fades note by note', () => {
    const rig = audioRig();
    const { music } = rig;
    music.start();
    music.setIntensity(1);
    run(rig, 12);
    const before = rig.sources.length;
    music.setIntensity(0);
    const requested = lastScheduledStep(rig) + 1;
    let committed = null as number | null;
    run(rig, 18, () => {
        if (committed === null && music.getIntensity() === 0) committed = lastScheduledStep(rig);
    });
    assert.ok(committed !== null);
    assert.equal(committed % 8, 0, 'fall lands on a bar line');
    assert.ok(committed - requested >= FALL_GRACE_STEPS);
    const fallStep: number = committed;
    const tail = synthVoices(rig, { pan: ARPEGGIO_PAN, from: before }).filter(
        (voice) => stepOf(voice.start) >= fallStep
    );
    assert.deepEqual(
        tail.map((voice) => +(voice.volume / 0.036).toFixed(3)),
        [0.875, 0.625, 0.375, 0.125],
        'one-bar decrescendo, then silence'
    );
    assert.ok(stepOf(lastOf(tail).start) < fallStep + 8);
    music.dispose();
});

void test('hysteresis: flapping combo or speed input does not flap the score', () => {
    const rig = audioRig();
    const { music } = rig;
    music.start();
    music.setIntensity(2);
    run(rig, 12);
    assert.equal(music.getIntensity(), 2);
    let flip = false;
    const levels = new Set();
    run(rig, 18, () => {
        flip = !flip;
        music.setIntensity(flip ? 0 : 2);
        levels.add(music.getIntensity());
    });
    assert.deepEqual([...levels], [2], 'a combo broken for less than a bar keeps the bright layer');
    const descant = synthVoices(rig, { pan: DESCANT_PAN }).filter((voice) => voice.start > 12.5);
    assert.ok(descant.length >= 6 && descant.every((voice) => Math.abs(voice.volume - 0.026) < 1e-9));

    music.setIntensity(0);
    let fell = null as number | null;
    let rose = null as number | null;
    run(rig, 26, () => {
        if (fell === null && music.getIntensity() === 0) {
            fell = lastScheduledStep(rig);
            music.setIntensity(1);
        }
        if (fell !== null && rose === null && music.getIntensity() === 1) rose = lastScheduledStep(rig);
    });
    assert.ok(fell !== null && rose !== null);
    assert.ok(rose - fell >= MIN_DWELL_STEPS, 'an immediate reversal waits one bar');

    const calm = audioRig();
    calm.music.start();
    let changes = 0;
    let previous = 0;
    run(calm, 16, (time) => {
        calm.music.setIntensity(Math.round(time * 20) % 4 === 0 ? 1 : 0);
        if (calm.music.getIntensity() !== previous) {
            changes++;
            previous = calm.music.getIntensity();
        }
    });
    assert.ok(changes <= 1, `speed jitter around the threshold changed level ${changes} times`);
    music.dispose();
    calm.music.dispose();
});

void test('intensity respects mute, replays unsounded decisions after pause, resets on start, follows the biome key', () => {
    const rig = audioRig();
    const { music } = rig;
    music.start();
    music.setIntensity(2);
    run(rig, 12);
    const beforeMute = rig.sources.length;
    run(rig, 13, null, true);
    assert.equal(rig.sources.length, beforeMute, 'muted layers schedule nothing');
    const unmuted = rig.sources.length;
    run(rig, 14);
    const back = synthVoices(rig, { pan: ARPEGGIO_PAN, from: unmuted });
    assert.ok(
        back.length && Math.abs(required(back[0], 'back[0]').volume - 0.036) < 1e-9,
        'unmute resumes the layer in place at full level'
    );

    // A rise committed on a queued step that never sounded is decided again.
    const fresh = audioRig();
    fresh.music.start();
    run(fresh, 11);
    let queued = null;
    for (let time = 11.01; time < 12; time += 0.01) {
        fresh.tick(time);
        fresh.music.setIntensity(1);
        fresh.music.update(7, false, false);
        queued = synthVoices(fresh, { pan: ARPEGGIO_PAN })[0];
        if (queued) break;
    }
    assert.ok(queued && queued.start > fresh.context.currentTime, 'first arpeggio is queued ahead');
    fresh.music.pause();
    fresh.tick(50);
    fresh.music.resume();
    const resumedFrom = fresh.sources.length;
    run(fresh, 51);
    const replay = synthVoices(fresh, { pan: ARPEGGIO_PAN, from: resumedFrom });
    assert.ok(
        Math.abs(required(replay[0], 'replay[0]').volume - 0.036 * 0.25) < 1e-9,
        'crescendo restarts from the rolled-back step'
    );
    assert.equal(new Set(replay.map((voice) => voice.start.toFixed(6))).size, replay.length, 'no doubled layer notes');
    assert.ok(
        queued.filter.to.gain.events.some((event) => event[0] === 'cancel'),
        'queued layer attack was silenced'
    );

    music.stop();
    music.start();
    assert.equal(music.getIntensity(), 0);
    const restarted = rig.sources.length;
    run(rig, rig.context.currentTime + 2);
    assert.equal(synthVoices(rig, { pan: ARPEGGIO_PAN, from: restarted }).length, 0, 'a new run starts calm');

    run(rig, rig.context.currentTime + 10); // late in the phrase: a large step count
    music.setIntensity(1);
    run(rig, rig.context.currentTime + 0.5); // committed just before the switch
    assert.equal(music.getIntensity(), 1);
    music.setBiome('jardins-du-ciel');
    const switched = rig.sources.length;
    const origin = rig.context.currentTime + 0.05;
    run(rig, rig.context.currentTime + 4);
    assert.equal(music.getIntensity(), 1, 'intensity survives the biome switch');
    const jardins = themeOf('jardins-du-ciel');
    const jardinsPulse = scoreAt(jardins, 0, 7).pulse;
    const arpeggio = synthVoices(rig, { pan: ARPEGGIO_PAN, from: switched });
    assert.ok(arpeggio.length >= 8);
    for (const voice of arpeggio) {
        const step = Math.round((voice.start - origin) / jardinsPulse);
        assert.equal(midiOf(voice.frequency), scoreAt(jardins, step, 7).arpeggio, 'layer follows the new key');
    }
    // The phrase restarted at step 0; dwell/grace must not inherit the old step count.
    const jardinsStep = () =>
        Math.round(
            (Math.max(...rig.sources.filter((item) => item.kind === 'buffer').map((item) => item.started)) - origin) /
                jardinsPulse
        );
    music.setIntensity(0);
    const asked = jardinsStep() + 1;
    let fell = null as number | null;
    run(rig, rig.context.currentTime + 6, () => {
        if (fell === null && music.getIntensity() === 0) fell = jardinsStep();
    });
    assert.ok(
        fell !== null && fell % 8 === 0 && fell - asked >= FALL_GRACE_STEPS && fell - asked <= FALL_GRACE_STEPS + 8
    );
    music.dispose();
    fresh.music.dispose();
});

void test('stings land on the grid in key, are guarded, and wipeout calms the score at the next beat', () => {
    const rig = audioRig();
    const { music, nodes } = rig;
    assert.equal(music.sting('comboBank'), false, 'not running');
    music.start();
    run(rig, 11);
    const from = rig.sources.length;
    const now = rig.context.currentTime;
    assert.equal(music.sting('comboBank'), true);
    assert.equal(music.sting('comboBank'), false, 'rate-limited');
    assert.equal(music.sting('fanfare'), false, 'unknown kinds are ignored');
    const bank = synthVoices(rig, { from });
    assert.equal(bank.length, 5);
    const at = required(bank[0], 'bank[0]').start;
    assert.ok(at > now && at - now < 0.3);
    assert.ok(Math.abs(stepOf(at) * PULSE + 10.05 - at) < 1e-6, 'sting starts on an eighth of the running phrase');
    const chord = scoreAt(themeOf('aube-des-dunes'), stepOf(at), 7).chord;
    assert.ok(
        bank.every((voice) => pitchClasses(chord).has(midiOf(voice.frequency) % 12)),
        'in key'
    );

    music.setIntensity(2);
    run(rig, 14);
    assert.equal(music.getIntensity(), 2);
    const wiped = lastScheduledStep(rig) + 1;
    assert.equal(music.sting('wipeout'), true);
    let calm = null as number | null;
    run(rig, 15, () => {
        if (calm === null && music.getIntensity() === 0) calm = lastScheduledStep(rig);
    });
    assert.ok(calm !== null && calm - wiped <= 2 && calm % 2 === 0, 'no bar of grace after a wipeout');

    run(rig, 16, null, true);
    const muted = rig.sources.length;
    assert.equal(music.sting('comboBank'), false, 'muted');
    music.pause();
    assert.equal(music.sting('comboBank'), false, 'paused');
    assert.equal(rig.sources.length, muted);
    music.stop();
    rig.tick(40);
    assert.ok(
        nodes.filter((item) => ['filter', 'panner'].includes(item.kind)).every((item) => item.disconnected),
        'layer and sting voices disconnect when they end'
    );
    assert.ok(rig.sources.every((item) => item.ended));
    music.dispose();
});
