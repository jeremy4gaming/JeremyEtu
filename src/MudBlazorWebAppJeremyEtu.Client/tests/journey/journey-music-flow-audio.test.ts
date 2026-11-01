import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCombo } from '../../Scripts/journey/Combo.ts';
import { createEventBus } from '../../Scripts/journey/meta/Events.ts';
import { SPIN_LEAD, STORM_AUDIO, WIND_SPEED, stormAudio, windIntensity } from '../../Scripts/journey/runtime/Audio.ts';
import type { StormInput } from '../../Scripts/journey/runtime/Audio.ts';
import { attachAudioEvents, disposeAudio, stub, updateAmbient, updateMusic, withAudio } from './journey-music-rig.ts';
import { required } from '../../Scripts/shared/required.ts';

void test('Flow V4 audio mapping: storm bed monotonic in danger, silent in Zen and Voyage; wind scales to 52 u/s', () => {
    let previous: ReturnType<typeof stormAudio> | null = null;
    for (let danger = 0; danger <= 1.0001; danger += 0.05) {
        const mix = stormAudio({ enabled: true, danger, warn: 0 }, 'libre');
        if (previous) {
            assert.ok(mix.roar >= previous.roar && mix.rumble >= previous.rumble, 'louder as it approaches');
            assert.ok(mix.tone > previous.tone, 'the low-pass opens as it approaches');
            assert.ok(mix.pan > previous.pan && mix.pan <= STORM_AUDIO.panNear, 'from behind-left toward the rider');
        }
        previous = mix;
    }
    assert.ok(previous);
    assert.ok(Math.abs(previous.tone - STORM_AUDIO.toneNear) < 1e-6);
    const silent: [unknown, string][] = [
        [{ enabled: true, danger: 1 }, 'zen'],
        [{ enabled: true, danger: 1 }, 'voyage'],
        [{ enabled: false, danger: 1 }, 'libre'],
        [null, 'libre'],
        [7, 'libre'],
        [{ enabled: true, danger: NaN }, 'libre'],
    ];
    for (const [storm, mode] of silent) {
        const mix = stormAudio(storm as StormInput | null, mode);
        assert.ok(mix.roar === 0 && mix.rumble === 0 && mix.tension === 0, `${mode} ${JSON.stringify(storm)}`);
    }
    assert.equal(stormAudio({ enabled: true, danger: 0.2, caught: true }, 'libre').danger, 1);
    assert.deepEqual(
        (
            [
                [0, false],
                [1, false],
                [2, false],
                [2, true],
                [0, true],
            ] as const
        ).map(([warn, lastChance]) => stormAudio({ enabled: true, danger: 0.9, warn, lastChance }, 'libre').tension),
        [0, 0, 1, 2, 2]
    );
    const out = stormAudio(null, 'libre');
    assert.equal(stormAudio({ enabled: true, danger: 0.5 }, 'libre', out), out, 'reuses its output');
    // Wind: linear 5..52 (the Flow maximum), monotonic, no longer saturating at the old 28 cap.
    assert.equal(windIntensity(WIND_SPEED.min), 0);
    assert.equal(windIntensity(52), 1);
    assert.equal(windIntensity(80), 1);
    assert.ok(windIntensity(40) > windIntensity(28) + 0.2 && windIntensity(28) > 0.45 && windIntensity(28) < 0.55);
    assert.equal(windIntensity(NaN), 0);
});

void test('Flow V4 storm ambience: roar and rumble follow the danger on the ambient bus, fade when not live, disposed', async () => {
    const state = stub({
        sound: true,
        volumes: { master: 1, music: 1, sfx: 1, ambient: 0.35 },
        level: { id: 'aube-des-dunes' },
        playing: true,
        paused: false,
        speed: 20,
        weather: null,
        mode: 'libre',
        storm: { enabled: true, danger: 0.3, warn: 0, lastChance: false, caught: false },
    });
    await withAudio(state, async (rig) => {
        const layers = state.audio.weather;
        const levels: [number, number, number][] = [];
        for (const danger of [0.3, 0.6, 0.9]) {
            state.storm.danger = danger;
            rig.context.currentTime += 1;
            updateAmbient(state);
            levels.push([layers.roar.param.value, layers.rumble.param.value, layers.roarTone.param.value]);
        }
        for (let index = 1; index < levels.length; index++) {
            const [roar, rumble, tone] = required(levels[index], 'levels[index]');
            const [previousRoar, previousRumble, previousTone] = required(levels[index - 1], 'levels[index - 1]');
            assert.ok(roar > previousRoar && rumble > previousRumble && tone > previousTone);
        }
        state.mode = 'zen';
        rig.context.currentTime += 1;
        updateAmbient(state);
        assert.equal(layers.roar.param.value, 0, 'Zen has no storm');
        state.mode = 'libre';
        state.paused = true;
        updateAmbient(state);
        assert.equal(layers.roar.param.value, 0);
        assert.equal(layers.rumble.param.value, 0);
        const nodes = [...layers.nodes];
        await disposeAudio(state);
        assert.ok(nodes.every((item) => item.disconnected));
    });
});

