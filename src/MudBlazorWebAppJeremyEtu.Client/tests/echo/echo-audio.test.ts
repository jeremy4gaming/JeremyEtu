import test from 'node:test';
import assert from 'node:assert/strict';
import {
    createMusicPreview,
    MAX_PREVIEW_VOICES,
    previewNotes,
    STINGER_NAMES,
} from '../../Scripts/echo/MusicPreview.ts';
import { EXPERIENCES, getExperience } from '../../Scripts/echo/Catalog.ts';
import { SCORES, scoreTrack } from '../../Scripts/echo/game/Score.ts';
import { required } from '../../Scripts/shared/required.ts';
import {
    getMusicScore,
    resolveScoreId,
    stepEvents,
    harmonyAt,
    layerWeights,
    hash,
    barEvents,
    position,
    validateMusicScore,
    SCORE_IDS,
} from '../../Scripts/echo/MusicScores.ts';
import type { MusicScore } from '../../Scripts/echo/MusicScores.ts';
import {
    renderPluck,
    renderDrum,
    renderImpulse,
    renderPink,
    createRng,
    midiHz,
} from '../../Scripts/echo/Instruments.ts';

class Param {
    value: number;
    constructor(value = 0) {
        this.value = value;
    }
    setValueAtTime(value: number) {
        this.value = value;
    }
    linearRampToValueAtTime(value: number) {
        this.value = value;
    }
    exponentialRampToValueAtTime(value: number) {
        this.value = value;
    }
    setTargetAtTime(value: number) {
        this.value = value;
    }
    cancelScheduledValues() {}
    cancelAndHoldAtTime() {}
}

class Node {
    context: Context;
    kind: string;
    gain = new Param(0);
    frequency = new Param(440);
    Q = new Param(0.7);
    detune = new Param(0);
    playbackRate = new Param(1);
    delayTime = new Param(0);
    pan = new Param(0);
    threshold = new Param(0);
    knee = new Param(0);
    ratio = new Param(0);
    attack = new Param(0);
    release = new Param(0);
    buffer: unknown = null;
    loop = false;
    type = '';
    disconnections = 0;
    started: number | null = null;
    stopped: number | null = null;
    onended: (() => void) | null = null;
    constructor(context: Context, type: string) {
        this.context = context;
        this.kind = type;
        context.nodes.push(this);
    }
    connect() {}
    disconnect() {
        this.disconnections++;
    }
    start(when = this.context.currentTime) {
        this.started = when;
    }
    stop(when = this.context.currentTime) {
        this.stopped = when;
    }
    setPeriodicWave() {}
}

class Context {
    currentTime = 0;
    sampleRate = 22050;
    state = 'suspended';
    nodes: Node[] = [];
    destination = {};
    closed = 0;
    resume(): Promise<void> {
        this.state = 'running';
        return Promise.resolve();
    }
    suspend() {
        this.state = 'suspended';
        return Promise.resolve();
    }
    close() {
        this.state = 'closed';
        this.closed++;
        return Promise.resolve();
    }
    createGain() {
        return new Node(this, 'gain');
    }
    createOscillator() {
        return new Node(this, 'oscillator');
    }
    createBufferSource() {
        return new Node(this, 'source');
    }
    createBiquadFilter() {
        return new Node(this, 'filter');
    }
    createConvolver() {
        return new Node(this, 'convolver');
    }
    createDelay() {
        return new Node(this, 'delay');
    }
    createStereoPanner() {
        return new Node(this, 'panner');
    }
    createPeriodicWave() {
        return { mock: true };
    }
    createBuffer(channels: number, size: number) {
        const stores = Array.from({ length: channels }, () => new Float32Array(size));
        return {
            numberOfChannels: channels,
            length: size,
            sampleRate: this.sampleRate,
            getChannelData: (index: number) => stores[index],
        };
    }
    createDynamicsCompressor() {
        const node = new Node(this, 'limiter');
        return node;
    }
    finishNotes() {
        for (const node of this.nodes) if (node.stopped !== null && node.stopped <= this.currentTime) node.onended?.();
    }
}

