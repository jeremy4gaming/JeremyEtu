import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    BIOME_ROOTS,
    CARVE_LEASE,
    CARVE_SPEED,
    GLIDE_LEASE,
    PICKUP_LADDER,
    carveTargets,
    pickupStep,
} from '../../Scripts/journey/Sfx.ts';
import type { CarveTargets, SfxInput } from '../../Scripts/journey/Sfx.ts';
import {
    audioRig,
    cents,
    defined,
    eventValue,
    lastEvent,
    seeded,
    sfxOn,
    fundamentals,
    firstValue,
    startOf,
} from './journey-sfx-helpers.ts';
import { required } from '../../Scripts/shared/required.ts';

void test('grind joints ring the pickup ladder in the biome key; rate-limited; cadence resolves on the tonic', () => {
    const rig = audioRig();
    const sfx = sfxOn(rig, seeded(12));
    sfx.setBiome('les-falaises-roses');
    const root = required(BIOME_ROOTS['les-falaises-roses'], 'BIOME_ROOTS[les-falaises-roses]');
    const note = (step: number) => required(PICKUP_LADDER[step], `PICKUP_LADDER[${step}]`);
    const joint = (time: number, params?: SfxInput) => {
        rig.tick(time);
        const before = rig.nodes.length;
        assert.equal(sfx.play('grindJoint', params), true);
        return required(fundamentals(rig.nodes.slice(before))[0], 'grind joint oscillator');
    };
    assert.equal(sfx.play('grindStart'), true);
    // No params: joints count up from grindStart and climb the ladder, alternating at the top.
    const pitches = Array.from({ length: 10 }, (_, index) => joint(10.2 + index * 0.2));
    for (const [index, pitch] of pitches.entries()) {
        assert.ok(
            cents(pitch, root + note(pickupStep(index))) <= 5.01,
            `joint ${index} on the ladder, octave below pickups`
        );
    }
    assert.ok(cents(joint(13, { index: 0, noteIndex: 5 }), root + note(5)) <= 5.01, 'noteIndex picks the note');
    rig.tick(14);
    sfx.play('grindStart');
    assert.ok(cents(joint(14.2), root) <= 5.01, 'grindStart restarts the phrase');
    // Same-instant spam: one note, the rest dropped; a fast rail never exceeds three ringing joints.
    rig.tick(20);
    const played = Array.from({ length: 10 }, (_, index) => sfx.play('grindJoint', { index })).filter(Boolean).length;
    assert.equal(played, 1);
    for (let index = 0; index < 12; index++) {
        joint(21 + index * 0.1, { index });
        assert.ok(sfx.stats().active <= 3);
    }
    // Cadence: passing ninth first, resolving to the tonic octave last.
    rig.tick(30);
    const before = rig.nodes.length;
    assert.equal(sfx.play('cadence'), true);
    const oscillators = rig.nodes.slice(before).filter((item) => item.kind === 'oscillator');
    const passing = required(oscillators[0], 'first cadence oscillator');
    assert.ok(cents(firstValue(passing.frequency), root + 14) <= 5.01);
    const last = oscillators.reduce((a, b) => (startOf(b) > startOf(a) ? b : a));
    assert.ok(cents(firstValue(last.frequency), root + 12) <= 6.01, 'lands on the tonic');
    rig.tick(40);
    assert.equal(sfx.stats().pending, 0);
    sfx.dispose();
});