void test('Flow V4 events: flow, storm, chasm and near-miss cues come from the event bus, once, and detach on dispose', async () => {
    const events = createEventBus();
    const state = stub({
        sound: true,
        volumes: { master: 1, music: 1, sfx: 1, ambient: 0.35 },
        level: { id: 'aube-des-dunes' },
        playing: true,
        paused: false,
        speed: 20,
        weather: null,
        mode: 'libre',
        events,
    });
    await withAudio(state, async (rig) => {
        state.scoreMusic.start();
        const cues: (string | [string, object])[] = [];
        const play = state.sfx.play;
        state.sfx.play = (name, params) => {
            cues.push(params === undefined ? name : [name, { ...(params as object) }]);
            return play(name, params);
        };
        const stings: string[] = [];
        const sting = state.scoreMusic.sting;
        state.scoreMusic.sting = (kind) => {
            stings.push(kind);
            return sting(kind);
        };
        assert.equal(attachAudioEvents(state), false, 'already attached by initAudio');
        const emit = (type: string, payload: object) => {
            rig.context.currentTime += 2.5;
            events.emit(type, { t: 0, x: 0, ...payload });
        };
        emit('flow:start', { level: 1, trigger: 'gauge', count: 1, multiplier: 2 });
        emit('flow:end', { reason: 'timeout', seconds: 8, count: 1 });
        emit('flow:end', { reason: 'wipeout', seconds: 3, count: 2 });
        emit('storm:warn', { level: 0, gap: 90, danger: 0.25, lastChance: false });
        emit('storm:warn', { level: 1, gap: 60, danger: 0.5, lastChance: false });
        emit('storm:warn', { level: 2, gap: 20, danger: 0.83, lastChance: false });
        emit('storm:warn', { level: 2, gap: 10, danger: 0.92, lastChance: true });
        emit('gap:clear', { gapId: 3, width: 9.5, close: false, margin: 2 });
        emit('gap:clear', { gapId: 4, width: 6, close: true, margin: 0.3 });
        emit('obstacle:clear', { kind: 'rock', method: 'jump', close: false, margin: 1 });
        emit('obstacle:clear', { kind: 'rock', method: 'jump', close: true, margin: 0.2 });
        emit('storm:caught', { seconds: 200, distance: 4000 });
        assert.deepEqual(cues, [
            ['flowStart', { level: 1 }],
            'flowEnd',
            ['stormWarn', { level: 1 }],
            ['stormWarn', { level: 2 }],
            ['stormWarn', { level: 3 }],
            ['gapClear', { close: false, width: 9.5 }],
            ['gapClear', { close: true, width: 6 }],
            'closeCall',
            'stormCaught',
        ]);
        assert.deepEqual(stings, ['flow']);
        // Zen never plays Flow cues (and Flow is disabled there anyway).
        state.mode = 'zen';
        emit('flow:start', { level: 1, trigger: 'gauge', count: 1, multiplier: 2 });
        assert.equal(cues.length, 9);
        // Sound off / SFX at 0: nothing.
        state.mode = 'libre';
        state.volumes.sfx = 0;
        emit('storm:caught', { seconds: 1, distance: 1 });
        assert.equal(cues.length, 9);
        state.volumes.sfx = 1;
        const listeners = events.listenerCount();
        assert.equal(listeners, 6);
        await disposeAudio(state);
        assert.equal(events.listenerCount(), 0, 'detached');
        assert.doesNotThrow(() => emit('storm:caught', { seconds: 1, distance: 1 }));
    });
});

