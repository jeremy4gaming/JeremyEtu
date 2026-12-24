import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { applyVolumes, closeAudio, openBus, playSfx, scheduleMusicBeat } from '../../Scripts/immersive/sound.ts';
import type { SfxKind } from '../../Scripts/immersive/sound.ts';
import { themeOf } from '../../Scripts/immersive/themes.ts';
import { levels } from '../../tools/courses.ts';

/** Refuses what a browser refuses: a value that is not a number, and a ramp down to zero. */
class Param {
    #value = 1;
    get value() {
        return this.#value;
    }
    set value(value: number) {
        assert.ok(Number.isFinite(value));
        this.#value = value;
    }
    setValueAtTime(value: number, time: number) {
        assert.ok(time >= 0);
        this.value = value;
    }
    exponentialRampToValueAtTime(value: number, time: number) {
        assert.ok(value > 0);
        this.setValueAtTime(value, time);
    }
}

const played: { from: number; to: number }[] = [];
const gains: Param[] = [];

const node = () => {
    const params = ['gain', 'frequency', 'detune', 'Q', 'pan', 'threshold', 'knee', 'ratio', 'attack', 'release'];
    let from = 0;
    return {
        ...Object.fromEntries(params.map((name) => [name, new Param()])),
        connect: (next: unknown) => next,
        start: (time: number) => (from = time),
        stop: (to: number) => played.push({ from, to }),
    };
};

class FakeAudioContext {
    state = 'running';
    currentTime = 3;
    sampleRate = 8000;
    createOscillator = node;
    createBiquadFilter = node;
    createStereoPanner = node;
    createBufferSource = node;
    createDynamicsCompressor = node;
    createGain() {
        const created = node() as ReturnType<typeof node> & { gain: Param };
        gains.push(created.gain);
        return created;
    }
    createBuffer = (_channels: number, length: number) => ({ getChannelData: () => new Float32Array(length) });
    async resume() {
        this.state = 'running';
    }
    async close() {
        this.state = 'closed';
    }
}

const settings = { soundEnabled: true, musicVolume: 0.4, sfxVolume: 0.7 };

beforeEach(() => {
    Object.assign(globalThis, { AudioContext: FakeAudioContext });
    played.length = 0;
    gains.length = 0;
});
afterEach(closeAudio);

void test('the music of every course plays one beat after the other, always ahead of the clock', () => {
    for (const { metadata } of levels) {
        const { music } = themeOf(metadata.theme);
        const bus = openBus(settings, 'music');
        assert.ok(bus);
        const cursor = { beat: 0, nextBeatTime: 0 };
        for (let beat = 0; beat < 64; beat++) {
            played.length = 0;
            const due = Math.max(cursor.nextBeatTime, bus.context.currentTime + 0.04);
            scheduleMusicBeat(bus, cursor, music);
            assert.ok(played.length > 0, `${metadata.id}: silent beat ${beat}`);
            for (const { from, to } of played) assert.ok(from >= due && to > from, `${metadata.id}: beat ${beat}`);
        }
        assert.equal(cursor.beat, 64);
        assert.ok(Math.abs(cursor.nextBeatTime - (3.04 + (64 * 60) / music.tempo)) < 1e-9, metadata.id);
    }
});

void test('every effect is heard at once, and has ended within a second', () => {
    const kinds: SfxKind[] = ['start', 'jump', 'pad', 'ring', 'coin', 'bigCoin', 'portal', 'death', 'win'];
    for (const kind of kinds) {
        played.length = 0;
        playSfx(settings, kind, themeOf('Neon').music);
        assert.equal(Math.min(...played.map(({ from }) => from)), 3, kind);
        assert.ok(Math.max(...played.map(({ to }) => to)) < 4, kind);
    }
});

void test('without sound, nothing is created; with it, each volume has its own bus', () => {
    assert.equal(openBus({ ...settings, soundEnabled: false }, 'sfx'), null);
    assert.equal(gains.length, 0);
    openBus(settings, 'music');
    const buses = gains.slice(-2);
    assert.deepEqual(
        buses.map(({ value }) => value),
        [0.4, 0.7]
    );
    applyVolumes({ ...settings, soundEnabled: false });
    assert.deepEqual(
        buses.map(({ value }) => value),
        [0, 0]
    );
});
