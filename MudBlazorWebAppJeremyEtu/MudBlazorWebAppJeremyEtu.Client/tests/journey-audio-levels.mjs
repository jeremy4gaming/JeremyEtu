// Relative level analysis of the /journey mix (R4, AudioAgent), computed from
// the real modules with a recording mock AudioContext: every gain envelope,
// filter and bus gain is read back from the graph the code builds. Nothing is
// rendered in a browser. Run `node tests/journey-audio-levels.mjs` to print the
// table; journey-sfx.test.mjs asserts the role bands.
//
// Metric: K-weighted (BS.1770, as LUFS) short-term RMS (100 ms window, the loudest one) in dBFS at the
// master output (after event/voice/bus/master gains, before the limiter), with
// the default settings (master 1, music 1, sfx 1, ambient 0.35). `peak` is the
// worst-case in-phase sum of envelope peaks (the clipping view).
// Source models: sine RMS 0.707, triangle 0.577; noise = uniform white (RMS
// 0.577) through the actual biquad (Web Audio / RBJ formulas, 48 kHz); the
// ambience uses the real buffer written by initAudio; samples use the measured
// RMS of the loudest 300 ms of each recording (all are normalized to -3 dBFS).
import { createSfx, SFX_EVENTS, RARE_EVENT_KINDS } from '../wwwroot/js/journey/Sfx.js';
import { createMusic } from '../wwwroot/js/journey/Music.js';
import { SAMPLE_NOTES } from '../wwwroot/js/journey/InstrumentSamples.js';
import { initAudio, updateAmbient } from '../wwwroot/js/journey/runtime/Audio.js';

export const RATE = 48000;
export const MASTER = 0.24; // runtime/Audio.js master gain at volume 1
export const DEFAULT_VOLUMES = Object.freeze({ master: 1, music: 1, sfx: 1, ambient: 0.35 });
// Measured with afconvert + a 300 ms sliding RMS (peak 0.707 for all files).
const SAMPLE_RMS = { 'cello-C2': [0.301, 3.82], 'cello-C3': [0.309, 3.1], 'cello-C4': [0.305, 3.29],
    'flute-A5': [0.328, 7.34], 'flute-C5': [0.298, 7.59], 'flute-E5': [0.321, 8.1], 'french-horn-C4': [0.345, 14.28],
    'french-horn-D5': [0.39, 8.19], 'french-horn-F3': [0.269, 12.26], 'harp-C3': [0.302, 8.96], 'harp-C5': [0.115, 7.01],
    'harp-D4': [0.216, 10.89], 'trumpet-As4': [0.191, 6.36], 'trumpet-C4': [0.195, 4.6], 'trumpet-D5': [0.323, 5.64],
    'trumpet-F4': [0.229, 5.54], 'trumpet-F5': [0.311, 5.71], 'violin-C4': [0.268, 13.23], 'violin-C5': [0.279, 14.16],
    'violin-E5': [0.204, 13.41] };

const SAMPLE_ROOTS = Object.fromEntries(Object.entries(SAMPLE_NOTES).flatMap(([instrument, notes]) =>
    Object.entries(notes).map(([name, root]) => [`${instrument}-${name}`, root])));

export const db = value => value > 0 ? 20 * Math.log10(value) : -Infinity;

