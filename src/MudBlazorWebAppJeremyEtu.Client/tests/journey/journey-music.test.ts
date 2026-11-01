import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import {
    THEMES,
    INTENSITY,
    MIN_DWELL_STEPS,
    FALL_GRACE_STEPS,
    scoreAt,
    intensityLevel,
    createMusic,
    inSampleRange,
    stingLift,
    INTENSITY_SPEED,
    FLOW_LEVELS,
    flowShape,
    stormShape,
    STORM_SHAPE,
} from '../../Scripts/journey/Music.ts';
import { SAMPLE_NOTES, nearestSample } from '../../Scripts/journey/InstrumentSamples.ts';
import {
    updateMusic as updateMusicOn,
    musicResolve as musicResolveOn,
    initAudio as initAudioOn,
    updateAmbient as updateAmbientOn,
    disposeAudio as disposeAudioOn,
    weatherMix,
    createWeatherMix,
    playSfx as playSfxOn,
    musicSting as musicStingOn,
    musicAccent as musicAccentOn,
    setSound as setSoundOn,
    setVolume as setVolumeOn,
    LIMITER,
    LIMITER_MAKEUP_DB,
    MUSIC_DUCKS,
    stormAudio,
    windIntensity,
    STORM_AUDIO,
    WIND_SPEED,
    attachAudioEvents as attachAudioEventsOn,
    SPIN_LEAD,
} from '../../Scripts/journey/runtime/Audio.ts';
import { createEventBus } from '../../Scripts/journey/meta/Events.ts';
import { musicLevels, ambientLevels, compressorCurve, makeupDb } from './journey-audio-levels.ts';
import { createCombo } from '../../Scripts/journey/Combo.ts';
import type { createSfx } from '../../Scripts/journey/Sfx.ts';
import type { AudioState, StormInput } from '../../Scripts/journey/runtime/Audio.ts';
import type { SwitchHook, Theme } from '../../Scripts/journey/Music.ts';
import type { ParamEvent, Volumes } from './journey-audio-levels.ts';

void test('each biome has a distinct, pitched theme with playable phrasing', () => {
    const themes = Object.values(THEMES);
    assert.equal(themes.length, 5);
    for (const theme of themes) {
        assert.equal(theme.chords.length, 8);
        assert.equal(theme.melody.length, 32);
        assert.equal(theme.answer.length, 32);
        assert.ok(theme.melody.some((note) => note === null));
        assert.equal(theme.bass.length, 8);
        assert.equal(theme.offbeat.length, 4);
        for (let step = 0; step < 64; step++) {
            const event = scoreAt(theme, step, 11);
            assert.ok(event.note === null || Number.isFinite(event.note));
            assert.ok(Number.isFinite(event.bassNote));
            assert.ok(event.chord.includes(event.rhythmNote));
            assert.ok(event.pulse > 0);
        }
    }
    assert.notDeepEqual(themes[0].melody, themes[1].melody);
    assert.notDeepEqual(themes[1].melody, themes[2].melody);
    for (const [index, theme] of themes.entries()) {
        for (const other of themes.slice(index + 1)) {
            assert.notDeepEqual(theme.melody, other.melody);
            assert.notDeepEqual(theme.answer, other.answer);
            assert.notDeepEqual(theme.chords, other.chords);
        }
    }
    assert.equal(
        new Set(themes.map((theme) => `${theme.lead}/${theme.counter}`)).size,
        themes.length,
        'distinct lead/counter pairs'
    );
    assert.equal(new Set(themes.map((theme) => theme.tempo)).size, themes.length, 'distinct tempi');
});

void test('arches-de-lune: an original A-minor theme, in key and within the recorded ranges', () => {
    const theme = THEMES['arches-de-lune'];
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
    const flourish = theme.chords[7].slice(2).map((note) => note + 12);
    assert.ok(flourish.includes(68), 'E major flourish carries the G# leading tone');
    const lead: number[] = [];
    const ranges: [string, number | null][] = [];
    for (let step = 0; step < 64; step++) {
        const event = scoreAt(theme, step, 11);
        const { chord, beat, note } = event;
        const bar = event.bar % 8;
        if (note !== null) {
            lead.push(note);
            // G# only over the dominant, where it resolves to A; otherwise natural minor.
            assert.ok((bar === 7 ? HARMONIC : A_MINOR).has(note % 12), `lead ${note} at step ${step}`);
            // The Am/Dm thirds use the existing minor-third correction.
            if ([0, 4, 6].includes(bar))
                assert.notEqual((note - chord[0]) % 12, 4, 'no major third over a minor chord');
        }
        for (const pitch of [event.bassNote, event.rhythmNote, event.arpeggio, event.descant, event.fill]) {
            assert.ok(pitch === null || HARMONIC.has(pitch % 12));
        }
        ranges.push(
            [theme.lead, note],
            ['harp', event.rhythmNote],
            ['harp', event.rhythmNote + 12],
            ['harp', event.arpeggio],
            ['strings', event.descant],
            [theme.counter, event.fill]
        );
        if (beat === 0) {
            for (const pad of chord.slice(2)) ranges.push(['strings', pad], ['horn', pad + 12]); // pads, accent()
            ranges.push(['cello', chord[0]]);
            // comboBank sting (with its octave lift) and wipeout sigh.
            const lift = stingLift(theme.counter, chord);
            for (const tone of chord.slice(1, 5)) ranges.push([theme.counter, tone + 12 + lift], ['harp', tone]);
        }
        if (beat === 3 || beat === 7) ranges.push([theme.counter, chord[3] + 12]);
    }
    for (const pitch of flourish) ranges.push(['horn', pitch]);
    for (const [timbre, pitch] of ranges) {
        assert.ok(
            pitch === null || inSampleRange(timbre, pitch),
            `${timbre} ${pitch} needs a recorded sample within 10 semitones`
        );
    }
    // The violin lead stays above the instrument's G3 floor.
    assert.deepEqual([Math.min(...lead), Math.max(...lead)], [57, 72]);
    assert.ok(theme.melody.filter((note) => note === null).length >= 12, 'room to breathe');
});

void test('combo-bank sting moves up an octave only when the counter would leave its samples', () => {
    const arches = THEMES['arches-de-lune'];
    // Am, C, G stay put. F, Dm and E would drop below the flute's C5-10 floor.
    assert.deepEqual(
        arches.chords.map((chord) => stingLift('flute', chord)),
        [0, 12, 0, 0, 0, 12, 12, 12]
    );
    for (const theme of Object.values(THEMES)) {
        for (const chord of theme.chords) {
            const lift = stingLift(theme.counter, chord);
            assert.ok(lift === 0 || lift === 12);
            // A lift only when needed, and only to a register where every note is sampled.
            const figure = chord.slice(1, 5).map((note) => note + 12 + lift);
            if (lift) assert.ok(figure.every((note) => inSampleRange(theme.counter, note)));
            else
                assert.ok(
                    !figure.every((note) => inSampleRange(theme.counter, note + 12)) ||
                        figure.every((note) => inSampleRange(theme.counter, note))
                );
        }
    }
    assert.equal(stingLift('trumpet', THEMES['jardins-du-ciel'].chords[6]), 0, 'trumpet counters never move');
});

void test('tempo responds to travel speed without changing the harmonic phrase', () => {
    const theme = THEMES['aube-des-dunes'];
    const quiet = scoreAt(theme, 18, 7);
    const fast = scoreAt(theme, 18, 18);
    assert.equal(quiet.note, fast.note);
    assert.equal(quiet.bassNote, fast.bassNote);
    assert.deepEqual(quiet.chord, fast.chord);
    assert.ok(fast.pulse < quiet.pulse);
    assert.ok(fast.intensity > quiet.intensity);
});

void test('recorded instruments cover lead and ensemble ranges with the nearest available pitch', async () => {
    const bank = new Map<string, AudioBuffer>();
    for (const [instrument, notes] of Object.entries(SAMPLE_NOTES)) {
        for (const name of Object.keys(notes)) {
            const filename = `${instrument}-${name}.mp3`;
            const sample = await readFile(new URL(`../../wwwroot/audio/journey/${filename}`, import.meta.url));
            assert.ok(sample.length > 1000, `${filename} must contain a recorded sample`);
            bank.set(`${instrument}-${name}`, filename as unknown as AudioBuffer);
        }
    }
    assert.equal(nearestSample('horn', 73, bank)?.root, 74);
    assert.equal(nearestSample('strings', 75, bank)?.root, 76);
    assert.equal(nearestSample('trumpet', 68, bank)?.root, 70);
    assert.equal(nearestSample('flute', 78, bank)?.root, 76);
    assert.equal(nearestSample('harp', 100, bank), null);
});

interface FakeParam {
    value: number;
    events: ParamEvent[];
    setValueAtTime(value: number, time: number): void;
    linearRampToValueAtTime(value: number, time: number): void;
    exponentialRampToValueAtTime(value: number, time: number): void;
    setTargetAtTime(value: number, time: number): void;
    cancelScheduledValues(time: number): void;
}
// `to`, `started`, `stopped`, `offset` and `buffer` are only set once the code under test wires or starts the node.
interface FakeNode {
    kind: string;
    disconnected: boolean;
    ended: boolean;
    to: FakeNode;
    started: number;
    stopped: number;
    offset: number;
    buffer: { duration: number };
    onended?: () => void;
    connect(next: FakeNode): FakeNode;
    disconnect(): void;
    start?: (time: number, offset?: number) => void;
    stop?: (time: number) => void;
    gain: FakeParam;
    frequency: FakeParam;
    pan: FakeParam;
    playbackRate: FakeParam;
    delayTime: FakeParam;
    threshold: FakeParam;
    knee: FakeParam;
    ratio: FakeParam;
    attack: FakeParam;
    release: FakeParam;
}
interface FakeContext {
    currentTime: number;
    sampleRate: number;
    state: string;
    destination: FakeNode;
    createGain: () => FakeNode;
    createDynamicsCompressor: () => FakeNode;
    createDelay: () => FakeNode;
    createConvolver: () => FakeNode;
    createBuffer: (channels: number, length: number) => { duration: number; getChannelData: () => Float32Array };
    createBiquadFilter: () => FakeNode;
    createStereoPanner: () => FakeNode;
    createOscillator: () => FakeNode;
    createBufferSource: () => FakeNode;
    decodeAudioData: () => Promise<{ duration: number }>;
    resume: () => Promise<void>;
    close: () => Promise<void>;
}
interface AudioRig {
    context: FakeContext;
    music: ReturnType<typeof createMusic>;
    nodes: FakeNode[];
    sources: FakeNode[];
    tick: (time: number) => void;
}
type Music = AudioRig['music'];
interface FakeLoop extends FakeNode {
    loopStart: number;
    loopEnd: number;
}
type ChannelName =
    'windLevel' | 'windTone' | 'patter' | 'drizzle' | 'storm' | 'mist' | 'heat' | 'roar' | 'rumble' | 'roarTone';
