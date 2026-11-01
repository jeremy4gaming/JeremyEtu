import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    createSfx,
    SFX_EVENTS,
    PICKUP_LADDER,
    PICKUP_CHAIN_WINDOW,
    BIOME_ROOTS,
    RARE_EVENT_KINDS,
    pickupStep,
} from '../../Scripts/journey/Sfx.ts';
import { THEMES } from '../../Scripts/journey/Music.ts';
import type { SfxInput } from '../../Scripts/journey/Sfx.ts';
import {
    PARAMS,
    audioRig,
    defined,
    eventValue,
    firstValue,
    itemAt,
    pickupPitches,
    seeded,
    sfxOn,
    startOf,
} from './journey-sfx-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

void test('every event plays without throwing, even with missing or invalid params', () => {
    const rig = audioRig();
    const bus = rig.context.createGain();
    const sfx = sfxOn(rig, seeded(1), { maxVoices: 32 }, bus);
    assert.equal(SFX_EVENTS.length, 35);
    for (const name of SFX_EVENTS) {
        assert.equal(sfx.play(name, PARAMS[name]), true, `${name} should schedule`);
    }
    rig.tick(20);
    for (const name of SFX_EVENTS) {
        for (const params of [undefined, null, {}, { charge: NaN, turns: -3, chainIndex: Infinity, multiplier: 'x' }]) {
            assert.doesNotThrow(() => sfx.play(name, params as SfxInput));
        }
        rig.tick(rig.context.currentTime + 2);
    }
    assert.equal(sfx.play('unknownEvent'), false);
    assert.ok(rig.sources.every((item) => Number.isFinite(item.started) && Number.isFinite(item.stopped)));
    // Audible oscillators stay in 20 Hz..8 kHz; a sub-audio LFO (the carve's
    // grain) only drives a gain's AudioParam, never the output.
    const modulators = new Set(
        rig.nodes.filter((item) => item.kind === 'gain' && item.outputs.some((next) => !next.kind))
    );
    const audible = rig.nodes.filter(
        (item) => item.kind === 'oscillator' && !item.outputs.some((next) => modulators.has(next))
    );
    assert.ok(
        audible.every((item) =>
            item.frequency.events.map(eventValue).every((value) => Number.isFinite(value) && value > 20 && value < 8000)
        )
    );
    const lfos = rig.nodes.filter(
        (item) => item.kind === 'oscillator' && item.outputs.some((next) => modulators.has(next))
    );
    assert.ok(
        lfos.length > 0 &&
            lfos.every((item) => item.frequency.events.map(eventValue).every((value) => value >= 4 && value <= 30))
    );
    sfx.dispose();
});

void test('each event routes into the supplied SFX bus and is audibly distinct', () => {
    const rig = audioRig();
    const bus = rig.context.createGain();
    const sfx = sfxOn(rig, seeded(2), { maxVoices: 32 }, bus);
    const moduleBus = rig.nodes.find((item) => item.outputs.includes(bus));
    assert.ok(moduleBus, 'module output connects to the destination it was given');
    const signatures = new Set();
    for (const name of SFX_EVENTS) {
        const before = rig.nodes.length;
        sfx.play(name, PARAMS[name]);
        const created = rig.nodes.slice(before);
        const kinds = created.map((item) => item.kind).join(',');
        const oscillator = created.find((item) => item.kind === 'oscillator');
        const firstPitch = oscillator ? firstValue(oscillator.frequency) : 0;
        signatures.add(`${kinds}|${Math.round(firstPitch)}`);
        rig.tick(rig.context.currentTime + 3);
    }
    assert.equal(signatures.size, SFX_EVENTS.length, 'no two events share the same graph and pitch');
    sfx.dispose();
});

void test('ended voices disconnect every node they created; one noise buffer is shared', () => {
    const rig = audioRig();
    const sfx = sfxOn(rig, seeded(3), { maxVoices: 32 });
    const baseline = rig.nodes.length;
    for (let round = 0; round < 3; round++) {
        for (const name of SFX_EVENTS) sfx.play(name, PARAMS[name]);
        rig.tick(rig.context.currentTime + 1.2);
    }
    rig.tick(rig.context.currentTime + 5);
    const created = rig.nodes.slice(baseline);
    assert.ok(created.length > 100);
    assert.ok(
        created.every((item) => item.disconnected),
        'no per-play node left connected'
    );
    assert.equal(sfx.stats().pending, 0);
    assert.equal(sfx.stats().active, 0);
    assert.equal(rig.buffers, 1, 'sand hiss reuses one cached noise buffer');
    sfx.dispose();
});

