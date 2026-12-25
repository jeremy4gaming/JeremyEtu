import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { EventType } from '../../Scripts/journey/meta/events.ts';
import {
    disposeAudio,
    initAudio,
    LIMITER_GAIN_DB,
    MASTER_LEVEL,
    playSfx,
    setSound,
    setVolume,
    updateAmbient,
    updateMusic,
} from '../../Scripts/journey/runtime/audio.ts';
import { windIntensity } from '../../Scripts/journey/runtime/audio/ambience.ts';
import { MUSIC_DUCKS } from '../../Scripts/journey/runtime/audio/cues.ts';
import { stormBed, stormTension } from '../../Scripts/journey/runtime/audio/storm.ts';
import { weatherMix } from '../../Scripts/journey/runtime/audio/weather.ts';
import { createState, type JourneyLevel, type JourneySequence } from '../../Scripts/journey/runtime/state.ts';
import { createStorm } from '../../Scripts/journey/storm.ts';
import { createWeatherState, type WeatherState } from '../../Scripts/journey/weather.ts';
import { required } from '../../Scripts/shared/required.ts';
import { happened } from './support/events.ts';
import { audioRig, fakeAudio, type RigNode } from './support/fake-audio.ts';

/** A run under way in the dunes, on a fake audio graph. */
function startRun() {
    const rig = audioRig();
    using _audio = fakeAudio(rig);
    const state = createState();
    Object.assign(state, { level: { id: 'aube-des-dunes' } as JourneyLevel, playing: true, speed: 20, sound: true });
    initAudio(state);
    return {
        rig,
        state,
        audio: required(state.audio, 'audio'),
        score: required(state.scoreMusic, 'score'),
        sfx: required(state.sfx, 'sfx'),
    };
}
type RunningState = ReturnType<typeof startRun>;

const weatherOf = (weather: Partial<WeatherState>) => ({ ...createWeatherState(), intensity: 1, ...weather });

/** What each bed of the ambience is going to. */
function levelsOf({ audio }: RunningState) {
    const beds = Object.entries(audio.ambience.beds);
    return Object.fromEntries(beds.map(([name, { level }]) => [name, level.target]));
}
const audibleBeds = (run: RunningState) =>
    Object.entries(levelsOf(run))
        .filter(([, level]) => level > 0)
        .map(([name]) => name);

/** Writes down each call of a method, and still makes it. */
function spyOn<T extends object, K extends keyof T>(target: T, name: K) {
    const calls: unknown[][] = [];
    const method = target[name] as (...args: unknown[]) => unknown;
    target[name] = ((...args: unknown[]) => {
        calls.push(args);
        return method(...args);
    }) as T[K];
    return calls;
}

void test('every sound goes through its volume, the master, then a limiter that never raises the level', async () => {
    const { rig, state, audio } = startRun();
    const outputOf = (node: AudioNode | RigNode) => required((node as RigNode).outputs[0], 'output');
    const { master, music, sfx, ambient } = audio.buses;
    for (const bus of [music, sfx, ambient]) assert.equal(outputOf(bus), master);
    const limiter = outputOf(master);
    assert.equal(limiter.kind, 'compressor');
    assert.equal(outputOf(limiter), rig.context.destination);
    // The gain that Web Audio adds to such a compressor, in dB.
    assert.equal(LIMITER_GAIN_DB, 6);
    assert.ok(Math.abs(MASTER_LEVEL * 10 ** (LIMITER_GAIN_DB / 20) - 0.24) < 1e-9);

    setSound(state, false);
    assert.equal(master.gain.value, 0);
    setVolume(state, 'master', 0.5);
    assert.equal(master.gain.value, 0, 'a volume does not break the silence');
    setSound(state, true);
    assert.equal(master.gain.value, MASTER_LEVEL * 0.5);
    setVolume(state, 'music', 0.3);
    assert.equal(music.gain.value, 0.3);

    initAudio(state);
    assert.equal(state.audio, audio, 'the next run keeps it');
    await disposeAudio(state);
    assert.deepEqual([state.audio, state.scoreMusic, state.sfx], [null, null, null]);
    updateAmbient(state);
    updateMusic(state);
    playSfx(state, 'milestone');
});