const asAudio = (audio: Context) => audio as unknown as AudioContext;

function scoreOf(id: string): MusicScore {
    const score = getMusicScore(id);
    assert.ok(score, `${id} exists`);
    return score;
}

void test('sketch note grid loops predictably, with distinct melodies and deliberate rests', () => {
    for (const track of EXPERIENCES.filter((experience) => experience.kind === 'musical')) {
        const { melody = [], roots = [] } = track;
        for (let step = 0; step < 64; step++) {
            const notes = previewNotes(track, step);
            assert.equal(notes.lead, melody[step % 32]);
            assert.equal(notes.root, roots[Math.floor(step / 8) % 4]);
            assert.equal(notes.chord, step % 8 === 0);
            assert.equal(notes.bass, step % 2 === 0);
        }
        assert.deepEqual(previewNotes(track, 0), previewNotes(track, 32));
        assert.ok(melody.includes(-1));
    }
});

void test('scores are real compositions: long enough to avoid a loop feel, sections, count-in, in-key', () => {
    for (const id of SCORE_IDS) {
        const score = scoreOf(id);
        assert.ok(score.bars >= 16 && score.bars <= 64, `${id} has ${score.bars} bars`);
        const seconds = score.bars * score.grid * score.stepSeconds;
        assert.ok(seconds >= 40 && seconds <= 140, `${id} plays ${seconds.toFixed(0)} s before it loops`);
        assert.ok(score.sections.length >= 3, `${id} has sections`);
        assert.deepEqual(validateMusicScore(score), [], `${id} stays in key`);
    }
    for (const id of ['cadence-aube', 'cadence-cuivre', 'cadence-verre']) {
        const score = scoreOf(id);
        assert.equal(score.introSteps, score.grid, `${id} has a one-bar count-in`);
        assert.ok(
            stepEvents(score, 0).some((event) => event.count),
            `${id} counts in`
        );
        assert.ok(stepEvents(score, score.introSteps).length > 0, `${id} loops after the count`);
    }
    assert.equal(resolveScoreId({ id: 'cadence-aube' }), 'cadence-aube');
    assert.equal(resolveScoreId(getExperience('jardins'), 'gallery'), 'galerie');
});

void test('scheduling is deterministic: same step, same events, no randomness', () => {
    const score = scoreOf('jardins');
    assert.equal(hash(3, 5, 7), hash(3, 5, 7));
    assert.notEqual(hash(3, 5, 7), hash(3, 5, 8));
    const first = JSON.stringify(barEvents(score, 2, 1));
    assert.equal(first, JSON.stringify(barEvents(score, 2, 1)));
    assert.equal(JSON.stringify(stepEvents(score, 10)), JSON.stringify(stepEvents(score, 10)));
    const harmony = harmonyAt(score, 10);
    assert.ok(harmony.tones.length === 4 && Number.isFinite(harmony.root));
    const at = position(score, score.introSteps + score.loopSteps + 3);
    assert.equal(at.pass, 1);
    assert.ok(stepEvents(score, score.introSteps + score.loopSteps).length > 0, 'the loop restarts');
});

void test('intensity layers fade in order and stay bounded', () => {
    const low = layerWeights(0);
    const mid = layerWeights(0.5);
    const high = layerWeights(1);
    assert.deepEqual(low, [1, 0, 0, 0]);
    const [one, two, three] = [required(mid[1], 'mid[1]'), required(mid[2], 'mid[2]'), required(mid[3], 'mid[3]')];
    assert.ok(one > 0 && one >= two && two >= three);
    assert.deepEqual(high, [1, 1, 1, 1]);
    for (let value = 0; value <= 1.001; value += 0.05) {
        const weights = layerWeights(value);
        assert.ok(weights.every((weight) => weight >= 0 && weight <= 1));
    }
});