void test('global voice cap is respected; low priority cannot steal a milestone', () => {
    const rig = audioRig();
    const sfx = sfxOn(rig, seeded(4), { maxVoices: 4 });
    for (const name of ['act', 'milestone', 'wipeout', 'skyway', 'comboBank', 'landClean', 'comboLost']) {
        assert.equal(sfx.play(name, PARAMS[name]), true);
        assert.ok(sfx.stats().active <= 4);
    }
    assert.ok(sfx.stats().stolen >= 3);
    // Only priority-3 voices remain plus one priority-2; now fill with priority 3.
    rig.tick(10.6);
    sfx.play('wipeout');
    const before = sfx.stats();
    assert.ok(before.active <= 4);
    // A low-priority jump may not displace priority-3 cues once the cap is full of them.
    const full = audioRig();
    const quiet = sfxOn(full, seeded(4), { maxVoices: 2 });
    quiet.play('act');
    quiet.play('milestone');
    assert.equal(quiet.play('jump', { charge: 1 }), false);
    assert.equal(quiet.stats().active, 2);
    assert.equal(quiet.stats().dropped, 1);
    sfx.dispose();
    quiet.dispose();
});

void test('rapid pickups never stack: spaced into a short arpeggio, at most three voices, overflow dropped', () => {
    const rig = audioRig();
    const sfx = sfxOn(rig, seeded(5));
    const starts: number[] = [];
    for (let index = 0; index < 12; index++) {
        const before = rig.sources.length;
        if (sfx.play('pickup')) starts.push(startOf(required(rig.sources[before], `rig.sources[${before}]`)));
        const live = sfx.stats();
        assert.ok(live.active <= 3, 'pickup voices are capped');
    }
    assert.ok(starts.length >= 3 && starts.length <= 5, `deferred within queue only (${starts.length})`);
    for (let index = 1; index < starts.length; index++) {
        const gap = itemAt(starts, index) - itemAt(starts, index - 1);
        assert.ok(gap >= 0.05 - 1e-9, 'same-event starts keep the minimum gap');
    }
    assert.ok(required(starts.at(-1), 'last pickup start') - 10 <= 0.17);
    assert.ok(sfx.stats().dropped >= 7);
    // Same-event cap: a fourth concurrent pickup fades the oldest (gain cancel + short target).
    const stolen = rig.nodes.filter(
        (item) => item.kind === 'gain' && item.gain.events.some(([kind]) => kind === 'cancel')
    );
    assert.equal(stolen.length, sfx.stats().stolen);
    sfx.dispose();
});