void test('glide loop is one managed voice: renewals allocate no nodes, follow lift, lapse without calls, close cleanly', () => {
    const rig = audioRig();
    const sfx = sfxOn(rig, seeded(13));
    assert.equal(sfx.play('glideOpen'), true);
    let before = rig.nodes.length;
    const params = { lift: 0.1 };
    assert.equal(sfx.play('glideLoop', params), true);
    const loop = rig.nodes.slice(before);
    assert.ok(loop.length > 0 && sfx.stats().gliding);
    assert.ok(!loop.some((item) => item.kind === 'oscillator'), 'atonal: cannot clash with the score');
    const band = defined(loop.find((item) => item.type === 'bandpass'));
    const sources = loop.filter((item) => item.started !== undefined);
    // 2 s of 120 Hz renewals with rising lift: longer than the lease, no new nodes.
    before = rig.nodes.length;
    let time = 10;
    for (let step = 0; step < 240; step++) {
        time += 1 / 120;
        rig.tick(time);
        params.lift = Math.min(1, 0.1 + step / 200);
        assert.equal(sfx.play('glideLoop', params), true);
    }
    assert.equal(rig.nodes.length, before, 'renewals reuse the live voice');
    assert.ok(
        sources.every((item) => !item.ended),
        'renewed lease keeps the loop alive'
    );
    const targets = band.frequency.events.filter(([kind]) => kind === 'target').map(eventValue);
    assert.ok(targets.length < 40, `renewals are throttled (${targets.length})`);
    assert.ok(
        required(targets.at(-1), 'last band target') > required(targets[0], 'first band target') * 1.8,
        'air band opens with lift'
    );
    // Calls stop (pause, missed glideClose): the loop fades and frees itself.
    rig.tick(time + GLIDE_LEASE + 1);
    assert.ok(loop.every((item) => item.disconnected) && !sfx.stats().gliding);
    assert.equal(sfx.stats().pending, 0);
    // glideClose fades the loop; a glideLoop in the same frame does not reopen it.
    time += 5;
    rig.tick(time);
    sfx.play('glideLoop', 0.5);
    assert.equal(sfx.play('glideClose'), true);
    assert.equal(sfx.stats().gliding, false);
    before = rig.nodes.length;
    assert.equal(sfx.play('glideLoop', { lift: 0.5 }), false);
    assert.equal(rig.nodes.length, before);
    rig.tick(time + 0.3);
    assert.equal(sfx.play('glideLoop'), true, 'a new wing opening starts a fresh loop');
    // Suspended context: silent no-op; dispose stops and disconnects the live loop.
    rig.context.state = 'suspended';
    before = rig.nodes.length;
    assert.equal(sfx.play('glideLoop', { lift: 1 }), false);
    assert.equal(rig.nodes.length, before);
    rig.context.state = 'running';
    sfx.dispose();
    assert.ok(rig.nodes.filter((item) => item.kind !== 'destination').every((item) => item.disconnected));
    assert.equal(sfx.play('glideLoop'), false);
    assert.equal(sfx.stats().gliding, false);
});

void test('hush fades an open wing loop without a fold cue; a later glide reopens; no-op otherwise', () => {
    const rig = audioRig();
    const sfx = sfxOn(rig, seeded(5));
    assert.doesNotThrow(() => sfx.hush(), 'no loop open');
    assert.equal(sfx.play('glideLoop', { lift: 0.4 }), true);
    const before = rig.nodes.length;
    const loopGains = rig.nodes.filter(
        (item) => item.kind === 'gain' && item.gain.events.some(([kind]) => kind === 'target')
    );
    sfx.hush();
    assert.equal(rig.nodes.length, before, 'no cue is built');
    assert.equal(sfx.stats().gliding, false);
    assert.ok(
        loopGains.every((item) => lastEvent(item.gain)[0] === 'target' && eventValue(lastEvent(item.gain)) < 0.001)
    );
    rig.tick(10.6);
    assert.equal(sfx.stats().pending, 0, 'the loop ends and disconnects');
    assert.equal(sfx.play('glideLoop', { lift: 0.4 }), true, 'not blocked like a close');
    sfx.dispose();
    assert.doesNotThrow(() => sfx.hush());
});