void test('synthesis is deterministic, bounded and click-free', () => {
    const a = renderPluck(22050, 60, {});
    const b = renderPluck(22050, 60, {});
    assert.deepEqual([...a.data.slice(0, 64)], [...b.data.slice(0, 64)]);
    let peak = 0;
    for (const value of a.data) {
        assert.ok(Number.isFinite(value));
        peak = Math.max(peak, Math.abs(value));
    }
    assert.ok(peak <= 0.9001 && peak > 0.1);
    for (const name of ['kick', 'snare', 'hat', 'shaker', 'wood', 'tom']) {
        const { data } = renderDrum(22050, name);
        assert.ok(data.length > 100);
        for (const value of data) assert.ok(Number.isFinite(value));
    }
    const left = new Float32Array(2205);
    const right = new Float32Array(2205);
    renderImpulse(22050, 0.1, [left, right], {});
    assert.ok(left.some((value) => value !== 0) && right.some((value) => value !== 0));
    // Past the pre-delay the two channels are decorrelated for width.
    assert.notDeepEqual([...left.slice(300, 332)], [...right.slice(300, 332)]);
    const rng = createRng(7);
    assert.equal(rng(), createRng(7)());
    assert.ok(Math.abs(midiHz(69) - 440) < 1e-9);
    const pink = renderPink(22050, 0.5, 99);
    assert.ok(pink.length > 100 && pink.every((value) => Number.isFinite(value)));
});

void test('audio never initializes or plays before explicit activation, and each instance owns its graph', async (context) => {
    let created = 0;
    const audio = new Context();
    const music = createMusicPreview({
        contextFactory: () => {
            created++;
            return asAudio(audio);
        },
    });
    const other = createMusicPreview({ contextFactory: () => asAudio(new Context()) });
    context.after(async () => {
        await music.dispose();
        await other.dispose();
    });
    assert.equal(created, 0);
    assert.equal(music.snapshot().state, 'uninitialized');
    music.effect('jump');
    assert.equal(created, 0);
    assert.equal(await music.play(), true);
    assert.equal(created, 1);
    assert.ok(music.snapshot().voices > 0);
    assert.equal(other.snapshot().voices, 0);
    assert.equal(other.snapshot().state, 'uninitialized');
    assert.equal(await music.play(), true);
    assert.equal(created, 1);
});

void test('independent volume buses normalize settings and are disconnected on disposal', async (context) => {
    const audio = new Context();
    const music = createMusicPreview({ contextFactory: () => asAudio(audio) });
    context.after(() => music.dispose());
    await music.play();
    music.setVolumes({ master: 35, music: 65, effects: 1000, ambient: -2 });
    const buses = audio.nodes.filter((node) => node.kind === 'gain').slice(0, 4);
    assert.deepEqual(
        buses.map((node) => node.gain.value),
        [0.35, 0.65, 1, 0]
    );
    await music.dispose();
    assert.ok(buses.every((node) => node.disconnections === 1));
    assert.equal(audio.closed, 1);
    assert.equal(music.snapshot().voices, 0);
    await music.dispose();
    assert.equal(audio.closed, 1);
});

void test('pause retires voices, freezes the beat and resumes without a duplicate downbeat', async (context) => {
    const audio = new Context();
    const music = createMusicPreview({ contextFactory: () => asAudio(audio) });
    context.after(() => music.dispose());
    await music.play();
    audio.currentTime = 0.4;
    const before = music.position();
    music.pause();
    assert.equal(music.snapshot().voices, 0);
    assert.equal(music.snapshot().paused, true);
    assert.ok(audio.nodes.filter((node) => node.kind === 'source').every((node) => node.stopped !== null));
    // The gate fades out first; the context suspends ~90 ms later to let the fade land.
    await new Promise((resolve) => setTimeout(resolve, 130));
    assert.equal(audio.state, 'suspended');
    audio.currentTime = 600;
    assert.deepEqual(music.position(), before);
    await music.play();
    assert.deepEqual(music.position(), before);
    // The next note sits just outside the lookahead; let the clock run so the
    // scheduler reaches it, then the frozen phrase sounds again.
    audio.currentTime += 0.1;
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.ok(music.snapshot().voices > 0, 'resume re-schedules the frozen phrase');
    assert.equal(music.snapshot().playing, true);
});

