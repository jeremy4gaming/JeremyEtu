import assert from 'node:assert/strict';
import { test } from 'node:test';
import { audioRig } from './rig.ts';
import {
    ARCHES,
    ARCHES_PULSE,
    ARPEGGIO_PAN,
    DESCANT_PAN,
    FILL_PAN,
    LEAD_PAN,
    archesStep,
    assertPitchesIn,
    midiOf,
    run,
    sampleRanges,
    synthVoices,
    themeOf,
} from './score.ts';
import { required } from '../../../Scripts/shared/required.ts';
import { THEMES } from '../../../Scripts/journey/music/themes.ts';
import { inSampleRange, stingLift } from '../../../Scripts/journey/music/instruments.ts';
import { scoreAt } from '../../../Scripts/journey/music/score.ts';

void test('arches-de-lune: an original A-minor theme, in key and within the recorded ranges', () => {
    const theme = themeOf('arches-de-lune');
    assert.equal(theme.lead, 'strings');
    assert.equal(theme.counter, 'flute');
    assert.ok(
        theme.tempo <
            Math.min(
                ...Object.values(THEMES)
                    .filter((other) => other !== theme)
                    .map((other) => other.tempo)
            ),
        'the slowest, most contemplative theme'
    );
    // Not one bar of melody or answer is borrowed from another biome.
    const bars = (motif: readonly (number | null)[]) =>
        Array.from({ length: 4 }, (_, bar) => JSON.stringify(motif.slice(bar * 8, bar * 8 + 8)));
    const own = [...bars(theme.melody), ...bars(theme.answer)];
    for (const other of Object.values(THEMES).filter((item) => item !== theme)) {
        for (const bar of [...bars(other.melody), ...bars(other.answer)])
            assert.ok(!own.includes(bar), `shared bar ${bar}`);
    }
    // Key: A natural minor, plus the G# of the harmonic-minor E major cadence.
    const A_MINOR = new Set([9, 11, 0, 2, 4, 5, 7]);
    const HARMONIC = new Set([...A_MINOR, 8]);
    assert.deepEqual(new Set(theme.chords.flat().map((note) => note % 12)), HARMONIC);
    const flourish = required(theme.chords[7], 'chords[7]')
        .slice(2)
        .map((note) => note + 12);
    assert.ok(flourish.includes(68), 'E major flourish carries the G# leading tone');
    const lead: number[] = [];
    for (let step = 0; step < 64; step++) {
        const event = scoreAt(theme, step, 11);
        const { chord, note } = event;
        const bar = event.bar % 8;
        if (note !== null) {
            lead.push(note);
            // G# only over the dominant, where it resolves to A; otherwise natural minor.
            assert.ok((bar === 7 ? HARMONIC : A_MINOR).has(note % 12), `lead ${note} at step ${step}`);
            // The Am/Dm thirds use the existing minor-third correction.
            if ([0, 4, 6].includes(bar))
                assert.notEqual((note - required(chord[0], 'chord root')) % 12, 4, 'no major third over a minor chord');
        }
        assertPitchesIn(event, HARMONIC);
    }
    for (const [timbre, pitch] of sampleRanges(theme)) {
        assert.ok(
            pitch === null || inSampleRange(timbre, pitch),
            `${timbre} ${pitch} needs a recorded sample within 10 semitones`
        );
    }
    // The violin lead stays above the instrument's G3 floor.
    assert.deepEqual([Math.min(...lead), Math.max(...lead)], [57, 72]);
    assert.ok(theme.melody.filter((note) => note === null).length >= 12, 'room to breathe');
});

void test('arches-de-lune: a sounding violin lead continues through pause, no second downbeat, no stuck note', () => {
    const rig = audioRig(false, 'arches-de-lune');
    const { music, sources, nodes } = rig;
    music.start();
    music.update(7, false, false);
    rig.tick(10.13);
    music.update(7, false, false); // step 1 (a lead rest, harp offbeat) is queued
    const opening = synthVoices(rig, { pan: LEAD_PAN });
    assert.equal(opening.length, 1);
    const violin = required(opening[0], 'opening[0]');
    assert.equal(midiOf(violin.frequency), 69, 'the violin opens on A4');
    const originalEnd = Math.max(
        ...sources.filter((item) => item.to?.to === violin.filter).map((item) => item.stopped)
    );
    const before = sources.length;
    music.pause();
    rig.tick(900);
    music.resume();
    music.resume();
    const continued = synthVoices(rig, { from: before });
    assert.equal(continued.length, 5, 'three pads, the cello and the violin lead continue');
    const lead = continued.filter((voice) => Math.abs(voice.panner.pan.value - LEAD_PAN) < 1e-9);
    assert.equal(lead.length, 1);
    const resumedLead = required(lead[0], 'lead[0]');
    assert.equal(midiOf(resumedLead.frequency), 69, 'the same A4, not a new note');
    assert.ok(
        resumedLead.filter.to.gain.events.some(([kind, value, time]) => kind === 'set' && value === 0 && time === 900),
        'the lead fades back in rather than re-attacking'
    );
    const leadEnd = Math.max(
        ...sources
            .slice(before)
            .filter((item) => item.to?.to === resumedLead.filter)
            .map((item) => item.stopped)
    );
    assert.ok(leadEnd - 900 < originalEnd - 10.05 - 0.07, 'only the remaining part of the note is played');
    // The scheduler resumes on step 1: every later lead note appears exactly once, on the grid.
    const resumedAt = 900 + (10.05 + ARCHES_PULSE - 10.13);
    run(rig, 902);
    const later = synthVoices(rig, { pan: LEAD_PAN, from: before }).filter((voice) => voice.start !== 900);
    const expected = [];
    for (let step = 1; resumedAt + (step - 1) * ARCHES_PULSE < 902.17; step++) {
        const note = scoreAt(ARCHES, step, 7).note;
        if (note !== null) expected.push([+(resumedAt + (step - 1) * ARCHES_PULSE).toFixed(6), note]);
    }
    assert.deepEqual(
        later.map((voice) => [+voice.start.toFixed(6), midiOf(voice.frequency)]),
        expected
    );
    assert.equal(
        synthVoices(rig, { from: before }).filter((voice) => voice.start === 900).length,
        5,
        'no second downbeat: the chord and lead are not scheduled again'
    );
    music.stop();
    rig.tick(1000);
    assert.ok(
        sources.every((item) => item.ended),
        'every violin, pad and layer voice ends'
    );
    assert.ok(nodes.filter((item) => ['filter', 'panner'].includes(item.kind)).every((item) => item.disconnected));
    music.dispose();
});