type FakeLayers = Record<ChannelName, { param: FakeParam }> & { sources: FakeLoop[]; nodes: FakeNode[] };
interface FakeGraph {
    master: FakeNode;
    limiter: FakeNode | null;
    wind: FakeLoop;
    weather: FakeLayers;
}
type Sfx = ReturnType<typeof createSfx>;
interface StubState {
    sound: boolean;
    volumes: Partial<Volumes>;
    level: { id: string } | null;
    playing: boolean;
    paused: boolean;
    speed: number;
    weather: unknown;
    mode: string;
    storm: { enabled: boolean; danger: number; warn: number; lastChance: boolean; caught?: boolean };
    events: ReturnType<typeof createEventBus>;
    audio: FakeGraph;
    scoreMusic: Music;
    sfx: Sfx;
    sequence: { levelAt: (x: number) => { id: string } } | null;
    x: number;
    grounded: boolean;
    pumping: boolean;
    rail: object | null;
    wing: boolean;
    airRotation: number;
    spinDir: number;
    wipeout: number;
    combo: ReturnType<typeof createCombo>;
    musicIntensity: number;
    flow: { active: boolean; level: number };
}
const stub = (init: object) => init as unknown as StubState;
const onAudio =
    <A extends unknown[], R>(fn: (state: AudioState, ...args: A) => R) =>
    (state: Partial<StubState>, ...args: A): R =>
        fn(state as unknown as AudioState, ...args);
const updateMusic = onAudio(updateMusicOn);
const musicResolve = onAudio(musicResolveOn);
const initAudio = onAudio(initAudioOn);
const updateAmbient = onAudio(updateAmbientOn);
const disposeAudio = onAudio(disposeAudioOn);
const playSfx = onAudio(playSfxOn);
const musicSting = onAudio(musicStingOn);
const musicAccent = onAudio(musicAccentOn);
const setSound = onAudio(setSoundOn);
const setVolume = onAudio(setVolumeOn);
const attachAudioEvents = onAudio(attachAudioEventsOn);
const host = globalThis as unknown as { window: unknown; fetch: unknown };

function audioRig(sampled = false, biome?: string): AudioRig {
    const nodes: FakeNode[] = [];
    const sources: FakeNode[] = [];
    const param = (): FakeParam => ({
        value: 0,
        events: [],
        setValueAtTime(value, time) {
            this.events.push(['set', value, time]);
            this.value = value;
        },
        linearRampToValueAtTime(value, time) {
            this.events.push(['linear', value, time]);
            this.value = value;
        },
        exponentialRampToValueAtTime(value, time) {
            this.events.push(['exponential', value, time]);
            this.value = value;
        },
        setTargetAtTime(value, time) {
            this.events.push(['target', value, time]);
            this.value = value;
        },
        cancelScheduledValues(time) {
            this.events.push(['cancel', time]);
        },
    });
    const node = (kind: string): FakeNode => {
        const result = {
            kind,
            disconnected: false,
            connect(next: FakeNode) {
                this.to = next;
                return next;
            },
            disconnect() {
                this.disconnected = true;
            },
            gain: param(),
            frequency: param(),
            pan: param(),
            playbackRate: param(),
            delayTime: param(),
            threshold: param(),
            knee: param(),
            ratio: param(),
            attack: param(),
            release: param(),
        } as Partial<FakeNode> as FakeNode;
        nodes.push(result);
        return result;
    };
    const source = (kind: string) => {
        const result = node(kind);
        result.start = (time: number, offset?: number) => {
            result.started = time;
            result.offset = offset as number;
            sources.push(result);
        };
        result.stop = (time: number) => {
            result.stopped = time;
        };
        return result;
    };
    const context: FakeContext = {
        currentTime: 10,
        sampleRate: 100,
        state: 'running',
        destination: node('destination'),
        createGain: () => node('gain'),
        createDynamicsCompressor: () => node('compressor'),
        createDelay: () => node('delay'),
        createConvolver: () => node('room'),
        createBuffer: (_channels: number, length: number) => ({
            duration: length / 100,
            getChannelData: () => new Float32Array(length),
        }),
        createBiquadFilter: () => node('filter'),
        createStereoPanner: () => node('panner'),
        createOscillator: () => source('oscillator'),
        createBufferSource: () => source('buffer'),
        decodeAudioData: async () => ({ duration: 2.5 }),
        resume: async () => {},
        close: async () => {},
    };
    // No sample bank: exercise the synth fallback and its shared graph cleanup.
    const previousFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
        sampled
            ? { ok: true, arrayBuffer: async () => new ArrayBuffer(4) }
            : Promise.reject(Error('offline'))) as unknown as typeof fetch;
    const music = createMusic(context as unknown as AudioContext, context.destination as unknown as AudioNode, biome);
    globalThis.fetch = previousFetch;
    return {
        context,
        music,
        nodes,
        sources,
        tick(time: number) {
            context.currentTime = time;
            for (const item of sources)
                if (item.stopped <= time && !item.ended) {
                    item.ended = true;
                    item.onended?.();
                }
        },
    };
}

