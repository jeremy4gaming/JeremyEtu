import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LIMITER, LIMITER_MAKEUP_DB, MUSIC_DUCKS } from '../../Scripts/journey/runtime/Audio.ts';
import { compressorCurve, makeupDb } from './journey-audio-levels.ts';
import type { ParamEvent } from './journey-audio-levels.ts';
import { required } from '../../Scripts/shared/required.ts';
import {
    initAudio,
    disposeAudio,
    musicAccent,
    musicSting,
    playSfx,
    setSound,
    setVolume,
    stub,
    updateAmbient,
    withAudio,
    audioRig,
    host,
} from './journey-music-rig.ts';
import { run } from './journey-music-score.ts';

const eventValue = (events: readonly ParamEvent[], index: number, field: 1 | 2) =>
    required(required(events[index], `events[${index}]`)[field], `events[${index}][${field}]`);

void test('master limiter: created once, transparent below its threshold, keeps mute/volume, disposed', async () => {
    const state = stub({
        sound: true,
        volumes: { master: 1, music: 1, sfx: 1, ambient: 0.35 },
        level: { id: 'aube-des-dunes' },
        playing: false,
        paused: false,
        speed: 7,
        weather: null,
    });
    await withAudio(state, async (rig) => {
        const { master, limiter } = state.audio;
        assert.ok(limiter);
        assert.equal(limiter.kind, 'compressor');
        assert.equal(master.to, limiter);
        assert.equal(limiter.to, rig.context.destination);
        for (const name of ['threshold', 'knee', 'ratio', 'attack', 'release'] as const)
            assert.equal(limiter[name].value, LIMITER[name]);
        // Spec makeup (hard knee): (1 / curve(1))^0.6 = exactly +6 dB, compensated on the master.
        assert.ok(Math.abs(LIMITER_MAKEUP_DB - makeupDb(LIMITER.threshold, LIMITER.knee, LIMITER.ratio)) < 1e-9);
        assert.ok(Math.abs(LIMITER_MAKEUP_DB - 6) < 1e-9);
        const trim = 10 ** (-LIMITER_MAKEUP_DB / 20);
        assert.ok(Math.abs(master.gain.value - 0.24 * trim) < 1e-12);
        const out = (old: number) =>
            compressorCurve(old - LIMITER_MAKEUP_DB, LIMITER.threshold, LIMITER.knee, LIMITER.ratio) +
            LIMITER_MAKEUP_DB;
        for (const old of [-60, -30, -17, -6.5]) assert.ok(Math.abs(out(old) - old) < 1e-9, `identity at ${old} dBFS`);
        for (const old of [-3, 0, 6, 12]) assert.ok(out(old) < old && out(old) <= -2, `held under -2 dBFS at ${old}`);
        // Mute and volume still act on the master in front of the limiter.
        setSound(state, false);
        assert.equal(master.gain.value, 0);
        setSound(state, true);
        setVolume(state, 'master', 0.5);
        assert.ok(Math.abs(master.gain.value - 0.24 * trim * 0.5) < 1e-12);
        initAudio(state);
        assert.equal(state.audio.limiter, limiter, 'a second Start reuses the graph');
        await disposeAudio(state);
        assert.ok(master.disconnected && limiter.disconnected);
    });
    // If the limiter cannot be built, the master keeps the old direct route and level.
    const plain = stub({
        sound: true,
        volumes: { master: 1, music: 1, sfx: 1, ambient: 0.35 },
        level: null,
        playing: false,
    });
    const rig = audioRig();
    const { context } = rig;
    const create = context.createDynamicsCompressor;
    let calls = 0;
    context.createDynamicsCompressor = () => {
        if (calls++ === 0) throw Error('unsupported');
        return create();
    };
    context.resume = async () => {};
    context.close = async () => {};
    const previousWindow = host.window;
    host.window = {
        AudioContext: function AudioContext() {
            return context;
        },
    };
    try {
        initAudio(plain);
        assert.equal(plain.audio.limiter, null);
        assert.equal(plain.audio.master.to, context.destination);
        assert.equal(plain.audio.master.gain.value, 0.24);
        setVolume(plain, 'master', 0.5);
        assert.equal(plain.audio.master.gain.value, 0.12);
        await disposeAudio(plain);
    } finally {
        host.window = previousWindow;
    }
});

