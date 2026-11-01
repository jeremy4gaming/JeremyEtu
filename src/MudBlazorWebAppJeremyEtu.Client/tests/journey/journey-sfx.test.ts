import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    createSfx,
    SFX_EVENTS,
    PICKUP_LADDER,
    PICKUP_CHAIN_WINDOW,
    BIOME_ROOTS,
    GLIDE_LEASE,
    RARE_EVENT_KINDS,
    pickupStep,
    rareEventKind,
    CARVE_LEASE,
    CARVE_SPEED,
    SPIN_STEPS,
    carveTargets,
} from '../../Scripts/journey/Sfx.ts';
import type { CarveTargets, SfxInput, SfxOptions } from '../../Scripts/journey/Sfx.ts';
import { THEMES } from '../../Scripts/journey/Music.ts';

type ParamEvent = [kind: string, ...values: number[]];
interface RigParam {
    value: number;
    events: ParamEvent[];
    setValueAtTime(value: number, time: number): void;
    linearRampToValueAtTime(value: number, time: number): void;
    exponentialRampToValueAtTime(value: number, time: number): void;
    setTargetAtTime(value: number, time: number): void;
    cancelScheduledValues(time: number): void;
}
interface RigNode {
    kind: string;
    outputs: RigNode[];
    disconnected: boolean;
    connect(next: RigNode): RigNode;
    disconnect(): void;
    gain: RigParam;
    frequency: RigParam;
    Q: RigParam;
    pan: RigParam;
    playbackRate: RigParam;
    type?: string;
    start?: (time: number, offset?: number) => void;
    stop?: (time?: number) => void;
    started?: number;
    offset?: number | undefined;
    stopped?: number;
    ended?: boolean;
    onended?: () => void;
}
interface RigContext {
    state: string;
    currentTime: number;
    sampleRate: number;
    destination: RigNode;
    createGain(): RigNode;
    createBiquadFilter(): RigNode;
    createOscillator(): RigNode;
    createBufferSource(): RigNode;
    createBuffer(channels: number, length: number, rate: number): { duration: number; getChannelData(): Float32Array };
    createStereoPanner?: () => RigNode;
}
interface AudioRig {
    context: RigContext;
    nodes: RigNode[];
    sources: StartedNode[];
    buffers: number;
    tick(time: number): void;
}
interface StartedNode extends RigNode {
    started: number;
}
type Sfx = ReturnType<typeof createSfx>;
type Built = { played: boolean; created: RigNode[] };

function defined<T>(value: T | null | undefined): T {
    assert.ok(value !== null && value !== undefined);
    return value;
}

// Deterministic PRNG (mulberry32) to inject as the variation source.
function sfxOn(
    rig: AudioRig,
    random?: () => number,
    options?: SfxOptions,
    destination: RigNode = rig.context.destination
) {
    return createSfx(rig.context as unknown as BaseAudioContext, destination as unknown as AudioNode, random, options);
}