void test('short pause preserves the next unsounded phrase step and cancels old attacks', () => {
    const rig = audioRig();
    const { music, sources } = rig;
    music.start();
    music.update(7, false, false);
    const pulse = scoreAt(THEMES['aube-des-dunes'], 0, 7).pulse;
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
    assert.ok(continued.every((item, index) => item.buffer === held[index].buffer));
    assert.ok(
        continued.every((item) => item.offset > 0 && item.offset < item.buffer.duration),
        'new buffer sources seek to the elapsed part of the original notes'
    );
    assert.ok(continued.every((item, index) => item.stopped - item.started < originalDurations[index]));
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
        continued.every((item, index) => item.stopped - item.started < originalDurations[index]),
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
        envelopes.every((item) => item.gain.events.some((event) => event[0] === 'linear' && event[2] <= 900.025)),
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

// --- GAME-024 adaptive intensity -------------------------------------------------
const transitionOf = (music: AudioRig['music']) => {
    const transition = music.getTransition();
    assert.ok(transition);
    return transition;
};
const lastOf = <T>(items: readonly T[]): T => items[items.length - 1];
const PULSE = scoreAt(THEMES['aube-des-dunes'], 0, 7).pulse; // start at 10.05, speed 7
const stepOf = (time: number) => Math.round((time - 10.05) / PULSE);
const midiOf = (frequency: number) => Math.round(69 + 12 * Math.log2(frequency / 440));
const pitchClasses = (chord: readonly number[]) => new Set(chord.map((note) => ((note % 12) + 12) % 12));

// Group synth partials into voices (oscillator -> partial -> filter -> envelope -> panner).
interface SynthVoice {
    start: number;
    frequency: number;
    filter: FakeNode;
    panner: FakeNode;
    volume: number;
}

function synthVoices(rig: Pick<AudioRig, 'sources'>, { pan, from = 0 }: { pan?: number; from?: number } = {}) {
    const voices = new Map<FakeNode, SynthVoice>();
    for (const item of rig.sources.slice(from)) {
        if (item.kind !== 'oscillator') continue;
        const filter = item.to?.to;
        const panner = filter?.to?.to;
        if (!panner || (pan !== undefined && Math.abs(panner.pan.value - pan) > 1e-9)) continue;
        const voice: SynthVoice = voices.get(filter) || {
            start: item.started,
            frequency: Infinity,
            filter,
            panner,
            volume: filter.to.gain.events.find((event) => event[0] === 'linear')?.[1] as number,
        };
        voice.frequency = Math.min(voice.frequency, item.frequency.value);
        voices.set(filter, voice);
    }
    return [...voices.values()].sort((a, b) => a.start - b.start);
}
const ARPEGGIO_PAN = 0.42;
const DESCANT_PAN = -0.5;

// Advance the audio clock like the render loop; `each` runs before every update.
function run(
    rig: Pick<AudioRig, 'context' | 'tick' | 'music'>,
    until: number,
    each?: ((time: number) => void) | null,
    muted = false
) {
    for (let time = rig.context.currentTime + 0.05; time <= until + 1e-9; time += 0.05) {
        rig.tick(time);
        each?.(time);
        rig.music.update(7, false, muted);
    }
}
// Every step has a noise hit (timpani/brush/shaker) in the synth rig; stings and flourishes are pitched.
const lastScheduledStep = (rig: AudioRig) =>
    stepOf(Math.max(...rig.sources.filter((item) => item.kind === 'buffer').map((item) => item.started)));

void test('intensity layers are chord tones of every biome and bar, clear of the existing voices', () => {
    for (const theme of Object.values(THEMES)) {
        for (let step = 0; step < 64; step++) {
            const event = scoreAt(theme, step, 11);
            const classes = pitchClasses(event.chord);
            for (const note of [event.arpeggio, event.descant, event.fill]) {
                assert.ok(note === null || classes.has(note % 12), `${note} belongs to the bar's chord`);
            }
            assert.equal(event.arpeggio !== null, event.beat % 2 === 0, 'arpeggio fills even eighths only');
            assert.equal(event.descant !== null, event.beat === 0 || event.beat === 4);
            if (event.fill !== null) {
                assert.equal(event.note, null, 'fills answer rests, never double the melody');
                assert.ok(![0, 3, 4, 7].includes(event.beat));
            }
        }
    }
    // Flow V4: thresholds for the Horizons 3.0 speed range (floor 5, cap 40, Flow ~52).
    assert.deepEqual(INTENSITY_SPEED, { enter: 21, exit: 17.5 });
    assert.equal(intensityLevel(8), 0);
    assert.equal(intensityLevel(15), 0, 'the old 14.5 threshold is too low for a 40 cap');
    assert.equal(intensityLevel(22), 1);
    assert.equal(intensityLevel(52), 1);
    assert.equal(intensityLevel(19, 1, 0), 0, 'entering the flowing layer needs 21');
    assert.equal(intensityLevel(19, 1, 1), 1, 'leaving it needs to drop under 17.5');
    assert.equal(intensityLevel(17, 1, 2), 0);
    assert.equal(intensityLevel(8, 2, 0), 2);
    // A passive rider (~9 u/s) never lifts the score; a steady dive (~20) near
    // the threshold does not flap it; a crest rhythm (~26) holds the layer.
    let previous = 0;
    const levels = [];
    for (let frame = 0; frame < 400; frame++) {
        previous = intensityLevel(19.5 + Math.sin(frame * 0.3) * 1.4, 1, previous);
        levels.push(previous);
    }
    assert.ok(
        levels.every((value) => value === 0),
        'a dive jittering under 21 stays calm'
    );
    previous = 1;
    for (let frame = 0; frame < 400; frame++) previous = intensityLevel(26 + Math.sin(frame * 0.3) * 6, 1, previous);
    assert.equal(previous, 1);
    assert.equal(intensityLevel(NaN, NaN, 0), 0);
    assert.deepEqual(INTENSITY, { CALM: 0, FLOWING: 1, COMBO: 2 });
});

void test('setIntensity is idempotent and a rise enters on the next beat with a crescendo', () => {
    const scheduleWith = (calls: number) => {
        const rig = audioRig();
        rig.music.start();
        run(rig, 10.6);
        const called = lastScheduledStep(rig);
        run(rig, 12.5, () => {
            for (let index = 0; index < calls; index++) rig.music.setIntensity(1.4);
        });
        return { rig, called };
    };
    const once = scheduleWith(1);
    const often = scheduleWith(400);
    assert.deepEqual(
        often.rig.sources.map((item) => item.started),
        once.rig.sources.map((item) => item.started),
        'repeated calls every frame schedule exactly the same score'
    );
    const arpeggio = synthVoices(once.rig, { pan: ARPEGGIO_PAN });
    assert.ok(arpeggio.length >= 4);
    const first = stepOf(arpeggio[0].start);
    assert.equal(first % 2, 0, 'the layer starts on a beat');
    assert.ok(first > once.called && first <= once.called + 2, 'without waiting for the next bar');
    assert.ok(arpeggio.every((voice) => Math.abs(stepOf(voice.start) * PULSE + 10.05 - voice.start) < 1e-6));
    const volumes = arpeggio.map((voice) => voice.volume);
    assert.ok(Math.abs(volumes[0] - 0.036 * 0.25) < 1e-9 && volumes[0] < volumes[1] && volumes[1] < volumes[2]);
    assert.ok(Math.abs((volumes.at(-1) ?? NaN) - 0.036) < 1e-9, 'crescendo settles at the layer level');
    assert.equal(once.rig.music.getIntensity(), 1);
    once.rig.music.dispose();
    often.rig.music.dispose();
});

void test('a lower request waits a bar of grace, commits on a bar line and fades note by note', () => {
    const rig = audioRig();
    const { music } = rig;
    music.start();
    music.setIntensity(1);
    run(rig, 12);
    const before = rig.sources.length;
    music.setIntensity(0);
    const requested = lastScheduledStep(rig) + 1;
    let committed = null as number | null;
    run(rig, 18, () => {
        if (committed === null && music.getIntensity() === 0) committed = lastScheduledStep(rig);
    });
    assert.ok(committed !== null);
    assert.equal(committed % 8, 0, 'fall lands on a bar line');
    assert.ok(committed - requested >= FALL_GRACE_STEPS);
    const fallStep: number = committed;
    const tail = synthVoices(rig, { pan: ARPEGGIO_PAN, from: before }).filter(
        (voice) => stepOf(voice.start) >= fallStep
    );
    assert.deepEqual(
        tail.map((voice) => +(voice.volume / 0.036).toFixed(3)),
        [0.875, 0.625, 0.375, 0.125],
        'one-bar decrescendo, then silence'
    );
    assert.ok(stepOf(lastOf(tail).start) < fallStep + 8);
    music.dispose();
});

void test('hysteresis: flapping combo or speed input does not flap the score', () => {
    const rig = audioRig();
    const { music } = rig;
    music.start();
    music.setIntensity(2);
    run(rig, 12);
    assert.equal(music.getIntensity(), 2);
    let flip = false;
    const levels = new Set();
    run(rig, 18, () => {
        flip = !flip;
        music.setIntensity(flip ? 0 : 2);
        levels.add(music.getIntensity());
    });
    assert.deepEqual([...levels], [2], 'a combo broken for less than a bar keeps the bright layer');
    const descant = synthVoices(rig, { pan: DESCANT_PAN }).filter((voice) => voice.start > 12.5);
    assert.ok(descant.length >= 6 && descant.every((voice) => Math.abs(voice.volume - 0.026) < 1e-9));

    music.setIntensity(0);
    let fell = null as number | null;
    let rose = null as number | null;
    run(rig, 26, () => {
        if (fell === null && music.getIntensity() === 0) {
            fell = lastScheduledStep(rig);
            music.setIntensity(1);
        }
        if (fell !== null && rose === null && music.getIntensity() === 1) rose = lastScheduledStep(rig);
    });
    assert.ok(fell !== null && rose !== null);
    assert.ok(rose - fell >= MIN_DWELL_STEPS, 'an immediate reversal waits one bar');

    const calm = audioRig();
    calm.music.start();
    let changes = 0;
    let previous = 0;
    run(calm, 16, (time) => {
        calm.music.setIntensity(Math.round(time * 20) % 4 === 0 ? 1 : 0);
        if (calm.music.getIntensity() !== previous) {
            changes++;
            previous = calm.music.getIntensity();
        }
    });
    assert.ok(changes <= 1, `speed jitter around the threshold changed level ${changes} times`);
    music.dispose();
    calm.music.dispose();
});

void test('intensity respects mute, replays unsounded decisions after pause, resets on start, follows the biome key', () => {
    const rig = audioRig();
    const { music } = rig;
    music.start();
    music.setIntensity(2);
    run(rig, 12);
    const beforeMute = rig.sources.length;
    run(rig, 13, null, true);
    assert.equal(rig.sources.length, beforeMute, 'muted layers schedule nothing');
    const unmuted = rig.sources.length;
    run(rig, 14);
    const back = synthVoices(rig, { pan: ARPEGGIO_PAN, from: unmuted });
    assert.ok(
        back.length && Math.abs(back[0].volume - 0.036) < 1e-9,
        'unmute resumes the layer in place at full level'
    );

    // A rise committed on a queued step that never sounded is decided again.
    const fresh = audioRig();
    fresh.music.start();
    run(fresh, 11);
    let queued = null;
    for (let time = 11.01; time < 12; time += 0.01) {
        fresh.tick(time);
        fresh.music.setIntensity(1);
        fresh.music.update(7, false, false);
        queued = synthVoices(fresh, { pan: ARPEGGIO_PAN })[0];
        if (queued) break;
    }
    assert.ok(queued && queued.start > fresh.context.currentTime, 'first arpeggio is queued ahead');
    fresh.music.pause();
    fresh.tick(50);
    fresh.music.resume();
    const resumedFrom = fresh.sources.length;
    run(fresh, 51);
    const replay = synthVoices(fresh, { pan: ARPEGGIO_PAN, from: resumedFrom });
    assert.ok(Math.abs(replay[0].volume - 0.036 * 0.25) < 1e-9, 'crescendo restarts from the rolled-back step');
    assert.equal(new Set(replay.map((voice) => voice.start.toFixed(6))).size, replay.length, 'no doubled layer notes');
    assert.ok(
        queued.filter.to.gain.events.some((event) => event[0] === 'cancel'),
        'queued layer attack was silenced'
    );

    music.stop();
    music.start();
    assert.equal(music.getIntensity(), 0);
    const restarted = rig.sources.length;
    run(rig, rig.context.currentTime + 2);
    assert.equal(synthVoices(rig, { pan: ARPEGGIO_PAN, from: restarted }).length, 0, 'a new run starts calm');

    run(rig, rig.context.currentTime + 10); // late in the phrase: a large step count
    music.setIntensity(1);
    run(rig, rig.context.currentTime + 0.5); // committed just before the switch
    assert.equal(music.getIntensity(), 1);
    music.setBiome('jardins-du-ciel');
    const switched = rig.sources.length;
    const origin = rig.context.currentTime + 0.05;
    run(rig, rig.context.currentTime + 4);
    assert.equal(music.getIntensity(), 1, 'intensity survives the biome switch');
    const jardins = THEMES['jardins-du-ciel'];
    const jardinsPulse = scoreAt(jardins, 0, 7).pulse;
    const arpeggio = synthVoices(rig, { pan: ARPEGGIO_PAN, from: switched });
    assert.ok(arpeggio.length >= 8);
    for (const voice of arpeggio) {
        const step = Math.round((voice.start - origin) / jardinsPulse);
        assert.equal(midiOf(voice.frequency), scoreAt(jardins, step, 7).arpeggio, 'layer follows the new key');
    }
    // The phrase restarted at step 0; dwell/grace must not inherit the old step count.
    const jardinsStep = () =>
        Math.round(
            (Math.max(...rig.sources.filter((item) => item.kind === 'buffer').map((item) => item.started)) - origin) /
                jardinsPulse
        );
    music.setIntensity(0);
    const asked = jardinsStep() + 1;
    let fell = null as number | null;
    run(rig, rig.context.currentTime + 6, () => {
        if (fell === null && music.getIntensity() === 0) fell = jardinsStep();
    });
    assert.ok(
        fell !== null && fell % 8 === 0 && fell - asked >= FALL_GRACE_STEPS && fell - asked <= FALL_GRACE_STEPS + 8
    );
    music.dispose();
    fresh.music.dispose();
});

void test('stings land on the grid in key, are guarded, and wipeout calms the score at the next beat', () => {
    const rig = audioRig();
    const { music, nodes } = rig;
    assert.equal(music.sting('comboBank'), false, 'not running');
    music.start();
    run(rig, 11);
    const from = rig.sources.length;
    const now = rig.context.currentTime;
    assert.equal(music.sting('comboBank'), true);
    assert.equal(music.sting('comboBank'), false, 'rate-limited');
    assert.equal(music.sting('fanfare'), false, 'unknown kinds are ignored');
    const bank = synthVoices(rig, { from });
    assert.equal(bank.length, 5);
    const at = bank[0].start;
    assert.ok(at > now && at - now < 0.3);
    assert.ok(Math.abs(stepOf(at) * PULSE + 10.05 - at) < 1e-6, 'sting starts on an eighth of the running phrase');
    const chord = scoreAt(THEMES['aube-des-dunes'], stepOf(at), 7).chord;
    assert.ok(
        bank.every((voice) => pitchClasses(chord).has(midiOf(voice.frequency) % 12)),
        'in key'
    );

    music.setIntensity(2);
    run(rig, 14);
    assert.equal(music.getIntensity(), 2);
    const wiped = lastScheduledStep(rig) + 1;
    assert.equal(music.sting('wipeout'), true);
    let calm = null as number | null;
    run(rig, 15, () => {
        if (calm === null && music.getIntensity() === 0) calm = lastScheduledStep(rig);
    });
    assert.ok(calm !== null && calm - wiped <= 2 && calm % 2 === 0, 'no bar of grace after a wipeout');

    run(rig, 16, null, true);
    const muted = rig.sources.length;
    assert.equal(music.sting('comboBank'), false, 'muted');
    music.pause();
    assert.equal(music.sting('comboBank'), false, 'paused');
    assert.equal(rig.sources.length, muted);
    music.stop();
    rig.tick(40);
    assert.ok(
        nodes.filter((item) => ['filter', 'panner'].includes(item.kind)).every((item) => item.disconnected),
        'layer and sting voices disconnect when they end'
    );
    assert.ok(rig.sources.every((item) => item.ended));
    music.dispose();
});

// --- GAME-026 'arches-de-lune' (violin lead) ------------------------------------
const ARCHES = THEMES['arches-de-lune'];
const ARCHES_PULSE = scoreAt(ARCHES, 0, 7).pulse; // start at 10.05, speed 7
const archesStep = (time: number) => Math.round((time - 10.05) / ARCHES_PULSE);
const LEAD_PAN = 0.2;
const FILL_PAN = 0.62;

void test('arches-de-lune: a sounding violin lead continues through pause, no second downbeat, no stuck note', () => {
    const rig = audioRig(false, 'arches-de-lune');
    const { music, sources, nodes } = rig;
    music.start();
    music.update(7, false, false);
    rig.tick(10.13);
    music.update(7, false, false); // step 1 (a lead rest, harp offbeat) is queued
    const opening = synthVoices(rig, { pan: LEAD_PAN });
    assert.equal(opening.length, 1);
    assert.equal(midiOf(opening[0].frequency), 69, 'the violin opens on A4');
    const originalEnd = Math.max(
        ...sources.filter((item) => item.to?.to === opening[0].filter).map((item) => item.stopped)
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
    assert.equal(midiOf(lead[0].frequency), 69, 'the same A4, not a new note');
    assert.ok(
        lead[0].filter.to.gain.events.some(([kind, value, time]) => kind === 'set' && value === 0 && time === 900),
        'the lead fades back in rather than re-attacking'
    );
    const leadEnd = Math.max(
        ...sources
            .slice(before)
            .filter((item) => item.to?.to === lead[0].filter)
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
        const chord = ARCHES.chords[Math.floor(archesStep(counter[0].start) / 8) % 8];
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

// --- H2-010 seamless in-run biome transitions -------------------------------------
const AUBE = THEMES['aube-des-dunes'];
const JARDINS = THEMES['jardins-du-ciel'];
const FALAISES = THEMES['les-falaises-roses'];
const PAD_PANS = [-0.55, 0, 0.55];
const near = (a: number, b: number, epsilon = 1e-6) => Math.abs(a - b) < epsilon;

// Every synth voice with its envelope: `replayed` voices were silenced before they
// sounded (pause/mute rollback), `continuation`s are held sustains faded back in.
interface VoiceRecord {
    start: number;
    end: number;
    frequency: number;
    pan: number;
    envelope: FakeNode;
    volume: number;
}
interface HeardVoice extends VoiceRecord {
    midi: number;
    replayed: boolean;
    continuation: boolean;
}

function voiceList(rig: Pick<AudioRig, 'sources'>, from = 0): HeardVoice[] {
    const map = new Map<FakeNode, VoiceRecord>();
    for (const item of rig.sources.slice(from)) {
        if (item.kind !== 'oscillator') continue;
        const filter = item.to?.to;
        const envelope = filter?.to;
        const panner = envelope?.to;
        if (!panner) continue;
        let voice = map.get(filter);
        if (!voice) {
            voice = {
                start: item.started,
                end: item.stopped,
                frequency: item.frequency.value,
                pan: panner.pan.value,
                envelope,
                volume: envelope.gain.events.find((event) => event[0] === 'linear')?.[1] as number,
            };
            map.set(filter, voice);
        }
        voice.frequency = Math.min(voice.frequency, item.frequency.value);
        voice.end = Math.max(voice.end, item.stopped);
    }
    return [...map.values()]
        .map((voice) => ({
            ...voice,
            midi: midiOf(voice.frequency),
            replayed: voice.envelope.gain.events.some(
                ([kind, time]) => kind === 'cancel' && time <= voice.start + 1e-9
            ),
            continuation: voice.envelope.gain.events[0]?.[0] === 'set' && voice.envelope.gain.events[0][1] === 0,
        }))
        .sort((a, b) => a.start - b.start);
}
const heard = (rig: Pick<AudioRig, 'sources'>) =>
    voiceList(rig).filter((voice) => !voice.replayed && !voice.continuation);
// Downbeats: start time -> sorted string-pad pitches (volume 0.014 on the three pad pans).
interface Downbeat {
    time: number;
    pads: number[];
}

function downbeats(voices: readonly HeardVoice[]) {
    const bars = new Map<string, Downbeat>();
    for (const voice of voices) {
        if (!near(voice.volume, 0.014, 1e-12) || !PAD_PANS.some((pan) => near(voice.pan, pan, 1e-9))) continue;
        const key = voice.start.toFixed(6);
        const bar = bars.get(key) || { time: voice.start, pads: [] };
        bar.pads = [...bar.pads, voice.midi].sort((a, b) => a - b);
        bars.set(key, bar);
    }
    return [...bars.values()];
}
const cellos = (voices: readonly HeardVoice[]) =>
    voices.filter((voice) => near(voice.volume, 0.018, 1e-12) && near(voice.pan, -0.4, 1e-9));
const padsOf = (theme: Theme, bar: number) => theme.chords[bar % 8].slice(2);
const envelopesOf = (rig: Pick<AudioRig, 'nodes'>) =>
    rig.nodes.filter((item) => item.kind === 'gain' && item.to?.kind === 'panner');
// The heard volume at time t (peak levels of every sounding voice).
const loudness = (voices: readonly HeardVoice[], time: number) =>
    voices.reduce((sum, voice) => (voice.start <= time && time < voice.end ? sum + voice.volume : sum), 0);
// Step times of a transition's bloom: the base tempo glides linearly over `span` steps.
function bloomTimes(from: Theme, to: Theme, switchTime: number, count: number, span = 16) {
    const times = [switchTime];
    for (let index = 0; index < count; index++) {
        const tempo = from.tempo + (to.tempo - from.tempo) * Math.min(1, index / span);
        times.push(times[times.length - 1] + 60 / tempo / 2);
    }
    return times;
}
// Starts a run, requests the transition from mid-bar 1 and returns its planned switch.
function midRunTransition(
    rig: AudioRig,
    id: string,
    { level = 1, bars = 2, onSwitch }: { level?: number; bars?: number; onSwitch?: SwitchHook | undefined } = {}
) {
    rig.music.start();
    rig.music.setIntensity(level);
    run(rig, 12.8);
    const next = lastScheduledStep(rig) + 1;
    assert.ok(next % 8 > 0 && next < 16, 'requested mid-bar 1');
    assert.equal(rig.music.transitionTo(id, { bars, onSwitch }), true);
    let lead = bars * 8 - (next % 8);
    if (lead < 4) lead += 8;
    return { next, lead, switchStep: next + lead, switchTime: 10.05 + (next + lead) * PULSE };
}

void test('transitionTo: thins to the pads, switches on one bar downbeat, glides tempo and blooms, keeping intensity', () => {
    const rig = audioRig();
    const { music } = rig;
    const switches: [string, number][] = [];
    const { next, lead, switchStep, switchTime } = midRunTransition(rig, 'arches-de-lune', {
        onSwitch: (id, time) => switches.push([id, time]),
    });
    assert.equal(switchStep % 8, 0, 'the switch is a bar line of the running phrase');
    assert.equal(switchStep, 24, 'the second bar line after a request in bar 1');
    const phases: (string | null)[] = [];
    run(rig, 25, () => {
        const state = music.getTransition();
        const phase = state?.phase ?? null;
        if (phases.at(-1) !== phase) phases.push(phase);
        if (state) assert.ok(state.thin >= 0 && state.thin <= 1 && state.tempo >= 128 && state.tempo <= 144);
    });
    assert.deepEqual(phases, [null, 'thin', 'bloom', null]);
    assert.equal(music.getBiome(), 'arches-de-lune');
    assert.equal(switches.length, 1);
    assert.equal(switches[0][0], 'arches-de-lune');
    assert.ok(near(switches[0][1], switchTime), 'onSwitch reports the downbeat on the audio clock');

    const voices = heard(rig);
    const bars = downbeats(voices);
    const times = bloomTimes(AUBE, ARCHES, switchTime, 60);
    for (const { time, pads } of bars) {
        if (time < switchTime - 1e-6) {
            assert.equal(stepOf(time) % 8, 0);
            assert.deepEqual(pads, padsOf(AUBE, stepOf(time) / 8), 'the old theme keeps its own bars until the switch');
        } else {
            const local = times.findIndex((item) => near(item, time));
            assert.ok(local >= 0 && local % 8 === 0, `new downbeat ${time} on the glided grid`);
            assert.deepEqual(pads, padsOf(ARCHES, local / 8), 'the new theme starts on its tonic, bar 1');
        }
        assert.equal(pads.length, 3, `one pad chord per downbeat at ${time}`);
        assert.equal(cellos(voices).filter((voice) => near(voice.start, time)).length, 1);
    }
    assert.ok(
        bars.some((bar) => near(bar.time, switchTime)),
        'the switch downbeat sounds'
    );
    assert.equal(
        voices.filter((voice) => near(voice.start, switchTime) && near(voice.pan, 0.2, 1e-9)).length,
        0,
        'no old or new lead on the switch downbeat'
    );
    // Tempo glide: bar lengths move monotonically from 144 to 128 BPM, then settle.
    const lengths = bars.slice(1).map((bar, index) => bar.time - bars[index].time);
    const aubeBar = (8 * 60) / AUBE.tempo / 2;
    const archesBar = (8 * 60) / ARCHES.tempo / 2;
    assert.ok(
        lengths.every((length, index) => index === 0 || length >= lengths[index - 1] - 1e-5),
        'no tempo jump'
    );
    assert.ok(near(lengths[0], aubeBar, 1e-5) && near(lastOf(lengths), archesBar, 1e-5));
    assert.ok(
        lengths.some((length) => length > aubeBar + 1e-3 && length < archesBar - 1e-3),
        'a real glide'
    );

    // Lead: a linear fade over the steps to the switch, then a linear return over two bars.
    const leads = voices.filter((voice) => near(voice.pan, 0.2, 1e-9));
    for (const voice of leads) {
        if (voice.start < 10.05 + next * PULSE - 1e-6) assert.ok(near(voice.volume, 0.053, 1e-12));
        else if (voice.start < switchTime) {
            const step = stepOf(voice.start);
            assert.ok(
                near(voice.volume, 0.053 * (1 - (step - next + 1) / lead), 1e-12),
                `thinning lead at step ${step}`
            );
            assert.equal(voice.midi, scoreAt(AUBE, step, 7).note);
        } else {
            const local = times.findIndex((item) => near(item, voice.start));
            assert.ok(local > 0, 'new lead notes lie on the glided grid');
            assert.equal(voice.midi, scoreAt(ARCHES, local, 7).note, 'the new phrase starts at its first bar');
            assert.ok(near(voice.volume, 0.053 * Math.min(1, local / 16), 1e-12), `bloom at step ${local}`);
        }
    }
    assert.ok(leads.some((voice) => voice.start > switchTime && voice.volume < 0.04));
    assert.ok(leads.filter((voice) => voice.start > switchTime + 4).every((voice) => near(voice.volume, 0.053, 1e-12)));
    // Intensity is preserved: the layer thins with the lead, then returns in the new key at full level.
    assert.equal(music.getIntensity(), 1);
    const arpeggio = voices.filter((voice) => near(voice.pan, ARPEGGIO_PAN, 1e-9));
    assert.ok(
        arpeggio.some((voice) => voice.start > switchTime - 2 && voice.start < switchTime && voice.volume < 0.036 / 2)
    );
    const settled = arpeggio.filter((voice) => voice.start > switchTime + 4);
    assert.ok(
        settled.length > 8 &&
            settled.every(
                (voice) =>
                    near(voice.volume, 0.036, 1e-12) &&
                    voice.midi ===
                        scoreAt(
                            ARCHES,
                            times.findIndex((item) => near(item, voice.start)),
                            7
                        ).arpeggio
            )
    );
    // Nothing is cut: no envelope was cancelled during the whole transition.
    assert.ok(envelopesOf(rig).every((item) => !item.gain.events.some((event) => event[0] === 'cancel')));
    music.stop();
    rig.tick(60);
    assert.ok(rig.sources.every((item) => item.ended));
    assert.ok(rig.nodes.filter((item) => ['filter', 'panner'].includes(item.kind)).every((item) => item.disconnected));
    music.dispose();
});

void test('transitionTo: no overlap spike and no gap compared with either theme played steadily', () => {
    const peak = (rig: AudioRig, from: number, to: number) => {
        const voices = heard(rig);
        let max = 0;
        for (const voice of voices)
            if (voice.start >= from && voice.start <= to) max = Math.max(max, loudness(voices, voice.start + 1e-7));
        return { max, voices };
    };
    const steady = [AUBE, ARCHES].map((theme) => {
        const rig = audioRig(false, theme === AUBE ? 'aube-des-dunes' : 'arches-de-lune');
        rig.music.start();
        rig.music.setIntensity(2);
        run(rig, 30);
        const result = peak(rig, 12, 30).max;
        rig.music.dispose();
        return result;
    });
    const rig = audioRig();
    const { switchTime } = midRunTransition(rig, 'arches-de-lune', { level: 2 });
    run(rig, 26);
    const { max, voices } = peak(rig, 12.8, 22);
    assert.ok(max <= Math.max(...steady) + 1e-9, `transition peak ${max} vs steady ${steady.join(',')}`);
    for (let time = 12.8; time < 22; time += 0.02) {
        assert.ok(loudness(voices, time) >= 0.04, `the pads keep sounding at ${time.toFixed(2)}`);
    }
    assert.ok(
        loudness(voices, switchTime - 0.05) < loudness(voices, 12.5),
        'the score is thinner just before the switch'
    );
    rig.music.dispose();
});

void test('transitionTo: pausing mid-thin and on a queued switch replays each decision exactly once', () => {
    const plain = audioRig();
    const plan = midRunTransition(plain, 'arches-de-lune');
    run(plain, 24);
    const reference = heard(plain);
    const bloomEnd = lastOf(bloomTimes(AUBE, ARCHES, plan.switchTime, 16));
    const expected = reference
        .filter((voice) => voice.start < bloomEnd + 1)
        .map((voice) => [voice.midi, voice.volume, voice.pan]);

    const rig = audioRig();
    const { music } = rig;
    const switches: [string, number][] = [];
    midRunTransition(rig, 'arches-de-lune', { onSwitch: (id, time) => switches.push([id, time]) });
    run(rig, 13.6);
    assert.equal(transitionOf(music).phase, 'thin');
    music.pause();
    rig.tick(40);
    music.transitionTo('arches-de-lune'); // an idempotent repeat while paused changes nothing
    music.resume();
    let queued = false;
    for (let time = 40.01; time < 45 && !queued; time += 0.01) {
        rig.tick(time);
        music.update(7, false, false);
        queued = music.getBiome() === 'arches-de-lune';
    }
    assert.ok(queued, 'the switch downbeat is queued');
    const pending = lastOf(downbeats(voiceList(rig)));
    assert.deepEqual(pending.pads, padsOf(ARCHES, 0));
    assert.ok(pending.time > rig.context.currentTime, 'but has not sounded');
    music.pause();
    assert.equal(music.getBiome(), 'aube-des-dunes', 'pause rolls the unsounded switch back');
    assert.equal(transitionOf(music).phase, 'thin');
    rig.tick(90);
    music.resume();
    run(rig, 110);
    const result = heard(rig).map((voice) => [voice.midi, voice.volume, voice.pan]);
    assert.ok(result.length > expected.length);
    assert.deepEqual(result.slice(0, expected.length), expected, 'the same notes at the same levels, once each');
    const bars = downbeats(heard(rig));
    assert.equal(
        bars.filter((bar) => JSON.stringify(bar.pads) === JSON.stringify(padsOf(ARCHES, 0))).length >= 1,
        true
    );
    assert.equal(new Set(bars.map((bar) => bar.time)).size, bars.length);
    assert.ok(
        bars.every((bar) => bar.pads.length === 3),
        'no double downbeat'
    );
    assert.equal(switches.length, 2, 'the rolled-back switch is announced again when it is rescheduled');
    const sounded = bars.find((bar) => bar.time > 90 && JSON.stringify(bar.pads) === JSON.stringify(padsOf(ARCHES, 0)));
    assert.ok(sounded);
    assert.ok(near(switches[1][1], sounded.time));
    assert.equal(music.getTransition(), null);
    music.stop();
    rig.tick(200);
    assert.ok(rig.sources.every((item) => item.ended));
    assert.ok(rig.nodes.filter((item) => ['filter', 'panner'].includes(item.kind)).every((item) => item.disconnected));
    plain.music.dispose();
    music.dispose();
});

void test('transitionTo: muting during a transition schedules nothing, keeps its timing and never holds voices', () => {
    const plain = audioRig();
    const plan = midRunTransition(plain, 'arches-de-lune');
    run(plain, 24);
    const rig = audioRig();
    const { music } = rig;
    midRunTransition(rig, 'arches-de-lune');
    run(rig, 13.6);
    const muteAt = rig.context.currentTime;
    run(rig, plan.switchTime + 1, null, true);
    assert.equal(music.getBiome(), 'arches-de-lune', 'the transition advanced while muted');
    // Pause and resume while muted: nothing is held.
    const count = rig.sources.length;
    music.pause();
    music.resume(); // at the same instant, so the reference timing still applies
    assert.equal(rig.sources.length, count);
    const unmuteAt = rig.context.currentTime;
    run(rig, 24);
    const voices = heard(rig);
    assert.equal(voices.filter((voice) => voice.start > muteAt + 0.2 && voice.start < unmuteAt).length, 0);
    const key = (voice: HeardVoice) => `${voice.start.toFixed(6)} ${voice.midi} ${voice.volume} ${voice.pan}`;
    const reference = heard(plain);
    const all = new Set(reference.map(key));
    assert.ok(
        voices.every((voice) => all.has(key(voice))),
        'every heard note is the unmuted score at the same time'
    );
    const firstBack = voices.find((voice) => voice.start >= unmuteAt)?.start ?? NaN;
    assert.deepEqual(
        voices.filter((voice) => voice.start >= firstBack).map(key),
        reference.filter((voice) => voice.start >= firstBack && voice.start < 24.17).map(key),
        'unmuting resumes the new theme at its current bloom level'
    );
    assert.ok(voices.some((voice) => voice.start >= firstBack && voice.volume < 0.053 && near(voice.pan, 0.2, 1e-9)));
    plain.music.dispose();
    music.dispose();
});

void test('transitionTo: rapid requests retarget one downbeat, cancel cleanly, and chain from mid-bloom without jumps', () => {
    // Retarget before the switch: the last destination takes the planned downbeat.
    const retarget = audioRig();
    const plan = midRunTransition(retarget, 'les-falaises-roses');
    run(retarget, 13.5);
    retarget.music.transitionTo('jardins-du-ciel');
    run(retarget, 22);
    const bars = downbeats(heard(retarget));
    const at = bars.find((bar) => near(bar.time, plan.switchTime));
    assert.deepEqual(at?.pads, padsOf(JARDINS, 0));
    const falaises = new Set(FALAISES.chords.map((chord) => JSON.stringify(chord.slice(2))));
    assert.ok(!bars.some((bar) => falaises.has(JSON.stringify(bar.pads))), 'the skipped destination never sounds');
    retarget.music.dispose();

    // Back to the running theme before the switch: no restart, the phrase continues.
    const cancel = audioRig();
    const cancelled = midRunTransition(cancel, 'jardins-du-ciel');
    run(cancel, 13.5);
    cancel.music.transitionTo('aube-des-dunes');
    run(cancel, 20);
    assert.equal(cancel.music.getBiome(), 'aube-des-dunes');
    assert.equal(cancel.music.getTransition(), null);
    const voices = heard(cancel);
    for (const bar of downbeats(voices)) {
        assert.ok(near((bar.time - 10.05) / PULSE, stepOf(bar.time), 1e-6), 'the tempo never moved');
        assert.deepEqual(bar.pads, padsOf(AUBE, stepOf(bar.time) / 8), 'the bar progression is not restarted');
    }
    const leads = voices.filter(
        (voice) => near(voice.pan, 0.2, 1e-9) && voice.start > 10.05 + cancelled.next * PULSE - 1e-6
    );
    const lowest = leads.reduce((min, voice, index) => (voice.volume < leads[min].volume ? index : min), 0);
    assert.ok(leads[lowest].volume > 0 && leads[lowest].volume < 0.053);
    assert.ok(
        leads
            .slice(0, lowest + 1)
            .every((voice, index) => index === 0 || voice.volume <= leads[index - 1].volume + 1e-12)
    );
    assert.ok(
        leads
            .slice(lowest)
            .every((voice, index, list) => index === 0 || voice.volume >= list[index - 1].volume - 1e-12),
        'the lead blooms back from where it was'
    );
    assert.ok(near(lastOf(leads).volume, 0.053, 1e-12));
    cancel.music.dispose();

    // A new transition from mid-bloom continues from the current thinness and tempo.
    const chain = audioRig();
    const first = midRunTransition(chain, 'arches-de-lune');
    const halfway = lastOf(bloomTimes(AUBE, ARCHES, first.switchTime, 8));
    run(chain, halfway - 0.1);
    assert.equal(transitionOf(chain.music).phase, 'bloom');
    const thinBefore = transitionOf(chain.music).thin;
    const tempoBefore = transitionOf(chain.music).tempo;
    chain.music.transitionTo('jardins-du-ciel', { bars: 1 });
    for (
        let time = chain.context.currentTime + 0.01;
        transitionOf(chain.music).phase === 'bloom' && time < halfway + 1;
        time += 0.01
    ) {
        chain.tick(time);
        chain.music.update(7, false, false);
    }
    const state = transitionOf(chain.music);
    assert.equal(state.phase, 'thin');
    assert.ok(state.thin >= thinBefore - 1e-9 && state.thin < 1, 'thinness continues instead of jumping to the pads');
    assert.ok(Math.abs(state.tempo - tempoBefore) < 1.5, 'tempo holds its glided value');
    run(chain, 30);
    assert.equal(chain.music.getBiome(), 'jardins-du-ciel');
    const chained = heard(chain);
    const chainBars = downbeats(chained);
    assert.deepEqual(
        chainBars.map((bar) => bar.pads.length),
        chainBars.map(() => 3),
        'one pad chord per downbeat'
    );
    assert.ok(chainBars.some((bar) => JSON.stringify(bar.pads) === JSON.stringify(padsOf(JARDINS, 0))));
    // Step spacing (from the bass/harp grid) never jumps by more than one glide increment.
    const grid = [...new Set(chained.filter((voice) => voice.start > 12).map((voice) => voice.start.toFixed(6)))]
        .map(Number)
        .filter((time, index, list) => index === 0 || time - list[index - 1] > 0.1);
    const gaps = grid
        .slice(1)
        .map((time, index) => time - grid[index])
        .filter((gap) => gap < 0.3);
    assert.ok(
        gaps.slice(1).every((gap, index) => Math.abs(gap / gaps[index] - 1) < 0.012),
        'the tempo glides without a jump'
    );
    assert.ok(
        chained
            .filter((voice) => near(voice.pan, 0.2, 1e-9) && voice.start > 25)
            .every((voice) => near(voice.volume, 0.053, 1e-12))
    );
    chain.music.dispose();

    // Frame-rate spam: 400 alternating requests per frame, then idempotent calls.
    const spam = audioRig();
    spam.music.start();
    spam.music.setIntensity(2);
    let flip = false;
    run(spam, 20, () => {
        for (let index = 0; index < 400; index++) {
            flip = !flip;
            spam.music.transitionTo(flip ? 'jardins-du-ciel' : 'arches-de-lune');
        }
    });
    const spamBars = downbeats(heard(spam));
    assert.ok(spamBars.length > 4 && spamBars.every((bar) => bar.pads.length === 3), 'never a doubled downbeat');
    assert.equal(new Set(spamBars.map((bar) => bar.time.toFixed(4))).size, spamBars.length);
    const sounding = (time: number) =>
        spam.sources.filter((item) => item.started <= time && item.stopped > time).length;
    assert.ok(
        Math.max(...Array.from({ length: 90 }, (_, index) => sounding(11 + index * 0.1))) < 60,
        'no voice pile-up'
    );
    spam.music.stop();
    spam.tick(80);
    assert.ok(spam.sources.every((item) => item.ended));
    assert.ok(spam.nodes.filter((item) => ['filter', 'panner'].includes(item.kind)).every((item) => item.disconnected));
    spam.music.dispose();

    const once = audioRig();
    const often = audioRig();
    for (const [rig, calls] of [
        [once, 1],
        [often, 300],
    ] as const) {
        rig.music.start();
        run(rig, 11);
        run(rig, 18, () => {
            for (let index = 0; index < calls; index++) rig.music.transitionTo('les-falaises-roses');
        });
    }
    assert.deepEqual(
        often.sources.map((item) => item.started),
        once.sources.map((item) => item.started),
        'repeating the same request every frame schedules exactly the same score'
    );
    once.music.dispose();
    often.music.dispose();
});

void test('transitionTo: stop mid-transition cuts cleanly and the next run starts the destination; menu stays immediate', () => {
    const rig = audioRig();
    const { music } = rig;
    midRunTransition(rig, 'jardins-du-ciel');
    run(rig, 13.6);
    assert.equal(transitionOf(music).phase, 'thin');
    music.stop();
    assert.ok(rig.sources.every((item) => item.stopped !== undefined));
    assert.equal(music.getBiome(), 'jardins-du-ciel', 'the destination is kept for the next run');
    assert.equal(music.getTransition(), null);
    const count = rig.sources.length;
    music.update(7, false, false);
    music.resume();
    assert.equal(rig.sources.length, count, 'a stopped transition schedules nothing');
    rig.tick(30);
    assert.ok(rig.sources.every((item) => item.ended));
    assert.ok(rig.nodes.filter((item) => ['filter', 'panner'].includes(item.kind)).every((item) => item.disconnected));
    music.start();
    run(rig, 32);
    const bars = downbeats(voiceList(rig, count));
    assert.deepEqual(bars[0].pads, padsOf(JARDINS, 0), 'a fresh run starts the destination at bar 1');
    assert.ok(near(bars[1].time - bars[0].time, (8 * 60) / JARDINS.tempo / 2), 'at its own tempo');

    // Stop during the bloom.
    music.transitionTo('arches-de-lune', { bars: 1 });
    run(rig, 36);
    music.stop();
    music.start();
    assert.equal(music.getBiome(), 'arches-de-lune');
    music.stop();
    rig.tick(90);
    assert.ok(rig.sources.every((item) => item.ended));
    assert.ok(rig.nodes.filter((item) => ['filter', 'panner'].includes(item.kind)).every((item) => item.disconnected));

    // Before a run (menu), transitionTo is the immediate setBiome and reports the switch once.
    const menu = audioRig();
    const calls: string[] = [];
    assert.equal(menu.music.transitionTo('les-falaises-roses', { onSwitch: (id) => calls.push(id) }), false);
    assert.deepEqual(calls, ['les-falaises-roses']);
    menu.music.start();
    menu.music.transitionTo('nope', { bars: Infinity }); // unknown id falls back like setBiome
    run(menu, 20);
    assert.equal(menu.music.getBiome(), 'aube-des-dunes');
    menu.music.setBiome('jardins-du-ciel'); // still an immediate cut mid-run, cancelling any transition
    assert.equal(menu.music.getTransition(), null);
    const before = menu.sources.length;
    run(menu, 21);
    assert.deepEqual(downbeats(voiceList(menu, before))[0].pads, padsOf(JARDINS, 0));
    menu.music.dispose();

    // The weather-mood hook is clamped and stored; see the dedicated mood test.
    const moody = audioRig();
    moody.music.setMood({ brightness: 3, density: -1 });
    moody.music.setMood({ brightness: NaN });
    moody.music.setMood();
    assert.deepEqual(moody.music.getMood(), { brightness: 1, density: 0 });
    moody.music.dispose();
    music.dispose();
});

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
    const cutoff = lastOf(tone.frequency.events)[1];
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
    assert.deepEqual(
        leads(storm)
            .map((value) => +(value / leads(neutral)[0]).toFixed(2))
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
        assert.ok(layers.sources[1].loopStart >= state.audio.wind.loopEnd, 'rain loops the patter region');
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

void test('transitionTo: a late one-bar request still thins for half a bar, and the phrase-end flourish waits', () => {
    const late = audioRig();
    const plan = midRunTransition(late, 'jardins-du-ciel', { bars: 1 });
    assert.ok(8 - (plan.next % 8) < 4, 'requested less than half a bar before the next bar line');
    assert.ok(plan.lead >= 4 && plan.switchStep === 24, 'the switch moves to the following bar line');
    run(late, 18);
    const bars = downbeats(heard(late));
    assert.deepEqual(
        bars.find((bar) => near(bar.time, 10.05 + 16 * PULSE))?.pads,
        padsOf(AUBE, 2),
        'no switch after one step'
    );
    assert.deepEqual(bars.find((bar) => near(bar.time, plan.switchTime))?.pads, padsOf(JARDINS, 0));
    late.music.dispose();

    // Thinning across bar 8 of the phrase: the horn flourish (beat 6) is left out.
    const flourish = (voices: readonly HeardVoice[]) => voices.filter((voice) => near(voice.volume, 0.025, 1e-12));
    const steady = audioRig();
    steady.music.start();
    run(steady, 10.05 + 64 * PULSE);
    assert.equal(flourish(heard(steady)).length, 3, 'the steady phrase has its flourish');
    const rig = audioRig();
    rig.music.start();
    run(rig, 10.05 + 52 * PULSE);
    rig.music.transitionTo('arches-de-lune');
    run(rig, 10.05 + 64 * PULSE);
    assert.equal(flourish(heard(rig)).length, 0, 'no flourish while thinning');
    steady.music.dispose();
    rig.music.dispose();
});

// --- R2b Voyage: finale theme, sequence following, arrival coda -------------------
const FINALE = THEMES['aube-retrouvee'];

void test('aube-retrouvee: an original G-major finale related to the dunes, in key and within the recorded ranges', () => {
    const dunes = THEMES['aube-des-dunes'];
    assert.equal(FINALE.lead, 'flute');
    assert.equal(FINALE.counter, 'harp');
    assert.ok(FINALE.tempo < dunes.tempo && FINALE.tempo > THEMES['arches-de-lune'].tempo, 'slower than the dunes');
    // Related: the dunes' tonic chord returns as the dominant, and the loop closes on the tonic (V-I).
    assert.deepEqual(FINALE.chords[6], dunes.chords[0]);
    assert.deepEqual(FINALE.chords[7], FINALE.chords[0]);
    // Own material: no bar of melody or answer is borrowed from any other theme.
    const bars = (motif: readonly (number | null)[]) =>
        Array.from({ length: 4 }, (_, bar) => JSON.stringify(motif.slice(bar * 8, bar * 8 + 8)));
    const own = [...bars(FINALE.melody), ...bars(FINALE.answer)];
    for (const other of Object.values(THEMES).filter((item) => item !== FINALE)) {
        for (const bar of [...bars(other.melody), ...bars(other.answer)])
            assert.ok(!own.includes(bar), `shared bar ${bar}`);
    }
    const G_MAJOR = new Set([7, 9, 11, 0, 2, 4, 6]);
    assert.deepEqual(new Set(FINALE.chords.flat().map((note) => note % 12)), G_MAJOR);
    const lead: number[] = [];
    const ranges: [string, number | null][] = [];
    for (let step = 0; step < 64; step++) {
        const event = scoreAt(FINALE, step, 11);
        const { chord, beat, note } = event;
        if (note !== null) {
            lead.push(note);
            assert.ok(G_MAJOR.has(note % 12), `lead ${note} at step ${step}`);
            assert.ok(
                pitchClasses(chord).has(note % 12) || beat % 2 === 1 || [2, 6].includes(beat),
                `strong-beat lead ${note} is a chord tone at step ${step}`
            );
        }
        for (const pitch of [event.bassNote, event.rhythmNote, event.arpeggio, event.descant, event.fill]) {
            assert.ok(pitch === null || G_MAJOR.has(pitch % 12));
        }
        ranges.push(
            [FINALE.lead, note],
            ['harp', event.rhythmNote],
            ['harp', event.rhythmNote + 12],
            ['harp', event.arpeggio],
            ['strings', event.descant],
            [FINALE.counter, event.fill]
        );
        if (beat === 0) {
            for (const pad of chord.slice(2)) ranges.push(['strings', pad], ['horn', pad + 12]);
            ranges.push(['cello', chord[0]]);
            const lift = stingLift(FINALE.counter, chord);
            for (const tone of chord.slice(1, 5)) ranges.push([FINALE.counter, tone + 12 + lift], ['harp', tone]);
        }
        if (beat === 3 || beat === 7) ranges.push([FINALE.counter, chord[3] + 12]);
    }
    for (const pitch of FINALE.chords[7].slice(2)) ranges.push(['horn', pitch + 12]);
    for (const [timbre, pitch] of ranges) {
        assert.ok(
            pitch === null || inSampleRange(timbre, pitch),
            `${timbre} ${pitch} needs a recorded sample within 10 semitones`
        );
    }
    assert.deepEqual([Math.min(...lead), Math.max(...lead)], [62, 79], 'flute D4-G5');
    assert.equal(lastOf(lead) % 12, 7, 'the answer comes to rest on G');
    assert.ok(
        FINALE.melody.filter((note) => note === null).length > dunes.melody.filter((note) => note === null).length,
        'more space than the dunes'
    );
});

void test('updateMusic follows the Voyage sequence only on change; Libre is untouched', () => {
    const calls: [string, { bars?: number; onSwitch?: SwitchHook | null } | undefined][] = [];
    const score = {
        transitionTo: (id: string, options?: { bars?: number; onSwitch?: SwitchHook | null }) =>
            calls.push([id, options]),
        update() {},
        setIntensity() {},
    };
    const sfxKeys: string[] = [];
    const levels = [{ id: 'aube-des-dunes' }, { id: 'aube-retrouvee' }];
    let reads = 0;
    const sequence = {
        levelAt: (x: number) => {
            reads++;
            return levels[x < 100 ? 0 : 1];
        },
    };
    const state = stub({
        scoreMusic: score,
        sfx: { setBiome: (id: string) => sfxKeys.push(id) },
        sequence,
        x: 0,
        speed: 10,
        grounded: true,
        sound: true,
        volumes: { music: 1 },
        wipeout: 0,
        combo: createCombo(),
        musicIntensity: 0,
    });
    for (let frame = 0; frame < 5; frame++) updateMusic(state);
    assert.equal(reads, 5);
    assert.deepEqual(
        calls.map(([id]) => id),
        ['aube-des-dunes']
    );
    state.x = 150;
    for (let frame = 0; frame < 5; frame++) updateMusic(state);
    assert.deepEqual(
        calls.map(([id]) => id),
        ['aube-des-dunes', 'aube-retrouvee']
    );
    const [, options] = calls[1];
    assert.ok(options);
    assert.equal(options.bars, 2);
    assert.equal(options, calls[0][1], 'one options object per sequence: no per-change closure');
    options.onSwitch?.('aube-retrouvee', 0);
    assert.deepEqual(sfxKeys, ['aube-retrouvee']);
    // A new Voyage (new sequence object) acts on its first frame again.
    state.sequence = { levelAt: () => levels[1] };
    updateMusic(state);
    assert.equal(calls.length, 3);
    // Libre / Zen: no sequence, no transition request.
    state.sequence = null;
    for (let frame = 0; frame < 5; frame++) updateMusic(state);
    assert.equal(calls.length, 3);
});

void test('resolve: a tonic coda on the grid ends the score and rings through stop(); start, mute and repeats are guarded', () => {
    const rig = audioRig(false, 'aube-retrouvee');
    const { music, sources, nodes } = rig;
    const pulse = scoreAt(FINALE, 0, 7).pulse;
    assert.equal(music.resolve(), false, 'not running');
    music.start();
    run(rig, 11.5);
    const from = sources.length;
    assert.equal(music.resolve(), true);
    assert.equal(music.resolve(), false, 'once per run');
    const coda = voiceList(rig, from);
    const at = coda[0].start;
    const onGrid = (at - 10.05) / pulse;
    assert.ok(Math.abs(onGrid - Math.round(onGrid)) < 1e-6, 'lands on the next eighth');
    assert.ok(at > 11.5 && at < 11.5 + 0.18 + pulse);
    const tonic = FINALE.chords[0];
    assert.ok(
        coda.every((voice) => pitchClasses(tonic).has(voice.midi % 12)),
        'tonic chord only'
    );
    assert.deepEqual(
        coda.filter((voice) => near(voice.pan, 0.2, 1e-9)).map((voice) => voice.midi),
        [tonic[2] + 12],
        'flute on the upper G'
    );
    // Nothing more is scheduled.
    const after = sources.length;
    run(rig, 13);
    assert.equal(sources.length, after);
    // stop() lets the coda ring (no cancel on its envelopes, bus left up), then everything ends.
    music.stop();
    assert.ok(coda.every((voice) => !voice.envelope.gain.events.some(([kind]) => kind === 'cancel')));
    rig.tick(20);
    assert.ok(sources.every((item) => item.ended));
    assert.ok(nodes.filter((item) => ['filter', 'panner'].includes(item.kind)).every((item) => item.disconnected));
    // A second stop (menu) and a new start cut normally and play again.
    music.start();
    run(rig, 21);
    assert.ok(sources.length > after, 'the next run schedules again');
    const ringing = sources.length;
    assert.equal(music.resolve(), true);
    const second = voiceList(rig, ringing);
    music.start();
    assert.ok(
        second.every((voice) => voice.envelope.gain.events.some(([kind]) => kind === 'cancel')),
        'start cuts a ringing coda'
    );
    // Muted or paused: no coda.
    run(rig, 22, null, true);
    assert.equal(music.resolve(), false, 'muted');
    run(rig, 22.5);
    music.pause();
    assert.equal(music.resolve(), false, 'paused');
    music.resume();
    assert.equal(musicResolve({ sound: false, volumes: { music: 1 }, scoreMusic: music }), false);
    assert.equal(musicResolve({ sound: true, volumes: { music: 1 }, scoreMusic: music }), true);
    music.dispose();
});

// ---------------------------------------------------------------- R4 mix safety

// initAudio with the recording rig (window.AudioContext mocked), restored after.
async function withAudio(state: StubState, body: (rig: AudioRig) => Promise<void>) {
    const rig = audioRig();
    const { context } = rig;
    context.state = 'running';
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
        initAudio(state);
        await body(rig);
    } finally {
        host.window = previousWindow;
        globalThis.fetch = previousFetch;
    }
}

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
    assert.ok(Math.abs(added[2][1] - 0.76 * 10 ** (-3 / 20)) < 1e-12 && added[2][2] === context.currentTime);
    assert.ok(added[3][1] === 0.76 && Math.abs(added[3][2] - (context.currentTime + 0.45)) < 1e-12);
    // Overlap: a shallower, longer duck keeps -3 dB and extends the end.
    context.currentTime += 0.2;
    music.duck(-2, 0.8);
    let last = bus.gain.events.slice(-2);
    assert.ok(Math.abs(last[0][1] - 0.76 * 10 ** (-3 / 20)) < 1e-12);
    assert.ok(Math.abs(last[1][2] - (context.currentTime + 0.8)) < 1e-12);
    // Clamps: never deeper than -4 dB, never longer than 2 s; 0 dB or garbage is a no-op.
    context.currentTime += 10;
    music.duck(-12, 30);
    last = bus.gain.events.slice(-2);
    assert.ok(Math.abs(last[0][1] - 0.76 * 10 ** (-4 / 20)) < 1e-12);
    assert.ok(Math.abs(last[1][2] - (context.currentTime + 2)) < 1e-12);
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
    assert.deepEqual(bus.gain.events.slice(-1)[0].slice(0, 2), ['target', 0.76]);
    run(rig, context.currentTime + 0.5, null, true);
    assert.equal(music.duck(-3, 1), false, 'muted');
    run(rig, context.currentTime + 0.5);
    assert.equal(music.duck(-3, 1), true);
    music.stop();
    assert.equal(music.duck(-3, 1), false, 'stopped');
    assert.deepEqual(bus.gain.events.slice(-1)[0].slice(0, 2), ['target', 0]);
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

void test('R4 level table: music layers within 6 dB of their role, ambience under the score, weather balanced', async () => {
    const music = await musicLevels();
    const level = (name: string) => music.find((row) => row.name === name)?.rms ?? NaN;
    const mix = level('full mix · calm L0 speed 7');
    const combo = level('full mix · combo L2 speed 20');
    // The four themes play at about the same loudness.
    for (const row of music.filter((item) => item.name.startsWith('full mix')))
        assert.ok(Math.abs(row.rms - combo) < 3, row.name);
    const roles = {
        rhythm: ['bass', 'harp offbeats', 'percussion'],
        layers: ['L1 arpeggio', 'L2 descant', 'L2 fills', 'speed counter'],
        bed: ['pads (3 violins)', 'cello root'],
    };
    for (const [role, names] of Object.entries(roles)) {
        const levels = names.map((name) => level(`${name} · combo L2 speed 20`));
        const sorted = [...levels].sort((a, b) => a - b);
        const median =
            sorted.length % 2
                ? sorted[sorted.length >> 1]
                : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
        levels.forEach((value, index) =>
            assert.ok(Math.abs(value - median) <= 6, `${role} ${names[index]} ${(value - median).toFixed(1)} dB`)
        );
    }
    const cues = ['sting comboBank', 'sting wipeout', 'accent (horn)'].map(level);
    for (const cue of cues)
        assert.ok(cue < combo - 4 && cue > combo - 16, 'cues sit over the running score, not on top of it');
    const ambient = ambientLevels();
    const amb = (prefix: string) => ambient.find((row) => row.name.startsWith(prefix))?.rms ?? NaN;
    const bed = amb('wind · clear, speed 28') - mix;
    assert.ok(bed > -30 && bed < -18, `wind bed ${bed.toFixed(1)} dB under the score`);
    assert.ok(amb('wind · clear, speed 7') < amb('wind · clear, speed 28') - 10, 'slow is calm');
    assert.ok(amb('sandstorm + gust') < mix - 6, 'the loudest storm stays under the score');
    const weathers = [
        'breeze (full)',
        'mist (full)',
        'drizzle (full)',
        'sandstorm (full)',
        'heat (full)',
        'storm front',
    ].map(amb);
    const sorted = [...weathers].sort((a, b) => a - b);
    const median = (sorted[2] + sorted[3]) / 2;
    for (const value of weathers)
        assert.ok(Math.abs(value - median) <= 6, `weather ${(value - median).toFixed(1)} dB off`);
});

// ---------------------------------------------------------------- Flow V4
const HAT = 7200;
const hatsOf = (rig: Pick<AudioRig, 'sources'>, from = 0) =>
    rig.sources
        .slice(from)
        .filter((item) => item.kind === 'buffer' && item.to?.frequency?.value === HAT)
        .map((item) => ({ start: item.started, volume: item.to.to.gain.events[0][1] }));
const thumpsOf = (rig: Pick<AudioRig, 'sources'>, hz: number, from = 0) =>
    rig.sources
        .slice(from)
        .filter((item) => item.kind === 'oscillator' && item.frequency.events[0]?.[1] === hz)
        .map((item) => item.started);
const onGrid = (time: number, division = 1) =>
    Math.abs((time - 10.05) / (PULSE / division) - Math.round((time - 10.05) / (PULSE / division))) < 1e-6;
const FLOW_PLUCK = 0.28;
const FLOW_PADS = [-0.72, 0.08, 0.72];

void test('Flow V4 shapes: tiers per Flow level, gentle Voyage, storm tone closes monotonically with danger', () => {
    assert.equal(FLOW_LEVELS, 3);
    assert.deepEqual(flowShape(0), { level: 0, gentle: false, drums: 0, thumps: 0, arp: 0, pad: 0 });
    assert.deepEqual(flowShape(1), { level: 1, gentle: false, drums: 1, thumps: 1, arp: 0, pad: 0 });
    assert.deepEqual(flowShape(2), { level: 2, gentle: false, drums: 1, thumps: 1, arp: 1, pad: 0 });
    assert.deepEqual(flowShape(3), { level: 3, gentle: false, drums: 1, thumps: 1, arp: 1, pad: 1 });
    assert.deepEqual(flowShape(9), flowShape(3));
    assert.deepEqual(flowShape(NaN), flowShape(0));
    const gentle = flowShape(3, true);
    assert.ok(gentle.thumps === 0 && gentle.drums < 1 && gentle.arp < 1 && gentle.pad < 1, 'Voyage is gentler');
    let previous = stormShape(0);
    assert.equal(previous.tone, 20000);
    assert.equal(previous.lead, 1);
    for (let danger = 0; danger <= 1.0001; danger += 0.02) {
        const shape = stormShape(danger);
        assert.ok(shape.tone <= previous.tone && shape.lead <= previous.lead, `monotonic at ${danger.toFixed(2)}`);
        if (danger <= STORM_SHAPE.from) assert.equal(shape.tone, 20000, 'a distant storm leaves the score open');
        previous = shape;
    }
    assert.ok(Math.abs(stormShape(1).tone - STORM_SHAPE.tone) < 1e-6);
    assert.ok(Math.abs(stormShape(1).lead - (1 - STORM_SHAPE.lead)) < 1e-9);
    assert.deepEqual(
        [0, 1, 2, 5, NaN].map((level) => [stormShape(0.5, level).ostinato, stormShape(0.5, level).heartbeat]),
        [
            [0, 0],
            [1, 0],
            [1, 1],
            [1, 1],
            [0, 0],
        ]
    );
});

void test('Flow V4 layer: on the grid and in key, deeper per level, gentle in Voyage, fades out over a bar, idempotent', () => {
    const theme = THEMES['aube-des-dunes'];
    const withFlow = (level: number, gentle: boolean, calls = 1) => {
        const rig = audioRig();
        rig.music.start();
        run(rig, 10.6);
        const from = rig.sources.length;
        run(rig, 13.5, () => {
            for (let index = 0; index < calls; index++) rig.music.setFlow(level, gentle);
        });
        return { rig, from };
    };
    const once = withFlow(1, false);
    const often = withFlow(1, false, 50);
    assert.deepEqual(
        often.rig.sources.map((item) => item.started),
        once.rig.sources.map((item) => item.started),
        'setFlow every frame schedules exactly the same score'
    );
    const hats = hatsOf(once.rig, once.from);
    assert.ok(hats.length >= 16, `sixteenth hats (${hats.length})`);
    assert.ok(
        hats.every((hat) => onGrid(hat.start, 2)),
        'hats sit on the sixteenth grid'
    );
    assert.ok(hats[0].volume < hats[hats.length - 2].volume, 'the kit fades in');
    const kicks = thumpsOf(once.rig, 116, once.from);
    assert.ok(
        kicks.length >= 3 && kicks.every((time) => onGrid(time) && [3, 6].includes(stepOf(time) % 8)),
        `syncopated thumps ${kicks.map(stepOf).join(',')}`
    );
    assert.equal(synthVoices(once.rig, { pan: FLOW_PLUCK }).length, 0, 'level I: no arpeggio yet');
    // Level II: sixteenth plucks, chord tones of their bar; level III: a high string pad on each bar.
    const two = withFlow(2, false);
    const plucks = [...synthVoices(two.rig, { pan: FLOW_PLUCK }), ...synthVoices(two.rig, { pan: -FLOW_PLUCK })];
    assert.ok(plucks.length >= 16);
    for (const voice of plucks) {
        const step = Math.floor(stepOf(voice.start - PULSE / 4));
        const chord = scoreAt(theme, step, 7).chord;
        assert.ok(pitchClasses(chord).has(midiOf(voice.frequency) % 12), 'pluck is a chord tone');
        assert.ok(onGrid(voice.start, 2));
    }
    assert.equal(FLOW_PADS.flatMap((pan) => synthVoices(two.rig, { pan })).length, 0);
    const three = withFlow(3, false);
    const pads = FLOW_PADS.flatMap((pan) => synthVoices(three.rig, { pan }));
    assert.ok(pads.length >= 3 && pads.every((voice) => stepOf(voice.start) % 8 === 0), 'pads on bar downbeats');
    for (const voice of pads)
        assert.ok(pitchClasses(scoreAt(theme, stepOf(voice.start), 7).chord).has(midiOf(voice.frequency) % 12));
    // Voyage: gentle (no thumps, softer kit).
    const voyage = withFlow(3, true);
    assert.equal(thumpsOf(voyage.rig, 116, voyage.from).length, 0);
    const loud = Math.max(...hats.map((hat) => hat.volume));
    assert.ok(Math.max(...hatsOf(voyage.rig, voyage.from).map((hat) => hat.volume)) < loud * 0.7);
    // Exit: the layer decrescendos for a bar, then nothing more is scheduled.
    const { rig } = once;
    const exitFrom = rig.sources.length;
    run(rig, 17, () => rig.music.setFlow(0));
    const tail = hatsOf(rig, exitFrom);
    assert.ok(tail.length >= 4 && tail.length <= 20, `a one-bar fade (${tail.length} hats)`);
    for (let index = 2; index < tail.length; index += 2) assert.ok(tail[index].volume < tail[index - 2].volume);
    assert.ok(lastOf(tail).start < 17 - PULSE * 8, 'silent after the fade');
    assert.deepEqual(rig.music.getFlow(), { level: 0, drums: 0, arp: 0, pad: 0 });
    // A new run starts without the layer.
    rig.music.setFlow(3);
    rig.music.start();
    const restart = rig.sources.length;
    run(rig, 18);
    assert.equal(hatsOf(rig, restart).length, 0);
    for (const item of [once, often, two, three, voyage]) item.rig.music.dispose();
});

void test('Flow V4 sting: a rising pluck run through the chord on the grid, then a held string chord', () => {
    const rig = audioRig();
    rig.music.start();
    run(rig, 11);
    const from = rig.sources.length;
    assert.equal(rig.music.sting('flow'), true);
    const pans = [-0.3, -0.15, 0, 0.15, 0.3];
    const run5 = pans.map((pan) => synthVoices({ sources: rig.sources.slice(from) }, { pan })[0]).filter(Boolean);
    assert.equal(run5.length, 5);
    for (let index = 1; index < 5; index++) {
        assert.ok(run5[index].frequency > run5[index - 1].frequency, 'rising');
        assert.ok(Math.abs(run5[index].start - run5[index - 1].start - PULSE / 2) < 1e-6, 'sixteenths');
    }
    assert.ok(onGrid(run5[0].start), 'on the next eighth');
    const chord = scoreAt(THEMES['aube-des-dunes'], stepOf(run5[0].start), 7).chord;
    for (const voice of run5) assert.ok(pitchClasses(chord).has(midiOf(voice.frequency) % 12));
    assert.equal(rig.music.sting('flow'), false, 'no stacked stings');
    rig.music.dispose();
});

void test('Flow V4 storm on the score: tone closes as it approaches, lead dips, ostinato at warn 2, heartbeat at the last chance', () => {
    const rig = audioRig();
    const { music } = rig;
    music.start();
    run(rig, 11);
    const leadBefore = lastOf(synthVoices(rig, { pan: 0.2 })).volume;
    music.setStorm(0.9, 1);
    const tone = rig.nodes.find(
        (item) => item.kind === 'filter' && item.frequency.events.some(([kind]) => kind === 'target')
    );
    assert.ok(tone, 'the tone low-pass is created on demand');
    const target = () => lastOf(tone.frequency.events.filter(([kind]) => kind === 'target'))[1];
    assert.ok(Math.abs(target() - stormShape(0.9).tone) < 1e-6);
    const events = tone.frequency.events.length;
    for (let frame = 0; frame < 30; frame++) music.setStorm(0.9, 1);
    assert.equal(tone.frequency.events.length, events, 'idempotent');
    const from = rig.sources.length;
    run(rig, 14);
    const lead = synthVoices({ sources: rig.sources.slice(from) }, { pan: 0.2 });
    assert.ok(lead.length && lead.every((voice) => voice.volume < leadBefore * 0.85), 'the lead dips under the storm');
    const ostinato = synthVoices({ sources: rig.sources.slice(from) }, { pan: -0.12 });
    assert.ok(ostinato.length >= 12, `eighth-note ostinato ${ostinato.length}`);
    for (const voice of ostinato)
        assert.equal(
            midiOf(voice.frequency) % 12,
            scoreAt(THEMES['aube-des-dunes'], stepOf(voice.start), 7).chord[0] % 12
        );
    assert.equal(thumpsOf(rig, 70, from).length, 0, 'no heartbeat before the last chance');
    const last = rig.sources.length;
    music.setStorm(1, 2);
    run(rig, 17);
    const beats = thumpsOf(rig, 70, last);
    const dubs = thumpsOf(rig, 62, last);
    assert.ok(
        beats.length >= 4 && beats.every((time) => onGrid(time) && stepOf(time) % 4 === 0),
        'lub on beats 0 and 4'
    );
    assert.equal(dubs.length, beats.length);
    dubs.forEach((time, index) => assert.ok(Math.abs(time - beats[index] - PULSE * 0.62) < 1e-6, 'dub just after'));
    assert.deepEqual(music.getStorm().heartbeat, 1);
    // The front recedes: the tone reopens, the tension layers fade out.
    music.setStorm(0.1, 0);
    assert.equal(target(), 20000);
    const calm = rig.sources.length;
    run(rig, 21);
    const tail = thumpsOf(rig, 70, calm);
    assert.ok(tail.length <= 3, 'heartbeat fades within a bar');
    assert.equal(music.getStorm().ostinato, 0);
    music.dispose();
});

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
        const levels = [];
        for (const danger of [0.3, 0.6, 0.9]) {
            state.storm.danger = danger;
            rig.context.currentTime += 1;
            updateAmbient(state);
            levels.push([layers.roar.param.value, layers.rumble.param.value, layers.roarTone.param.value]);
        }
        for (let index = 1; index < levels.length; index++) {
            for (let channel = 0; channel < 3; channel++)
                assert.ok(levels[index][channel] > levels[index - 1][channel]);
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

void test('Flow V4 level table: Flow layers sit with the other layers, the storm chase stays under the score, wind rises to 52', async () => {
    const music = await musicLevels();
    const level = (name: string) => music.find((row) => row.name === name)?.rms ?? NaN;
    const combo = level('full mix · combo L2 speed 20');
    const flowMix = level('full mix · flow III speed 44');
    assert.ok(
        flowMix >= combo - 0.5 && flowMix < combo + 3,
        `Flow is fuller, not louder (${(flowMix - combo).toFixed(1)} dB)`
    );
    const layers = ['L1 arpeggio', 'L2 descant', 'L2 fills', 'speed counter']
        .map((name) => level(`${name} · combo L2 speed 20`))
        .sort((a, b) => a - b);
    const median = (layers[1] + layers[2]) / 2;
    for (const name of ['flow arpeggio', 'flow pad']) {
        const offset = level(`${name} · flow III speed 44`) - median;
        assert.ok(Math.abs(offset) <= 6, `${name} ${offset.toFixed(1)} dB from the layer median`);
    }
    assert.ok(
        level('lead · storm last chance L2 speed 20') < level('lead · combo L2 speed 20') - 3,
        'the lead dips under the storm'
    );
    const ostinato = level('storm ostinato · storm last chance L2 speed 20') - median;
    assert.ok(Math.abs(ostinato) <= 6, `ostinato ${ostinato.toFixed(1)} dB`);
    const ambient = ambientLevels();
    const amb = (prefix: string) => ambient.find((row) => row.name.startsWith(prefix))?.rms ?? NaN;
    const mix = level('full mix · calm L0 speed 7');
    assert.ok(
        amb('wind · Flow, speed 52') > amb('wind · clear, speed 40') &&
            amb('wind · clear, speed 40') > amb('wind · clear, speed 28') + 2
    );
    assert.ok(amb('wind · Flow, speed 52') < mix - 12, 'Flow wind is still a bed');
    const chase = [0.5, 0.8, 1].map((danger) => amb(`storm chase danger ${danger},`));
    assert.ok(chase[0] < chase[1] - 4 && chase[1] < chase[2] - 4, 'the roar grows as the front closes in');
    assert.ok(
        chase[2] < mix - 6 && chase[2] > mix - 18,
        `the wall on the rider: ${(chase[2] - mix).toFixed(1)} dB under the score`
    );
    assert.ok(chase[0] < amb('wind · clear, speed 28') + 2, 'a distant storm does not dominate the ride');
});
