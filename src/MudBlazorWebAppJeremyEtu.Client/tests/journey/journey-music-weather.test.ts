import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWeatherMix, weatherMix } from '../../Scripts/journey/runtime/Audio.ts';
import { audioRig, disposeAudio, host, initAudio, stub, updateAmbient } from './journey-music-rig.ts';
import type { AudioRig, FakeParam } from './journey-music-rig.ts';
import { downbeats, lastOf, near, run, voiceList } from './journey-music-score.ts';
import { required } from '../../Scripts/shared/required.ts';

void test('setMood: neutral is untouched; a storm darkens and softens the lead; rain lets the harp in; pads never move', () => {
    const neutral = audioRig();
    const back = audioRig();
    const storm = audioRig();
    const rain = audioRig();
    const baseNodes = neutral.nodes.length;
    back.music.setMood({ brightness: 0.1, density: 0.9 });
    back.music.setMood({ brightness: 0.5, density: 0.5 });
    storm.music.setMood({ brightness: 0.12, density: 0.34 });
    rain.music.setMood({ brightness: 0.5, density: 0.8 });
    assert.equal(rain.nodes.length, baseNodes, 'no tone filter while brightness stays neutral');
    const tone = storm.nodes.find(
        (item) => item.kind === 'filter' && item.frequency.events.some(([kind]) => kind === 'target')
    );
    assert.ok(tone, 'a darker mood adds one low-pass at the end of the chain');
    const cutoff = required(lastOf(tone.frequency.events)[1], 'cutoff');
    assert.ok(cutoff > 2900 && cutoff < 3500, `storm cutoff ${cutoff}`);
    assert.equal(tone.to, storm.context.destination);
    for (const item of [neutral, back, storm, rain]) {
        item.music.start();
        run(item, 14);
    }
    const volumes = (rig: Pick<AudioRig, 'sources'>) =>
        voiceList(rig).map((voice) => [voice.start.toFixed(5), voice.midi, voice.pan, voice.volume]);
    assert.deepEqual(volumes(back), volumes(neutral), 'back to neutral: the arrangement is exactly the same');
    const leads = (rig: AudioRig) =>
        voiceList(rig)
            .filter((voice) => near(voice.pan, 0.2, 1e-9))
            .map((voice) => voice.volume);
    assert.ok(leads(neutral).length > 4);
    const neutralLead = required(leads(neutral)[0], 'leads(neutral)[0]');
    assert.deepEqual(
        leads(storm)
            .map((value) => +(value / neutralLead).toFixed(2))
            .slice(0, 1),
        [0.51],
        'lead about -6 dB'
    );
    assert.deepEqual(
        downbeats(voiceList(storm)).map((bar) => bar.pads),
        downbeats(voiceList(neutral)).map((bar) => bar.pads)
    );
    const harp = (rig: AudioRig) => voiceList(rig).filter((voice) => near(voice.pan, 0.42, 1e-9));
    assert.equal(harp(neutral).length, 0, 'calm intensity: no arpeggio');
    assert.ok(harp(rain).length >= 8, 'drizzle: soft harp arpeggio at calm intensity');
    assert.ok(harp(rain).every((voice) => voice.volume < 0.036 * 0.4));
    // Paused: the room is not woken up by a mood change.
    storm.music.pause();
    const roomEvents = storm.nodes.filter((item) => item.kind === 'gain').map((item) => item.gain.events.length);
    storm.music.setMood({ brightness: 0.12, density: 0.1 });
    assert.deepEqual(
        storm.nodes.filter((item) => item.kind === 'gain').map((item) => item.gain.events.length),
        roomEvents
    );
    for (const item of [neutral, back, storm, rain]) item.music.dispose();
    assert.ok(tone.disconnected, 'dispose disconnects the tone filter');
});

