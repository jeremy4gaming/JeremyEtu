// Original synthesis for the Échos score and effects. Web Audio API only: no sample,
// file, fetch or worklet. Percussive and plucked sounds are rendered ONCE into
// AudioBuffers by plain DSP (Karplus–Strong strings, modal bars and bells, noise and sine
// drums) and replayed with playbackRate for pitch. Sustained sounds (pad, bass, breath
// flute, effects) are small oscillator graphs. A generated stereo impulse response and a
// tempo-synced feedback delay give the room. Everything is deterministic: noise comes
// from a seeded xorshift, never Math.random.

export type ModalPartial = { ratio: number; amp: number; t60: number };
export type ModalSpec = { seconds: number; refs: number[]; strike: number; partials: ModalPartial[] };
export type Rendered = { data: Float32Array; hz: number };
export type SampleRef = { buffer: AudioBuffer; hz: number; length: number };
export type PitchedRef = SampleRef & { midi: number };
export type Voice = {
    sources: AudioScheduledSourceNode[];
    nodes: AudioNode[];
    out: GainNode;
    anchor: AudioScheduledSourceNode;
    end: number;
};
export type StripSpec = { level: number; pan?: number; verb?: number; delay?: number };
export type PlayParams = {
    when: number;
    velocity?: number | undefined;
    midi?: number | undefined;
    notes?: number[] | undefined;
    duration?: number | undefined;
    hold?: number | undefined;
    attack?: number | undefined;
    release?: number | undefined;
    bright?: number | undefined;
    destination?: AudioNode | undefined;
};
export type SfxParams = {
    when: number;
    root: number;
    third?: number | undefined;
    fifth?: number | undefined;
    velocity?: number | undefined;
    note?: number | undefined;
};

export const midiHz = (note: number) => 440 * 2 ** ((note - 69) / 12);

export function createRng(seed: number = 1): () => number {
    let state = seed >>> 0 || 1;
    return () => {
        state ^= state << 13;
        state ^= state >>> 17;
        state ^= state << 5;
        return (state >>> 0) / 4294967296;
    };
}

// ---------------------------------------------------------------------------------
// Offline DSP (pure: Float32Array in, Float32Array out; testable without a context)
// ---------------------------------------------------------------------------------
function biquad(
    type: 'lowpass' | 'highpass' | 'bandpass',
    frequency: number,
    q: number,
    sampleRate: number
): (x: number) => number {
    const w = (2 * Math.PI * Math.min(frequency, sampleRate * 0.45)) / sampleRate;
    const alpha = Math.sin(w) / (2 * q);
    const cos = Math.cos(w);
    let b0;
    let b1;
    let b2;
    if (type === 'lowpass') {
        b0 = (1 - cos) / 2;
        b1 = 1 - cos;
        b2 = b0;
    } else if (type === 'highpass') {
        b0 = (1 + cos) / 2;
        b1 = -(1 + cos);
        b2 = b0;
    } else {
        b0 = alpha;
        b1 = 0;
        b2 = -alpha;
    }
    const a0 = 1 + alpha;
    const a1 = (-2 * cos) / a0;
    const a2 = (1 - alpha) / a0;
    b0 /= a0;
    b1 /= a0;
    b2 /= a0;
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    return (x) => {
        const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1;
        x1 = x;
        y2 = y1;
        y1 = y;
        return y;
    };
}

function normalize(data: Float32Array, peak: number) {
    let max = 0;
    for (let index = 0; index < data.length; index++) max = Math.max(max, Math.abs(data[index]));
    if (max > 0) for (let index = 0; index < data.length; index++) data[index] *= peak / max;
    // A short fade keeps every one-shot click-free even when it is cut by its length.
    const fade = Math.min(data.length, 256);
    for (let index = 0; index < fade; index++) data[data.length - 1 - index] *= index / fade;
    return data;
}

// A warm plucked string: a lowpassed, comb-shaped noise burst circulating in a delay line.
export function renderPluck(
    sampleRate: number,
    midi: number,
    {
        seconds = 1.8,
        t60 = 1.2,
        brightness = 0.5,
        seed = midi,
    }: { seconds?: number; t60?: number; brightness?: number; seed?: number } = {}
): Rendered {
    const hz = midiHz(midi);
    const delay = Math.max(4, Math.round(sampleRate / hz - 0.5));
    const exact = sampleRate / (delay + 0.5);
    const random = createRng(seed * 7919);
    const ring = new Float32Array(delay);
    const raw = new Float32Array(delay);
    let smooth = 0;
    for (let index = 0; index < delay; index++) {
        smooth += brightness * (random() * 2 - 1 - smooth);
        raw[index] = smooth;
    }
    const pick = Math.max(1, Math.round(delay * 0.18));
    for (let index = 0; index < delay; index++) ring[index] = raw[index] - 0.55 * raw[(index + pick) % delay];
    const loss = 10 ** (-3 / (t60 * exact));
    const out = new Float32Array(Math.floor(sampleRate * seconds));
    let at = 0;
    let body = 0;
    for (let index = 0; index < out.length; index++) {
        const current = ring[at];
        const next = ring[(at + 1) % delay];
        ring[at] = (current + next) * 0.5 * loss;
        body += 0.32 * (current - body);
        out[index] = body;
        at = (at + 1) % delay;
    }
    return { data: normalize(out, 0.9), hz: exact };
}

