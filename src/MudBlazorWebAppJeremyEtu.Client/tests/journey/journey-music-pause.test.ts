import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scoreAt } from '../../Scripts/journey/Music.ts';
import { audioRig } from './journey-music-rig.ts';
import { themeOf } from './journey-music-score.ts';
import { required } from '../../Scripts/shared/required.ts';

void test('short pause preserves the next unsounded phrase step and cancels old attacks', () => {
    const rig = audioRig();
    const { music, sources } = rig;
    music.start();
    music.update(7, false, false);
    const pulse = scoreAt(themeOf('aube-des-dunes'), 0, 7).pulse;
    // Pause before the first attack; it must be replayed exactly once.
    const old = [...sources];
    rig.tick(10.01);
    music.pause();
    music.pause();
    rig.tick(10.02);
    music.update(7, false, false);
    assert.equal(sources.length, old.length);
    music.resume();
    music.resume();
    music.update(7, false, false);
    const first = sources[old.length];
    assert.ok(first, 'unsounded step must be scheduled again');
    assert.ok(Math.abs(first.started - 10.06) < 0.0001);
    assert.ok(
        old.every((item) => item.stopped < first.started),
        'queued attacks must end before replay'
    );
    rig.tick(10.12);
    music.update(7, false, false);
    assert.ok(sources.some((item) => Math.abs(item.started - (first.started + pulse)) < 0.001));
    assert.equal(
        sources.filter((item) => Math.abs(item.started - first.started) < 0.001).length,
        old.length,
        'a repeated update must not schedule the same step twice'
    );
    music.dispose();
});

void test('loaded sample pads resume from their recorded offset, not a fresh sample attack', async () => {
    const rig = audioRig(true);
    await new Promise((resolve) => setImmediate(resolve)); // let the existing sample loader settle
    const { music, sources } = rig;
    music.start();
    music.update(7, false, false);
    rig.tick(10.13);
    music.update(7, false, false);
    const old = [...sources];
    const held = old.filter((item) => item.kind === 'buffer' && item.started === 10.05 && item.stopped > 10.8);
    assert.equal(held.length, 4);
    const originalDurations = held.map((item) => item.stopped - item.started);
    music.pause();
    rig.tick(100);
    music.resume();
    const continued = sources.slice(old.length);
    assert.equal(continued.length, 4);
    assert.ok(continued.every((item, index) => item.buffer === required(held[index], 'held[index]').buffer));
    assert.ok(
        continued.every((item) => item.offset > 0 && item.offset < item.buffer.duration),
        'new buffer sources seek to the elapsed part of the original notes'
    );
    assert.ok(
        continued.every(
            (item, index) =>
                item.stopped - item.started < required(originalDurations[index], 'originalDurations[index]')
        )
    );
    music.update(7, false, false);
    assert.equal(sources.filter((item) => item.started === 100).length, 4);
    music.dispose();
});

void test('long pause, visibility-style interruption, and stop/start are distinct', () => {
    const rig = audioRig();
    const { music, sources } = rig;
    music.start();
    music.update(7, false, false);
    rig.tick(10.12); // first step has sounded; queue the next step
    music.update(7, false, false);
    rig.tick(10.13);
    music.pause();
    const before = sources.length;
    rig.tick(900); // background tab; audio clock advanced without update
    music.update(7, false, false);
    assert.equal(sources.length, before);
    music.resume();
    music.update(7, false, false);
    const resumed = sources.slice(before);
    assert.ok(resumed.length);
    // Step 1 is an offbeat harp, not the step-0 strings/cello chord.
    assert.ok(resumed.every((item) => item.started >= 900));
    assert.ok(resumed.length < before);
    music.stop();
    const afterStop = sources.length;
    assert.ok(sources.every((item) => item.stopped !== undefined));
    music.resume();
    music.update(7, false, false);
    assert.equal(sources.length, afterStop);
    music.start();
    music.update(7, false, false);
    assert.ok(sources.length - afterStop > resumed.length, 'fresh start returns to downbeat');
    music.dispose();
});