void test('weather ambience: blend crossfade, gust swell, null-safe, steady-state quiet, paused silence, sky opens once, dispose', async () => {
    const rig = audioRig();
    const { context } = rig;
    context.resume = async () => {};
    context.close = async () => {};
    const previousWindow = host.window;
    const previousFetch = globalThis.fetch;
    host.window = {
        AudioContext: function AudioContext() {
            return context;
        },
    };
    globalThis.fetch = () => Promise.reject(Error('offline'));
    try {
        const state = stub({
            sound: true,
            volumes: { master: 1, music: 1, sfx: 1, ambient: 1 },
            level: { id: 'aube-des-dunes' },
            playing: true,
            paused: false,
            speed: 14,
            weather: null,
        });
        initAudio(state);
        const layers = state.audio.weather;
        assert.ok(layers && layers.sources.length === 2, 'two persistent weather loops');
        const buffers = new Set([state.audio.wind, ...layers.sources].map((item) => item.buffer));
        assert.equal(buffers.size, 1, 'one shared ambience buffer');
        assert.ok(
            required(layers.sources[1], 'layers.sources[1]').loopStart >= state.audio.wind.loopEnd,
            'rain loops the patter region'
        );
        const value = (channel: { param: FakeParam }) => channel.param.value;
        updateAmbient(state);
        for (const name of ['patter', 'drizzle', 'storm', 'mist', 'heat'] as const)
            assert.equal(value(layers[name]), 0, name);
        assert.deepEqual(state.scoreMusic.getMood(), { brightness: 0.5, density: 0.5 });
        const weather = {
            kind: 'drizzle',
            next: 'sandstorm',
            blend: 0.25,
            intensity: 1,
            headwind: 0,
            visibility: 0.8,
            gust: 0,
            front: 0,
        };
        state.weather = weather;
        updateAmbient(state);
        const patterAt25 = value(layers.patter);
        assert.ok(patterAt25 > 0.007 && value(layers.storm) > 0.004);
        const mood = state.scoreMusic.getMood();
        assert.ok(mood.brightness < 0.5 && mood.brightness > 0.12);
        weather.blend = 1;
        updateAmbient(state);
        assert.equal(value(layers.patter), 0);
        assert.ok(value(layers.storm) > 0.015);
        assert.deepEqual(state.scoreMusic.getMood(), { brightness: 0.12, density: 0.34 });
        const calmWind = value(layers.windTone);
        weather.gust = 1;
        updateAmbient(state);
        assert.ok(value(layers.windTone) > calmWind + 800, 'gust sweeps the wind filter up');
        // Steady weather at the same instant: no new automation at all.
        const count = () =>
            rig.nodes.reduce((sum, item) => sum + item.gain.events.length + item.frequency.events.length, 0);
        const before = count();
        for (let call = 0; call < 5; call++) updateAmbient(state);
        assert.equal(count(), before);
        // Pause: every layer fades out; the score mood is kept.
        state.paused = true;
        updateAmbient(state);
        for (const name of ['windLevel', 'patter', 'drizzle', 'storm', 'mist', 'heat'] as const)
            assert.equal(value(layers[name]), 0, name);
        state.paused = false;
        // The storm clears: one accent, not every update.
        let accents = 0;
        state.scoreMusic.accent = () => accents++;
        weather.kind = 'clear';
        weather.next = 'clear';
        weather.visibility = 1;
        weather.gust = 0;
        for (let call = 0; call < 4; call++) updateAmbient(state);
        assert.equal(accents, 1);
        // Partial / garbage weather never throws.
        for (const bad of [{}, 7, { kind: 'volcano', blend: NaN }, { kind: 'heat', intensity: 'x' }]) {
            state.weather = bad;
            assert.doesNotThrow(() => updateAmbient(state));
        }
        assert.ok(value(layers.heat) > 0, 'heat shimmer from a partial object');
        const mix = createWeatherMix();
        assert.equal(weatherMix(null, mix), mix);
        assert.equal(weatherMix({ kind: 'mist', next: 'mist', blend: 0.9, intensity: 0.5 }, mix).mist, 0.5);
        const sources = [state.audio.wind, ...layers.sources];
        const nodes = layers.nodes;
        await disposeAudio(state);
        assert.ok(sources.every((item) => 'stopped' in item && item.disconnected));
        assert.ok(nodes.every((item) => item.disconnected));
        assert.equal(state.audio, null);
        assert.doesNotThrow(() => updateAmbient(state));
    } finally {
        host.window = previousWindow;
        globalThis.fetch = previousFetch;
    }
});