// ---------------------------------------------------------------- mock graph
export function recordingContext({ sampleRate = RATE, realBuffers = false } = {}) {
    const nodes = [];
    const param = initial => ({ value: initial, events: [],
        setValueAtTime(value, time) { this.events.push(['set', value, time]); this.value = value; },
        linearRampToValueAtTime(value, time) { this.events.push(['linear', value, time]); this.value = value; },
        exponentialRampToValueAtTime(value, time) { this.events.push(['exponential', value, time]); this.value = value; },
        setTargetAtTime(value, time, tau) { this.events.push(['target', value, time, tau]); this.value = value; },
        cancelScheduledValues(time) { this.events.push(['cancel', time]); },
        cancelAndHoldAtTime(time) { this.events.push(['hold', time]); } });
    const node = (kind, extra = {}) => {
        const result = { kind, outputs: [], inputs: [], disconnected: false,
            connect(next) { this.outputs.push(next); next.inputs?.push(this); return next; },
            disconnect() { this.disconnected = true; },
            gain: param(1), frequency: param(350), Q: param(1), pan: param(0), playbackRate: param(1),
            delayTime: param(0), threshold: param(-24), knee: param(30), ratio: param(12), attack: param(0.003),
            release: param(0.25), type: 'lowpass', ...extra };
        nodes.push(result);
        return result;
    };
    const source = kind => {
        const result = node(kind);
        result.start = (time, offset) => { result.started = time; result.offset = offset; };
        result.stop = time => { result.stopped = time; };
        return result;
    };
    const context = { state: 'running', currentTime: 10, sampleRate, nodes,
        destination: node('destination'),
        createGain: () => node('gain'), createBiquadFilter: () => node('filter'),
        createStereoPanner: () => node('panner'), createDynamicsCompressor: () => node('compressor'),
        createDelay: () => node('delay'), createConvolver: () => node('room'),
        createOscillator: () => { const osc = source('oscillator'); osc.type = 'sine'; return osc; },
        createBufferSource: () => source('buffer'),
        createBuffer: (channels, length, rate) => {
            const data = Array.from({ length: channels }, () => realBuffers ? new Float32Array(length) : new Float32Array(1));
            return { duration: length / rate, numberOfChannels: channels, getChannelData: index => data[index] };
        },
        decodeAudioData: async tagged => tagged.decoded,
        resume: async () => {}, close: async () => {} };
    return context;
}

// Automation value at `time` (set / linear / exponential / target as a step).
export function paramAt(param, time) {
    let value = param.events.length ? 0 : param.value;
    let from = null;
    for (const [kind, target, at] of param.events) {
        if (kind === 'cancel' || kind === 'hold') continue;
        if (at > time) {
            if (from && kind === 'linear') return from[0] + (target - from[0]) * (time - from[1]) / (at - from[1]);
            if (from && kind === 'exponential' && from[0] > 0 && target > 0) {
                return from[0] * (target / from[0]) ** ((time - from[1]) / (at - from[1]));
            }
            return value;
        }
        value = target;
        from = [target, at];
    }
    return value;
}

// ------------------------------------------------------------- noise models
function biquad(type, frequency, q, rate = RATE) {
    const f = Math.min(frequency, rate * 0.49);
    const w = 2 * Math.PI * f / rate;
    const cos = Math.cos(w);
    // Web Audio: lowpass/highpass Q is in dB, bandpass Q is linear.
    const alpha = type === 'bandpass' ? Math.sin(w) / (2 * Math.max(q, 1e-4)) : Math.sin(w) / (2 * 10 ** (q / 20));
    let b0, b1, b2;
    if (type === 'lowpass') { b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = b0; }
    else if (type === 'highpass') { b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = b0; }
    else { b0 = alpha; b1 = 0; b2 = -alpha; }
    const a0 = 1 + alpha;
    return [b0 / a0, b1 / a0, b2 / a0, -2 * cos / a0, (1 - alpha) / a0];
}

export function filteredRms(data, type, frequency, q, { rate = 1, from = 0, to = data.length } = {}) {
    // A playback rate r moves the spectrum: filter at f / r on the original data.
    const [b0, b1, b2, a1, a2] = biquad(type, frequency / rate, q);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, sum = 0;
    const settle = Math.min(2000, (to - from) >> 2);
    for (let index = from; index < to; index++) {
        const x = data[index];
        const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1; x1 = x; y2 = y1; y1 = y;
        if (index - from >= settle) sum += y * y;
    }
    return Math.sqrt(sum / (to - from - settle));
}

// ITU-R BS.1770 K-weighting at 48 kHz (pre-filter shelf + RLB high-pass): the
// LUFS view, so a low bass or sub swell is not over- or under-counted.
const K_STAGES = [[1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585],
    [1, -2, 1, -1.99004745483398, 0.99007225036621]];
export function kWeight(frequency) {
    const w = 2 * Math.PI * frequency / RATE;
    let gain = 1;
    for (const [b0, b1, b2, a1, a2] of K_STAGES) {
        const re = (c0, c1, c2) => c0 + c1 * Math.cos(w) + c2 * Math.cos(2 * w);
        const im = (c1, c2) => -(c1 * Math.sin(w) + c2 * Math.sin(2 * w));
        gain *= Math.hypot(re(b0, b1, b2), im(b1, b2)) / Math.hypot(re(1, a1, a2), im(a1, a2));
    }
    return gain;
}
function kFiltered(data, from = 0, to = data.length) {
    const out = new Float32Array(to - from);
    for (let index = 0; index < out.length; index++) out[index] = data[from + index];
    for (const [b0, b1, b2, a1, a2] of K_STAGES) {
        let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
        for (let index = 0; index < out.length; index++) {
            const x = out[index];
            const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
            x2 = x1; x1 = x; y2 = y1; y1 = y;
            out[index] = y;
        }
    }
    return out;
}

