import assert from 'node:assert/strict';
import { test } from 'node:test';
import { audioRig } from './journey-music-rig.ts';
import {
    ARCHES,
    AUBE,
    FALAISES,
    JARDINS,
    PULSE,
    bloomTimes,
    downbeats,
    heard,
    lastOf,
    midRunTransition,
    near,
    padsOf,
    run,
    stepOf,
    transitionOf,
    voiceList,
} from './journey-music-score.ts';
import { required } from '../../Scripts/shared/required.ts';

void test('transitionTo: rapid requests retarget one downbeat, cancel cleanly, and chain from mid-bloom without jumps', () => {
    retargetsOneDownbeat();
    cancelsBackToRunningTheme();
    chainsFromMidBloom();
    survivesFrameRateSpam();
    repeatedRequestsSchedule();
});

function retargetsOneDownbeat() {
    // Retarget before the switch: the last destination takes the planned downbeat.
    const retarget = audioRig();
    const plan = midRunTransition(retarget, 'les-falaises-roses');
    run(retarget, 13.5);
    retarget.music.transitionTo('jardins-du-ciel');
    run(retarget, 22);
    const bars = downbeats(heard(retarget));
    const at = bars.find((bar) => near(bar.time, plan.switchTime));
    assert.deepEqual(at?.pads, padsOf(JARDINS, 0));
    const falaises = new Set(FALAISES.chords.map((chord) => JSON.stringify(chord.slice(2))));
    assert.ok(!bars.some((bar) => falaises.has(JSON.stringify(bar.pads))), 'the skipped destination never sounds');
    retarget.music.dispose();
}

function cancelsBackToRunningTheme() {
    // Back to the running theme before the switch: no restart, the phrase continues.
    const cancel = audioRig();
    const cancelled = midRunTransition(cancel, 'jardins-du-ciel');
    run(cancel, 13.5);
    cancel.music.transitionTo('aube-des-dunes');
    run(cancel, 20);
    assert.equal(cancel.music.getBiome(), 'aube-des-dunes');
    assert.equal(cancel.music.getTransition(), null);
    const voices = heard(cancel);
    for (const bar of downbeats(voices)) {
        assert.ok(near((bar.time - 10.05) / PULSE, stepOf(bar.time), 1e-6), 'the tempo never moved');
        assert.deepEqual(bar.pads, padsOf(AUBE, stepOf(bar.time) / 8), 'the bar progression is not restarted');
    }
    const leads = voices.filter(
        (voice) => near(voice.pan, 0.2, 1e-9) && voice.start > 10.05 + cancelled.next * PULSE - 1e-6
    );
    const volumeAt = (index: number) => required(leads[index], `leads[${index}]`).volume;
    const lowest = leads.reduce((min, voice, index) => (voice.volume < volumeAt(min) ? index : min), 0);
    assert.ok(volumeAt(lowest) > 0 && volumeAt(lowest) < 0.053);
    assert.ok(
        leads.slice(0, lowest + 1).every((voice, index) => index === 0 || voice.volume <= volumeAt(index - 1) + 1e-12)
    );
    assert.ok(
        leads
            .slice(lowest)
            .every(
                (voice, index, list) =>
                    index === 0 || voice.volume >= required(list[index - 1], 'list[index - 1]').volume - 1e-12
            ),
        'the lead blooms back from where it was'
    );
    assert.ok(near(lastOf(leads).volume, 0.053, 1e-12));
    cancel.music.dispose();
}

function chainsFromMidBloom() {
    // A new transition from mid-bloom continues from the current thinness and tempo.
    const chain = audioRig();
    const first = midRunTransition(chain, 'arches-de-lune');
    const halfway = lastOf(bloomTimes(AUBE, ARCHES, first.switchTime, 8));
    run(chain, halfway - 0.1);
    assert.equal(transitionOf(chain.music).phase, 'bloom');
    const thinBefore = transitionOf(chain.music).thin;
    const tempoBefore = transitionOf(chain.music).tempo;
    chain.music.transitionTo('jardins-du-ciel', { bars: 1 });
    for (
        let time = chain.context.currentTime + 0.01;
        transitionOf(chain.music).phase === 'bloom' && time < halfway + 1;
        time += 0.01
    ) {
        chain.tick(time);
        chain.music.update(7, false, false);
    }
    const state = transitionOf(chain.music);
    assert.equal(state.phase, 'thin');
    assert.ok(state.thin >= thinBefore - 1e-9 && state.thin < 1, 'thinness continues instead of jumping to the pads');
    assert.ok(Math.abs(state.tempo - tempoBefore) < 1.5, 'tempo holds its glided value');
    run(chain, 30);
    assert.equal(chain.music.getBiome(), 'jardins-du-ciel');
    const chained = heard(chain);
    const chainBars = downbeats(chained);
    assert.deepEqual(
        chainBars.map((bar) => bar.pads.length),
        chainBars.map(() => 3),
        'one pad chord per downbeat'
    );
    assert.ok(chainBars.some((bar) => JSON.stringify(bar.pads) === JSON.stringify(padsOf(JARDINS, 0))));
    // Step spacing (from the bass/harp grid) never jumps by more than one glide increment.
    const grid = [...new Set(chained.filter((voice) => voice.start > 12).map((voice) => voice.start.toFixed(6)))]
        .map(Number)
        .filter((time, index, list) => index === 0 || time - required(list[index - 1], 'list[index - 1]') > 0.1);
    const gaps = grid
        .slice(1)
        .map((time, index) => time - required(grid[index], 'grid[index]'))
        .filter((gap) => gap < 0.3);
    assert.ok(
        gaps.slice(1).every((gap, index) => Math.abs(gap / required(gaps[index], 'gaps[index]') - 1) < 0.012),
        'the tempo glides without a jump'
    );
    assert.ok(
        chained
            .filter((voice) => near(voice.pan, 0.2, 1e-9) && voice.start > 25)
            .every((voice) => near(voice.volume, 0.053, 1e-12))
    );
    chain.music.dispose();
}