// Struck bars, tines and glass: a few decaying sine partials, the upper ones shorter.
function renderModal(
    sampleRate: number,
    midi: number,
    {
        seconds,
        partials,
        strike = 0,
        seed = midi,
    }: { seconds: number; partials: readonly ModalPartial[]; strike?: number; seed?: number }
): Rendered {
    const hz = midiHz(midi);
    const out = new Float32Array(Math.floor(sampleRate * seconds));
    for (const partial of partials) {
        const frequency = hz * partial.ratio;
        if (frequency > sampleRate * 0.42) continue;
        const angle = (2 * Math.PI * frequency) / sampleRate;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const decay = Math.exp(-6.9078 / (partial.t60 * sampleRate));
        let re = 1;
        let im = 0;
        let amplitude = partial.amp;
        for (let index = 0; index < out.length; index++) {
            out[index] += amplitude * im;
            const nextRe = re * cos - im * sin;
            im = re * sin + im * cos;
            re = nextRe;
            amplitude *= decay;
        }
    }
    if (strike > 0) {
        const random = createRng(seed * 31 + 5);
        const filter = biquad('bandpass', Math.min(3200, hz * 3), 1.2, sampleRate);
        const length = Math.floor(sampleRate * 0.012);
        for (let index = 0; index < length; index++)
            out[index] += strike * filter(random() * 2 - 1) * (1 - index / length);
    }
    return { data: normalize(out, 0.9), hz };
}

const MODAL: Readonly<Record<'marimba' | 'kalimba' | 'bell', ModalSpec>> = Object.freeze({
    marimba: {
        seconds: 1.3,
        refs: [48, 60, 72, 84],
        strike: 0.2,
        partials: [
            { ratio: 1, amp: 1, t60: 0.75 },
            { ratio: 3.98, amp: 0.34, t60: 0.17 },
            { ratio: 9.8, amp: 0.07, t60: 0.05 },
        ],
    },
    kalimba: {
        seconds: 2.2,
        refs: [60, 72, 84],
        strike: 0.12,
        partials: [
            { ratio: 1, amp: 1, t60: 1.7 },
            { ratio: 6.27, amp: 0.2, t60: 0.34 },
            { ratio: 17.5, amp: 0.04, t60: 0.1 },
        ],
    },
    bell: {
        seconds: 3.4,
        refs: [60, 72, 84],
        strike: 0.05,
        partials: [
            { ratio: 1, amp: 1, t60: 3.0 },
            { ratio: 1.0035, amp: 0.55, t60: 2.6 },
            { ratio: 2.76, amp: 0.34, t60: 1.5 },
            { ratio: 5.4, amp: 0.13, t60: 0.7 },
            { ratio: 8.93, amp: 0.05, t60: 0.3 },
        ],
    },
});

const envelope = (t: number, attack: number, decay: number) => (1 - Math.exp(-t / attack)) * Math.exp(-t / decay);

export function renderDrum(sampleRate: number, name: string): Rendered {
    const random = createRng(name.length * 977 + name.charCodeAt(0) * 131);
    const noise = () => random() * 2 - 1;
    const make = (seconds: number) => new Float32Array(Math.floor(sampleRate * seconds));
    if (name === 'kick') {
        const out = make(0.5);
        let phase = 0;
        const click = biquad('lowpass', 2500, 0.7, sampleRate);
        for (let index = 0; index < out.length; index++) {
            const t = index / sampleRate;
            phase += (2 * Math.PI * (44 + 112 * Math.exp(-t / 0.026))) / sampleRate;
            out[index] =
                Math.tanh(1.5 * Math.sin(phase) * Math.exp(-t / 0.17) * Math.min(1, t / 0.0012)) +
                0.22 * click(noise()) * Math.exp(-t / 0.004);
        }
        return { data: normalize(out, 0.9), hz: 55 };
    }
    if (name === 'snare') {
        const out = make(0.34);
        const band = biquad('bandpass', 2300, 0.7, sampleRate);
        const air = biquad('highpass', 5200, 0.7, sampleRate);
        for (let index = 0; index < out.length; index++) {
            const t = index / sampleRate;
            const body = Math.sin(2 * Math.PI * (178 + 40 * Math.exp(-t / 0.02)) * t) * Math.exp(-t / 0.045);
            out[index] =
                Math.min(1, t / 0.0008) *
                (0.62 * body + 0.9 * band(noise()) * Math.exp(-t / 0.075) + 0.22 * air(noise()) * Math.exp(-t / 0.13));
        }
        return { data: normalize(out, 0.85), hz: 180 };
    }
    if (name === 'hat' || name === 'openHat') {
        const open = name === 'openHat';
        const out = make(open ? 0.55 : 0.2);
        const high = biquad('highpass', 6800, 0.8, sampleRate);
        const low = biquad('lowpass', 12000, 0.7, sampleRate);
        for (let index = 0; index < out.length; index++) {
            const t = index / sampleRate;
            out[index] = low(high(noise())) * envelope(t, 0.004, open ? 0.12 : 0.03);
        }
        return { data: normalize(out, 0.8), hz: 1 };
    }
    if (name === 'shaker') {
        const out = make(0.16);
        const band = biquad('bandpass', 5600, 1.1, sampleRate);
        for (let index = 0; index < out.length; index++) {
            const t = index / sampleRate;
            out[index] = band(noise()) * envelope(t, 0.014, 0.045);
        }
        return { data: normalize(out, 0.8), hz: 1 };
    }
    if (name === 'wood') {
        const out = make(0.18);
        const tick = biquad('bandpass', 3200, 1.4, sampleRate);
        for (let index = 0; index < out.length; index++) {
            const t = index / sampleRate;
            out[index] =
                (Math.sin(2 * Math.PI * 1046.5 * t) * Math.exp(-t / 0.032) +
                    0.38 * Math.sin(2 * Math.PI * 1046.5 * 2.27 * t) * Math.exp(-t / 0.016)) *
                    Math.min(1, t / 0.0004) +
                0.25 * tick(noise()) * Math.exp(-t / 0.004);
        }
        return { data: normalize(out, 0.85), hz: 1046.5 };
    }
    if (name === 'tom') {
        const out = make(0.9);
        let phase = 0;
        const skin = biquad('bandpass', 900, 1, sampleRate);
        for (let index = 0; index < out.length; index++) {
            const t = index / sampleRate;
            phase += (2 * Math.PI * (82 + 68 * Math.exp(-t / 0.05))) / sampleRate;
            out[index] =
                Math.min(1, t / 0.001) *
                (Math.sin(phase) * Math.exp(-t / 0.24) +
                    0.25 * Math.sin(phase * 1.59) * Math.exp(-t / 0.11) +
                    0.3 * skin(noise()) * Math.exp(-t / 0.018));
        }
        return { data: normalize(out, 0.9), hz: 82 };
    }
    throw new Error(`Unknown drum ${name}`);
}