void test('arches-de-lune: pausing exactly on an attack replays that step once instead of holding it too', () => {
    const rig = audioRig(false, 'arches-de-lune');
    const { music, sources } = rig;
    music.start();
    music.update(7, false, false);
    rig.tick(10.05); // the step-0 chord and violin are due now but have not sounded
    const before = sources.length;
    music.pause();
    rig.tick(50);
    music.resume();
    assert.equal(sources.length, before, 'nothing had sounded, so nothing is held');
    music.update(7, false, false);
    const replay = synthVoices(rig, { from: before }).filter((voice) => Math.abs(voice.start - 50) < 1e-9);
    assert.equal(
        replay.filter((voice) => Math.abs(voice.panner.pan.value - LEAD_PAN) < 1e-9).length,
        1,
        'one A4, not two'
    );
    assert.equal(
        replay.filter((voice) => voice.filter.frequency.value === 1800).length,
        4,
        'violin + three pads, once each'
    );
    music.dispose();
});

void test('arches-de-lune: loops both phrases with every layer and sting in A minor; mute and stop leave nothing', () => {
    const rig = audioRig(false, 'arches-de-lune');
    const { music, sources, nodes } = rig;
    music.start();
    music.setIntensity(2);
    const wrap = 10.05 + 70 * ARCHES_PULSE; // melody -> answer -> melody again
    run(rig, wrap);
    const check = (pan: number, field: keyof ReturnType<typeof scoreAt>, min: number) => {
        const voices = synthVoices(rig, { pan }).filter((voice) => voice.start < wrap - 0.2);
        assert.ok(voices.length >= min, `${field}: ${voices.length} voices`);
        for (const voice of voices) {
            assert.equal(
                midiOf(voice.frequency),
                scoreAt(ARCHES, archesStep(voice.start), 7)[field],
                `${field} at ${voice.start}`
            );
        }
        return voices;
    };
    const lead = check(LEAD_PAN, 'note', 40);
    assert.ok(
        lead.some((voice) => archesStep(voice.start) >= 64),
        'the melody returns after the answer'
    );
    assert.ok(
        lead.some((voice) => midiOf(voice.frequency) === 68),
        'the G# cadence sounds'
    );
    check(ARPEGGIO_PAN, 'arpeggio', 30);
    check(DESCANT_PAN, 'descant', 15);
    check(FILL_PAN, 'fill', 10);

    // Stings across the bars: in key, and lifted an octave on F, Dm and E.
    const lifts = new Set<number>();
    for (let index = 0; index < 16; index++) {
        run(rig, rig.context.currentTime + ARCHES_PULSE * 7);
        const from = sources.length;
        assert.equal(music.sting('comboBank'), true);
        const voices = synthVoices(rig, { from });
        const counter = voices.filter((voice) => voice.filter.frequency.value === 2600); // flute
        assert.equal(counter.length, 4);
        const counterStart = required(counter[0], 'counter[0]').start;
        const chord = required(ARCHES.chords[Math.floor(archesStep(counterStart) / 8) % 8], 'chord of bar');
        const lift = stingLift('flute', chord);
        lifts.add(lift);
        assert.deepEqual(
            counter.map((voice) => midiOf(voice.frequency)),
            chord.slice(1, 5).map((note) => note + 12 + lift)
        );
        assert.ok(counter.every((voice) => inSampleRange('flute', midiOf(voice.frequency))));
    }
    assert.deepEqual(
        [...lifts].sort((a, b) => a - b),
        [0, 12]
    );

    const beforeMute = sources.length;
    run(rig, rig.context.currentTime + 2, null, true);
    music.pause();
    rig.tick(rig.context.currentTime + 30);
    music.resume();
    assert.equal(sources.length, beforeMute, 'muted: nothing scheduled, nothing held');
    const unmuted = sources.length;
    run(rig, rig.context.currentTime + 2);
    assert.ok(synthVoices(rig, { pan: LEAD_PAN, from: unmuted }).length > 0, 'the violin returns on unmute');
    music.stop();
    rig.tick(rig.context.currentTime + 60);
    assert.ok(sources.every((item) => item.ended));
    assert.ok(nodes.filter((item) => ['filter', 'panner'].includes(item.kind)).every((item) => item.disconnected));
    music.dispose();
});