function survivesFrameRateSpam() {
    // Frame-rate spam: 400 alternating requests per frame, then idempotent calls.
    const spam = audioRig();
    spam.music.start();
    spam.music.setIntensity(2);
    let flip = false;
    run(spam, 20, () => {
        for (let index = 0; index < 400; index++) {
            flip = !flip;
            spam.music.transitionTo(flip ? 'jardins-du-ciel' : 'arches-de-lune');
        }
    });
    const spamBars = downbeats(heard(spam));
    assert.ok(spamBars.length > 4 && spamBars.every((bar) => bar.pads.length === 3), 'never a doubled downbeat');
    assert.equal(new Set(spamBars.map((bar) => bar.time.toFixed(4))).size, spamBars.length);
    const sounding = (time: number) =>
        spam.sources.filter((item) => item.started <= time && item.stopped > time).length;
    assert.ok(
        Math.max(...Array.from({ length: 90 }, (_, index) => sounding(11 + index * 0.1))) < 60,
        'no voice pile-up'
    );
    spam.music.stop();
    spam.tick(80);
    assert.ok(spam.sources.every((item) => item.ended));
    assert.ok(spam.nodes.filter((item) => ['filter', 'panner'].includes(item.kind)).every((item) => item.disconnected));
    spam.music.dispose();
}

function repeatedRequestsSchedule() {
    const once = audioRig();
    const often = audioRig();
    for (const [rig, calls] of [
        [once, 1],
        [often, 300],
    ] as const) {
        rig.music.start();
        run(rig, 11);
        run(rig, 18, () => {
            for (let index = 0; index < calls; index++) rig.music.transitionTo('les-falaises-roses');
        });
    }
    assert.deepEqual(
        often.sources.map((item) => item.started),
        once.sources.map((item) => item.started),
        'repeating the same request every frame schedules exactly the same score'
    );
    once.music.dispose();
    often.music.dispose();
}

void test('transitionTo: stop mid-transition cuts cleanly and the next run starts the destination; menu stays immediate', () => {
    const rig = audioRig();
    const { music } = rig;
    midRunTransition(rig, 'jardins-du-ciel');
    run(rig, 13.6);
    assert.equal(transitionOf(music).phase, 'thin');
    music.stop();
    assert.ok(rig.sources.every((item) => item.stopped !== undefined));
    assert.equal(music.getBiome(), 'jardins-du-ciel', 'the destination is kept for the next run');
    assert.equal(music.getTransition(), null);
    const count = rig.sources.length;
    music.update(7, false, false);
    music.resume();
    assert.equal(rig.sources.length, count, 'a stopped transition schedules nothing');
    rig.tick(30);
    assert.ok(rig.sources.every((item) => item.ended));
    assert.ok(rig.nodes.filter((item) => ['filter', 'panner'].includes(item.kind)).every((item) => item.disconnected));
    music.start();
    run(rig, 32);
    const bars = downbeats(voiceList(rig, count));
    const firstBar = required(bars[0], 'bars[0]');
    const secondBar = required(bars[1], 'bars[1]');
    assert.deepEqual(firstBar.pads, padsOf(JARDINS, 0), 'a fresh run starts the destination at bar 1');
    assert.ok(near(secondBar.time - firstBar.time, (8 * 60) / JARDINS.tempo / 2), 'at its own tempo');

    // Stop during the bloom.
    music.transitionTo('arches-de-lune', { bars: 1 });
    run(rig, 36);
    music.stop();
    music.start();
    assert.equal(music.getBiome(), 'arches-de-lune');
    music.stop();
    rig.tick(90);
    assert.ok(rig.sources.every((item) => item.ended));
    assert.ok(rig.nodes.filter((item) => ['filter', 'panner'].includes(item.kind)).every((item) => item.disconnected));

    // Before a run (menu), transitionTo is the immediate setBiome and reports the switch once.
    const menu = audioRig();
    const calls: string[] = [];
    assert.equal(menu.music.transitionTo('les-falaises-roses', { onSwitch: (id) => calls.push(id) }), false);
    assert.deepEqual(calls, ['les-falaises-roses']);
    menu.music.start();
    menu.music.transitionTo('nope', { bars: Infinity }); // unknown id falls back like setBiome
    run(menu, 20);
    assert.equal(menu.music.getBiome(), 'aube-des-dunes');
    menu.music.setBiome('jardins-du-ciel'); // still an immediate cut mid-run, cancelling any transition
    assert.equal(menu.music.getTransition(), null);
    const before = menu.sources.length;
    run(menu, 21);
    assert.deepEqual(required(downbeats(voiceList(menu, before))[0], 'downbeats[0]').pads, padsOf(JARDINS, 0));
    menu.music.dispose();

    // The weather-mood hook is clamped and stored; see the dedicated mood test.
    const moody = audioRig();
    moody.music.setMood({ brightness: 3, density: -1 });
    moody.music.setMood({ brightness: NaN });
    moody.music.setMood();
    assert.deepEqual(moody.music.getMood(), { brightness: 1, density: 0 });
    moody.music.dispose();
    music.dispose();
});