void test('pickup ladder rises within the pentatonic scale, then resets after a pause or chainIndex 0', () => {
    assert.deepEqual(
        PICKUP_LADDER.map((_, index) => PICKUP_LADDER[pickupStep(index)]),
        [...PICKUP_LADDER]
    );
    assert.equal(pickupStep(-4), 0);
    assert.equal(pickupStep(NaN), 0);
    const top = PICKUP_LADDER.length - 1;
    assert.deepEqual([top + 1, top + 2, top + 3].map(pickupStep), [top - 1, top, top - 1], 'alternates at the top');
    const rig = audioRig();
    const sfx = sfxOn(rig, seeded(6));
    const times = PICKUP_LADDER.map((_, index) => 10 + index * 0.3);
    const rising = pickupPitches(rig, sfx, times);
    for (let index = 1; index < rising.length; index++)
        assert.ok(itemAt(rising, index) > itemAt(rising, index - 1), 'ladder rises');
    const tonic = 440 * 2 ** ((required(BIOME_ROOTS['aube-des-dunes'], 'BIOME_ROOTS.aube-des-dunes') + 12 - 69) / 12);
    for (const [index, pitch] of rising.entries()) {
        const expected = tonic * 2 ** (itemAt(PICKUP_LADDER, index) / 12);
        assert.ok(Math.abs(1200 * Math.log2(pitch / expected)) <= 5.01, 'only a few cents of humanising detune');
    }
    const reset = itemAt(
        pickupPitches(rig, sfx, [required(times.at(-1), 'last pickup time') + PICKUP_CHAIN_WINDOW + 0.1]),
        0
    );
    assert.ok(Math.abs(1200 * Math.log2(reset / tonic)) <= 5.01, 'a pause restarts the ladder');
    const chainIndexes = [0, 1, 2, 0];
    const explicit = pickupPitches(rig, sfx, [30, 30.3, 30.6, 30.9], (index) => ({
        chainIndex: itemAt(chainIndexes, index),
    }));
    assert.ok(itemAt(explicit, 1) > itemAt(explicit, 0) && itemAt(explicit, 2) > itemAt(explicit, 1));
    assert.ok(Math.abs(1200 * Math.log2(itemAt(explicit, 3) / tonic)) <= 5.01, 'explicit chainIndex 0 resets');
    sfx.setBiome('les-falaises-roses');
    const bflat = itemAt(
        pickupPitches(rig, sfx, [40], () => ({ chainIndex: 0 })),
        0
    );
    assert.ok(bflat < tonic, 'biome key follows the score');
    sfx.dispose();
});

void test('biome roots stay in the key of each Music.js theme', () => {
    assert.equal(Object.keys(BIOME_ROOTS).length, Object.keys(THEMES).length, 'every theme has an Sfx key');
    // Cues are built from major intervals: a major theme uses its tonic and a
    // minor theme uses its relative major (same key signature, same pentatonic).
    const TONAL = [
        'jump',
        'landClean',
        'comboBank',
        'comboLost',
        'skyway',
        'milestone',
        'act',
        'uiClick',
        'pause',
        'resume',
        'grindStart',
        'cadence',
        'glideOpen',
        'glideClose',
        'thermalNear',
    ];
    for (const [id, theme] of Object.entries(THEMES)) {
        const first = itemAt(theme.chords, 0);
        const minor = itemAt(first, 3) - itemAt(first, 2) === 3;
        assert.equal(BIOME_ROOTS[id], itemAt(first, 0) + 12 + (minor ? 3 : 0), id);
        assert.ok(BIOME_ROOTS[id] >= 40 && BIOME_ROOTS[id] <= 84, `${id}: root within setKey's clamp`);
        // The union of the theme's chord tones is its key (including the
        // harmonic-minor G# of 'arches-de-lune').
        const key = new Set(theme.chords.flat().map((note) => note % 12));
        const rig = audioRig();
        const sfx = sfxOn(rig, seeded(9));
        sfx.setBiome(id);
        assert.equal(sfx.stats().root, BIOME_ROOTS[id]);
        let time = 10;
        const cue = (name: string, params: SfxInput) => {
            time += 2;
            rig.tick(time);
            assert.equal(sfx.play(name, params), true, name);
        };
        for (const name of TONAL) cue(name, { turns: 4, multiplier: 5, charge: 0.7 });
        for (const kind of RARE_EVENT_KINDS)
            for (let turn = 0; turn < 2; turn++) {
                time += 1;
                cue('rareEvent', { kind });
            }
        for (let index = 0; index < PICKUP_LADDER.length; index++) cue('pickup', { chainIndex: index });
        for (let index = 0; index < PICKUP_LADDER.length + 2; index++) cue('grindJoint', { index, noteIndex: index });
        // Fundamentals only: a detune of at most 20 cents is allowed, and the
        // inharmonic x2.76 bell partials (about 43 cents off) are skipped.
        const pitches = rig.sources
            .filter((item) => item.kind === 'oscillator')
            .map((item) => 69 + 12 * Math.log2(firstValue(item.frequency) / 440))
            .filter((pitch) => Math.abs(pitch - Math.round(pitch)) < 0.25)
            .map(Math.round);
        assert.ok(pitches.length > 30);
        const outside = pitches.filter((pitch) => !key.has(pitch % 12));
        assert.deepEqual(outside, [], `${id}: tonal cues outside the score's key`);
        sfx.dispose();
    }
});