void test('the wind follows the speed up to the fastest of Flow, the storm its danger', () => {
    assert.deepEqual([0, 5, 52, 80].map(windIntensity), [0, 0, 1, 1]);
    const [far, near, over] = [0.3, 0.7, 1].map(stormBed) as [
        ReturnType<typeof stormBed>,
        ...ReturnType<typeof stormBed>[],
    ];
    for (const name of ['roar', 'rumble', 'tone', 'pan'] as const)
        assert.ok(far[name] < near![name] && near![name] < over![name], name);
    assert.deepEqual([stormBed(0).roar, stormBed(0).rumble], [0, 0]);

    const storm = createStorm(true);
    assert.equal(stormTension(storm), 0);
    assert.equal(stormTension({ ...storm, warn: 2 }), 1);
    assert.equal(stormTension({ ...storm, warn: 2, lastChance: true }), 2);
    assert.equal(stormTension({ ...storm, caught: true }), 2);
});

void test('two weathers mix while one gives way to the other', () => {
    const mix = weatherMix(weatherOf({ kind: 'mist', next: 'drizzle', blend: 0.25, intensity: 0.8 }));
    assert.deepEqual(
        [mix.mist, mix.drizzle, mix.heat].map((share) => Number(share.toFixed(3))),
        [0.6, 0.2, 0]
    );
    assert.ok(mix.brightness < 0.5);
    assert.deepEqual(weatherMix(null), weatherMix(createWeatherState()));
});

void test('the ambience plays the weather of the run, and hushes with it', () => {
    const run = startRun();
    const { state, score, rig } = run;
    const moods = spyOn(score, 'setMood');
    updateAmbient(state);
    assert.deepEqual(audibleBeds(run), ['wind']);
    assert.deepEqual(moods.at(-1), [0.5, 0.5]);

    state.weather = weatherOf({ kind: 'drizzle' });
    updateAmbient(state);
    assert.deepEqual(audibleBeds(run), ['wind', 'patter', 'drizzle']);
    assert.deepEqual(moods.at(-1), [0.44, 0.74]);

    state.weather = weatherOf({ kind: 'sandstorm', gust: 1 });
    state.storm.danger = 0.8;
    updateAmbient(state);
    assert.deepEqual(audibleBeds(run), ['wind', 'sand', 'roar', 'rumble']);

    const asked = () =>
        rig.nodes.reduce((sum, { gain, frequency }) => sum + gain.events.length + frequency.events.length, 0);
    const before = asked();
    for (let call = 0; call < 5; call++) updateAmbient(state);
    assert.equal(asked(), before, 'a steady weather asks for nothing');

    state.paused = true;
    updateAmbient(state);
    assert.deepEqual(audibleBeds(run), []);
});

void test('three horns when a sandstorm clears, once', () => {
    const { state, score } = startRun();
    const accents = spyOn(score, 'accent');
    for (const [kind, visibility] of [
        ['clear', 1],
        ['sandstorm', 0.5],
        ['clear', 0.6],
        ['clear', 1],
        ['clear', 1],
    ] as const) {
        state.weather = weatherOf({ kind, visibility });
        updateAmbient(state);
    }
    assert.equal(accents.length, 1);
});

void test('the score follows the run: its speed, its chain, Flow, the storm and the landscape', () => {
    const { state, score } = startRun();
    const spies = {
        intensity: spyOn(score, 'setIntensity'),
        flow: spyOn(score, 'setFlow'),
        storm: spyOn(score, 'setStorm'),
        update: spyOn(score, 'update'),
        biome: spyOn(score, 'setBiome'),
    };
    const last = () => Object.fromEntries(Object.entries(spies).map(([name, calls]) => [name, calls.at(-1)]));
    Object.assign(state, { mode: 'libre', speed: 24, grounded: true });
    updateMusic(state);
    assert.deepEqual(last(), {
        intensity: [24, 0],
        flow: [0, false],
        storm: [0, 0],
        update: [24, false, false],
        biome: undefined,
    });

    Object.assign(state.flow, { active: true, level: 2 });
    Object.assign(state.storm, { danger: 0.537, warn: 2 });
    updateMusic(state);
    assert.deepEqual(
        [last()['intensity'], last()['flow'], last()['storm']],
        [
            [24, 2],
            [2, false],
            [0.54, 1],
        ]
    );

    state.wipeout = 0.4;
    state.sound = false;
    updateMusic(state);
    assert.deepEqual(
        [last()['intensity'], last()['update']],
        [
            [0, 0],
            [24, false, true],
        ]
    );

    state.mode = 'voyage';
    state.sequence = { levelAt: () => ({ id: 'arches-de-lune' }) } as unknown as JourneySequence;
    updateMusic(state);
    assert.deepEqual([last()['flow'], last()['biome']], [[2, true], ['arches-de-lune']]);
});