let white = null;
function whiteNoise() {
    if (white) return white;
    const raw = new Float32Array(RATE);
    let seed = 0x2f6b1d;
    for (let index = 0; index < raw.length; index++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        raw[index] = seed / 2147483648 - 1;
    }
    white = kFiltered(raw);
    return white;
}
const noiseCache = new Map();
function noiseRms(type, frequency, q, rate = 1) {
    const key = `${type}|${Math.round(frequency)}|${q}|${rate}`;
    if (!noiseCache.has(key)) noiseCache.set(key, filteredRms(whiteNoise(), type, frequency, q, { rate }));
    return noiseCache.get(key);
}
// Swept filters: the geometric mean of the start and end frequencies.
function filterFrequency(filter) {
    const values = filter.frequency.events.filter(event => event[0] !== 'cancel' && event[0] !== 'hold').map(event => event[1]);
    if (!values.length) return filter.frequency.value;
    return Math.sqrt(Math.min(...values) * Math.max(...values));
}

// ------------------------------------------------------------ measurement
// components: [{ param, factor, scale }] -> loudest 100 ms RMS and worst-case peak.
function measure(components, from, to, scale = 1, dt = 0.002, window = 0.1) {
    const steps = Math.ceil((to - from) / dt);
    const power = new Float64Array(steps);
    let peak = 0;
    for (let index = 0; index < steps; index++) {
        const time = from + index * dt;
        let sum = 0, amplitude = 0;
        for (const { param, factor, gain = 1 } of components) {
            const value = paramAt(param, time) * gain;
            sum += (value * factor) ** 2;
            amplitude += value;
        }
        power[index] = sum;
        peak = Math.max(peak, amplitude);
    }
    const width = Math.max(1, Math.round(window / dt));
    let running = 0, best = 0;
    for (let index = 0; index < steps; index++) {
        running += power[index];
        if (index >= width) running -= power[index - width];
        best = Math.max(best, running / Math.min(width, index + 1));
    }
    return { rms: Math.sqrt(best) * scale, peak: peak * scale };
}

const WAVE = { sine: Math.SQRT1_2, triangle: 1 / Math.sqrt(3) };

// Static DynamicsCompressor curve in dB (spec § 1.19: identity up to the
// threshold, UA-defined knee from threshold to threshold + knee, modelled here
// as a quadratic, then 1/ratio) and its fixed makeup gain (1/curve(0 dB))^0.6.
export function compressorCurve(x, threshold, knee, ratio) {
    if (x <= threshold) return x;
    if (knee > 0 && x < threshold + knee) return x + (1 / ratio - 1) * (x - threshold) ** 2 / (2 * knee);
    const end = knee > 0 ? threshold + knee * (1 + 1 / ratio) / 2 : threshold;
    return end + (x - threshold - knee) / ratio;
}
export const makeupDb = (threshold, knee, ratio) => -0.6 * compressorCurve(0, threshold, knee, ratio);