function capture(seed: number) {
    const rig = audioRig();
    const sfx = sfxOn(rig, seeded(seed));
    for (const [index, name] of ['landOrdinary', 'landOrdinary', 'jump', 'pickup', 'landClean', 'wipeout'].entries()) {
        rig.tick(10 + index * 0.7);
        sfx.play(name, PARAMS[name]);
    }
    sfx.dispose();
    return rig.nodes.map((item) => [
        item.kind,
        item.frequency.events,
        item.gain.events,
        item.pan.value,
        item.started,
        item.offset,
    ]);
}

void test('variation is deterministic with an injected random and differs across seeds', () => {
    assert.deepEqual(capture(42), capture(42));
    assert.notDeepEqual(capture(42), capture(43));
    // Repeated identical events are never byte-identical.
    const rig = audioRig();
    const sfx = sfxOn(rig, seeded(7));
    const thumps = [];
    for (let index = 0; index < 5; index++) {
        rig.tick(10 + index);
        const before = rig.nodes.length;
        sfx.play('landOrdinary');
        thumps.push(firstValue(defined(rig.nodes.slice(before).find((item) => item.kind === 'oscillator')).frequency));
    }
    assert.equal(new Set(thumps).size, thumps.length);
    // A broken random source cannot produce NaN parameters.
    const bad = audioRig();
    const odd = sfxOn(bad, () => NaN);
    assert.equal(odd.play('landClean', { turns: 3 }), true);
    assert.ok(bad.nodes.every((item) => item.frequency.events.every(([, value]) => Number.isFinite(value))));
    odd.dispose();
    sfx.dispose();
});

void test('dispose silences everything, disconnects the bus and makes play a no-op', () => {
    const rig = audioRig();
    const sfx = sfxOn(rig, seeded(8));
    sfx.play('act');
    sfx.play('pickup');
    sfx.dispose();
    assert.ok(rig.nodes.filter((item) => item.kind !== 'destination').every((item) => item.disconnected));
    assert.ok(rig.sources.every((item) => item.stopped !== undefined));
    const count = rig.nodes.length;
    for (const name of SFX_EVENTS) assert.equal(sfx.play(name), false);
    assert.equal(rig.nodes.length, count, 'no nodes after dispose');
    assert.doesNotThrow(() => {
        sfx.dispose();
        rig.tick(30);
    });
    assert.equal(sfx.stats().active, 0);
});

void test('suspended, closed or failing contexts never throw and never queue a burst', () => {
    for (const state of ['suspended', 'closed', 'interrupted']) {
        const rig = audioRig({ state });
        const sfx = sfxOn(rig, seeded(9));
        const count = rig.nodes.length;
        for (const name of SFX_EVENTS) assert.equal(sfx.play(name, PARAMS[name]), false);
        assert.equal(rig.nodes.length, count);
        rig.context.state = 'running';
        assert.equal(sfx.play('uiClick'), true, 'plays again once the gesture resumed the context');
        sfx.dispose();
    }
    const broken = audioRig();
    broken.context.createOscillator = () => {
        throw new Error('InvalidStateError');
    };
    const sfx = sfxOn(broken, seeded(10));
    // Noise-only events (grab, glideLoop, and without params the Flow V4
    // boost and distant storm roll) still play; every failed build is released.
    const survivors: string[] = [];
    assert.doesNotThrow(() => {
        for (const name of SFX_EVENTS) {
            const before = broken.nodes.length;
            if (sfx.play(name)) survivors.push(name);
            else
                assert.ok(
                    broken.nodes.slice(before).every((item) => item.disconnected),
                    `${name}: partial graph released`
                );
        }
    });
    assert.deepEqual(survivors, ['grab', 'glideLoop', 'boost', 'stormWarn']);
    sfx.dispose();
    const none = { state: 'running', currentTime: 0 };
    assert.doesNotThrow(() => {
        const dead = createSfx(none as unknown as BaseAudioContext, null as unknown as AudioNode);
        dead.play('jump');
        dead.dispose();
    });
    const mono = audioRig({ stereo: false });
    const plain = sfxOn(mono, seeded(11));
    assert.equal(plain.play('milestone'), true, 'works without StereoPannerNode (older Safari)');
    plain.dispose();
});