void test('Flow V4 per frame: carve on sand, hushed in the air; a whirr per turn; Flow and storm reach the score; Zen stays calm', () => {
    const calls: { flow: [number, boolean][]; storm: [number, number][]; intensity: number[] } = {
        flow: [],
        storm: [],
        intensity: [],
    };
    const score = {
        transitionTo() {},
        update() {},
        setIntensity: (value: number) => calls.intensity.push(value),
        setFlow: (level: number, gentle: boolean) => calls.flow.push([level, gentle]),
        setStorm: (danger: number, tension: number) => calls.storm.push([danger, tension]),
    };
    const played: [string, object][] = [];
    const hushed: string[] = [];
    const sfx = {
        setBiome() {},
        play: (name: string, params?: object) => {
            played.push([name, { ...(params as object) }]);
            return true;
        },
        hush: (name: string) => hushed.push(name),
    };
    const state = stub({
        scoreMusic: score,
        sfx,
        audio: {},
        sequence: null,
        x: 0,
        speed: 24,
        grounded: true,
        pumping: true,
        rail: null,
        wing: false,
        airRotation: 0,
        spinDir: 0,
        sound: true,
        volumes: { music: 1, sfx: 1 },
        wipeout: 0,
        combo: createCombo(),
        musicIntensity: 0,
        playing: true,
        paused: false,
        mode: 'libre',
        flow: { active: true, level: 2 },
        storm: { enabled: true, danger: 0.537, warn: 2, lastChance: false },
    });
    const carveParams: (object | undefined)[] = [];
    sfx.play = (name: string, params?: object) => {
        played.push([name, { ...(params as object) }]);
        if (name === 'carve') carveParams.push(params);
        return true;
    };
    updateMusic(state);
    assert.deepEqual(played[0], ['carve', { speed: 24, pump: 1 }]);
    assert.deepEqual(calls.flow.at(-1), [2, false]);
    assert.deepEqual(calls.storm.at(-1), [0.54, 1], 'danger quantized to 0.02, warn 2 = ostinato');
    assert.equal(calls.intensity.at(-1), 2, 'Flow brings the bright layer');
    updateMusic(state);
    assert.equal(carveParams[0], carveParams[1], 'one reused params object');
    // Take-off: the carve hushes once, then one whirr per turn (front, then a back flip next air).
    state.grounded = false;
    state.pumping = false;
    updateMusic(state);
    updateMusic(state);
    assert.deepEqual(hushed, ['carve']);
    const spins = () => played.filter(([name]) => name === 'spin').map(([, params]) => params);
    for (const rotation of [1, 3, 6.0, 6.2, 9, 12.3, 12.1, 12.4, 18.6]) {
        state.airRotation = rotation;
        state.spinDir = -1;
        updateMusic(state);
    }
    assert.deepEqual(spins(), [
        { turn: 1, back: false },
        { turn: 2, back: false },
        { turn: 3, back: false },
    ]);
    assert.ok(Math.PI * 2 - SPIN_LEAD < 6.0, 'the whirr leads the completed turn');
    state.grounded = true;
    updateMusic(state);
    state.grounded = false;
    state.spinDir = 1;
    state.airRotation = 6.3;
    updateMusic(state);
    assert.deepEqual(spins().at(-1), { turn: 1, back: true });
    // Rails, wing and recovery: no carve.
    const count = played.length;
    state.grounded = true;
    state.rail = {};
    updateMusic(state);
    state.rail = null;
    state.wipeout = 0.4;
    updateMusic(state);
    assert.equal(played.slice(count).filter(([name]) => name === 'carve').length, 0);
    // Voyage: gentle Flow, no storm. Zen: neither, even with stale state.
    state.wipeout = 0;
    state.mode = 'voyage';
    updateMusic(state);
    assert.deepEqual(calls.flow.at(-1), [2, true]);
    assert.deepEqual(calls.storm.at(-1), [0, 0]);
    state.mode = 'zen';
    updateMusic(state);
    assert.deepEqual(calls.flow.at(-1), [0, false]);
    assert.deepEqual(calls.storm.at(-1), [0, 0]);
    // Sound off: no carve, no whirr.
    state.mode = 'libre';
    state.sound = false;
    const quiet = played.length;
    updateMusic(state);
    state.grounded = false;
    state.airRotation = 20;
    updateMusic(state);
    assert.equal(played.length, quiet);
});