function seeded(seed: number) {
    let value = seed >>> 0;
    return () => {
        value = (value + 0x6d2b79f5) >>> 0;
        let t = value;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function audioRig({ state = 'running', stereo = true } = {}): AudioRig {
    const nodes: RigNode[] = [];
    const sources: StartedNode[] = [];
    const param = (initial: number): RigParam => ({
        value: initial,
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
            assert.ok(value > 0, 'exponential ramps must never target zero');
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
    const node = (kind: string): RigNode => {
        const result: RigNode = {
            kind,
            outputs: [],
            disconnected: false,
            connect(next) {
                this.outputs.push(next);
                return next;
            },
            disconnect() {
                this.disconnected = true;
            },
            gain: param(1),
            frequency: param(350),
            Q: param(1),
            pan: param(0),
            playbackRate: param(1),
        };
        nodes.push(result);
        return result;
    };
    const source = (kind: string) => {
        const result = node(kind);
        result.start = (time, offset) => {
            assert.equal(result.started, undefined, 'a source may start only once');
            result.started = time;
            result.offset = offset;
            sources.push(result as StartedNode);
        };
        result.stop = (time?: number) => {
            assert.notEqual(result.started, undefined, 'stop before start throws in browsers');
            result.stopped = time ?? context.currentTime;
        };
        return result;
    };
    const context: RigContext = {
        state,
        currentTime: 10,
        sampleRate: 100,
        destination: node('destination'),
        createGain: () => node('gain'),
        createBiquadFilter: () => node('filter'),
        createOscillator: () => source('oscillator'),
        createBufferSource: () => source('buffer'),
        createBuffer: (channels: number, length: number, rate: number) => {
            rig.buffers++;
            const data = new Float32Array(length);
            return { duration: length / rate, getChannelData: () => data };
        },
    };
    if (stereo) context.createStereoPanner = () => node('panner');
    const rig: AudioRig = {
        context,
        nodes,
        sources,
        buffers: 0,
        // Advance the audio clock and fire onended for every source that has stopped.
        tick(time: number) {
            context.currentTime = time;
            for (const item of sources) {
                if (!item.ended && item.stopped !== undefined && item.stopped <= time) {
                    item.ended = true;
                    item.onended?.();
                }
            }
        },
    };
    return rig;
}

const PARAMS: Record<string, SfxInput> = {
    jump: { charge: 0.7 },
    landClean: { turns: 2 },
    pickup: { chainIndex: 3 },
    comboBank: { multiplier: 5 },
    grindJoint: { index: 2, noteIndex: 4 },
    glideLoop: { lift: 0.7 },
    // Flow V4.
    carve: { speed: 30, pump: true },
    boost: { amount: 3 },
    spin: { turn: 2 },
    chain: { count: 6, special: true },
    gapClear: { width: 8, close: true },
    rockHit: { kind: 'pillar' },
    flowStart: { level: 2 },
    stormWarn: { level: 3 },
};

void test('every event plays without throwing, even with missing or invalid params', () => {
    const rig = audioRig();
    const bus = rig.context.createGain();
    const sfx = sfxOn(rig, seeded(1), { maxVoices: 32 }, bus);
    assert.equal(SFX_EVENTS.length, 35);
    for (const name of SFX_EVENTS) {
        assert.equal(sfx.play(name, PARAMS[name]), true, `${name} should schedule`);
    }
    rig.tick(20);
    for (const name of SFX_EVENTS) {
        for (const params of [undefined, null, {}, { charge: NaN, turns: -3, chainIndex: Infinity, multiplier: 'x' }]) {
            assert.doesNotThrow(() => sfx.play(name, params as SfxInput));
        }
        rig.tick(rig.context.currentTime + 2);
    }
    assert.equal(sfx.play('unknownEvent'), false);
    assert.ok(rig.sources.every((item) => Number.isFinite(item.started) && Number.isFinite(item.stopped)));
    // Audible oscillators stay in 20 Hz..8 kHz; a sub-audio LFO (the carve's
    // grain) only drives a gain's AudioParam, never the output.
    const modulators = new Set(
        rig.nodes.filter((item) => item.kind === 'gain' && item.outputs.some((next) => !next.kind))
    );
    const audible = rig.nodes.filter(
        (item) => item.kind === 'oscillator' && !item.outputs.some((next) => modulators.has(next))
    );
    assert.ok(
        audible.every((item) =>
            item.frequency.events.every(([, value]) => Number.isFinite(value) && value > 20 && value < 8000)
        )
    );
    const lfos = rig.nodes.filter(
        (item) => item.kind === 'oscillator' && item.outputs.some((next) => modulators.has(next))
    );
    assert.ok(
        lfos.length > 0 && lfos.every((item) => item.frequency.events.every(([, value]) => value >= 4 && value <= 30))
    );
    sfx.dispose();
});

void test('each event routes into the supplied SFX bus and is audibly distinct', () => {
    const rig = audioRig();
    const bus = rig.context.createGain();
    const sfx = sfxOn(rig, seeded(2), { maxVoices: 32 }, bus);
    const moduleBus = rig.nodes.find((item) => item.outputs.includes(bus));
    assert.ok(moduleBus, 'module output connects to the destination it was given');
    const signatures = new Set();
    for (const name of SFX_EVENTS) {
        const before = rig.nodes.length;
        sfx.play(name, PARAMS[name]);
        const created = rig.nodes.slice(before);
        const kinds = created.map((item) => item.kind).join(',');
        const firstPitch = created.find((item) => item.kind === 'oscillator')?.frequency.events[0][1] ?? 0;
        signatures.add(`${kinds}|${Math.round(firstPitch)}`);
        rig.tick(rig.context.currentTime + 3);
    }
    assert.equal(signatures.size, SFX_EVENTS.length, 'no two events share the same graph and pitch');
    sfx.dispose();
});

void test('ended voices disconnect every node they created; one noise buffer is shared', () => {
    const rig = audioRig();
    const sfx = sfxOn(rig, seeded(3), { maxVoices: 32 });
    const baseline = rig.nodes.length;
    for (let round = 0; round < 3; round++) {
        for (const name of SFX_EVENTS) sfx.play(name, PARAMS[name]);
        rig.tick(rig.context.currentTime + 1.2);
    }
    rig.tick(rig.context.currentTime + 5);
    const created = rig.nodes.slice(baseline);
    assert.ok(created.length > 100);
    assert.ok(
        created.every((item) => item.disconnected),
        'no per-play node left connected'
    );
    assert.equal(sfx.stats().pending, 0);
    assert.equal(sfx.stats().active, 0);
    assert.equal(rig.buffers, 1, 'sand hiss reuses one cached noise buffer');
    sfx.dispose();
});

void test('global voice cap is respected; low priority cannot steal a milestone', () => {
    const rig = audioRig();
    const sfx = sfxOn(rig, seeded(4), { maxVoices: 4 });
    for (const name of ['act', 'milestone', 'wipeout', 'skyway', 'comboBank', 'landClean', 'comboLost']) {
        assert.equal(sfx.play(name, PARAMS[name]), true);
        assert.ok(sfx.stats().active <= 4);
    }
    assert.ok(sfx.stats().stolen >= 3);
    // Only priority-3 voices remain plus one priority-2; now fill with priority 3.
    rig.tick(10.6);
    sfx.play('wipeout');
    const before = sfx.stats();
    assert.ok(before.active <= 4);
    // A low-priority jump may not displace priority-3 cues once the cap is full of them.
    const full = audioRig();
    const quiet = sfxOn(full, seeded(4), { maxVoices: 2 });
    quiet.play('act');
    quiet.play('milestone');
    assert.equal(quiet.play('jump', { charge: 1 }), false);
    assert.equal(quiet.stats().active, 2);
    assert.equal(quiet.stats().dropped, 1);
    sfx.dispose();
    quiet.dispose();
});

void test('rapid pickups never stack: spaced into a short arpeggio, at most three voices, overflow dropped', () => {
    const rig = audioRig();
    const sfx = sfxOn(rig, seeded(5));
    const starts: number[] = [];
    for (let index = 0; index < 12; index++) {
        const before = rig.sources.length;
        if (sfx.play('pickup')) starts.push(rig.sources[before].started);
        const live = sfx.stats();
        assert.ok(live.active <= 3, 'pickup voices are capped');
    }
    assert.ok(starts.length >= 3 && starts.length <= 5, `deferred within queue only (${starts.length})`);
    for (let index = 1; index < starts.length; index++) {
        assert.ok(starts[index] - starts[index - 1] >= 0.05 - 1e-9, 'same-event starts keep the minimum gap');
    }
    assert.ok((starts.at(-1) as number) - 10 <= 0.17);
    assert.ok(sfx.stats().dropped >= 7);
    // Same-event cap: a fourth concurrent pickup fades the oldest (gain cancel + short target).
    const stolen = rig.nodes.filter(
        (item) => item.kind === 'gain' && item.gain.events.some(([kind]) => kind === 'cancel')
    );
    assert.equal(stolen.length, sfx.stats().stolen);
    sfx.dispose();
});

function pickupPitches(
    rig: AudioRig,
    sfx: Sfx,
    times: number[],
    params: (index: number) => SfxInput = () => undefined
) {
    return times.map((time, index) => {
        rig.tick(time);
        const before = rig.nodes.length;
        assert.equal(sfx.play('pickup', params(index)), true);
        return defined(rig.nodes.slice(before).find((item) => item.kind === 'oscillator')).frequency.events[0][1];
    });
}

void test('pickup ladder rises within the pentatonic scale, then resets after a pause or chainIndex 0', () => {
    assert.deepEqual(
        PICKUP_LADDER.map((_, index) => PICKUP_LADDER[pickupStep(index)]),
        [...PICKUP_LADDER]
    );
    assert.equal(pickupStep(-4), 0);
    assert.equal(pickupStep(NaN), 0);
    const top = PICKUP_LADDER.length - 1;
    assert.deepEqual([top + 1, top + 2, top + 3].map(pickupStep), [top - 1, top, top - 1], 'alternates at the top');
    const rig = audioRig();
    const sfx = sfxOn(rig, seeded(6));
    const times = PICKUP_LADDER.map((_, index) => 10 + index * 0.3);
    const rising = pickupPitches(rig, sfx, times);
    for (let index = 1; index < rising.length; index++) assert.ok(rising[index] > rising[index - 1], 'ladder rises');
    const tonic = 440 * 2 ** ((BIOME_ROOTS['aube-des-dunes'] + 12 - 69) / 12);
    for (const [index, pitch] of rising.entries()) {
        const expected = tonic * 2 ** (PICKUP_LADDER[index] / 12);
        assert.ok(Math.abs(1200 * Math.log2(pitch / expected)) <= 5.01, 'only a few cents of humanising detune');
    }
    const [reset] = pickupPitches(rig, sfx, [(times.at(-1) as number) + PICKUP_CHAIN_WINDOW + 0.1]);
    assert.ok(Math.abs(1200 * Math.log2(reset / tonic)) <= 5.01, 'a pause restarts the ladder');
    const explicit = pickupPitches(rig, sfx, [30, 30.3, 30.6, 30.9], (index) => ({ chainIndex: [0, 1, 2, 0][index] }));
    assert.ok(explicit[1] > explicit[0] && explicit[2] > explicit[1]);
    assert.ok(Math.abs(1200 * Math.log2(explicit[3] / tonic)) <= 5.01, 'explicit chainIndex 0 resets');
    sfx.setBiome('les-falaises-roses');
    const [bflat] = pickupPitches(rig, sfx, [40], () => ({ chainIndex: 0 }));
    assert.ok(bflat < tonic, 'biome key follows the score');
    sfx.dispose();
});

void test('biome roots stay in the key of each Music.js theme', () => {
    assert.equal(Object.keys(BIOME_ROOTS).length, Object.keys(THEMES).length, 'every theme has an Sfx key');
    // Cues are built from major intervals: a major theme uses its tonic and a
    // minor theme uses its relative major (same key signature, same pentatonic).
    const TONAL = [
        'jump',
        'landClean',
        'comboBank',
        'comboLost',
        'skyway',
        'milestone',
        'act',
        'uiClick',
        'pause',
        'resume',
        'grindStart',
        'cadence',
        'glideOpen',
        'glideClose',
        'thermalNear',
    ];
    for (const [id, theme] of Object.entries(THEMES)) {
        const [first] = theme.chords;
        const minor = first[3] - first[2] === 3;
        assert.equal(BIOME_ROOTS[id], first[0] + 12 + (minor ? 3 : 0), id);
        assert.ok(BIOME_ROOTS[id] >= 40 && BIOME_ROOTS[id] <= 84, `${id}: root within setKey's clamp`);
        // The union of the theme's chord tones is its key (including the
        // harmonic-minor G# of 'arches-de-lune').
        const key = new Set(theme.chords.flat().map((note) => note % 12));
        const rig = audioRig();
        const sfx = sfxOn(rig, seeded(9));
        sfx.setBiome(id);
        assert.equal(sfx.stats().root, BIOME_ROOTS[id]);
        let time = 10;
        const cue = (name: string, params: SfxInput) => {
            time += 2;
            rig.tick(time);
            assert.equal(sfx.play(name, params), true, name);
        };
        for (const name of TONAL) cue(name, { turns: 4, multiplier: 5, charge: 0.7 });
        for (const kind of RARE_EVENT_KINDS)
            for (let turn = 0; turn < 2; turn++) {
                time += 1;
                cue('rareEvent', { kind });
            }
        for (let index = 0; index < PICKUP_LADDER.length; index++) cue('pickup', { chainIndex: index });
        for (let index = 0; index < PICKUP_LADDER.length + 2; index++) cue('grindJoint', { index, noteIndex: index });
        // Fundamentals only: a detune of at most 20 cents is allowed, and the
        // inharmonic x2.76 bell partials (about 43 cents off) are skipped.
        const pitches = rig.sources
            .filter((item) => item.kind === 'oscillator')
            .map((item) => 69 + 12 * Math.log2(item.frequency.events[0][1] / 440))
            .filter((pitch) => Math.abs(pitch - Math.round(pitch)) < 0.25)
            .map(Math.round);
        assert.ok(pitches.length > 30);
        const outside = pitches.filter((pitch) => !key.has(pitch % 12));
        assert.deepEqual(outside, [], `${id}: tonal cues outside the score's key`);
        sfx.dispose();
    }
});

function capture(seed: number) {
    const rig = audioRig();
    const sfx = sfxOn(rig, seeded(seed));
    for (const [index, name] of ['landOrdinary', 'landOrdinary', 'jump', 'pickup', 'landClean', 'wipeout'].entries()) {
        rig.tick(10 + index * 0.7);
        sfx.play(name, PARAMS[name]);
    }
    sfx.dispose();
    return rig.nodes.map((item) => [
        item.kind,
        item.frequency.events,
        item.gain.events,
        item.pan.value,
        item.started,
        item.offset,
    ]);
}

void test('variation is deterministic with an injected random and differs across seeds', () => {
    assert.deepEqual(capture(42), capture(42));
    assert.notDeepEqual(capture(42), capture(43));
    // Repeated identical events are never byte-identical.
    const rig = audioRig();
    const sfx = sfxOn(rig, seeded(7));
    const thumps = [];
    for (let index = 0; index < 5; index++) {
        rig.tick(10 + index);
        const before = rig.nodes.length;
        sfx.play('landOrdinary');
        thumps.push(defined(rig.nodes.slice(before).find((item) => item.kind === 'oscillator')).frequency.events[0][1]);
    }
    assert.equal(new Set(thumps).size, thumps.length);
    // A broken random source cannot produce NaN parameters.
    const bad = audioRig();
    const odd = sfxOn(bad, () => NaN);
    assert.equal(odd.play('landClean', { turns: 3 }), true);
    assert.ok(bad.nodes.every((item) => item.frequency.events.every(([, value]) => Number.isFinite(value))));
    odd.dispose();
    sfx.dispose();
});

void test('dispose silences everything, disconnects the bus and makes play a no-op', () => {
    const rig = audioRig();
    const sfx = sfxOn(rig, seeded(8));
    sfx.play('act');
    sfx.play('pickup');
    sfx.dispose();
    assert.ok(rig.nodes.filter((item) => item.kind !== 'destination').every((item) => item.disconnected));
    assert.ok(rig.sources.every((item) => item.stopped !== undefined));
    const count = rig.nodes.length;
    for (const name of SFX_EVENTS) assert.equal(sfx.play(name), false);
    assert.equal(rig.nodes.length, count, 'no nodes after dispose');
    assert.doesNotThrow(() => {
        sfx.dispose();
        rig.tick(30);
    });
    assert.equal(sfx.stats().active, 0);
});

void test('suspended, closed or failing contexts never throw and never queue a burst', () => {
    for (const state of ['suspended', 'closed', 'interrupted']) {
        const rig = audioRig({ state });
        const sfx = sfxOn(rig, seeded(9));
        const count = rig.nodes.length;
        for (const name of SFX_EVENTS) assert.equal(sfx.play(name, PARAMS[name]), false);
        assert.equal(rig.nodes.length, count);
        rig.context.state = 'running';
        assert.equal(sfx.play('uiClick'), true, 'plays again once the gesture resumed the context');
        sfx.dispose();
    }
    const broken = audioRig();
    broken.context.createOscillator = () => {
        throw new Error('InvalidStateError');
    };
    const sfx = sfxOn(broken, seeded(10));
    // Noise-only events (grab, glideLoop, and without params the Flow V4
    // boost and distant storm roll) still play; every failed build is released.
    const survivors: string[] = [];
    assert.doesNotThrow(() => {
        for (const name of SFX_EVENTS) {
            const before = broken.nodes.length;
            if (sfx.play(name)) survivors.push(name);
            else
                assert.ok(
                    broken.nodes.slice(before).every((item) => item.disconnected),
                    `${name}: partial graph released`
                );
        }
    });
    assert.deepEqual(survivors, ['grab', 'glideLoop', 'boost', 'stormWarn']);
    sfx.dispose();
    const none = { state: 'running', currentTime: 0 };
    assert.doesNotThrow(() => {
        const dead = createSfx(none as unknown as BaseAudioContext, null as unknown as AudioNode);
        dead.play('jump');
        dead.dispose();
    });
    const mono = audioRig({ stereo: false });
    const plain = sfxOn(mono, seeded(11));
    assert.equal(plain.play('milestone'), true, 'works without StereoPannerNode (older Safari)');
    plain.dispose();
});

// Envelope value at `time` from recorded set/exponential automation events.
function envelopeAt(events: ParamEvent[], time: number) {
    let value = 0;
    let previous: [number, number] | null = null;
    for (const [kind, target, at] of events) {
        if (at > time) {
            if (kind === 'exponential' && previous) {
                const ratio = (time - previous[1]) / (at - previous[1]);
                return previous[0] * (target / previous[0]) ** ratio;
            }
            return value;
        }
        value = target;
        previous = [target, at];
    }
    return value;
}

void test('event levels are balanced: gentle peaks, UI quieter than rewards', () => {
    const peaks: Record<string, number> = {};
    for (const name of SFX_EVENTS) {
        const rig = audioRig();
        const sfx = sfxOn(rig, () => 0.5);
        const before = rig.nodes.length;
        sfx.play(name, PARAMS[name]);
        const created = rig.nodes.slice(before);
        const out = created[0].gain.value;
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
    assert.ok(peaks.uiClick < peaks.pickup && peaks.uiClick < peaks.milestone);
    assert.ok(peaks.landOrdinary < peaks.landDifficult && peaks.landDifficult < peaks.wipeout);
});

const cents = (pitch: number, midi: number) => Math.abs(1200 * Math.log2(pitch / (440 * 2 ** ((midi - 69) / 12))));
const fundamentals = (created: RigNode[]) =>
    created.filter((item) => item.kind === 'oscillator').map((item) => item.frequency.events[0][1]);

void test('grind joints ring the pickup ladder in the biome key; rate-limited; cadence resolves on the tonic', () => {
    const rig = audioRig();
    const sfx = sfxOn(rig, seeded(12));
    sfx.setBiome('les-falaises-roses');
    const root = BIOME_ROOTS['les-falaises-roses'];
    const joint = (time: number, params?: SfxInput) => {
        rig.tick(time);
        const before = rig.nodes.length;
        assert.equal(sfx.play('grindJoint', params), true);
        return fundamentals(rig.nodes.slice(before))[0];
    };
    assert.equal(sfx.play('grindStart'), true);
    // No params: joints count up from grindStart and climb the ladder, alternating at the top.
    const pitches = Array.from({ length: 10 }, (_, index) => joint(10.2 + index * 0.2));
    for (const [index, pitch] of pitches.entries()) {
        assert.ok(
            cents(pitch, root + PICKUP_LADDER[pickupStep(index)]) <= 5.01,
            `joint ${index} on the ladder, octave below pickups`
        );
    }
    assert.ok(
        cents(joint(13, { index: 0, noteIndex: 5 }), root + PICKUP_LADDER[5]) <= 5.01,
        'noteIndex picks the note'
    );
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
    assert.ok(cents(oscillators[0].frequency.events[0][1], root + 14) <= 5.01);
    const last = oscillators.reduce((a, b) => ((b.started as number) > (a.started as number) ? b : a));
    assert.ok(cents(last.frequency.events[0][1], root + 12) <= 6.01, 'lands on the tonic');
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
    const targets = band.frequency.events.filter(([kind]) => kind === 'target').map(([, value]) => value);
    assert.ok(targets.length < 40, `renewals are throttled (${targets.length})`);
    assert.ok((targets.at(-1) as number) > targets[0] * 1.8, 'air band opens with lift');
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

void test('rareEvent: one soft in-key cue per kind, generic shimmer for unknown kinds, rotated voicings, cleaned up', () => {
    assert.equal(rareEventKind('Leviathan'), 'leviathan');
    assert.equal(rareEventKind('sand_whales'), 'leviathan');
    assert.equal(rareEventKind('moon-veil'), 'moonVeil');
    assert.equal(rareEventKind('Migration des grues'), 'cranes');
    for (const kind of ['fogbow', 'bloom', 'eclipse', '', 42, null, undefined, 'x'.repeat(99)]) {
        assert.equal(rareEventKind(kind), 'shimmer', String(kind));
    }
    const rig = audioRig();
    const sfx = sfxOn(rig, () => 0.5, { maxVoices: 32 });
    const baseline = rig.nodes.length;
    const graphs = new Map();
    let time = 10;
    for (const kind of [...RARE_EVENT_KINDS, 'unknown-thing']) {
        time += 8;
        rig.tick(time);
        const before = rig.nodes.length;
        assert.equal(sfx.play('rareEvent', { kind }), true, kind);
        const created = rig.nodes.slice(before);
        // Soft: worst-case in-phase peak on the bus stays gentle.
        const out = created[0].gain.value;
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
            created.filter((item) => item.started !== undefined).every((item) => (item.stopped as number) < time + 7),
            kind
        );
        graphs.set(
            kind,
            fundamentals(created)
                .map(Math.round)
                .sort((a, b) => a - b)
                .join(',')
        );
    }
    assert.equal(graphs.get('unknown-thing'), graphs.get('shimmer'), 'unknown kinds play the generic shimmer');
    graphs.delete('unknown-thing');
    assert.equal(new Set([...graphs.values()]).size, RARE_EVENT_KINDS.length, 'each kind is its own gesture');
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

void test('R4 level table: every SFX within 6 dB of its role median; roles keep their order', async () => {
    const { sfxLevels, roleSpread } = await import('./journey-audio-levels.ts');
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
    assert.ok(loopGains.every((item) => lastEvent(item.gain)[0] === 'target' && lastEvent(item.gain)[1] < 0.001));
    rig.tick(10.6);
    assert.equal(sfx.stats().pending, 0, 'the loop ends and disconnects');
    assert.equal(sfx.play('glideLoop', { lift: 0.4 }), true, 'not blocked like a close');
    sfx.dispose();
    assert.doesNotThrow(() => sfx.hush());
});

// ------------------------------------------------------------ Flow V4
const lastEvent = (param: RigParam) => defined(param.events.at(-1));
const midiPitch = (frequency: number) => 69 + 12 * Math.log2(frequency / 440);
const built = (rig: AudioRig, sfx: Sfx, name: string, params?: SfxInput): Built => {
    const before = rig.nodes.length;
    const played = sfx.play(name, params);
    return { played, created: rig.nodes.slice(before) };
};

void test('Flow V4 cues: every new event plays, is distinct and its tonal notes stay in the key of every theme', () => {
    const V4 = [
        'carve',
        'perfect',
        'boost',
        'spin',
        'chain',
        'closeCall',
        'gapClear',
        'rockHit',
        'flowStart',
        'flowEnd',
        'stormWarn',
        'stormCaught',
    ];
    for (const name of V4) assert.ok(SFX_EVENTS.includes(name), name);
    const TONAL: [string, SfxInput?][] = [
        ['perfect'],
        ['perfect'],
        ['perfect'],
        ['chain', { count: 4 }],
        ['chain', { count: 9, special: true }],
        ['closeCall'],
        ['gapClear', { width: 3 }],
        ['gapClear', { width: 14, close: true }],
        ['flowStart', { level: 1 }],
        ['flowStart', { level: 3 }],
        ['flowEnd'],
        ['stormWarn', { level: 3 }],
        ['stormCaught'],
        ...[1, 2, 3, 4, 5, 6].flatMap<[string, SfxInput?]>((turn) => [
            ['spin', { turn }],
            ['spin', { turn, back: true }],
        ]),
    ];
    for (const [id, theme] of Object.entries(THEMES)) {
        const key = new Set(theme.chords.flat().map((note) => note % 12));
        const rig = audioRig();
        const sfx = sfxOn(rig, seeded(21));
        sfx.setBiome(id);
        let time = 10;
        for (const [name, params] of TONAL) {
            time += 3;
            rig.tick(time);
            assert.equal(sfx.play(name, params), true, `${id} ${name}`);
        }
        const pitches = rig.sources
            .filter((item) => item.kind === 'oscillator')
            .map((item) => midiPitch(item.frequency.events[0][1]))
            .filter((pitch) => Math.abs(pitch - Math.round(pitch)) < 0.25)
            .map(Math.round);
        assert.ok(pitches.length > 40);
        assert.deepEqual(
            pitches.filter((pitch) => !key.has(pitch % 12)),
            [],
            `${id}: Flow V4 cues outside the key`
        );
        sfx.dispose();
    }
});

void test('Flow V4 spin whirr: one chord tone higher per turn, a distinct back-flip timbre, capped', () => {
    const rig = audioRig();
    const sfx = sfxOn(rig, () => 0.5);
    const spin = (turn: number, back: boolean) => {
        rig.tick(rig.context.currentTime + 1);
        const { played, created } = built(rig, sfx, 'spin', { turn, back });
        assert.equal(played, true);
        const oscillator = defined(created.find((item) => item.kind === 'oscillator'));
        const band = defined(created.find((item) => item.kind === 'filter'));
        return {
            oscillator,
            type: oscillator.type,
            pitch: midiPitch(oscillator.frequency.events[0][1]),
            band: band.frequency.events[0][1],
            attack: created.filter((item) => item.kind === 'gain')[1].gain.events[1][2],
        };
    };
    const root = BIOME_ROOTS['aube-des-dunes'];
    const front = [1, 2, 3, 4].map((turn) => spin(turn, false));
    front.forEach((item, index) =>
        assert.ok(Math.abs(item.pitch - (root + SPIN_STEPS[index])) < 0.1, `turn ${index + 1}`)
    );
    for (let index = 1; index < front.length; index++) {
        assert.ok(
            front[index].pitch > front[index - 1].pitch && front[index].band > front[index - 1].band,
            'double < triple < quad'
        );
    }
    const back = [1, 2, 3, 4].map((turn) => spin(turn, true));
    for (let index = 0; index < 4; index++) {
        assert.equal(front[index].type, 'sine');
        assert.equal(back[index].type, 'triangle', 'back flips are hollower');
        assert.ok(back[index].pitch < front[index].pitch - 11, 'an octave under the front whirr');
        assert.ok(back[index].band < front[index].band, 'a darker band');
    }
    assert.ok(
        Math.abs(spin(9, false).pitch - (root + (SPIN_STEPS.at(-1) as number))) < 0.1,
        'beyond quad stays on the top step'
    );
    // Same instant spam: gap + max 2.
    rig.tick(rig.context.currentTime + 2);
    let count = 0;
    for (let index = 0; index < 10; index++) if (sfx.play('spin', { turn: 2 })) count++;
    assert.ok(count <= 2 && sfx.stats().active <= 2);
    sfx.dispose();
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

void test('Flow V4 impacts: rock hits thud and scatter debris, chasm falls drop away, the storm catch is not a wipeout', () => {
    const shape = (name: string, params?: SfxInput, seed = 40) => {
        const rig = audioRig();
        const sfx = sfxOn(rig, seeded(seed));
        const { played, created } = built(rig, sfx, name, params);
        assert.equal(played, true, name);
        sfx.dispose();
        return {
            created,
            kinds: created.map((item) => item.kind).join(','),
            hisses: created.filter((item) => item.kind === 'buffer').length,
            tones: created
                .filter((item) => item.kind === 'oscillator')
                .map((item) => Math.round(item.frequency.events[0][1])),
        };
    };
    const generic = shape('wipeout');
    const rock = shape('wipeout', { cause: 'rock' });
    const pillar = shape('wipeout', { cause: 'pillar' });
    const chasm = shape('wipeout', { cause: 'chasm' });
    const caught = shape('stormCaught');
    const stumble = shape('rockHit', { kind: 'rock' });
    assert.equal(shape('wipeout', { cause: 'volcano' }).kinds, generic.kinds, 'unknown causes keep the sand tumble');
    const signatures = new Set(
        [generic, rock, chasm, caught, stumble].map((item) => `${item.kinds}|${item.tones.join('/')}`)
    );
    assert.equal(signatures.size, 5);
    assert.ok(rock.hisses >= 7 && stumble.hisses >= 6, 'debris: several pebble ticks');
    assert.ok(Math.min(...rock.tones) < 90, 'a low body thud');
    assert.ok(Math.min(...pillar.tones) < Math.min(...rock.tones), 'pillars are heavier');
    assert.ok(caught.tones.length >= 3 && caught.hisses >= 3);
    // Debris ticks vary per hit (pitch and timing).
    const debris = (seed: number) =>
        shape('rockHit', { kind: 'rock' }, seed)
            .created.filter((item) => item.kind === 'filter')
            .map((item) => Math.round(item.frequency.events[0][1]));
    assert.notDeepEqual(debris(1), debris(2));
});

void test('Flow V4 chains, near misses, chasms, perfect launches: climbing, rotated and rate-limited', () => {
    const rig = audioRig();
    const sfx = sfxOn(rig, seeded(50));
    const firstPitch = (name: string, params?: SfxInput) => {
        rig.tick(rig.context.currentTime + 1);
        const { played, created } = built(rig, sfx, name, params);
        assert.equal(played, true);
        return created.filter((item) => item.kind === 'oscillator').map((item) => item.frequency.events[0][1]);
    };
    // « Enchaînement ×N » climbs with N and gets longer; named chains bloom.
    const chains = [4, 5, 6, 7].map((count) => firstPitch('chain', { count }));
    for (let index = 1; index < chains.length; index++) {
        assert.ok(chains[index][0] > chains[index - 1][0], 'each callout starts higher');
        assert.ok(chains[index].length >= chains[index - 1].length);
    }
    assert.ok(firstPitch('chain', { count: 5, special: true }).length > chains[1].length, 'named chain bloom');
    // Perfect launch chime rotates its figure: three plays, three figures.
    const figures = new Set([0, 1, 2].map(() => firstPitch('perfect').map(Math.round).join('/')));
    assert.equal(figures.size, 3);
    // Near miss: a panned sweep across the stereo field.
    rig.tick(rig.context.currentTime + 1);
    const { created } = built(rig, sfx, 'closeCall');
    const sweep = created.find((item) => item.kind === 'panner' && item.pan.events.length);
    assert.ok(sweep && sweep.pan.events[0][1] < 0 && lastEvent(sweep.pan)[1] > 0);
    // Chasm resonance deepens (rings longer) with width; « au ras » adds the whoosh.
    const ringOf = (ringNodes: RigNode[]) =>
        Math.max(
            ...ringNodes
                .filter((item) => item.kind === 'gain' && item.gain.events.length)
                .map((item) => lastEvent(item.gain)[2])
        );
    rig.tick(rig.context.currentTime + 1);
    const narrowAt = rig.context.currentTime;
    const narrow = built(rig, sfx, 'gapClear', { width: 3 });
    assert.equal(built(rig, sfx, 'gapClear', { width: 14, close: true }).played, false, 'gap between chasm cues');
    rig.tick(rig.context.currentTime + 1);
    const closeAt = rig.context.currentTime;
    const close = built(rig, sfx, 'gapClear', { width: 14, close: true });
    assert.ok(ringOf(close.created) - closeAt > ringOf(narrow.created) - narrowAt + 0.3, 'a wider chasm rings longer');
    assert.ok(close.created.length > narrow.created.length);
    assert.ok(!narrow.created.some((item) => item.kind === 'panner' && item.pan.events.length));
    assert.ok(
        close.created.some((item) => item.kind === 'panner' && item.pan.events.length),
        'close chasm: whoosh-by'
    );
    // Rate limits: a burst of the same cue in one instant plays once.
    rig.tick(rig.context.currentTime + 2);
    for (const name of [
        'chain',
        'closeCall',
        'gapClear',
        'flowStart',
        'stormWarn',
        'stormCaught',
        'boost',
        'perfect',
    ]) {
        let played = 0;
        for (let index = 0; index < 6; index++) if (sfx.play(name, { count: 5, level: 2 })) played++;
        assert.equal(played, 1, name);
    }
    // A jump flagged perfect also plays the perfect cue (one extra voice), a plain jump does not.
    rig.tick(rig.context.currentTime + 2);
    const before = sfx.stats().played;
    sfx.play('jump', { charge: 0.5 });
    assert.equal(sfx.stats().played, before + 1);
    rig.tick(rig.context.currentTime + 1);
    sfx.play('jump', { charge: 0.5, perfect: true });
    assert.equal(sfx.stats().played, before + 3);
    // Stretch grabs hold the cloth: a longer graph than the snap.
    rig.tick(rig.context.currentTime + 1);
    const snap = built(rig, sfx, 'grab').created.length;
    rig.tick(rig.context.currentTime + 1);
    assert.ok(built(rig, sfx, 'grab', { stretch: true }).created.length > snap);
    sfx.dispose();
});

void test('Flow V4 mix: a ten-minute trick-heavy Flow run keeps the voice cap, leaks nothing and never repeats a cue exactly', () => {
    const rig = audioRig();
    const random = seeded(77);
    const sfx = sfxOn(rig, seeded(78));
    const carve = { speed: 20, pump: 0 };
    let peak = 0;
    const firstNodes = new Map();
    let repeats = 0;
    let turns = 0;
    // 60 Hz frames: carve on the ground, spins in the air, a landing cluster
    // (land, boost, chain, perfect jump) every ~1.4 s, hazards and storm
    // warnings every few seconds, Flow every ~20 s.
    for (let frame = 0; frame < 600 * 60; frame++) {
        const time = 10 + frame / 60;
        rig.tick(time);
        const cycle = (time - 10) % 1.4;
        const grounded = cycle < 0.35;
        if (grounded) {
            carve.speed = 20 + 30 * random();
            carve.pump = random() < 0.5 ? 1 : 0;
            sfx.play('carve', carve);
            turns = 0;
        } else {
            sfx.hush('carve');
            const turn = Math.floor((cycle - 0.35) / 0.3);
            if (turn > turns) {
                turns = turn;
                sfx.play('spin', { turn, back: random() < 0.4 });
            }
        }
        if (Math.abs(cycle - 0.35) < 1 / 120) sfx.play('jump', { charge: random(), perfect: random() < 0.5 });
        if (cycle < 1 / 60) {
            const cluster: [string, SfxInput?][] = [
                ['landClean', { turns: 2 }],
                ['boost', { amount: 4 * random() }],
                ['chain', { count: 4 + Math.floor(random() * 6) }],
                ['pickup'],
            ];
            for (const [name, params] of cluster) {
                const before = rig.nodes.length;
                if (sfx.play(name, params)) {
                    const pitch = defined(
                        rig.nodes.slice(before).find((item) => item.kind === 'oscillator' || item.kind === 'filter')
                    );
                    const signature = `${pitch.frequency.events[0][1]}|${rig.nodes[before].gain.value}`;
                    if (firstNodes.get(name) === signature) repeats++;
                    firstNodes.set(name, signature);
                }
            }
        }
        if (frame % 211 === 0) sfx.play(random() < 0.5 ? 'closeCall' : 'gapClear', { width: 8, close: random() < 0.3 });
        if (frame % 397 === 0) sfx.play('stormWarn', { level: 1 + Math.floor(random() * 3) });
        if (frame % 1200 === 0) sfx.play('flowStart', { level: 1 + Math.floor(random() * 3) });
        if (frame % 1200 === 600) sfx.play('flowEnd');
        if (frame % 2900 === 0) sfx.play('wipeout', { cause: random() < 0.5 ? 'rock' : 'chasm' });
        const active = sfx.stats().active;
        assert.ok(active <= 10, `voice cap at ${time.toFixed(2)} s: ${active}`);
        peak = Math.max(peak, active);
    }
    assert.ok(peak >= 4, `the run is busy (${peak} voices)`);
    assert.equal(repeats, 0, 'no two consecutive identical landing-cluster cues');
    rig.tick(rig.context.currentTime + 5);
    assert.equal(sfx.stats().pending, 0, 'every voice ended');
    assert.ok(
        rig.nodes
            .filter((item) => item.kind !== 'destination')
            .slice(1)
            .every((item) => item.disconnected),
        'every per-play node disconnected'
    );
    assert.equal(rig.buffers, 1, 'one shared noise buffer');
    sfx.dispose();
});