// A deterministic stereo room: pre-delay, a few early reflections, then a noise tail that
// gets darker as it decays. L and R are decorrelated for width.
export function renderImpulse(
    sampleRate: number,
    seconds: number,
    channels: Float32Array[],
    { predelay = 0.012, seed = 7 }: { predelay?: number; seed?: number } = {}
) {
    const length = channels[0].length;
    const taps = [0.019, 0.027, 0.041, 0.057, 0.071, 0.089];
    channels.forEach((data, channel) => {
        const random = createRng(seed + channel * 977);
        let low = 0;
        for (let index = 0; index < length; index++) {
            const t = index / sampleRate - predelay;
            if (t < 0) {
                data[index] = 0;
                continue;
            }
            const coefficient = 0.1 + 0.75 * Math.exp(-t / (seconds * 0.22));
            low += coefficient * (random() * 2 - 1 - low);
            data[index] = low * Math.exp((-6.9078 * t) / seconds) * Math.min(1, t / 0.02);
        }
        taps.forEach((tap, index) => {
            const at = Math.floor((tap * (1 + channel * 0.11) + predelay) * sampleRate);
            if (at < length) data[at] += (index % 2 ? -1 : 1) * 0.5 * 0.8 ** index;
        });
        const fade = Math.floor(length * 0.06);
        for (let index = 0; index < fade; index++) data[length - 1 - index] *= index / fade;
    });
    return channels;
}

export function renderPink(sampleRate: number, seconds: number, seed: number, level: number = 0.25) {
    const random = createRng(seed);
    const out = new Float32Array(Math.floor(sampleRate * seconds));
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    let energy = 0;
    for (let index = 0; index < out.length; index++) {
        const white = random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.969 * b2 + white * 0.153852;
        b3 = 0.8665 * b3 + white * 0.3104856;
        b4 = 0.55 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.016898;
        const value = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
        b6 = white * 0.115926;
        out[index] = value;
        energy += value * value;
    }
    const gain = level / Math.sqrt(energy / out.length || 1);
    // Cross-fade the loop point so a looped bed has no seam.
    const fade = Math.min(Math.floor(out.length / 8), Math.floor(sampleRate * 0.25));
    for (let index = 0; index < out.length; index++) out[index] *= gain;
    for (let index = 0; index < fade; index++) {
        const mix = index / fade;
        out[index] = out[index] * mix + out[out.length - fade + index] * (1 - mix);
    }
    return out.subarray(0, out.length - fade);
}

// ---------------------------------------------------------------------------------
// The kit: persistent graph (strips, room, delay) + voice builders
// ---------------------------------------------------------------------------------
const STRIPS: Record<string, StripSpec> = {
    pad: { level: 0.5, pan: 0, verb: 0.65, delay: 0 },
    bass: { level: 0.85, pan: 0, verb: 0.03, delay: 0 },
    pluck: { level: 0.62, pan: -0.2, verb: 0.38, delay: 0.3 },
    mallet: { level: 0.6, pan: 0.2, verb: 0.42, delay: 0.25 },
    bell: { level: 0.5, pan: 0.3, verb: 0.75, delay: 0.36 },
    lead: { level: 0.62, pan: 0.05, verb: 0.55, delay: 0.24 },
    drum: { level: 0.9, pan: 0, verb: 0.1, delay: 0 },
    snare: { level: 0.6, pan: 0.05, verb: 0.3, delay: 0 },
    hat: { level: 0.42, pan: 0.25, verb: 0.1, delay: 0 },
    shaker: { level: 0.42, pan: -0.3, verb: 0.1, delay: 0 },
    wood: { level: 0.6, pan: 0.12, verb: 0.22, delay: 0.1 },
};
const STRIP_OF: Record<string, string> = {
    pad: 'pad',
    bass: 'bass',
    pluck: 'pluck',
    marimba: 'mallet',
    kalimba: 'mallet',
    bell: 'bell',
    flute: 'lead',
    kick: 'drum',
    tom: 'drum',
    snare: 'snare',
    hat: 'hat',
    openHat: 'hat',
    shaker: 'shaker',
    wood: 'wood',
    riser: 'hat',
};
const PITCHED_BANKS = ['pluck', 'marimba', 'kalimba', 'bell'];
function voiceBuilder() {
    const sources: AudioScheduledSourceNode[] = [];
    const nodes: AudioNode[] = [];
    const stops: Map<AudioScheduledSourceNode, number> = new Map();
    const stopOf = (source: AudioScheduledSourceNode) => stops.get(source) ?? 0;
    return {
        add<T extends AudioNode>(node: T): T {
            nodes.push(node);
            return node;
        },
        source<T extends AudioScheduledSourceNode>(node: T, when: number, stop: number): T {
            node.start(when);
            node.stop(stop);
            sources.push(node);
            nodes.push(node);
            stops.set(node, stop);
            return node;
        },
        finish(out: GainNode): Voice {
            nodes.push(out);
            const anchor = sources.reduce(
                (best, source) => (stopOf(source) > stopOf(best) ? source : best),
                sources[0]
            );
            return { sources, nodes, out, anchor, end: stopOf(anchor) };
        },
    };
}