// ------------------------------------------------------------------- SFX
export const SFX_ROLES = Object.freeze({
    ui: ['uiClick', 'pause', 'resume'],
    frequent: ['jump', 'landOrdinary', 'pickup', 'grindStart', 'grindJoint', 'grab', 'glideClose', 'spin', 'boost'],
    notable: ['landClean', 'landDifficult', 'comboBank', 'comboLost', 'skyway', 'cadence', 'glideOpen',
        'perfect', 'chain', 'closeCall', 'gapClear', 'rockHit', 'flowEnd', 'stormWarn'],
    big: ['wipeout', 'milestone', 'act', 'rareEvent', 'flowStart', 'stormCaught'],
    bed: ['glideLoop', 'thermalNear', 'carve']
});
const SFX_VARIANTS = { jump: [{ charge: 0 }, { charge: 1 }], landClean: [{ turns: 1 }, { turns: 4 }],
    pickup: [{ chainIndex: 0 }, { chainIndex: 7 }], comboBank: [{ multiplier: 2 }, { multiplier: 8 }],
    grindJoint: [{ index: 0, noteIndex: 0 }, { index: 3, noteIndex: 7 }], glideLoop: [{ lift: 0.2 }, { lift: 0.5 }, { lift: 1 }],
    rareEvent: RARE_EVENT_KINDS.map(kind => ({ kind })),
    // Flow V4.
    wipeout: [{}, { cause: 'rock' }, { cause: 'chasm' }],
    grab: [{}, { stretch: true }],
    carve: [{ speed: 5 }, { speed: 20, pump: true }, { speed: 40 }, { speed: 52, pump: true }],
    boost: [{ amount: 0.5 }, { amount: 6 }],
    spin: [{ turn: 1 }, { turn: 3 }, { turn: 2, back: true }, { turn: 4, back: true }],
    chain: [{ count: 4 }, { count: 7, special: true }],
    gapClear: [{ width: 4 }, { width: 12, close: true }],
    rockHit: [{ kind: 'rock' }, { kind: 'pillar' }],
    flowStart: [{ level: 1 }, { level: 3 }],
    stormWarn: [{ level: 1 }, { level: 2 }, { level: 3 }] };

export function sfxLevels(volumes = DEFAULT_VOLUMES) {
    const rows = [];
    for (const name of SFX_EVENTS) {
        for (const params of SFX_VARIANTS[name] ?? [undefined]) {
            const context = recordingContext();
            const sfx = createSfx(context, context.destination, () => 0.5);
            const before = context.nodes.length;
            sfx.play(name, params);
            const created = context.nodes.slice(before);
            const out = created[0];
            const components = [];
            for (const gain of created) {
                if (gain === out || gain.kind !== 'gain' || !gain.gain.events.length) continue;
                const input = gain.inputs[0];
                if (!input) continue;
                if (input.kind === 'oscillator') {
                    const frequency = input.frequency.events[0]?.[1] ?? input.frequency.value;
                    components.push({ param: gain.gain, factor: (WAVE[input.type] ?? WAVE.triangle) * kWeight(frequency) });
                }
                else if (input.kind === 'filter') {
                    const noise = input.inputs[0];
                    if (noise?.kind !== 'buffer') continue;
                    components.push({ param: gain.gain, factor: noiseRms(input.type, filterFrequency(input), input.Q.value,
                        noise.playbackRate.value) });
                }
            }
            const scale = out.gain.value * volumes.sfx * MASTER * volumes.master;
            const { rms, peak } = measure(components, 10, name === 'glideLoop' || name === 'carve' ? 10.4 : 16, scale);
            rows.push({ group: 'sfx', name, variant: params ? Object.values(params).join('/') : '', role: roleOf(name),
                rms: db(rms), peak: db(peak) });
            sfx.dispose();
        }
    }
    return rows;
}

const roleOf = name => Object.entries(SFX_ROLES).find(([, names]) => names.includes(name))?.[0] ?? 'other';

// ------------------------------------------------------------------ music
// Layers are recognised from the pans the scheduler gives them.
function musicLayer(timbre, pan, volume) {
    const near = value => Math.abs(pan - value) < 1e-6;
    if (timbre === 'noise') return 'percussion';
    if (timbre === 'strings' && (near(-0.55) || near(0) || near(0.55))) return 'pads (3 violins)';
    if (timbre === 'strings' && near(-0.5)) return 'L2 descant';
    // Flow V4 layers (pans from Music.js FLOW_PLUCK_PAN / FLOW_PAD_PANS).
    if (timbre === 'strings' && (near(-0.72) || near(0.08) || near(0.72))) return 'flow pad';
    if (near(0.28) || near(-0.28)) return 'flow arpeggio';
    if (timbre === 'cello' && near(-0.12)) return 'storm ostinato';
    if (timbre === 'cello' && near(-0.4)) return 'cello root';
    if (timbre === 'bass') return 'bass';
    if (timbre === 'harp' && near(-0.38)) return 'harp offbeats';
    if (timbre === 'harp' && near(0.42)) return 'L1 arpeggio';
    if (near(0.2)) return 'lead';
    if (near(0.62)) return 'L2 fills';
    if (near(-0.35) && volume < 0.04) return 'speed counter';
    return 'flourish/other';
}