void test('an already sounding pad and cello survive a pause as sustains, without a second downbeat', () => {
    const rig = audioRig();
    const { music, sources, nodes } = rig;
    music.start();
    music.update(7, false, false);
    rig.tick(10.12);
    music.update(7, false, false); // next offbeat is queued, but not yet sounding
    rig.tick(10.13);
    const old = [...sources];
    const held = old.filter((item) => item.kind === 'oscillator' && item.started === 10.05 && item.stopped > 10.8);
    assert.equal(held.length, 12, 'three string pads and one cello each have three partials');
    const originalDurations = held.map((item) => item.stopped - item.started);
    music.pause();
    rig.tick(900);
    music.resume();
    music.resume();
    assert.equal(sources.length, old.length + held.length, 'only the sounding long notes continue immediately');
    const continued = sources.slice(old.length);
    assert.ok(continued.every((item) => item.started === 900 && item.stopped < 902));
    assert.deepEqual(
        continued.map((item) => item.frequency.value),
        held.map((item) => item.frequency.value),
        'the same pad and cello pitches continue without a new chord'
    );
    assert.ok(
        continued.every(
            (item, index) =>
                item.stopped - item.started < required(originalDurations[index], 'originalDurations[index]')
        ),
        'elapsed note time is not restarted'
    );
    assert.ok(
        continued.every((item) => item.to.gain.value > 0),
        'continuations retain their partial levels'
    );
    const envelopes = nodes.filter(
        (item) =>
            item.kind === 'gain' &&
            item.to?.kind === 'panner' &&
            item.gain.events.some((event) => event[0] === 'set' && event[1] === 0 && event[2] === 900)
    );
    assert.equal(envelopes.length, 4);
    assert.ok(
        envelopes.every((item) =>
            item.gain.events.some((event) => event[0] === 'linear' && required(event[2], 'linear ramp time') <= 900.025)
        ),
        'sustains fade back in rather than replaying the original attack'
    );
    music.update(7, false, false);
    assert.equal(
        sources.filter((item) => item.started === 900).length,
        held.length,
        'scheduler does not replay the downbeat'
    );
    assert.ok(
        sources.some((item) => item.started > 900 && item.started < 900.2),
        'queued offbeat resumes in time'
    );
    rig.tick(900.5);
    music.pause();
    music.resume();
    assert.equal(
        sources.filter((item) => item.started === 900.5).length,
        held.length,
        'a second pause continues only the currently sounding long notes'
    );
    music.stop();
    const count = sources.length;
    music.resume();
    assert.equal(sources.length, count, 'stop discards held sustains');
    music.dispose();
});

void test('muted or biome-switched pads never return after pause/resume', () => {
    const rig = audioRig();
    const { music, sources } = rig;
    music.start();
    music.update(7, false, false);
    rig.tick(10.12);
    music.update(7, false, true);
    music.pause();
    rig.tick(100);
    music.resume();
    assert.equal(sources.filter((item) => item.started === 100).length, 0);
    music.update(7, false, false);
    music.pause();
    music.setBiome('jardins-du-ciel');
    rig.tick(200);
    music.resume();
    assert.equal(sources.filter((item) => item.started === 200).length, 0);
    music.dispose();
});

void test('mute silences queued voices, loops and changes biome without stacking; ended synth graphs disconnect', () => {
    const rig = audioRig();
    const { music, sources, nodes } = rig;
    music.start();
    music.update(18, false, false);
    const queued = [...sources];
    music.update(18, false, true);
    assert.ok(queued.every((item) => item.stopped !== undefined));
    rig.tick(10.04);
    music.update(18, false, true);
    assert.equal(sources.length, queued.length);
    music.setBiome('jardins-du-ciel');
    music.update(7, false, false);
    assert.ok(sources.length > queued.length);
    rig.tick(13);
    assert.ok(
        nodes.filter((item) => ['filter', 'panner'].includes(item.kind)).every((item) => item.disconnected),
        'shared synth voice nodes must disconnect after their last oscillator ends'
    );
    // Schedule past the answer-to-melody wrap; no undefined pitch or stopped transport.
    for (let time = 13; time < 35; time += 0.1) {
        rig.tick(time);
        music.update(7, false, false);
    }
    assert.ok(sources.length > 300);
    music.dispose();
});
