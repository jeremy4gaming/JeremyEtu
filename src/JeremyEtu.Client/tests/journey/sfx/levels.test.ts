import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PARAMS, SFX_EVENTS, audioRig, defined, envelopeAt, fundamentals, sfxOn, stopOf } from './helpers.ts';
import { required } from '../../../Scripts/shared/required.ts';
import { RARE_EVENT_IDS } from '../../../Scripts/journey/wildlife.ts';

void test('event levels are balanced: gentle peaks, the harder the landing the louder', () => {
    const peaks: Record<string, number> = {};
    for (const name of SFX_EVENTS) {
        const rig = audioRig();
        const sfx = sfxOn(rig, () => 0.5);
        const before = rig.nodes.length;
        sfx.play(name, ...PARAMS[name]);
        const created = rig.nodes.slice(before);
        const out = required(created[0], 'first node of a play').gain.value;
        const partials = created.filter((item) => item.kind === 'gain' && item.gain.events.length);
        let peak = 0;
        // Worst case: partial amplitudes summed in phase, sampled every 2 ms.
        for (let time = 10; time < 13; time += 0.002) {
            peak = Math.max(
                peak,
                partials.reduce((sum, item) => sum + envelopeAt(item.gain.events, time), 0)
            );
        }
        peaks[name] = out * peak;
        sfx.dispose();
    }
    // The previous tone() cues peaked between 0.11 and 0.24 on the same bus.
    for (const [name, peak] of Object.entries(peaks))
        assert.ok(peak > 0.02 && peak < 0.26, `${name} peak ${peak.toFixed(3)}`);
    const peakOf = (name: string) => required(peaks[name], `peak of ${name}`);
    assert.ok(peakOf('landOrdinary') < peakOf('landDifficult') && peakOf('landDifficult') < peakOf('wipeout'));
});

void test('rareEvent: one soft in-key cue per kind, the same shimmer for the quiet ones, rotated voicings, cleaned up', () => {
    const rig = audioRig();
    const sfx = sfxOn(rig, () => 0.5, 32);
    const baseline = rig.nodes.length;
    const notes = new Map<string, string>();
    let time = 10;
    for (const kind of RARE_EVENT_IDS) {
        time += 8;
        rig.tick(time);
        const before = rig.nodes.length;
        assert.equal(sfx.play('rareEvent', { kind }), true, kind);
        const created = rig.nodes.slice(before);
        // Soft: worst-case in-phase peak on the bus stays gentle.
        const out = required(created[0], 'first node of a play').gain.value;
        const partials = created.filter((item) => item.kind === 'gain' && item.gain.events.length);
        let peak = 0;
        for (let at = time; at < time + 7; at += 0.004) {
            peak = Math.max(
                peak,
                partials.reduce((sum, item) => sum + envelopeAt(item.gain.events, at), 0)
            );
        }
        assert.ok(out * peak > 0.015 && out * peak < 0.2, `${kind} peak ${(out * peak).toFixed(3)}`);
        // Every source ends within about 7 s.
        assert.ok(
            created.filter((item) => item.started !== undefined).every((item) => stopOf(item) < time + 7),
            kind
        );
        const pitches = fundamentals(created).map(Math.round);
        notes.set(kind, pitches.sort((a, b) => a - b).join(','));
    }
    assert.equal(notes.get('fogbow'), notes.get('bloom'), 'the quiet ones share a shimmer');
    assert.equal(new Set(notes.values()).size, RARE_EVENT_IDS.length - 1, 'each other kind is its own gesture');
    // Rate-limited: an immediate repeat is dropped; a later repeat rotates its voicing.
    assert.equal(sfx.play('rareEvent', { kind: 'constellation' }), false);
    time += 8;
    rig.tick(time);
    let before = rig.nodes.length;
    sfx.play('rareEvent', { kind: 'constellation' });
    const first = fundamentals(rig.nodes.slice(before)).map(Math.round).join(',');
    time += 8;
    rig.tick(time);
    before = rig.nodes.length;
    sfx.play('rareEvent', { kind: 'constellation' });
    assert.notEqual(fundamentals(rig.nodes.slice(before)).map(Math.round).join(','), first);
    rig.tick(time + 10);
    assert.ok(
        rig.nodes.slice(baseline).every((item) => item.disconnected),
        'no node left connected'
    );
    assert.equal(sfx.stats().pending, 0);
    assert.equal(rig.buffers, 1, 'the shared noise buffer only');
    sfx.dispose();
});

void test('Level table: every SFX within 6 dB of its role median; roles keep their order', async () => {
    const { sfxLevels, roleSpread } = await import('../audio-levels/audio-levels.ts');
    const spread = roleSpread(sfxLevels());
    assert.equal(
        new Set(spread.map((item) => item.name.split(' ')[0])).size,
        SFX_EVENTS.length,
        'every event is measured'
    );
    for (const item of spread)
        assert.ok(Math.abs(item.offset) <= 6, `${item.role} ${item.name} ${item.offset.toFixed(1)} dB`);
    const median = (role: string) => defined(spread.find((item) => item.role === role)).median;
    assert.ok(
        median('big') > median('notable') &&
            median('notable') > median('frequent') &&
            median('frequent') > median('bed')
    );
    assert.ok(median('ui') < median('big') && median('rare') < median('big'));
});