async function musicRun(biome, { speed, level, seconds = 12, extra = null, flow = 0, storm = null }) {
    const context = recordingContext();
    const tags = new Map();
    const previousFetch = globalThis.fetch;
    globalThis.fetch = async url => {
        const name = String(url).split('/').pop().replace('.mp3', '');
        const [rms, duration] = SAMPLE_RMS[name] ?? [0.3, 3];
        const decoded = { duration, numberOfChannels: 1 };
        tags.set(decoded, { name, rms });
        return { ok: true, arrayBuffer: async () => ({ decoded }) };
    };
    const music = createMusic(context, context.destination, biome);
    globalThis.fetch = previousFetch;
    await new Promise(resolve => setImmediate(resolve));
    await new Promise(resolve => setImmediate(resolve));
    const bus = context.nodes.find(node => node.kind === 'gain' && node.outputs[0]?.kind === 'compressor');
    const { threshold, knee, ratio } = bus.outputs[0];
    const makeup = makeupDb(threshold.value, knee.value, ratio.value);
    music.start();
    music.setIntensity(level);
    music.setFlow(flow);
    if (storm) music.setStorm(storm[0], storm[1]);
    const start = context.currentTime;
    for (let time = start; time < start + seconds; time += 1 / 60) {
        context.currentTime = time;
        music.update(speed, false, false);
        if (extra && extra.range === undefined && time - start >= extra.at) {
            const first = context.nodes.length;
            extra.run(music);
            extra.range = [first, context.nodes.length];
        }
    }
    const layers = new Map();
    const all = [];
    const cue = [];
    for (const [index, envelope] of context.nodes.entries()) {
        if (envelope.kind !== 'gain' || !envelope.gain.events.length) continue;
        const next = envelope.outputs[0];
        let timbre = null, factor = 0, volume = 0, pan = 0;
        const input = envelope.inputs[0];
        if (next?.kind === 'panner' && input?.kind === 'buffer' && tags.has(input.buffer)) {
            const tag = tags.get(input.buffer);
            const instrument = tag.name.replace(/-[A-G]s?\d$/, '');
            timbre = { violin: 'strings', 'french-horn': 'horn' }[instrument] ?? instrument;
            const root = SAMPLE_ROOTS[tag.name];
            factor = tag.rms * kWeight(440 * 2 ** ((root - 69) / 12) * input.playbackRate.value);
            pan = next.pan.value;
            volume = Math.max(...envelope.gain.events.map(event => event[1] ?? 0)) / 1.7;
        } else if (next?.kind === 'panner' && input?.kind === 'filter') {
            const partials = input.inputs;
            const oscillators = partials.map(partial => partial.inputs[0]);
            factor = Math.sqrt(partials.reduce((sum, partial, index) => sum + (partial.gain.value
                * (WAVE[oscillators[index]?.type] ?? WAVE.triangle) * kWeight(oscillators[index]?.frequency.events[0]?.[1] ?? 440)) ** 2, 0));
            const amounts = partials.map(partial => partial.gain.value.toFixed(3)).join(',');
            timbre = { '0.520,0.240,0.110': 'strings', '0.480,0.320,0.150': 'horn', '0.830,0.100,0.035': 'flute',
                '0.800,0.180': 'bass', '0.750,0.220': oscillators[0]?.type === 'sine' ? 'harp' : 'trumpet' }[amounts] ?? 'synth';
            if (timbre === 'strings' && input.frequency.value === 650) timbre = 'cello';
            if (timbre === 'bass' && next.pan.value === 0) timbre = 'bass';
            pan = next.pan.value;
            volume = Math.max(...envelope.gain.events.map(event => event[1] ?? 0));
        } else if (next === bus && input?.kind === 'filter' && input.inputs[0]?.kind === 'buffer') {
            timbre = 'noise';
            factor = noiseRms(input.type, input.frequency.value, input.Q.value);
        } else continue;
        const component = { param: envelope.gain, factor };
        all.push(component);
        if (extra?.range && index >= extra.range[0] && index < extra.range[1]) cue.push(component);
        const layer = musicLayer(timbre, pan, volume);
        if (!layers.has(layer)) layers.set(layer, []);
        layers.get(layer).push(component);
    }
    music.dispose();
    return { layers, all, cue, start, seconds, makeup };
}