export function createKit(
    context: BaseAudioContext,
    { music, effects, ambient, bpm = 96 }: { music: AudioNode; effects: AudioNode; ambient: AudioNode; bpm?: number }
) {
    const owned: AudioNode[] = [];
    const own = <T extends AudioNode>(node: T): T => {
        owned.push(node);
        return node;
    };
    const sampleRate = context.sampleRate;
    const gain = (value: number) => {
        const node = context.createGain();
        node.gain.value = value;
        return node;
    };
    const buffer = (channels: number, length: number) => context.createBuffer(channels, length, sampleRate);
    const fromData = (data: Float32Array) => {
        const created = buffer(1, data.length);
        created.getChannelData(0).set(data);
        return created;
    };

    // Room: one longer reverb for the music, a shorter one for effects. Each returns to
    // its own bus, so the music and effects volumes keep controlling their own tails.
    const rooms: Record<string, GainNode> = {};
    const roomSpecs: [string, number, AudioNode, number][] = [
        ['music', 2.6, music, 11],
        ['fx', 0.9, effects, 23],
    ];
    for (const [name, seconds, bus, seed] of roomSpecs) {
        const impulse = buffer(2, Math.floor(sampleRate * seconds));
        renderImpulse(sampleRate, seconds, [impulse.getChannelData(0), impulse.getChannelData(1)], { seed });
        const input = own(gain(1));
        const convolver = own(context.createConvolver());
        convolver.buffer = impulse;
        const wet = own(gain(name === 'music' ? 0.5 : 0.35));
        input.connect(convolver);
        convolver.connect(wet);
        wet.connect(bus);
        rooms[name] = input;
    }

    // Tempo-synced feedback delay (dotted eighth), darkened in the loop, returning to the music bus.
    const delayIn = own(gain(1));
    const delay = own(context.createDelay(2));
    const damp = own(context.createBiquadFilter());
    const feedback = own(gain(0.34));
    const delayWet = own(gain(0.42));
    delay.delayTime.value = (0.75 * 60) / bpm;
    damp.type = 'lowpass';
    damp.frequency.value = 2800;
    delayIn.connect(delay);
    delay.connect(damp);
    damp.connect(feedback);
    feedback.connect(delay);
    damp.connect(delayWet);
    delayWet.connect(music);

    function strip(definition: StripSpec, bus: AudioNode, room: AudioNode, echo: AudioNode | null) {
        const input = own(gain(definition.level));
        let tail: AudioNode = input;
        if (definition.pan && context.createStereoPanner) {
            const panner = own(context.createStereoPanner());
            panner.pan.value = definition.pan;
            input.connect(panner);
            tail = panner;
        }
        tail.connect(bus);
        if (definition.verb) {
            const send = own(gain(definition.verb));
            tail.connect(send);
            send.connect(room);
        }
        if (definition.delay && echo) {
            const send = own(gain(definition.delay));
            tail.connect(send);
            send.connect(echo);
        }
        return input;
    }
    const strips: Record<string, GainNode> = {};
    for (const [name, definition] of Object.entries(STRIPS))
        strips[name] = strip(definition, music, rooms.music, delayIn);
    const fxStrip = strip({ level: 0.9, pan: 0, verb: 0.3 }, effects, rooms.fx, null);

    // Sample bank, rendered once for this context.
    const banks: Record<string, PitchedRef[]> = {};
    const bank = (data: Float32Array, hz: number): SampleRef => ({
        buffer: fromData(data),
        hz,
        length: data.length / sampleRate,
    });
    banks.pluck = [
        [48, 1.7],
        [60, 1.2],
        [72, 0.9],
        [84, 0.65],
    ].map(([midi, t60]) => {
        const rendered = renderPluck(sampleRate, midi, { t60 });
        return { midi, ...bank(rendered.data, rendered.hz) };
    });
    for (const [name, spec] of Object.entries(MODAL))
        banks[name] = spec.refs.map((midi) => {
            const rendered = renderModal(sampleRate, midi, spec);
            return { midi, ...bank(rendered.data, rendered.hz) };
        });
    const drums: Record<string, SampleRef> = {};
    for (const name of ['kick', 'snare', 'hat', 'openHat', 'shaker', 'wood', 'tom']) {
        const drum = renderDrum(sampleRate, name);
        drums[name] = bank(drum.data, drum.hz);
    }
    const whiteData = new Float32Array(Math.floor(sampleRate * 2));
    {
        const random = createRng(4242);
        for (let index = 0; index < whiteData.length; index++) whiteData[index] = random() * 2 - 1;
    }
    const white = fromData(whiteData);
    const pinkA = fromData(renderPink(sampleRate, 4, 1357));
    const pinkB = fromData(renderPink(sampleRate, 5.3, 2468));

    const waves: Record<string, PeriodicWave | OscillatorType> = {};
    function wave(name: string, partials: number[], fallback: OscillatorType): PeriodicWave | OscillatorType {
        if (!waves[name]) {
            if (context.createPeriodicWave) {
                const imag = Float32Array.from([0, ...partials]);
                waves[name] = context.createPeriodicWave(new Float32Array(imag.length), imag);
            } else waves[name] = fallback;
        }
        return waves[name];
    }
    const isWaveName = (value: PeriodicWave | OscillatorType): value is OscillatorType => typeof value === 'string';
    const setWave = (oscillator: OscillatorNode, name: string, partials: number[], fallback: OscillatorType) => {
        const value = wave(name, partials, fallback);
        if (isWaveName(value)) oscillator.type = value;
        else oscillator.setPeriodicWave(value);
    };

    const rng = createRng(90210);
    const pitched = (name: string, midi: number) =>
        banks[name].reduce((best, ref) => (Math.abs(ref.midi - midi) < Math.abs(best.midi - midi) ? ref : best));

    // A replayed buffer with its own envelope: the sound already decays, `hold` cuts it earlier.
    function oneShot(
        reference: SampleRef,
        {
            when,
            hz,
            velocity,
            hold,
            release = 0.06,
            destination,
            detune = 0,
        }: {
            when: number;
            hz?: number;
            velocity: number;
            hold?: number;
            release?: number;
            destination: AudioNode;
            detune?: number;
        }
    ) {
        const rate = hz ? hz / reference.hz : 1;
        const maxLength = reference.length / rate;
        const built = voiceBuilder();
        const source = context.createBufferSource();
        source.buffer = reference.buffer;
        source.playbackRate.value = rate;
        if (detune) source.detune.value = detune;
        const env = built.add(context.createGain());
        env.gain.value = 0;
        env.gain.setValueAtTime(0, when);
        env.gain.setTargetAtTime(velocity, when, 0.0008);
        const cut = Math.min(hold ?? maxLength, maxLength);
        if (cut < maxLength - release * 3) env.gain.setTargetAtTime(0, when + cut, release / 3);
        source.connect(env);
        env.connect(destination);
        built.source(source, when, when + Math.min(maxLength, cut + release * 1.2 + 0.03));
        return built.finish(env);
    }

    function pad({
        when,
        notes,
        duration,
        velocity,
        attack = 0.7,
        release = 1.1,
        bright = 0.5,
    }: {
        when: number;
        notes: number[];
        duration: number;
        velocity: number;
        attack?: number | undefined;
        release?: number | undefined;
        bright?: number | undefined;
    }) {
        const built = voiceBuilder();
        const filter = built.add(context.createBiquadFilter());
        filter.type = 'lowpass';
        filter.Q.value = 0.4;
        filter.frequency.value = 420;
        filter.frequency.setTargetAtTime(900 + 1700 * bright, when, attack * 0.7);
        const env = built.add(context.createGain());
        env.gain.value = 0;
        env.gain.setValueAtTime(0, when);
        env.gain.setTargetAtTime(velocity * 0.06, when, attack / 3);
        env.gain.setTargetAtTime(0, when + duration, release / 3);
        filter.connect(env);
        env.connect(strips.pad);
        const stop = when + duration + release * 1.6 + 0.05;
        for (const note of notes)
            for (const cents of [-8, 8]) {
                const oscillator = context.createOscillator();
                oscillator.type = 'sawtooth';
                oscillator.frequency.value = midiHz(note);
                oscillator.detune.value = cents;
                oscillator.connect(filter);
                built.source(oscillator, when, stop);
            }
        return built.finish(env);
    }

    function bass({
        when,
        midi,
        duration,
        velocity,
    }: {
        when: number;
        midi: number;
        duration: number;
        velocity: number;
    }) {
        const built = voiceBuilder();
        const hz = midiHz(midi);
        const oscillator = context.createOscillator();
        oscillator.frequency.value = hz;
        setWave(oscillator, 'bass', [1, 0.38, 0.14, 0.05], 'triangle');
        const filter = built.add(context.createBiquadFilter());
        filter.type = 'lowpass';
        filter.Q.value = 0.5;
        filter.frequency.value = Math.min(1100, Math.max(260, hz * 6));
        const env = built.add(context.createGain());
        env.gain.value = 0;
        const peak = velocity * 0.55;
        env.gain.setValueAtTime(0, when);
        env.gain.setTargetAtTime(peak, when, 0.004);
        env.gain.setTargetAtTime(peak * 0.7, when + 0.03, 0.09);
        env.gain.setTargetAtTime(0, when + Math.max(0.05, duration), 0.035);
        oscillator.connect(filter);
        filter.connect(env);
        env.connect(strips.bass);
        built.source(oscillator, when, when + Math.max(0.05, duration) + 0.3);
        return built.finish(env);
    }

    // Breath flute: a soft harmonic wave with a gentle scoop, delayed vibrato and a noisy chiff.
    function flute({
        when,
        midi,
        duration,
        velocity,
        detune = 0,
    }: {
        when: number;
        midi: number;
        duration: number;
        velocity: number;
        detune?: number;
    }) {
        const built = voiceBuilder();
        const hz = midiHz(midi);
        const stop = when + duration + 0.6;
        const oscillator = context.createOscillator();
        setWave(oscillator, 'flute', [1, 0.17, 0.06, 0.02], 'sine');
        oscillator.frequency.setValueAtTime(hz * 0.985, when);
        oscillator.frequency.setTargetAtTime(hz, when, 0.03);
        if (detune) oscillator.detune.value = detune;
        const vibrato = context.createOscillator();
        vibrato.frequency.value = 4.9 + rng() * 0.8;
        const depth = built.add(context.createGain());
        depth.gain.value = 0;
        depth.gain.setTargetAtTime(13, when + 0.2, 0.25);
        vibrato.connect(depth);
        depth.connect(oscillator.detune);
        const tone = built.add(context.createGain());
        tone.gain.value = 0;
        const peak = velocity * 0.5;
        tone.gain.setValueAtTime(0, when);
        tone.gain.setTargetAtTime(peak, when, 0.022);
        tone.gain.setTargetAtTime(0, when + duration, 0.06);
        const breath = context.createBufferSource();
        breath.buffer = white;
        breath.loop = true;
        const band = built.add(context.createBiquadFilter());
        band.type = 'bandpass';
        band.frequency.value = Math.min(5200, hz * 4.5);
        band.Q.value = 0.9;
        const air = built.add(context.createGain());
        air.gain.value = 0;
        air.gain.setValueAtTime(0, when);
        air.gain.setTargetAtTime(velocity * 0.2, when, 0.006);
        air.gain.setTargetAtTime(velocity * 0.03, when + 0.025, 0.05);
        air.gain.setTargetAtTime(0, when + duration, 0.05);
        const out = context.createGain();
        out.gain.value = 1;
        oscillator.connect(tone);
        tone.connect(out);
        breath.connect(band);
        band.connect(air);
        air.connect(out);
        out.connect(strips.lead);
        built.source(oscillator, when, stop);
        built.source(vibrato, when, stop);
        built.source(breath, when, stop);
        return built.finish(out);
    }

    const bankHold = (name: string, duration: number) =>
        name === 'bell'
            ? duration * 1.5 + 0.5
            : name === 'kalimba'
              ? duration * 1.5 + 0.3
              : Math.min(1.6, Math.max(0.45, duration * 1.8));

    // The music instruments. `p.destination` is optional (stingers and ambience route elsewhere).
    function play(name: string, p: PlayParams): Voice | null {
        const { when, velocity = 0.5 } = p;
        const destination = p.destination ?? strips[STRIP_OF[name]];
        if (!destination || !(velocity > 0)) return null;
        if (PITCHED_BANKS.includes(name)) {
            if (p.midi === undefined) return null;
            const reference = pitched(name, p.midi);
            return oneShot(reference, {
                when,
                hz: midiHz(p.midi),
                velocity,
                hold: p.hold ?? bankHold(name, p.duration ?? 0.4),
                destination,
                detune: (rng() - 0.5) * 8,
            });
        }
        if (name === 'pad')
            return p.notes && p.duration !== undefined
                ? pad({
                      when,
                      notes: p.notes,
                      duration: p.duration,
                      velocity,
                      attack: p.attack,
                      release: p.release,
                      bright: p.bright,
                  })
                : null;
        if (name === 'bass')
            return p.midi !== undefined ? bass({ when, midi: p.midi, duration: p.duration ?? 0.4, velocity }) : null;
        if (name === 'flute')
            return p.midi !== undefined
                ? flute({ when, midi: p.midi, duration: p.duration ?? 0.5, velocity, detune: (rng() - 0.5) * 10 })
                : null;
        if (name === 'riser') return p.duration !== undefined ? riser({ when, duration: p.duration, velocity }) : null;
        const drum = drums[name];
        if (!drum) return null;
        const pitchedDrum = name === 'wood' || name === 'tom';
        const hz = pitchedDrum && p.midi ? midiHz(p.midi) : 0;
        const jitter = name === 'hat' || name === 'shaker' || name === 'snare' ? 1 + (rng() - 0.5) * 0.05 : 1;
        const built = oneShot(drum, { when, hz: hz || drum.hz * jitter, velocity, release: 0.04, destination });
        return built;
    }

    function riser({ when, duration, velocity }: { when: number; duration: number; velocity: number }) {
        const built = voiceBuilder();
        const source = context.createBufferSource();
        source.buffer = white;
        source.loop = true;
        const filter = built.add(context.createBiquadFilter());
        filter.type = 'bandpass';
        filter.Q.value = 1.6;
        filter.frequency.value = 500;
        filter.frequency.setTargetAtTime(7000, when, duration / 2.6);
        const env = built.add(context.createGain());
        env.gain.value = 0;
        env.gain.setValueAtTime(0, when);
        env.gain.setTargetAtTime(velocity * 0.22, when, duration / 3);
        env.gain.setTargetAtTime(0, when + duration, 0.02);
        source.connect(filter);
        filter.connect(env);
        env.connect(strips.hat);
        built.source(source, when, when + duration + 0.12);
        return built.finish(env);
    }

    // -----------------------------------------------------------------------------
    // Effects: short, soft, pitched from the current chord (the caller passes midi pitches).
    // -----------------------------------------------------------------------------
    function sfx(kind: string, p: SfxParams): Voice {
        const { when, root, third = root + 4, fifth = root + 7, velocity = 1 } = p;
        const built = voiceBuilder();
        const out = context.createGain();
        out.gain.value = 1;
        out.connect(fxStrip);
        let longest = 0.1;
        const cents = () => (rng() - 0.5) * 12;
        const tone = ({
            hz,
            to = hz,
            glide = 0.05,
            vel,
            decay,
            delay: startDelay = 0,
            type = 'sine',
            attack = 0.004,
            filter = 0,
            length = decay * 5,
        }: {
            hz: number;
            to?: number;
            glide?: number;
            vel: number;
            decay: number;
            delay?: number;
            type?: OscillatorType;
            attack?: number;
            filter?: number;
            length?: number;
        }) => {
            const oscillator = context.createOscillator();
            oscillator.type = type;
            const start = when + startDelay;
            oscillator.frequency.setValueAtTime(hz, start);
            if (to !== hz) oscillator.frequency.setTargetAtTime(to, start, glide);
            oscillator.detune.value = cents();
            const env = built.add(context.createGain());
            env.gain.value = 0;
            env.gain.setValueAtTime(0, start);
            env.gain.setTargetAtTime(vel * velocity, start, attack);
            env.gain.setTargetAtTime(0, start + attack * 3, decay);
            let head: AudioNode = oscillator;
            if (filter) {
                const lowpass = built.add(context.createBiquadFilter());
                lowpass.type = 'lowpass';
                lowpass.frequency.value = filter;
                oscillator.connect(lowpass);
                head = lowpass;
            }
            head.connect(env);
            env.connect(out);
            built.source(oscillator, start, start + length);
            longest = Math.max(longest, startDelay + length);
            return oscillator;
        };
        const grain = ({
            type = 'bandpass',
            from,
            to = from,
            q = 1,
            vel,
            decay,
            delay: startDelay = 0,
            attack = 0.003,
            length = decay * 5,
        }: {
            type?: BiquadFilterType;
            from: number;
            to?: number;
            q?: number;
            vel: number;
            decay: number;
            delay?: number;
            attack?: number;
            length?: number;
        }) => {
            const source = context.createBufferSource();
            source.buffer = white;
            source.loop = true;
            const filter = built.add(context.createBiquadFilter());
            filter.type = type;
            filter.Q.value = q;
            filter.frequency.setValueAtTime(from, when + startDelay);
            if (to !== from) filter.frequency.setTargetAtTime(to, when + startDelay, Math.max(0.01, length / 4));
            const env = built.add(context.createGain());
            env.gain.value = 0;
            env.gain.setValueAtTime(0, when + startDelay);
            env.gain.setTargetAtTime(vel * velocity, when + startDelay, attack);
            env.gain.setTargetAtTime(0, when + startDelay + attack * 3, decay);
            source.connect(filter);
            filter.connect(env);
            env.connect(out);
            built.source(source, when + startDelay, when + startDelay + length);
            longest = Math.max(longest, startDelay + length);
        };
        const hit = (name: string, midi: number, vel: number, startDelay: number = 0, hold?: number) => {
            const reference = banks[name] ? pitched(name, midi) : drums[name];
            const rate = banks[name] || name === 'wood' || name === 'tom' ? midiHz(midi) / reference.hz : 1;
            const maxLength = reference.length / rate;
            const source = context.createBufferSource();
            source.buffer = reference.buffer;
            source.playbackRate.value = rate;
            const env = built.add(context.createGain());
            env.gain.value = 0;
            const start = when + startDelay;
            const cut = Math.min(hold ?? maxLength, maxLength);
            env.gain.setValueAtTime(0, start);
            env.gain.setTargetAtTime(vel * velocity, start, 0.0008);
            if (cut < maxLength - 0.1) env.gain.setTargetAtTime(0, start + cut, 0.03);
            source.connect(env);
            env.connect(out);
            built.source(source, start, start + Math.min(maxLength, cut + 0.14));
            longest = Math.max(longest, startDelay + cut + 0.14);
        };
        const hz = midiHz;
        if (kind === 'jump') {
            hit('kalimba', root + 12, 0.5, 0, 0.35);
            tone({
                hz: hz(root + 12) * 0.96,
                to: hz(root + 12) * 1.04,
                glide: 0.04,
                vel: 0.1,
                decay: 0.05,
                length: 0.25,
                filter: 3000,
            });
        } else if (kind === 'wallJump') {
            hit('kalimba', fifth + 12, 0.5, 0, 0.35);
            grain({ from: 1800, to: 2800, q: 2.2, vel: 0.1, decay: 0.05, length: 0.22 });
        } else if (kind === 'land') {
            tone({
                hz: hz(root - 12) * 1.4,
                to: hz(root - 12),
                glide: 0.03,
                vel: 0.5,
                decay: 0.04,
                length: 0.25,
                filter: 700,
            });
            grain({ type: 'lowpass', from: 800, q: 0.6, vel: 0.2, decay: 0.03, length: 0.2 });
        } else if (kind === 'punch') {
            hit('wood', root + 12, 0.62, 0, 0.18);
            grain({ from: 1800, q: 1, vel: 0.2, decay: 0.022, length: 0.14 });
            tone({ hz: hz(root), vel: 0.18, decay: 0.05, length: 0.3, filter: 900 });
        } else if (kind === 'heavy') {
            hit('tom', root - 12, 0.8, 0, 0.5);
            hit('wood', root, 0.5, 0.004, 0.16);
            grain({ from: 1200, q: 0.9, vel: 0.28, decay: 0.035, length: 0.2 });
            hit('bell', fifth + 12, 0.14, 0.01, 0.4);
        } else if (kind === 'pound') {
            hit('kick', 55, 0.85, 0, 0.4);
            hit('tom', root - 24, 0.6, 0.005, 0.55);
            grain({ type: 'lowpass', from: 500, q: 0.6, vel: 0.35, decay: 0.09, length: 0.5 });
        } else if (kind === 'wallRun') {
            grain({ from: 1500, to: 2700, q: 3.2, vel: 0.12, decay: 0.07, length: 0.3, attack: 0.02 });
            tone({ hz: hz(fifth + 12), vel: 0.06, decay: 0.03, length: 0.2 });
        } else if (kind === 'pickup') {
            const note = p.note ?? root + 24;
            hit('bell', note, 0.42, 0, 0.5);
            tone({ hz: hz(note + 12), vel: 0.07, decay: 0.07, length: 0.4, delay: 0.01 });
        } else if (kind === 'memory') {
            [
                [root + 12, 0],
                [fifth + 12, 0.085],
                [root + 24, 0.17],
                [third + 24, 0.27],
            ].forEach(([note, startDelay], index) => hit('bell', note, 0.5 - index * 0.06, startDelay, 1.8));
            tone({ hz: hz(root), vel: 0.12, decay: 0.4, attack: 0.12, length: 2, type: 'triangle', filter: 800 });
        } else if (kind === 'spring') {
            const carrier = tone({
                hz: hz(root + 12),
                to: hz(root + 19),
                glide: 0.07,
                vel: 0.34,
                decay: 0.09,
                length: 0.55,
                filter: 2600,
                type: 'triangle',
            });
            const wobble = context.createOscillator();
            wobble.frequency.value = 9;
            const depth = built.add(context.createGain());
            depth.gain.setValueAtTime(hz(root + 12) * 0.12, when);
            depth.gain.setTargetAtTime(0, when, 0.12);
            wobble.connect(depth);
            depth.connect(carrier.frequency);
            built.source(wobble, when, when + 0.55);
            hit('kalimba', root + 24, 0.24, 0.01, 0.3);
        } else if (kind === 'hurt') {
            tone({
                hz: hz(fifth),
                to: hz(third - 5),
                glide: 0.1,
                vel: 0.3,
                decay: 0.12,
                length: 0.6,
                type: 'triangle',
                filter: 900,
            });
            tone({
                hz: hz(fifth) * 1.004,
                to: hz(third - 5) * 1.004,
                glide: 0.1,
                vel: 0.2,
                decay: 0.12,
                length: 0.6,
                type: 'sine',
            });
            grain({ type: 'lowpass', from: 600, q: 0.5, vel: 0.14, decay: 0.05, length: 0.3 });
        } else if (kind === 'guard') {
            hit('bell', fifth + 24, 0.5, 0, 0.45);
            hit('wood', root + 12, 0.35, 0, 0.12);
            grain({ type: 'highpass', from: 4200, q: 0.7, vel: 0.08, decay: 0.03, length: 0.15 });
        } else if (kind === 'bossSlam') {
            hit('kick', 55, 0.95, 0, 0.45);
            hit('tom', root - 24, 0.85, 0.004, 0.8);
            tone({ hz: hz(root - 24), to: hz(root - 36), glide: 0.25, vel: 0.5, decay: 0.3, length: 1.4, filter: 300 });
            grain({ type: 'lowpass', from: 300, q: 0.6, vel: 0.45, decay: 0.22, length: 1.2, attack: 0.01 });
        } else {
            // crumble, and anything unknown: dry little stones
            grain({ type: 'lowpass', from: 1100, to: 400, q: 0.7, vel: 0.28, decay: 0.1, length: 0.5, attack: 0.01 });
            hit('wood', root - 12, 0.2, 0.05, 0.1);
            hit('wood', root - 7, 0.16, 0.11, 0.1);
        }
        const voice = built.finish(out);
        voice.end = when + longest;
        return voice;
    }

    // -----------------------------------------------------------------------------
    // Ambient beds from filtered noise (always to the ambient bus).
    // -----------------------------------------------------------------------------
    function ambientBed(type: string, { when, level = 1 }: { when: number; level?: number }) {
        const built = voiceBuilder();
        const out = context.createGain();
        out.gain.value = 0;
        out.gain.setValueAtTime(0, when);
        out.gain.setTargetAtTime(level, when, 1.4);
        out.connect(ambient);
        const loop = (reference: AudioBuffer, rate: number = 1) => {
            const source = context.createBufferSource();
            source.buffer = reference;
            source.loop = true;
            source.playbackRate.value = rate;
            return source;
        };
        const stop = when + 36000;
        const filter = (kind: BiquadFilterType, frequency: number, q: number = 0.7) => {
            const node = built.add(context.createBiquadFilter());
            node.type = kind;
            node.frequency.value = frequency;
            node.Q.value = q;
            return node;
        };
        const mod = (param: AudioParam, rate: number, depth: number) => {
            const oscillator = context.createOscillator();
            oscillator.frequency.value = rate;
            const amount = built.add(context.createGain());
            amount.gain.value = depth;
            oscillator.connect(amount);
            amount.connect(param);
            built.source(oscillator, when, stop);
        };
        const layer = (reference: AudioBuffer, filters: AudioNode[], base: number, rate: number = 1) => {
            const source = loop(reference, rate);
            let head: AudioNode = source;
            for (const node of filters) {
                head.connect(node);
                head = node;
            }
            const level2 = built.add(context.createGain());
            level2.gain.value = base;
            head.connect(level2);
            level2.connect(out);
            built.source(source, when, stop);
            return level2;
        };
        if (type === 'wind') {
            const band = filter('bandpass', 480, 0.6);
            const body = layer(pinkA, [band], 0.5);
            mod(body.gain, 0.063, 0.3);
            mod(body.gain, 0.17, 0.1);
            mod(band.frequency, 0.045, 130);
            const rustle = layer(pinkB, [filter('highpass', 2800, 0.7), filter('bandpass', 5200, 1.1)], 0.1);
            mod(rustle.gain, 0.21, 0.07);
            mod(rustle.gain, 0.53, 0.03);
        } else if (type === 'water') {
            const lap = layer(pinkA, [filter('lowpass', 650, 0.6)], 0.4);
            mod(lap.gain, 0.19, 0.28);
            mod(lap.gain, 0.31, 0.14);
            const sparkle = layer(pinkB, [filter('bandpass', 1900, 1.8)], 0.1, 1.1);
            mod(sparkle.gain, 0.83, 0.07);
            mod(sparkle.gain, 1.3, 0.04);
        } else if (type === 'night') {
            const air = layer(pinkA, [filter('lowpass', 220, 0.6)], 0.5);
            mod(air.gain, 0.037, 0.2);
            const hiss = layer(pinkB, [filter('highpass', 3500, 0.7), filter('lowpass', 9000, 0.7)], 0.035);
            mod(hiss.gain, 0.05, 0.02);
        } else {
            // hall
            const room = layer(pinkA, [filter('bandpass', 260, 0.5), filter('lowpass', 900, 0.7)], 0.35);
            mod(room.gain, 0.05, 0.1);
            layer(pinkB, [filter('highpass', 4500, 0.7)], 0.018);
        }
        return built.finish(out);
    }

    return {
        strips,
        play,
        sfx,
        ambientBed,
        banks,
        drums,
        setTempo(nextBpm: number, now: number) {
            delay.delayTime.setTargetAtTime((0.75 * 60) / nextBpm, now, 0.05);
        },
        dispose() {
            for (const node of owned) {
                try {
                    node.disconnect();
                } catch {
                    /* Already disconnected. */
                }
            }
            owned.length = 0;
            for (const name of Object.keys(banks)) delete banks[name];
        },
    };
}