void test('track changes reset the sketch, but mute never starts a new track or an ambient loop', async (context) => {
    const audio = new Context();
    const music = createMusicPreview({ contextFactory: () => asAudio(audio) });
    context.after(() => music.dispose());
    await music.play();
    audio.currentTime = 1;
    music.setTrack(getExperience('marees'));
    assert.equal(music.snapshot().track, 'marees');
    assert.equal(music.position().beats, 0);
    assert.equal(music.position().bpm, 112);
    music.stop();
    const allocated = audio.nodes.length;
    music.setTrack(getExperience('orage'));
    music.effect('attack');
    assert.equal(audio.nodes.length, allocated);
    assert.equal(music.snapshot().voices, 0);
    assert.equal(music.snapshot().playing, false);
    assert.equal(music.position().bpm, 128);
});

void test('voice cap, note end and disposal release every owned oscillator/gain/source', async (context) => {
    const audio = new Context();
    const music = createMusicPreview({ contextFactory: () => asAudio(audio) });
    context.after(() => music.dispose());
    await music.play();
    for (let index = 0; index < 200; index++) music.effect(index % 2 ? 'jump' : 'attack');
    assert.ok(music.snapshot().voices <= MAX_PREVIEW_VOICES);
    audio.currentTime = 10;
    audio.finishNotes();
    assert.equal(music.snapshot().voices, 0);
    await music.dispose();
    assert.equal(await music.play(), false);
    assert.ok(audio.nodes.every((node) => node.disconnections > 0));
    assert.equal(audio.state, 'closed');
});

void test('late AudioContext resume after mute or disposal never starts a ghost soundtrack', async () => {
    const audio = new Context();
    let resume = () => {};
    audio.resume = () =>
        new Promise<void>((resolve) => {
            resume = resolve;
        });
    const music = createMusicPreview({ contextFactory: () => asAudio(audio) });
    const opening = music.play();
    music.stop();
    resume();
    assert.equal(await opening, false);
    assert.equal(music.snapshot().voices, 0);
    assert.equal(music.snapshot().playing, false);
    const second = music.play();
    await music.dispose();
    resume();
    assert.equal(await second, false);
    assert.equal(music.snapshot().disposed, true);
    assert.equal(music.snapshot().voices, 0);
    assert.equal(audio.closed, 1);
});

void test('unsupported / failing audio is recoverable, leaves silence and reports once', async () => {
    let errors = 0;
    const music = createMusicPreview({
        contextFactory: () => {
            throw new Error('No audio device');
        },
        onError: () => {
            errors++;
        },
    });
    assert.equal(await music.play(), false);
    assert.equal(errors, 1);
    assert.equal(music.snapshot().voices, 0);
    assert.equal(music.snapshot().playing, false);
    await music.dispose();
});