// Music bus 0.76 (Music.js) -> compressor (its fixed makeup, about +4 dB, is
// included; the knee only trims the loudest peaks) -> music bus (volume) ->
// master.
export async function musicLevels(volumes = DEFAULT_VOLUMES) {
    const probe = await musicRun('aube-des-dunes', { speed: 7, level: 0, seconds: 0.1 });
    const scale = 0.76 * 10 ** (probe.makeup / 20) * volumes.music * MASTER * volumes.master;
    const rows = [];
    for (const [label, biome, options] of [
        ['calm L0 speed 7', 'aube-des-dunes', { speed: 7, level: 0 }],
        ['combo L2 speed 20', 'aube-des-dunes', { speed: 20, level: 2 }],
        ['arches L2 speed 20', 'arches-de-lune', { speed: 20, level: 2 }],
        ['jardins L2 speed 20', 'jardins-du-ciel', { speed: 20, level: 2 }],
        // Flow V4: Flow III at Flow speed, and the storm's last chance (tone and lead dip, ostinato, heartbeat).
        ['flow III speed 44', 'aube-des-dunes', { speed: 44, level: 2, flow: 3 }],
        ['storm last chance L2 speed 20', 'aube-des-dunes', { speed: 20, level: 2, storm: [1, 2] }]]) {
        const run = await musicRun(biome, options);
        const from = run.start + 1, to = run.start + run.seconds - 0.5;
        const total = measure(run.all, from, to, scale, 0.004);
        rows.push({ group: 'music', name: `full mix · ${label}`, role: 'music', rms: db(total.rms), peak: db(total.peak) });
        if (label.startsWith('combo') || label.startsWith('calm') || label.startsWith('flow') || label.startsWith('storm')) {
            for (const [layer, components] of [...run.layers].sort()) {
                const level = measure(components, from, to, scale, 0.004);
                rows.push({ group: 'music', name: `${layer} · ${label}`, role: 'music layer', rms: db(level.rms), peak: db(level.peak) });
            }
        }
    }
    // Stings and accent, measured over a running calm score.
    for (const [label, run] of [['sting comboBank', m => m.sting('comboBank')], ['sting wipeout', m => m.sting('wipeout')],
        ['accent (horn)', m => m.accent()]]) {
        const withCue = await musicRun('aube-des-dunes', { speed: 7, level: 0, seconds: 4, extra: { at: 2, run } });
        const level = measure(withCue.cue, withCue.start + 1.9, withCue.start + 4, scale, 0.004);
        rows.push({ group: 'music', name: label, role: 'music cue', rms: db(level.rms), peak: db(level.peak) });
    }
    return rows;
}