void test('Flow V4 board carve: one managed loop that follows speed and pumping, renews allocation-free, lapses and hushes', () => {
    // Pure mapping: every target rises with speed up to the Flow maximum; pumping digs lower and grittier.
    let previous: CarveTargets | null = null;
    for (let speed = 0; speed <= 60; speed += 1) {
        const t = carveTargets(speed, false);
        if (previous) {
            for (const key of ['band', 'body', 'high', 'grit', 'grain', 'rate'] as const)
                assert.ok(t[key] >= previous[key], `${key} at ${speed}`);
        }
        previous = t;
    }
    assert.deepEqual(
        carveTargets(CARVE_SPEED.max, false),
        carveTargets(80, false),
        'saturates at the Flow maximum (52)'
    );
    assert.ok(
        carveTargets(52, false).band > carveTargets(28, false).band * 1.3,
        'Flow speeds still rise above the old 28 cap'
    );
    const calm = carveTargets(30, false);
    const dive = carveTargets(30, true);
    assert.ok(dive.band < calm.band && dive.body > calm.body && dive.grit > calm.grit && dive.grain > calm.grain);
    assert.deepEqual(carveTargets(NaN, 'x'), carveTargets(CARVE_SPEED.min, true));

    const rig = audioRig();
    const sfx = sfxOn(rig, seeded(31));
    const params = { speed: 12, pump: 0 };
    assert.equal(sfx.play('carve', params), true);
    assert.equal(sfx.stats().carving, true);
    const nodes = rig.nodes.length;
    const band = defined(
        rig.nodes.find((item) => item.kind === 'filter' && item.frequency.events.some(([kind]) => kind === 'target'))
    );
    // 120 Hz renewals for 2 s, speed climbing 12 -> 50 with pumping toggles: no new nodes, throttled retargets.
    for (let frame = 1; frame <= 240; frame++) {
        rig.tick(10 + frame / 120);
        params.speed = 12 + (frame * 38) / 240;
        params.pump = frame % 60 < 30 ? 1 : 0;
        assert.equal(sfx.play('carve', params), true);
    }
    assert.equal(rig.nodes.length, nodes, 'renewals allocate no nodes');
    const retargets = band.frequency.events.filter(([kind]) => kind === 'target').length;
    assert.ok(retargets > 10 && retargets < 40, `throttled (${retargets})`);
    assert.ok(sfx.stats().active === 1);
    // Glide and carve are separate loops; hush('carve') keeps the wing.
    sfx.play('glideLoop', { lift: 0.3 });
    sfx.hush('carve');
    assert.equal(sfx.stats().carving, false);
    assert.equal(sfx.stats().gliding, true);
    rig.tick(rig.context.currentTime + 0.5);
    assert.equal(sfx.play('carve', params), true, 'a new carve after landing');
    // Lease lapse without renewals frees every node.
    rig.tick(rig.context.currentTime + CARVE_LEASE + 1.5);
    assert.equal(sfx.stats().pending, 0);
    assert.equal(sfx.stats().carving, false);
    // [destination, module bus, ...]: everything the loops built is disconnected.
    assert.ok(
        rig.nodes.slice(2).every((item) => item.disconnected),
        'loop graphs disconnected'
    );
    // A full cap of priority-3 cues keeps the bed out, retried at most every 0.25 s.
    const full = audioRig();
    const busy = sfxOn(full, seeded(32), { maxVoices: 2 });
    busy.play('act');
    busy.play('milestone');
    assert.equal(busy.play('carve', params), false);
    const dropped = busy.stats().dropped;
    for (let index = 0; index < 20; index++) busy.play('carve', params);
    assert.equal(busy.stats().dropped, dropped, 'blocked retries are free (no cap check)');
    // The carve is the first to yield when higher cues need the cap.
    const small = audioRig();
    const bed = sfxOn(small, seeded(33), { maxVoices: 2 });
    assert.equal(bed.play('carve', params), true);
    bed.play('milestone');
    bed.play('act');
    assert.equal(bed.stats().stolen, 1);
    small.tick(10.3);
    assert.equal(bed.play('carve', params), false, 'still full');
    for (const item of [sfx, busy, bed]) item.dispose();
});