void test('seek moves the transport to a checkpoint: no stale voices, the beat follows, and it works while paused', async (context) => {
    const audio = new Context();
    const music = createMusicPreview({
        contextFactory: () => asAudio(audio),
        track: scoreTrack(required(SCORES[0], 'SCORES[0]')),
    });
    context.after(() => music.dispose());
    await music.play();
    audio.currentTime = 3;
    music.seek(12.5);
    assert.ok(Math.abs(music.time() - 12.5) < 1e-9, 'the transport starts at the target');
    assert.ok(Math.abs(music.position().beats - (12.5 * 96) / 60) < 1e-6);
    assert.ok(music.snapshot().voices > 0, 'notes of the new position are scheduled');
    audio.currentTime = 3.4;
    assert.ok(Math.abs(music.time() - 12.9) < 0.1, `time advances from the sought position (${music.time()})`);
    music.pause();
    music.seek(40);
    assert.equal(music.snapshot().voices, 0, 'seeking while paused sounds nothing');
    assert.ok(Math.abs(music.time() - 40) < 1e-9);
    music.seek(-5);
    assert.equal(music.time(), 0, 'a negative target clamps to the start');
    music.seek(Number.NaN);
    assert.equal(music.time(), 0);
});

void test('effects stay in key, never schedule in the past, and respect the voice cap', async (context) => {
    const audio = new Context();
    const track = scoreTrack(required(SCORES[1], 'SCORES[1]'));
    const music = createMusicPreview({ contextFactory: () => asAudio(audio), track });
    context.after(() => music.dispose());
    await music.play();
    music.seek(2);
    const before = audio.nodes.filter((node) => node.kind === 'oscillator').length;
    music.effect('jump', { melodic: true });
    const made = audio.nodes.filter((node) => node.kind === 'oscillator').slice(before);
    assert.ok(made.length >= 1, 'a melodic effect sounds');
    for (const node of made) {
        assert.ok(node.started !== null && node.started >= audio.currentTime - 1e-9, 'never scheduled in the past');
        const midi = Math.round(12 * Math.log2(node.frequency.value / 440)) + 69;
        const score = scoreOf(resolveScoreId(track));
        const harmony = harmonyAt(score, Math.floor(music.time() / score.stepSeconds));
        // The breath scoop and detune glide up to a semitone, so allow ±1.
        const allowed = new Set([...harmony.tones, ...harmony.scale]);
        const pc = ((midi % 12) + 12) % 12;
        const near = [...allowed].some((tone) => Math.min((pc - tone + 12) % 12, (tone - pc + 12) % 12) <= 1);
        assert.ok(near, `near-key pitch ${midi}`);
    }
    for (let index = 0; index < 100; index++) {
        audio.currentTime += 0.04;
        music.effect(index % 2 ? 'attack' : 'jump', { melodic: true });
    }
    assert.ok(music.snapshot().voices <= MAX_PREVIEW_VOICES);
    const silent = createMusicPreview({ contextFactory: () => asAudio(new Context()) });
    silent.effect('jump', { melodic: true });
    assert.equal(silent.snapshot().voices, 0, 'before activation nothing sounds');
    await silent.dispose();
});

void test('intensity, mood and stingers extend the transport without breaking it', async (context) => {
    const audio = new Context();
    // Clamping commits immediately while stopped.
    const stopped = createMusicPreview({ contextFactory: () => asAudio(new Context()) });
    context.after(() => stopped.dispose());
    stopped.setIntensity(0);
    assert.equal(stopped.snapshot().intensity, 0);
    stopped.setIntensity(2);
    assert.equal(stopped.snapshot().intensity, 1);
    stopped.setIntensity(-1);
    assert.equal(stopped.snapshot().intensity, 0);
    stopped.setIntensity(Number.NaN);
    assert.equal(stopped.snapshot().intensity, 0);
    // While playing the request glides instead of jumping: no restart, no silence gap.
    const second = createMusicPreview({ contextFactory: () => asAudio(audio) });
    context.after(() => second.dispose());
    await second.play();
    second.setIntensity(1);
    second.setMood('gallery');
    assert.equal(second.snapshot().score, 'galerie');
    assert.equal(second.snapshot().mood, 'gallery');
    second.setMood('level');
    assert.equal(second.snapshot().mood, 'level');
    assert.ok(STINGER_NAMES.length > 0);
    assert.equal(second.stinger('nope'), false);
    assert.equal(typeof second.stinger('checkpoint'), 'boolean');
    await second.dispose();
});