// ---------------------------------------------------------------- ambient
export function ambientLevels(volumes = DEFAULT_VOLUMES) {
    const context = recordingContext({ realBuffers: true });
    const previousWindow = globalThis.window;
    const previousFetch = globalThis.fetch;
    globalThis.window = { AudioContext: function AudioContext() { return context; } };
    globalThis.fetch = () => Promise.reject(Error('offline'));
    const rows = [];
    try {
        const state = { sound: true, volumes: { ...volumes }, level: { id: 'aube-des-dunes' }, playing: true, paused: false,
            speed: 7, weather: null };
        initAudio(state);
        const { wind, windFilter, windLevel, weather: layers } = state.audio;
        const data = kFiltered(wind.buffer.getChannelData(0));
        const whiteEnd = Math.round(wind.loopEnd * RATE);
        const white = { from: 0, to: whiteEnd };
        const patter = { from: whiteEnd, to: data.length };
        const scale = volumes.ambient * MASTER * volumes.master;
        const filterOf = gain => gain.inputs[0];
        const layer = (gain, region, rate) => {
            const filter = filterOf(gain);
            return gain.gain.value * filteredRms(data, filter.type, filter.frequency.value, filter.Q.value, { ...region, rate });
        };
        const scenarios = [
            ['wind · clear, speed 7', 7, null], ['wind · clear, speed 28', 28, null],
            ['breeze (full), speed 20', 20, { kind: 'breeze' }], ['breeze + gust, speed 20', 20, { kind: 'breeze', gust: 1 }],
            ['mist (full), speed 20', 20, { kind: 'mist' }], ['drizzle (full), speed 20', 20, { kind: 'drizzle' }],
            ['sandstorm (full), speed 20', 20, { kind: 'sandstorm' }],
            ['sandstorm + gust, speed 28', 28, { kind: 'sandstorm', gust: 1 }],
            ['heat (full), speed 20', 20, { kind: 'heat' }], ['storm front, clear, speed 20', 20, { kind: 'clear', front: 1 }],
            // Flow V4: wind at the cap and at Flow speed; the Libre storm chase.
            ['wind · clear, speed 40', 40, null], ['wind · Flow, speed 52', 52, null],
            ['storm chase danger 0.5, speed 20', 20, null, 0.5], ['storm chase danger 0.8, speed 20', 20, null, 0.8],
            ['storm chase danger 1, speed 20', 20, null, 1]];
        for (const [label, speed, weather, danger] of scenarios) {
            state.speed = speed;
            state.mode = 'libre';
            state.storm = danger === undefined ? null : { enabled: true, danger, warn: danger >= 0.8 ? 2 : 1, lastChance: danger >= 1 };
            state.weather = weather && { intensity: 1, visibility: 1, gust: 0, front: 0, ...weather };
            context.currentTime += 3;
            updateAmbient(state);
            const parts = {
                wind: windLevel.gain.value * filteredRms(data, 'lowpass', windFilter.frequency.value, windFilter.Q.value, white),
                patter: layer(layers.nodes[1], patter, 1),
                drizzle: layer(layers.nodes[3], white, 0.87), storm: layer(layers.nodes[5], white, 0.87),
                mist: layer(layers.nodes[7], white, 0.87), heat: layer(layers.nodes[9], white, 0.87),
                // Flow V4: roar = nodes[10] (low-pass) -> panner -> nodes[11]; rumble = nodes[12] -> nodes[13].
                roar: layers.nodes[11].gain.value * filteredRms(data, 'lowpass', layers.nodes[10].frequency.value,
                    layers.nodes[10].Q.value, { ...white, rate: 0.87 }),
                rumble: layer(layers.nodes[13], white, 0.87) };
            const total = Math.sqrt(Object.values(parts).reduce((sum, value) => sum + value * value, 0));
            const main = Object.entries(parts).filter(([, value]) => value > total * 0.3).map(([key]) => key).join('+');
            rows.push({ group: 'ambient', name: `${label} (${main})`, role: 'ambient', rms: db(total * scale),
                peak: db(total * scale * 3.5) });
        }
    } finally {
        globalThis.window = previousWindow;
        globalThis.fetch = previousFetch;
    }
    return rows;
}

// Role spread: per event the mean of its variants (dB), per role the median;
// returns [{ role, name, level, median, offset }].
export function roleSpread(rows) {
    const byName = new Map();
    for (const row of rows) {
        const key = row.name === 'rareEvent' ? `rareEvent (${row.variant})` : row.name;
        const role = row.name === 'rareEvent' ? 'rare' : row.role;
        if (!byName.has(key)) byName.set(key, { role, levels: [] });
        byName.get(key).levels.push(row.rms);
    }
    const roles = new Map();
    for (const [name, { role, levels }] of byName) {
        if (!roles.has(role)) roles.set(role, []);
        roles.get(role).push({ name, level: levels.reduce((a, b) => a + b, 0) / levels.length });
    }
    const out = [];
    for (const [role, items] of roles) {
        const sorted = items.map(item => item.level).sort((a, b) => a - b);
        const middle = sorted.length >> 1;
        const median = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
        for (const item of items) out.push({ role, name: item.name, level: item.level, median, offset: item.level - median });
    }
    return out;
}

export async function levelTable(volumes = DEFAULT_VOLUMES) {
    return [...await musicLevels(volumes), ...sfxLevels(volumes), ...ambientLevels(volumes)];
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const rows = await levelTable();
    console.log('| group | source | role | RMS dBFS | peak dBFS |');
    console.log('| --- | --- | --- | ---: | ---: |');
    for (const row of rows) {
        console.log(`| ${row.group} | ${row.name}${row.variant ? ` (${row.variant})` : ''} | ${row.role} | ${row.rms.toFixed(1)} | ${row.peak.toFixed(1)} |`);
    }
    console.log('\nSFX role spread (event mean vs role median, dB):');
    for (const item of roleSpread(rows.filter(row => row.group === 'sfx'))) {
        console.log(`${item.role.padEnd(9)} ${item.name.padEnd(26)} ${item.level.toFixed(1)}  median ${item.median.toFixed(1)}  ${item.offset >= 0 ? '+' : ''}${item.offset.toFixed(1)}`);
    }
}