void test('music duck: short, clamped, deepest wins, never while stopped, paused or muted; reset by pause', () => {
    const rig = audioRig();
    const { music, context } = rig;
    const bus = rig.nodes.find((item) => item.kind === 'gain');
    assert.ok(bus);
    assert.equal(bus.gain.value, 0.76);
    assert.equal(music.duck(-3, 0.4), false, 'not running');
    music.start();
    run(rig, 11);
    const before = bus.gain.events.length;
    assert.equal(music.duck(-3, 0.45), true);
    const added = bus.gain.events.slice(before);
    assert.deepEqual(
        added.map(([kind]) => kind),
        ['cancel', 'set', 'target', 'target']
    );
    assert.ok(
        Math.abs(eventValue(added, 2, 1) - 0.76 * 10 ** (-3 / 20)) < 1e-12 &&
            eventValue(added, 2, 2) === context.currentTime
    );
    assert.ok(
        eventValue(added, 3, 1) === 0.76 && Math.abs(eventValue(added, 3, 2) - (context.currentTime + 0.45)) < 1e-12
    );
    // Overlap: a shallower, longer duck keeps -3 dB and extends the end.
    context.currentTime += 0.2;
    music.duck(-2, 0.8);
    let last = bus.gain.events.slice(-2);
    assert.ok(Math.abs(eventValue(last, 0, 1) - 0.76 * 10 ** (-3 / 20)) < 1e-12);
    assert.ok(Math.abs(eventValue(last, 1, 2) - (context.currentTime + 0.8)) < 1e-12);
    // Clamps: never deeper than -4 dB, never longer than 2 s; 0 dB or garbage is a no-op.
    context.currentTime += 10;
    music.duck(-12, 30);
    last = bus.gain.events.slice(-2);
    assert.ok(Math.abs(eventValue(last, 0, 1) - 0.76 * 10 ** (-4 / 20)) < 1e-12);
    assert.ok(Math.abs(eventValue(last, 1, 2) - (context.currentTime + 2)) < 1e-12);
    const count = bus.gain.events.length;
    assert.equal(music.duck(0, 1), false);
    assert.equal(music.duck(NaN, 1), false);
    assert.equal(music.duck('x' as unknown as number), false);
    assert.equal(bus.gain.events.length, count);
    // Pause cancels and silences the bus; resume restores the full level (no stuck duck).
    context.currentTime += 5;
    run(rig, context.currentTime + 0.5);
    music.duck(-3, 1);
    music.pause();
    assert.equal(music.duck(-3, 1), false, 'paused');
    music.resume();
    assert.deepEqual(required(bus.gain.events.at(-1), 'last bus event').slice(0, 2), ['target', 0.76]);
    run(rig, context.currentTime + 0.5, null, true);
    assert.equal(music.duck(-3, 1), false, 'muted');
    run(rig, context.currentTime + 0.5);
    assert.equal(music.duck(-3, 1), true);
    music.stop();
    assert.equal(music.duck(-3, 1), false, 'stopped');
    assert.deepEqual(required(bus.gain.events.at(-1), 'last bus event').slice(0, 2), ['target', 0]);
    music.dispose();
});