void test('the board is heard on the sand, and a whirr for each turn in the air', () => {
    const { state, sfx, rig } = startRun();
    const played = spyOn(sfx, 'play');
    const spins = () => played.splice(0).flatMap(([name, params]) => (name === 'spin' ? [params] : []));
    Object.assign(state, { grounded: true, speed: 24, pumping: true });
    updateMusic(state);
    assert.deepEqual(played.splice(0), [['carve', { speed: 24, pump: true }]]);

    const fly = (rotations: readonly number[], spinDir: number) => {
        Object.assign(state, { grounded: false, spinDir });
        for (const rotation of rotations) {
            rig.tick(rig.context.currentTime + 1);
            state.airRotation = rotation;
            updateMusic(state);
        }
        return spins();
    };
    // The whirr comes a little before the end of the turn, and a turn taken back does not play it again.
    assert.deepEqual(fly([1, 5.9, 6, 6.2, 12.3, 12.1, 12.4], -1), [
        { turn: 1, back: false },
        { turn: 2, back: false },
    ]);
    state.grounded = true;
    updateMusic(state);
    played.length = 0;
    assert.deepEqual(fly([6.3], 1), [{ turn: 1, back: true }]);

    for (const change of [{ rail: {} }, { rail: null, wipeout: 0.4 }]) {
        Object.assign(state, { grounded: true }, change);
        updateMusic(state);
    }
    assert.deepEqual(played, [], 'neither on a rail nor after a fall');
});

void test('what happens in a run is heard once, until the page is left', async () => {
    const { state, sfx, score, rig } = startRun();
    const played = spyOn(sfx, 'play');
    const stings = spyOn(score, 'sting');
    const emit = <T extends EventType>(...event: Parameters<typeof happened<T>>) => {
        rig.tick(rig.context.currentTime + 2.5);
        state.events.emit(happened(...event));
        return played.splice(0);
    };
    assert.deepEqual(emit('flow:start'), [['flowStart']]);
    assert.deepEqual(stings, [['flow']]);
    assert.deepEqual(emit('flow:end', { reason: 'timeout' }), [['flowEnd']]);
    assert.deepEqual(emit('flow:end', { reason: 'wipeout' }), []);
    assert.deepEqual(emit('storm:warn', { level: 0 }), []);
    assert.deepEqual(emit('storm:warn', { level: 2 }), [['stormWarn', { level: 2 }]]);
    assert.deepEqual(emit('storm:warn', { level: 2, lastChance: true }), [['stormWarn', { level: 3 }]]);
    assert.deepEqual(emit('storm:caught'), [['stormCaught']]);
    assert.deepEqual(emit('gap:clear', { width: 9.5, close: true }), [['gapClear', { width: 9.5, close: true }]]);
    assert.deepEqual(emit('obstacle:clear', { close: false }), []);
    assert.deepEqual(emit('obstacle:clear', { close: true }), [['closeCall']]);
    state.volumes.sfx = 0;
    assert.deepEqual(emit('storm:caught'), []);
    state.volumes.sfx = 1;
    await disposeAudio(state);
    assert.deepEqual(emit('storm:caught'), []);
});

void test('the score dips only for a rare moment that is really heard', () => {
    const { state, score, rig } = startRun();
    const ducks = spyOn(score, 'duck');
    playSfx(state, 'jump', { charge: 1 });
    playSfx(state, 'milestone');
    assert.deepEqual(ducks, []);
    playSfx(state, 'wipeout', { cause: null });
    playSfx(state, 'wipeout', { cause: null });
    const { db, hold } = required(MUSIC_DUCKS.wipeout, 'duck');
    assert.deepEqual(ducks, [[db, hold]], 'the second one comes too soon to be played');
    rig.tick(20);
    state.sound = false;
    playSfx(state, 'act');
    assert.equal(ducks.length, 1);
});