void test('playSfx ducks the score only for wipeout, act, rareEvent and the storm catch when the cue really plays', async () => {
    const state = stub({
        sound: true,
        volumes: { master: 1, music: 1, sfx: 1, ambient: 0.35 },
        level: { id: 'aube-des-dunes' },
        playing: true,
        paused: false,
        speed: 14,
        weather: null,
    });
    await withAudio(state, async (rig) => {
        state.scoreMusic.start();
        const ducks: [number | undefined, number | undefined][] = [];
        const duck = state.scoreMusic.duck;
        state.scoreMusic.duck = (db?: number, hold?: number) => {
            ducks.push([db, hold]);
            return duck(db, hold);
        };
        assert.deepEqual(Object.keys(MUSIC_DUCKS).sort(), ['act', 'rareEvent', 'stormCaught', 'wipeout']);
        for (const [db, hold] of Object.values(MUSIC_DUCKS)) assert.ok(db >= -4 && db <= -2 && hold > 0 && hold <= 1.5);
        for (const name of [
            'pickup',
            'jump',
            'landClean',
            'comboBank',
            'grindJoint',
            'milestone',
            'glideOpen',
            'spin',
            'boost',
            'chain',
            'closeCall',
            'gapClear',
            'rockHit',
            'flowStart',
            'stormWarn',
        ])
            playSfx(state, name);
        assert.equal(ducks.length, 0, 'frequent and ordinary cues never duck');
        playSfx(state, 'wipeout');
        playSfx(state, 'wipeout'); // rate-limited: the cue does not play, so no second duck
        assert.deepEqual(ducks, [[-3, 0.45]]);
        rig.context.currentTime += 3;
        playSfx(state, 'act');
        playSfx(state, 'rareEvent', { kind: 'cranes' });
        assert.deepEqual(ducks.slice(1), [
            [-2, 0.8],
            [-3, 1.2],
        ]);
        rig.context.currentTime += 5;
        state.volumes.music = 0;
        playSfx(state, 'wipeout');
        state.volumes.music = 1;
        state.volumes.sfx = 0;
        rig.context.currentTime += 5;
        playSfx(state, 'wipeout');
        state.volumes.sfx = 1;
        state.sound = false;
        rig.context.currentTime += 5;
        playSfx(state, 'wipeout');
        assert.equal(ducks.length, 3, 'no duck without music, without SFX or with sound off');
        await disposeAudio(state);
    });
});

void test('title and menus: after a run nothing plays but the intended tails; the wing loop hushes', async () => {
    const state = stub({
        sound: true,
        volumes: { master: 1, music: 1, sfx: 1, ambient: 0.35 },
        level: { id: 'aube-des-dunes' },
        playing: true,
        paused: false,
        speed: 20,
        weather: { kind: 'sandstorm', intensity: 1, gust: 1 },
    });
    await withAudio(state, async (rig) => {
        state.scoreMusic.start();
        run({ ...rig, music: state.scoreMusic }, 11);
        updateAmbient(state);
        playSfx(state, 'glideLoop', { lift: 0.6 });
        assert.equal(state.sfx.stats().gliding, true);
        // End of run -> menu (Journey.razor.js endRun order).
        state.playing = false;
        state.scoreMusic.stop();
        updateAmbient(state);
        const layers = state.audio.weather;
        for (const name of ['windLevel', 'patter', 'drizzle', 'storm', 'mist', 'heat'] as const)
            assert.equal(layers[name].param.value, 0, name);
        assert.equal(state.sfx.stats().gliding, false, 'the wing loop fades without a fold cue');
        assert.deepEqual(state.scoreMusic.getMood(), { brightness: 0.5, density: 0.5 });
        // Score reactions are no-ops on the menu.
        const before = rig.nodes.length;
        musicAccent(state);
        musicSting(state, 'comboBank');
        musicSting(state, 'wipeout');
        assert.equal(state.scoreMusic.duck(-3, 1), false);
        state.scoreMusic.update(20, false, false);
        assert.equal(rig.nodes.length, before, 'no score voice on the menu');
        // UI clicks (intended) still play.
        playSfx(state, 'uiClick');
        assert.ok(rig.nodes.length > before);
        await disposeAudio(state);
    });
});
