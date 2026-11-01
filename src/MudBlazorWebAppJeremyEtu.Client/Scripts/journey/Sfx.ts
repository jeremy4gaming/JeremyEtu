// Procedural event sound effects for Horizons (/journey).
// Web Audio synthesis only: no samples, no external or third-party material.
// Every sound is built on demand from oscillators and one cached in-memory noise
// buffer, played once through the caller's SFX bus, then fully disconnected.
// There is no per-frame work: nothing runs between play() calls.
// The one sustained sound, the wing glide loop, is a managed internal voice.
// Each play('glideLoop', { lift }) renews a short lease, so the loop fades out by
// itself if the calls stop (pause, missed glideClose). Renewals are throttled
// and allocate nothing.

export type SfxSpec = { priority: number; level: number; gap: number; queue: number; max: number };
export type RareKind =
    'leviathan' | 'cranes' | 'mirage' | 'caravan' | 'constellation' | 'moonVeil' | 'archChoir' | 'shimmer';
// Parameters accepted by `play` (each event reads its own subset).
export type SfxParams = {
    charge?: number;
    turns?: number;
    cause?: string;
    chainIndex?: number;
    index?: number;
    noteIndex?: number;
    lift?: number;
    speed?: number;
    pump?: boolean | number;
    perfect?: boolean;
    multiplier?: number;
    stretch?: boolean;
    amount?: number;
    turn?: number;
    back?: boolean;
    direction?: string;
    count?: number;
    special?: unknown;
    width?: number | undefined;
    close?: boolean;
    kind?: string;
    level?: number | undefined;
    [key: string]: unknown;
};
// glideLoop and carve also accept a bare number (lift / speed).
export type SfxInput = SfxParams | number | null | undefined;
export type BuildParams = SfxParams & { step: number; index: number; lift: number };
export type CarveTargets = {
    speed: number;
    band: number;
    body: number;
    high: number;
    grit: number;
    grain: number;
    rate: number;
};
export interface Voice {
    name: string;
    priority: number;
    start: number;
    end: number;
    out: GainNode;
    nodes: AudioNode[];
    sources: (AudioBufferSourceNode | OscillatorNode)[];
    live: number;
    done: boolean;
    stolen: boolean;
}
export type BuildFn = (voice: Voice, at: number, params: BuildParams) => void;
export type RareFn = (voice: Voice, at: number, turn: number) => void;
export interface SfxOptions {
    maxVoices?: number;
    root?: number;
    level?: number;
}

const SILENT = 0.0001;

// Tonic (MIDI) per biome, one octave above each theme's first chord root in
// Music.js (D, Bb and E major), so tonal cues stay in the key of the score.
// Every cue is built from major intervals (ladder, 16 = major tenth), so the
// A-minor 'arches-de-lune' uses its relative major C (60). C major pentatonic
// has the same notes as A minor pentatonic, so there is no C# or F# clash.
export const BIOME_ROOTS: Readonly<Record<string, number>> = Object.freeze({
    'aube-des-dunes': 62,
    'les-falaises-roses': 58,
    'jardins-du-ciel': 64,
    'arches-de-lune': 60,
    'aube-retrouvee': 55,
});

// Major-pentatonic ladder (semitones above the tonic): consonant over every
// chord of the major themes, rising 1.3 octaves before it alternates at the top.
export const PICKUP_LADDER = Object.freeze([0, 2, 4, 7, 9, 12, 14, 16]);

// Without an explicit chainIndex, pickups further apart than this restart the ladder.
export const PICKUP_CHAIN_WINDOW = 1.8;

// priority: who may steal whom when the global cap is reached (higher wins).
// level: relative loudness of the whole event (the balance lives here).
// gap: minimum spacing between two starts of the same event (seconds).
// queue: how far a too-close start may be deferred instead of dropped
//        (rapid pickups become a short arpeggio rather than a harsh stack).
// max: simultaneous voices of the same event; the oldest one is faded out.
// R4 level analysis (K-weighted short-term RMS from the code, table in
// .opencode/notes/agents/audio.md § R4): pickup -3 dB (was 8 dB above the other
// frequent cues), grab +4 dB, glideOpen +5.4 dB, glideClose +6.8 dB (8-12 dB
// under their roles), thermalNear +3 dB (a telegraph 24 dB under the score).
const EVENTS: Record<string, SfxSpec> = {
    jump: { priority: 1, level: 0.45, gap: 0.09, queue: 0, max: 2 },
    landOrdinary: { priority: 1, level: 0.6, gap: 0.08, queue: 0, max: 2 },
    landClean: { priority: 2, level: 0.75, gap: 0.12, queue: 0, max: 1 },
    landDifficult: { priority: 2, level: 0.6, gap: 0.12, queue: 0, max: 1 },
    wipeout: { priority: 3, level: 0.72, gap: 0.5, queue: 0, max: 1 },
    pickup: { priority: 1, level: 0.42, gap: 0.05, queue: 0.16, max: 3 },
    comboBank: { priority: 2, level: 0.75, gap: 0.25, queue: 0, max: 1 },
    comboLost: { priority: 2, level: 0.6, gap: 0.25, queue: 0, max: 1 },
    skyway: { priority: 2, level: 0.6, gap: 0.6, queue: 0, max: 1 },
    milestone: { priority: 3, level: 0.7, gap: 0.4, queue: 0, max: 1 },
    act: { priority: 3, level: 0.7, gap: 1, queue: 0, max: 1 },
    uiClick: { priority: 2, level: 0.35, gap: 0.03, queue: 0, max: 2 },
    pause: { priority: 2, level: 0.45, gap: 0.08, queue: 0, max: 1 },
    resume: { priority: 2, level: 0.45, gap: 0.08, queue: 0, max: 1 },
    // R2 mechanics: Chant de pierre (grind), grab, thermal glide.
    grindStart: { priority: 1, level: 0.45, gap: 0.15, queue: 0, max: 1 },
    grindJoint: { priority: 1, level: 0.55, gap: 0.09, queue: 0.05, max: 3 },
    cadence: { priority: 2, level: 0.65, gap: 0.4, queue: 0, max: 1 },
    grab: { priority: 1, level: 0.8, gap: 0.1, queue: 0, max: 2 },
    glideOpen: { priority: 2, level: 1.3, gap: 0.3, queue: 0, max: 1 },
    glideLoop: { priority: 2, level: 0.5, gap: 0.2, queue: 0.25, max: 1 },
    glideClose: { priority: 2, level: 1.1, gap: 0.2, queue: 0, max: 1 },
    thermalNear: { priority: 1, level: 0.56, gap: 1.5, queue: 0, max: 1 },
    // R3 living world: one soft, in-key cue when a rare event appears.
    rareEvent: { priority: 2, level: 0.55, gap: 2, queue: 0, max: 1 },
    // Horizons 3.0 Flow V4: board carve (managed loop), perfect launch, landing
    // boost, spin whirr, named chains, near misses, hazards, Flow and the storm.
    carve: { priority: 1, level: 0.4, gap: 0.2, queue: 0.25, max: 1 },
    perfect: { priority: 2, level: 0.75, gap: 0.25, queue: 0, max: 1 },
    boost: { priority: 1, level: 0.9, gap: 0.2, queue: 0, max: 1 },
    spin: { priority: 1, level: 1, gap: 0.12, queue: 0.06, max: 2 },
    chain: { priority: 2, level: 0.85, gap: 0.5, queue: 0, max: 1 },
    closeCall: { priority: 2, level: 1.1, gap: 0.35, queue: 0, max: 1 },
    gapClear: { priority: 2, level: 0.65, gap: 0.5, queue: 0, max: 1 },
    rockHit: { priority: 2, level: 0.7, gap: 0.3, queue: 0, max: 1 },
    flowStart: { priority: 3, level: 0.75, gap: 1.5, queue: 0, max: 1 },
    flowEnd: { priority: 2, level: 1.1, gap: 1.5, queue: 0, max: 1 },
    stormWarn: { priority: 2, level: 1.35, gap: 1.2, queue: 0, max: 1 },
    stormCaught: { priority: 3, level: 0.75, gap: 2, queue: 0, max: 1 },
};
export const SFX_EVENTS = Object.freeze(Object.keys(EVENTS));

// rareEvent kinds (living-world § 4.3). Names are matched case-insensitively,
// ignoring '-', '_' and spaces; a few aliases are accepted. Anything else
// (including fogbow and bloom, which are meant to stay quiet) plays the
// generic shimmer.
export const RARE_EVENT_KINDS = Object.freeze([
    'leviathan',
    'cranes',
    'mirage',
    'caravan',
    'constellation',
    'moonVeil',
    'archChoir',
    'shimmer',
]);
const RARE_ALIASES: Readonly<Record<string, RareKind>> = Object.freeze({
    leviathan: 'leviathan',
    leviathans: 'leviathan',
    sandwhales: 'leviathan',
    whales: 'leviathan',
    baleines: 'leviathan',
    baleinesdesable: 'leviathan',
    cranes: 'cranes',
    crane: 'cranes',
    migration: 'cranes',
    migrationdesgrues: 'cranes',
    grues: 'cranes',
    mirage: 'mirage',
    caravan: 'caravan',
    caravane: 'caravan',
    lanterns: 'caravan',
    lanterncaravan: 'caravan',
    caravanedelanternes: 'caravan',
    constellation: 'constellation',
    constellationduveilleur: 'constellation',
    moonveil: 'moonVeil',
    voiledelune: 'moonVeil',
    veil: 'moonVeil',
    archchoir: 'archChoir',
    choeurdesarches: 'archChoir',
    choir: 'archChoir',
});
export function rareEventKind(kind: unknown): RareKind {
    if (typeof kind !== 'string' || kind.length > 40) return 'shimmer';
    return RARE_ALIASES[kind.toLowerCase().replace(/[\s_-]/g, '')] ?? 'shimmer';
}

const DEFAULT_MAX_VOICES = 10;

// Glide loop lease: without a renewal the loop starts fading GLIDE_LEASE s after
// the last one and stops about GLIDE_FADE * 5 s later. Renewals are throttled to
// one per GLIDE_UPDATE s unless lift moves by more than GLIDE_LIFT_STEP.
export const GLIDE_LEASE = 0.5;
const GLIDE_FADE = 0.1;
const GLIDE_UPDATE = 0.1;
const GLIDE_LIFT_STEP = 0.06;
// A glideLoop that arrives right after glideClose (same frame) does not reopen.
const GLIDE_CLOSE_GUARD = 0.12;

// Cadence voicing: low stone tonic, fifth, tenth, then the tonic octave that
// resolves the passing ninth. Stone partials sit half-way between semitones
// (x2.31 = 14.5 st, x4.12 = 24.5 st), so they read as stone and never as a
// wrong note.
const CADENCE = Object.freeze([-12, 7, 16, 12]);
const THERMAL_SHIMMER = Object.freeze([19, 24, 28]);
const STONE_PARTIALS = Object.freeze([2.31, 4.12]);
// rareEvent voicings (semitones above the tonic, major pentatonic / chord tones).
const CARAVAN_BELLS = Object.freeze([12, 16, 19, 14, 24]);
const STAR_LINES = Object.freeze([0, 7, 12, 16, 19]);
const CHOIR = Object.freeze([0, 7, 16, 12]);
const SHIMMER = Object.freeze([24, 28, 31, 36]);
// Flow V4 voicings (semitones above the tonic, major chord tones / pentatonic).
// Spin whirr: one chord tone per completed turn, rising (single .. quad+).
export const SPIN_STEPS = Object.freeze([7, 12, 16, 19, 24]);
// Perfect-launch chime pairs, rotated so a pumping rhythm never repeats one figure.
const PERFECT_CHIMES = Object.freeze([
    [24, 31],
    [28, 31],
    [24, 28],
]);
const FLOW_SHIMMER = Object.freeze([12, 19, 24, 28, 31]);
const NO_PARAMS: Readonly<SfxParams> = Object.freeze({});

// Board carve (Flow V4): a managed loop like the wing. Renewed at most every
// CARVE_UPDATE s (sooner when pumping toggles), faded CARVE_LEASE s after the
// last renewal. carveTargets maps speed (u/s, 5..52 incl. Flow) and pumping to
// the loop's filters, gains, grain rate and playback rate: every target rises
// with speed; pumping (the dive) is lower, heavier and grittier.
export const CARVE_LEASE = 0.4;
const CARVE_FADE = 0.06;
const CARVE_UPDATE = 0.1;
const CARVE_SPEED_STEP = 1.5;
export const CARVE_SPEED = Object.freeze({ min: 5, max: 52 });
export function carveTargets(speed: unknown, pump: unknown, out: CarveTargets = {} as CarveTargets): CarveTargets {
    const s = clamp((finite(speed, CARVE_SPEED.min) - CARVE_SPEED.min) / (CARVE_SPEED.max - CARVE_SPEED.min), 0, 1);
    const p = pump ? 1 : 0;
    out.speed = s;
    out.band = (240 + s * 950) * (1 - p * 0.22);
    out.body = (0.012 + s * 0.05) * (1 + p * 0.55);
    out.high = 1900 + s * 2600;
    out.grit = (0.003 + s * 0.016) * (1 + p * 0.9);
    out.grain = 5 + s * 19 + p * 4;
    out.rate = 0.75 + s * 0.5;
    return out;
}

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const finite = (value: unknown, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback;
// glideLoop accepts { lift } or a bare number; missing lift is a neutral 0.5.
const liftOf = (params: SfxInput) => clamp(finite(typeof params === 'number' ? params : params?.lift, 0.5), 0, 1);

// Ladder step for a chain position: rises through the scale, then gently
// alternates between the two top notes instead of repeating a single pitch.
export function pickupStep(chainIndex: unknown) {
    const index = Math.max(0, Math.floor(finite(chainIndex, 0)));
    const top = PICKUP_LADDER.length - 1;
    if (index <= top) return index;
    return (index - top) % 2 === 0 ? top : top - 1;
}

export function createSfx(
    context: BaseAudioContext,
    destination: AudioNode,
    random: () => number = Math.random,
    options: SfxOptions = {}
) {
    const maxVoices = Math.max(1, Math.floor(finite(options.maxVoices, DEFAULT_MAX_VOICES)));
    let root = finite(options.root, BIOME_ROOTS['aube-des-dunes']);
    let disposed = false;
    let bus: GainNode | null = null;
    let noiseBuffer: AudioBuffer | null = null;
    const voices: Set<Voice> = new Set();
    const lastStart: Map<string, number> = new Map();
    const chain = { index: -1, time: -Infinity };
    const grind = { index: -1 };
    // Live glide loop (null fields when no loop is open).
    const glide: {
        voice: Voice | null;
        band: BiquadFilterNode | null;
        body: GainNode | null;
        air: GainNode | null;
        lift: number;
        updated: number;
        phase: number;
        blockedUntil: number;
    } = {
        voice: null,
        band: null,
        body: null,
        air: null,
        lift: 0.5,
        updated: -Infinity,
        phase: 0,
        blockedUntil: -Infinity,
    };
    // Live board carve loop (Flow V4), same lease model as the glide.
    const carve: {
        voice: Voice | null;
        band: BiquadFilterNode | null;
        body: GainNode | null;
        grit: GainNode | null;
        depth: GainNode | null;
        lfo: OscillatorNode | null;
        low: AudioBufferSourceNode | null;
        high: BiquadFilterNode | null;
        speed: number;
        pump: number;
        updated: number;
        blockedUntil: number;
        targets: CarveTargets;
    } = {
        voice: null,
        band: null,
        body: null,
        grit: null,
        depth: null,
        lfo: null,
        low: null,
        high: null,
        speed: 0,
        pump: 0,
        updated: -Infinity,
        blockedUntil: -Infinity,
        targets: { speed: 0, band: 0, body: 0, high: 0, grit: 0, grain: 0, rate: 0 },
    };
    let perfectTurn = 0;
    const counters = { played: 0, dropped: 0, stolen: 0 };
    try {
        bus = context.createGain();
        bus.gain.value = clamp(finite(options.level, 1), 0, 2);
        bus.connect(destination);
    } catch {
        disposed = true;
    }

    const rand = () => {
        const value = Number(random());
        return Number.isFinite(value) ? clamp(value, 0, 1) : 0.5;
    };
    const spread = (amount: number) => (rand() * 2 - 1) * amount;
    const cents = (amount: number) => 2 ** (spread(amount) / 1200);

    // One shared buffer for every noisy sound. Filled with a fixed LCG so it
    // never consumes the injected variation random (keeps plays deterministic).
    function noise(): AudioBuffer {
        if (noiseBuffer) return noiseBuffer;
        const length = Math.max(1, Math.floor(finite(context.sampleRate, 44100) * 1.5));
        noiseBuffer = context.createBuffer(1, length, finite(context.sampleRate, 44100));
        const data = noiseBuffer.getChannelData(0);
        let seed = 0x2f6b1d;
        for (let index = 0; index < data.length; index++) {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            data[index] = seed / 2147483648 - 1;
        }
        return noiseBuffer;
    }

    // Build the buffer now (inside the Start gesture, with the wind buffer)
    // rather than on the first landing mid-run (~1.6 ms at 48 kHz).
    if (!disposed) {
        try {
            noise();
        } catch {
            noiseBuffer = null;
        }
    }

    function envelope(param: AudioParam, at: number, attack: number, hold: number, decay: number, peak: number) {
        const top = Math.max(peak, SILENT * 2);
        param.setValueAtTime(SILENT, at);
        param.exponentialRampToValueAtTime(top, at + attack);
        if (hold > 0) param.setValueAtTime(top, at + attack + hold);
        param.exponentialRampToValueAtTime(SILENT, at + attack + hold + decay);
    }

    function track(
        voice: Voice,
        source: AudioBufferSourceNode | OscillatorNode,
        at: number,
        stopAt: number,
        offset?: number
    ) {
        voice.sources.push(source);
        voice.live++;
        voice.end = Math.max(voice.end, stopAt);
        source.onended = () => {
            voice.live--;
            if (voice.live <= 0) release(voice);
        };
        if (offset === undefined) source.start(at);
        else (source as AudioBufferSourceNode).start(at, offset);
        source.stop(stopAt);
    }

    function tone(
        voice: Voice,
        {
            type = 'sine',
            freq,
            to,
            glide: glideTime,
            at,
            attack = 0.01,
            hold = 0,
            decay,
            peak,
            into,
        }: {
            type?: OscillatorType;
            freq: number;
            to?: number;
            glide?: number;
            at: number;
            attack?: number;
            hold?: number;
            decay: number;
            peak: number;
            into?: AudioNode;
        }
    ) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = type;
        oscillator.frequency.setValueAtTime(freq, at);
        if (to) oscillator.frequency.exponentialRampToValueAtTime(to, at + finite(glideTime, attack + hold + decay));
        envelope(gain.gain, at, attack, hold, decay, peak);
        oscillator.connect(gain);
        gain.connect(into || voice.out);
        voice.nodes.push(oscillator, gain);
        track(voice, oscillator, at, at + attack + hold + decay + 0.03);
    }

    function hiss(
        voice: Voice,
        {
            at,
            attack = 0.005,
            hold = 0,
            decay,
            peak,
            type = 'bandpass',
            freq,
            to,
            q = 0.8,
            rate = 1,
            into,
        }: {
            at: number;
            attack?: number;
            hold?: number;
            decay: number;
            peak: number;
            type?: BiquadFilterType;
            freq: number;
            to?: number;
            q?: number;
            rate?: number;
            into?: AudioNode;
        }
    ) {
        const buffer = noise();
        const source = context.createBufferSource();
        const filter = context.createBiquadFilter();
        const gain = context.createGain();
        source.buffer = buffer;
        source.loop = true;
        if (source.playbackRate) source.playbackRate.value = rate * (1 + spread(0.06));
        const length = attack + hold + decay;
        filter.type = type;
        filter.frequency.setValueAtTime(freq, at);
        if (to) filter.frequency.exponentialRampToValueAtTime(to, at + length);
        if (filter.Q) filter.Q.value = q;
        envelope(gain.gain, at, attack, hold, decay, peak);
        source.connect(filter);
        filter.connect(gain);
        gain.connect(into || voice.out);
        voice.nodes.push(source, filter, gain);
        track(voice, source, at, at + length + 0.03, rand() * finite(buffer.duration, 1) * 0.9);
    }

    // Struck stone (lithophone-like): a sine body plus two fast-damped
    // inharmonic partials that stretch slightly on every strike. Soft, woody,
    // no metallic ring, so it is not the glass pickup chime.
    function stone(voice: Voice, at: number, freq: number, peak: number, decay: number) {
        const stretch = 1 + spread(0.005);
        tone(voice, { freq, at, attack: 0.004, decay, peak });
        tone(voice, {
            freq: freq * STONE_PARTIALS[0] * stretch,
            at,
            attack: 0.002,
            decay: decay * 0.3,
            peak: peak * 0.22,
        });
        tone(voice, {
            freq: freq * STONE_PARTIALS[1] * stretch,
            at,
            attack: 0.001,
            decay: decay * 0.1,
            peak: peak * 0.08,
        });
    }

    // One cloth flap: a very short band of noise (a sail catching air).
    function flap(voice: Voice, at: number, freq: number, peak: number, decay: number = 0.045) {
        hiss(voice, { at, attack: 0.002, decay, peak, freq: freq * (1 + spread(0.1)), to: freq * 0.7, q: 1.6 });
    }

    // Glide loop targets (lift 0..1) and lease renewal. `first` is the build
    // call, whose initial automation must not be cancelled.
    function applyGlide(now: number, lift: number, first: boolean) {
        const { voice, band, body: bodyNode, air: airNode } = glide;
        if (!voice || !band || !bodyNode || !airNode) return;
        glide.phase += clamp(now - glide.updated, 0, 0.3) * 1.3;
        glide.updated = now;
        glide.lift = lift;
        // Slow wander of the air band so a long glide never sounds like a loop.
        const wander = 1 + Math.sin(glide.phase) * 0.12 + spread(0.03);
        band.frequency.setTargetAtTime((380 + lift * 1150) * wander, now, 0.2);
        const end = now + GLIDE_LEASE;
        const body = bodyNode.gain;
        const air = airNode.gain;
        if (!first) {
            body.cancelScheduledValues(now);
            air.cancelScheduledValues(now);
        }
        body.setTargetAtTime(0.06 + lift * 0.07, now, first ? 0.12 : 0.2);
        air.setTargetAtTime(0.006 + lift * 0.028, now, first ? 0.2 : 0.3);
        body.setTargetAtTime(SILENT, end, GLIDE_FADE);
        air.setTargetAtTime(SILENT, end, GLIDE_FADE);
        // Per spec a later stop() replaces an earlier one that has not fired yet.
        const stopAt = end + GLIDE_FADE * 5;
        for (let index = 0; index < voice.sources.length; index++) voice.sources[index].stop(stopAt);
        voice.end = stopAt;
    }

    function clearGlide() {
        glide.voice = null;
        glide.band = null;
        glide.body = null;
        glide.air = null;
    }

    // Fast path for the repeated glideLoop call: 1 = renewed, 0 = ignored,
    // -1 = no live loop, so the caller starts one through the normal voice path.
    function renewGlide(params: SfxInput, now: number): -1 | 0 | 1 {
        const voice = glide.voice;
        if (voice && (voice.done || voice.stolen)) clearGlide();
        if (!glide.voice) return now < glide.blockedUntil ? 0 : -1;
        const lift = liftOf(params);
        if (now - glide.updated < GLIDE_UPDATE && Math.abs(lift - glide.lift) < GLIDE_LIFT_STEP) return 1;
        applyGlide(now, lift, false);
        return 1;
    }

    function closeGlide(now: number) {
        glide.blockedUntil = now + GLIDE_CLOSE_GUARD;
        const voice = glide.voice;
        if (!voice) return;
        if (!voice.done && !voice.stolen && glide.body && glide.air) {
            const stopAt = now + 0.45;
            try {
                for (const param of [glide.body.gain, glide.air.gain]) {
                    param.cancelScheduledValues(now);
                    param.setTargetAtTime(SILENT, now, 0.07);
                }
                for (const source of voice.sources) source.stop(stopAt);
                voice.end = stopAt;
            } catch {
                /* Already stopping. */
            }
        }
        clearGlide();
    }

    // --- Flow V4 board carve (managed loop) ---------------------------------
    const pumpOf = (params: SfxInput): 0 | 1 =>
        params &&
        typeof params === 'object' &&
        (params.pump === true || (typeof params.pump === 'number' && params.pump > 0.5))
            ? 1
            : 0;
    const speedOf = (params: SfxInput) =>
        finite(params && typeof params === 'object' ? params.speed : params, CARVE_SPEED.min);

    // Retarget the live carve and extend its lease. `first`: the build call.
    function applyCarve(now: number, speed: number, pump: number, first: boolean) {
        const { voice, band, body: bodyNode, grit: gritNode, depth: depthNode, lfo, low, high } = carve;
        if (!voice || !band || !bodyNode || !gritNode || !depthNode || !lfo || !low || !high) return;
        const t = carveTargets(speed, pump, carve.targets);
        carve.updated = now;
        carve.speed = speed;
        carve.pump = pump;
        const glideTau = first ? 0.05 : 0.12;
        band.frequency.setTargetAtTime(t.band * (1 + spread(0.04)), now, glideTau);
        high.frequency.setTargetAtTime(t.high, now, glideTau);
        lfo.frequency.setTargetAtTime(t.grain, now, glideTau);
        if (low.playbackRate) low.playbackRate.setTargetAtTime(t.rate, now, 0.2);
        const end = now + CARVE_LEASE;
        const body = bodyNode.gain;
        const grit = gritNode.gain;
        const depth = depthNode.gain;
        if (!first) {
            body.cancelScheduledValues(now);
            grit.cancelScheduledValues(now);
            depth.cancelScheduledValues(now);
        }
        body.setTargetAtTime(t.body, now, first ? 0.04 : 0.1);
        grit.setTargetAtTime(t.grit, now, first ? 0.04 : 0.1);
        // Grain: the LFO swings the grit gain by about half its level.
        depth.setTargetAtTime(t.grit * 0.55, now, first ? 0.04 : 0.1);
        body.setTargetAtTime(SILENT, end, CARVE_FADE);
        grit.setTargetAtTime(SILENT, end, CARVE_FADE);
        depth.setTargetAtTime(0, end, CARVE_FADE);
        const stopAt = end + CARVE_FADE * 6;
        for (let index = 0; index < voice.sources.length; index++) voice.sources[index].stop(stopAt);
        voice.end = stopAt;
    }

    function clearCarve() {
        carve.voice = carve.band = carve.body = carve.grit = carve.depth = carve.lfo = carve.low = carve.high = null;
    }

    // 1 = renewed, 0 = ignored, -1 = no live carve (build through the voice path).
    function renewCarve(params: SfxInput, now: number): -1 | 0 | 1 {
        const voice = carve.voice;
        // A voice past its own stop time is finishing: never re-stop a stopped source.
        if (voice && (voice.done || voice.stolen || now >= voice.end - CARVE_FADE)) clearCarve();
        if (!carve.voice) return now < carve.blockedUntil ? 0 : -1;
        const speed = speedOf(params);
        const pump = pumpOf(params);
        if (
            now - carve.updated < CARVE_UPDATE &&
            pump === carve.pump &&
            Math.abs(speed - carve.speed) < CARVE_SPEED_STEP
        )
            return 1;
        applyCarve(now, speed, pump, false);
        return 1;
    }

    // Quiet fade of the carve (take-off, rail, wipeout, pause). Cheap no-op without one.
    function hushCarve(now: number, tau: number = 0.03) {
        const voice = carve.voice;
        if (!voice) return;
        if (!voice.done && !voice.stolen && now < voice.end && carve.body && carve.grit && carve.depth) {
            try {
                for (const param of [carve.body.gain, carve.grit.gain, carve.depth.gain]) {
                    param.cancelScheduledValues(now);
                    param.setTargetAtTime(param === carve.depth.gain ? 0 : SILENT, now, tau);
                }
                const stopAt = now + tau * 8;
                for (const source of voice.sources) source.stop(stopAt);
                voice.end = stopAt;
            } catch {
                /* Already stopping. */
            }
        }
        clearCarve();
    }

    // Shared rock layers: board-on-stone thud, crack and scattering debris.
    function rockLayers(voice: Voice, at: number, kind: string | undefined) {
        const heavy = kind === 'pillar' ? 1 : 0;
        const body = (78 - heavy * 16) * (1 + spread(0.06));
        tone(voice, { freq: body, to: 38, glide: 0.16, at, attack: 0.003, decay: 0.22 + heavy * 0.08, peak: 0.15 });
        hiss(voice, {
            at,
            attack: 0.002,
            decay: 0.09 + heavy * 0.04,
            peak: 0.12,
            type: 'lowpass',
            freq: 1300,
            to: 240,
            q: 1,
        });
        const crack = 3000 * (1 + spread(0.15));
        hiss(voice, { at, attack: 0.001, decay: 0.03, peak: 0.07, freq: crack, to: crack * 0.6, q: 2.5 });
        let when = at + 0.035 + rand() * 0.02;
        const pebbles = 4 + Math.floor(rand() * 3);
        for (let index = 0; index < pebbles; index++) {
            hiss(voice, {
                at: when,
                attack: 0.001,
                decay: 0.018 + rand() * 0.025,
                peak: 0.05 * (1 - index * 0.12),
                freq: 1600 + rand() * 3400,
                q: 6,
            });
            when += 0.045 + rand() * 0.075;
        }
    }

    // A near miss whooshing past, panned across (doppler-like rise then fall).
    function whooshBy(voice: Voice, at: number, peak: number = 0.1) {
        let into: AudioNode = voice.out;
        if (typeof context.createStereoPanner === 'function') {
            const sweep = context.createStereoPanner();
            sweep.pan.setValueAtTime(-0.65, at);
            sweep.pan.linearRampToValueAtTime(0.65, at + 0.32);
            sweep.connect(voice.out);
            voice.nodes.push(sweep);
            into = sweep;
        }
        const top = 3000 * (1 + spread(0.08));
        hiss(voice, { at, attack: 0.1, decay: 0.03, peak, freq: 650, to: top, q: 2.2, into });
        hiss(voice, { at: at + 0.12, attack: 0.01, decay: 0.24, peak: peak * 0.8, freq: top, to: 600, q: 2.2, into });
    }

    // Timbres: soft sines/triangles for pitched cues, filtered sand hiss for
    // contact. Airy, restrained, short tails; everything is in the score's key.
    const BUILD: Record<string, BuildFn> = {
        jump(voice, at, params) {
            const charge = clamp(finite(params.charge, 0), 0, 1);
            hiss(voice, {
                at,
                attack: 0.03 + charge * 0.03,
                decay: 0.16 + charge * 0.14,
                peak: 0.16 + charge * 0.1,
                freq: 380 * (1 + spread(0.1)),
                to: 900 + charge * 1500,
                q: 1.1,
            });
            const freq = hz(root + 7 + (charge > 0.6 ? 5 : 0)) * cents(12);
            tone(voice, {
                freq,
                to: freq * 2 ** ((2 + charge * 3) / 12),
                at,
                attack: 0.012,
                decay: 0.14 + charge * 0.06,
                peak: 0.12,
            });
        },
        landOrdinary(voice, at) {
            hiss(voice, {
                at,
                attack: 0.004,
                decay: 0.11 + rand() * 0.04,
                peak: 0.14,
                type: 'lowpass',
                freq: 900 * (1 + spread(0.15)),
                to: 300,
                q: 0.7,
            });
            tone(voice, { freq: 120 * (1 + spread(0.06)), to: 70, at, attack: 0.004, decay: 0.1, peak: 0.12 });
        },
        landClean(voice, at, params) {
            const turns = clamp(Math.floor(finite(params.turns, 1)), 1, 4);
            hiss(voice, { at, attack: 0.004, decay: 0.12, peak: 0.14, type: 'lowpass', freq: 1100, to: 350, q: 0.7 });
            const strum = 0.05 + rand() * 0.015;
            for (const [index, interval] of [7, 12, 16, 19, 24].slice(0, turns + 1).entries()) {
                const freq = hz(root + interval) * cents(6);
                const when = at + index * strum;
                tone(voice, { freq, at: when, attack: 0.006, decay: 0.5 + rand() * 0.1, peak: 0.12 });
                tone(voice, { freq: freq * 2.01, at: when, attack: 0.004, decay: 0.22, peak: 0.03 });
            }
        },
        landDifficult(voice, at) {
            hiss(voice, {
                at,
                attack: 0.006,
                hold: 0.04,
                decay: 0.26 + rand() * 0.05,
                peak: 0.16,
                type: 'lowpass',
                freq: 700 * (1 + spread(0.12)),
                to: 220,
                q: 0.6,
            });
            hiss(voice, { at, attack: 0.002, decay: 0.08, peak: 0.04, freq: 2400, to: 900, q: 2 });
            tone(voice, {
                type: 'triangle',
                freq: 92 * (1 + spread(0.05)),
                to: 58,
                at,
                attack: 0.005,
                decay: 0.22,
                peak: 0.14,
            });
        },
        wipeout(voice, at, params) {
            // Flow V4: hazards have their own impact. A rock / pillar hits
            // stone (thud + debris) before a shorter tumble; a chasm fall drops
            // away (falling air, far thud). The generic sand tumble is unchanged.
            const cause = params.cause;
            if (cause === 'rock' || cause === 'pillar') {
                rockLayers(voice, at, cause);
                hiss(voice, {
                    at: at + 0.12,
                    attack: 0.02,
                    hold: 0.03,
                    decay: 0.55,
                    peak: 0.12,
                    type: 'lowpass',
                    freq: 1100 * (1 + spread(0.1)),
                    to: 200,
                    q: 0.7,
                    rate: 0.9,
                });
                tone(voice, {
                    freq: hz(root - 5) * cents(8),
                    to: hz(root - 12),
                    glide: 0.6,
                    at: at + 0.1,
                    attack: 0.05,
                    decay: 0.6,
                    peak: 0.05,
                });
                return;
            }
            if (cause === 'chasm') {
                hiss(voice, {
                    at,
                    attack: 0.04,
                    hold: 0.1,
                    decay: 0.6,
                    peak: 0.14,
                    freq: 2400 * (1 + spread(0.1)),
                    to: 260,
                    q: 1.3,
                });
                tone(voice, {
                    freq: hz(root - 5) * cents(8),
                    to: hz(root - 17),
                    glide: 0.8,
                    at,
                    attack: 0.04,
                    decay: 0.85,
                    peak: 0.07,
                });
                const far = at + 0.55 + rand() * 0.05;
                tone(voice, {
                    type: 'triangle',
                    freq: 70 * (1 + spread(0.06)),
                    to: 42,
                    at: far,
                    attack: 0.006,
                    decay: 0.2,
                    peak: 0.1,
                });
                hiss(voice, {
                    at: far,
                    attack: 0.01,
                    decay: 0.45,
                    peak: 0.08,
                    type: 'lowpass',
                    freq: 700,
                    to: 180,
                    q: 0.7,
                    rate: 0.8,
                });
                return;
            }
            hiss(voice, {
                at,
                attack: 0.01,
                hold: 0.05,
                decay: 0.95,
                peak: 0.2,
                type: 'lowpass',
                freq: 1400 * (1 + spread(0.1)),
                to: 200,
                q: 0.7,
                rate: 0.9,
            });
            let bump = at;
            for (let index = 0; index < 3; index++) {
                tone(voice, {
                    type: 'triangle',
                    freq: 100 * (1 + spread(0.08)),
                    to: 60,
                    at: bump,
                    attack: 0.005,
                    decay: 0.12,
                    peak: 0.13 * (1 - index * 0.25),
                });
                bump += 0.16 + rand() * 0.05;
            }
            tone(voice, {
                freq: hz(root - 5) * cents(8),
                to: hz(root - 12),
                glide: 0.7,
                at: at + 0.02,
                attack: 0.05,
                decay: 0.8,
                peak: 0.07,
            });
        },
        pickup(voice, at, params) {
            const step = params.step;
            const freq = hz(root + 12 + PICKUP_LADDER[step]) * cents(5);
            // Higher notes are perceived louder: trim them so the ladder stays even.
            const peak = 0.2 * (1 - step * 0.035);
            tone(voice, { freq, at, attack: 0.006, decay: 0.32 + rand() * 0.08, peak });
            tone(voice, { freq: freq * 3, at, attack: 0.003, decay: 0.12, peak: 0.025 });
            hiss(voice, { at, attack: 0.002, decay: 0.03, peak: 0.03, type: 'highpass', freq: 5000, q: 0.7 });
        },
        comboBank(voice, at, params) {
            const multiplier = clamp(finite(params.multiplier, 2), 1, 16);
            const filter = context.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.value = 900 + Math.min(multiplier, 8) * 250;
            filter.connect(voice.out);
            voice.nodes.push(filter);
            const intervals = [0, 7, 12];
            if (multiplier >= 3) intervals.push(16);
            if (multiplier >= 5) intervals.push(14);
            const strum = 0.025 + rand() * 0.015;
            for (const [index, interval] of intervals.entries()) {
                tone(voice, {
                    type: 'triangle',
                    freq: hz(root + interval) * cents(7),
                    at: at + index * strum,
                    attack: 0.05 + index * 0.02,
                    decay: 1 + rand() * 0.15,
                    peak: 0.08,
                    into: filter,
                });
            }
            hiss(voice, { at: at + 0.04, attack: 0.08, decay: 0.5, peak: 0.03, freq: 3000, q: 1.2 });
        },
        comboLost(voice, at) {
            const first = hz(root + 7) * cents(6);
            const second = hz(root + 2) * cents(6);
            const gap = 0.1 + rand() * 0.03;
            tone(voice, { freq: first, at, attack: 0.01, decay: 0.26, peak: 0.1 });
            tone(voice, { freq: second, to: second * 0.97, at: at + gap, attack: 0.01, decay: 0.34, peak: 0.09 });
            hiss(voice, { at, attack: 0.02, decay: 0.25, peak: 0.07, type: 'lowpass', freq: 600, q: 0.6 });
        },
        skyway(voice, at) {
            hiss(voice, {
                at,
                attack: 0.25,
                hold: 0.05,
                decay: 0.5,
                peak: 0.12,
                freq: 350 * (1 + spread(0.1)),
                to: 2600,
                q: 1.4,
            });
            tone(voice, { freq: hz(root + 12) * 2 ** (-4 / 1200), at: at + 0.05, attack: 0.2, decay: 0.7, peak: 0.06 });
            tone(voice, { freq: hz(root + 19) * 2 ** (4 / 1200), at: at + 0.08, attack: 0.2, decay: 0.7, peak: 0.06 });
        },
        milestone(voice, at) {
            const first = hz(root + 12) * cents(5);
            const second = hz(root + 19) * cents(5);
            const later = at + 0.13 + rand() * 0.03;
            tone(voice, { freq: first, at, attack: 0.006, decay: 0.9, peak: 0.14 });
            tone(voice, { freq: first * 2.76, at, attack: 0.004, decay: 0.3, peak: 0.02 });
            tone(voice, { freq: second, at: later, attack: 0.006, decay: 1, peak: 0.12 });
            tone(voice, { freq: second * 2.76, at: later, attack: 0.004, decay: 0.3, peak: 0.018 });
        },
        act(voice, at) {
            for (const interval of [0, 7, 16]) {
                tone(voice, {
                    freq: hz(root + interval) * cents(6),
                    at: at + rand() * 0.05,
                    attack: 0.45,
                    hold: 0.2,
                    decay: 1.6,
                    peak: 0.06,
                });
            }
            hiss(voice, { at, attack: 0.6, decay: 1.2, peak: 0.08, type: 'lowpass', freq: 500, to: 1200, q: 0.5 });
        },
        uiClick(voice, at) {
            tone(voice, {
                type: 'triangle',
                freq: hz(root + 24) * cents(20),
                at,
                attack: 0.002,
                decay: 0.045,
                peak: 0.12,
            });
        },
        pause(voice, at) {
            tone(voice, {
                freq: hz(root + 19) * cents(6),
                to: hz(root + 12),
                glide: 0.16,
                at,
                attack: 0.01,
                decay: 0.2,
                peak: 0.12,
            });
        },
        resume(voice, at) {
            tone(voice, {
                freq: hz(root + 12) * cents(6),
                to: hz(root + 19),
                glide: 0.14,
                at,
                attack: 0.01,
                decay: 0.2,
                peak: 0.12,
            });
        },
        // Board bites the stone: short gritty scrape, body puff, low stone knock.
        grindStart(voice, at) {
            const bite = 2200 * (1 + spread(0.12));
            hiss(voice, { at, attack: 0.003, decay: 0.09, peak: 0.1, freq: bite, to: bite * 0.5, q: 1.3 });
            hiss(voice, {
                at,
                attack: 0.004,
                hold: 0.03,
                decay: 0.16,
                peak: 0.08,
                type: 'lowpass',
                freq: 800,
                to: 300,
                q: 0.7,
            });
            const knock = hz(root - 12) * cents(10);
            tone(voice, { type: 'triangle', freq: knock, to: knock * 0.94, at, attack: 0.003, decay: 0.12, peak: 0.1 });
        },
        // One joint = one stone bell on the pickup ladder, an octave below the
        // pickup chime. The first joint is accented, then a gentle lilt.
        grindJoint(voice, at, params) {
            const step = params.step;
            const index = params.index;
            const accent = index === 0 ? 1.15 : 1 - (index % 2) * 0.12 + spread(0.05);
            stone(
                voice,
                at,
                hz(root + PICKUP_LADDER[step]) * cents(5),
                0.11 * accent * (1 - step * 0.03),
                0.42 + rand() * 0.1
            );
            hiss(voice, { at, attack: 0.001, decay: 0.025, peak: 0.025, freq: 3200 * (1 + spread(0.15)), q: 1.5 });
        },
        // Passing ninth resolving onto a strummed stone chord (tonic, fifth,
        // tenth, octave) with a soft air bloom.
        cadence(voice, at) {
            stone(voice, at, hz(root + 14) * cents(5), 0.07, 0.16);
            const land = at + 0.09 + rand() * 0.02;
            const strum = 0.03 + rand() * 0.012;
            for (let index = 0; index < CADENCE.length; index++) {
                const interval = CADENCE[index];
                stone(
                    voice,
                    land + index * strum,
                    hz(root + interval) * cents(6),
                    interval < 0 ? 0.07 : 0.06,
                    1.1 + rand() * 0.2
                );
            }
            hiss(voice, {
                at: land,
                attack: 0.15,
                decay: 0.8,
                peak: 0.04,
                type: 'lowpass',
                freq: 500,
                to: 1400,
                q: 0.6,
            });
        },
        // Cloth snap: a bright crack, a body thup and a smaller echo flap.
        grab(voice, at, params) {
            const snap = 2600 * (1 + spread(0.15));
            hiss(voice, { at, attack: 0.001, decay: 0.035, peak: 0.16, freq: snap, to: snap * 0.6, q: 1.8 });
            hiss(voice, { at, attack: 0.002, decay: 0.06, peak: 0.07, type: 'lowpass', freq: 700, to: 250, q: 0.8 });
            flap(voice, at + 0.02 + rand() * 0.015, snap * 1.3, 0.06, 0.03);
            // Flow V4: a « tendue » grab (at the apex) holds the cloth taut: a
            // fluttering tail and a little air under it.
            if (params.stretch === true) {
                let when = at + 0.08;
                for (let index = 0; index < 3; index++) {
                    flap(voice, when, snap * (0.9 - index * 0.12), 0.035 - index * 0.007, 0.03);
                    when += 0.05 + rand() * 0.015;
                }
                hiss(voice, { at: at + 0.05, attack: 0.08, decay: 0.25, peak: 0.035, freq: 1200, to: 2200, q: 1 });
            }
        },
        // Wing unfurls: flaps that speed up and brighten until the sail is
        // taut, air filling it, and a soft fifth.
        glideOpen(voice, at) {
            let when = at;
            for (let index = 0; index < 4; index++) {
                flap(voice, when, 900 + index * 450, 0.06 - index * 0.006);
                when += 0.075 - index * 0.015 + rand() * 0.01;
            }
            hiss(voice, { at: at + 0.05, attack: 0.18, decay: 0.45, peak: 0.07, freq: 400, to: 1500, q: 0.9 });
            tone(voice, { freq: hz(root + 7) * cents(6), at: at + 0.12, attack: 0.15, decay: 0.5, peak: 0.035 });
        },
        // Sustained airy wind in the sail: two noise layers at different
        // playback rates (their loop periods never line up), with no tonal content
        // so it cannot clash with the score. The layers follow lift.
        glideLoop(voice, at, params) {
            const buffer = noise();
            const band = context.createBiquadFilter();
            const body = context.createGain();
            const high = context.createBiquadFilter();
            const air = context.createGain();
            const low = context.createBufferSource();
            const hushSource = context.createBufferSource();
            band.type = 'bandpass';
            if (band.Q) band.Q.value = 0.8;
            band.frequency.setValueAtTime(380 + params.lift * 1150, at);
            high.type = 'highpass';
            high.frequency.value = 2400 * (1 + spread(0.1));
            if (high.Q) high.Q.value = 0.5;
            for (const gain of [body.gain, air.gain]) {
                gain.value = SILENT;
                gain.setValueAtTime(SILENT, at);
            }
            for (const [source, rate] of [
                [low, 0.86],
                [hushSource, 1.17],
            ] as [AudioBufferSourceNode, number][]) {
                source.buffer = buffer;
                source.loop = true;
                if (source.playbackRate) source.playbackRate.value = rate * (1 + spread(0.04));
            }
            low.connect(band);
            band.connect(body);
            body.connect(voice.out);
            hushSource.connect(high);
            high.connect(air);
            air.connect(voice.out);
            voice.nodes.push(band, body, high, air, low, hushSource);
            const stopAt = at + GLIDE_LEASE + GLIDE_FADE * 5;
            const duration = finite(buffer.duration, 1);
            track(voice, low, at, stopAt, rand() * duration * 0.9);
            track(voice, hushSource, at, stopAt, rand() * duration * 0.9);
            glide.voice = voice;
            glide.band = band;
            glide.body = body;
            glide.air = air;
            glide.updated = at;
            glide.phase = rand() * 6.28;
            applyGlide(at, params.lift, true);
        },
        // Wing folds: two quick descending flaps, air settling, a low soft tonic.
        glideClose(voice, at) {
            flap(voice, at, 1600, 0.06);
            flap(voice, at + 0.05 + rand() * 0.015, 1000, 0.045, 0.06);
            hiss(voice, { at, attack: 0.01, decay: 0.3, peak: 0.05, type: 'lowpass', freq: 900, to: 300, q: 0.7 });
            tone(voice, { freq: hz(root) * cents(6), at: at + 0.02, attack: 0.02, decay: 0.22, peak: 0.03 });
        },
        // A thermal ahead: faint rising air plus a slow upward shimmer.
        thermalNear(voice, at) {
            hiss(voice, { at, attack: 0.5, decay: 0.8, peak: 0.05, freq: 700, to: 3200, q: 1.6, rate: 1.1 });
            const step = 0.11 + rand() * 0.03;
            for (let index = 0; index < THERMAL_SHIMMER.length; index++) {
                tone(voice, {
                    freq: hz(root + THERMAL_SHIMMER[index]) * cents(8),
                    at: at + 0.15 + index * step,
                    attack: 0.12,
                    decay: 0.5,
                    peak: 0.018,
                });
            }
        },
        // A rare event appears (living-world § 4.3): one soft, original,
        // in-key gesture per kind; the turn counter rotates voicings so a
        // second sighting is never an exact copy.
        rareEvent(voice, at, params) {
            const turn = rareTurn++;
            RARE[rareEventKind(params.kind)](voice, at, turn);
        },
        // --- Flow V4 ---------------------------------------------------------
        // Board carving the sand: a band of noise whose pitch (band, playback
        // rate) follows speed, plus a high grit layer "grained" by a sub-audio
        // LFO whose rate also follows speed. Pumping digs in: lower, heavier,
        // grittier. No tonal content (the LFO only modulates a gain).
        carve(voice, at, params) {
            // The LFO first: if oscillators fail, nothing else is left unconnected.
            const lfo = context.createOscillator();
            const depth = context.createGain();
            voice.nodes.push(lfo, depth);
            const buffer = noise();
            const low = context.createBufferSource();
            const band = context.createBiquadFilter();
            const body = context.createGain();
            const grain = context.createBufferSource();
            const high = context.createBiquadFilter();
            const grit = context.createGain();
            band.type = 'bandpass';
            if (band.Q) band.Q.value = 1.1;
            high.type = 'highpass';
            if (high.Q) high.Q.value = 0.6;
            const t = carveTargets(params.speed, params.pump, carve.targets);
            band.frequency.setValueAtTime(t.band, at);
            high.frequency.setValueAtTime(t.high, at);
            lfo.type = 'sine';
            lfo.frequency.setValueAtTime(t.grain, at);
            for (const gain of [body.gain, grit.gain]) {
                gain.value = SILENT;
                gain.setValueAtTime(SILENT, at);
            }
            depth.gain.value = 0;
            depth.gain.setValueAtTime(0, at);
            for (const [source, rate] of [
                [low, t.rate],
                [grain, 1.21],
            ] as [AudioBufferSourceNode, number][]) {
                source.buffer = buffer;
                source.loop = true;
                if (source.playbackRate) source.playbackRate.value = rate * (1 + spread(0.04));
            }
            low.connect(band);
            band.connect(body);
            body.connect(voice.out);
            grain.connect(high);
            high.connect(grit);
            grit.connect(voice.out);
            lfo.connect(depth);
            depth.connect(grit.gain);
            voice.nodes.push(band, body, high, grit, low, grain);
            const stopAt = at + CARVE_LEASE + CARVE_FADE * 6;
            const duration = finite(buffer.duration, 1);
            track(voice, low, at, stopAt, rand() * duration * 0.9);
            track(voice, grain, at, stopAt, rand() * duration * 0.9);
            track(voice, lfo, at, stopAt);
            carve.voice = voice;
            carve.band = band;
            carve.body = body;
            carve.grit = grit;
            carve.depth = depth;
            carve.lfo = lfo;
            carve.low = low;
            carve.high = high;
            applyCarve(at, speedOf(params), pumpOf(params), true);
        },
        // Perfect release at the crest: a singing (high-Q) air band sweeping up
        // from the fifth to the upper fifth, then a small two-note chime. The
        // chime figure rotates so a pumping rhythm never repeats one figure.
        perfect(voice, at) {
            const figure = PERFECT_CHIMES[perfectTurn++ % PERFECT_CHIMES.length];
            hiss(voice, {
                at,
                attack: 0.08,
                decay: 0.3,
                peak: 0.12,
                freq: hz(root + 7),
                to: hz(root + 19),
                q: 9,
                rate: 1.05,
            });
            hiss(voice, { at, attack: 0.05, decay: 0.22, peak: 0.04, type: 'highpass', freq: 2500, to: 6000, q: 0.7 });
            const chime = at + 0.11 + rand() * 0.02;
            const first = hz(root + figure[0]) * cents(5);
            tone(voice, { freq: first, at: chime, attack: 0.004, decay: 0.45, peak: 0.08 });
            tone(voice, { freq: first * 3, at: chime, attack: 0.002, decay: 0.1, peak: 0.012 });
            tone(voice, {
                freq: hz(root + figure[1]) * cents(5),
                at: chime + 0.055 + rand() * 0.01,
                attack: 0.004,
                decay: 0.4,
                peak: 0.055,
            });
        },
        // Landing boost down the face: a forward swish that brightens with the gain.
        boost(voice, at, params) {
            const amount = clamp(finite(params.amount, 1) / 6, 0, 1);
            hiss(voice, {
                at,
                attack: 0.02,
                hold: 0.02,
                decay: 0.18 + amount * 0.12,
                peak: 0.1 + amount * 0.06,
                freq: 700 * (1 + spread(0.1)),
                to: 2600 + amount * 2400,
                q: 1.4,
            });
            hiss(voice, { at: at + 0.015, attack: 0.01, decay: 0.1, peak: 0.04, type: 'highpass', freq: 4200, q: 0.7 });
        },
        // One whirr per completed turn, rising one chord tone per turn (single
        // .. quad+). Front: an airy whoosh that swells and blooms upward with a
        // sine note. Back: a hollow, reversed-sounding swell (slow in, cut
        // short) with a triangle an octave lower.
        spin(voice, at, params) {
            const turn = Math.max(1, Math.floor(finite(params.turn, 1)));
            const rank = Math.min(turn, SPIN_STEPS.length) - 1;
            const back = params.back === true || params.direction === 'back';
            const band = (back ? 520 : 760) * 2 ** ((rank * 3) / 12) * (1 + spread(0.06));
            const note = hz(root + SPIN_STEPS[rank]) * cents(5);
            if (back) {
                hiss(voice, { at, attack: 0.2, decay: 0.06, peak: 0.1, freq: band * 0.7, to: band * 1.3, q: 3 });
                tone(voice, { type: 'triangle', freq: note / 2, at: at + 0.1, attack: 0.1, decay: 0.08, peak: 0.07 });
            } else {
                hiss(voice, { at, attack: 0.07, decay: 0.2, peak: 0.1, freq: band, to: band * 1.8, q: 2.2 });
                tone(voice, { freq: note, at: at + 0.03, attack: 0.01, decay: 0.24, peak: 0.05 });
            }
            if (turn >= 4) tone(voice, { freq: note * 2, at: at + 0.08, attack: 0.004, decay: 0.2, peak: 0.02 });
        },
        // « Enchaînement ×N »: a climbing plucked arpeggio after the landing
        // strum. Each chain callout starts one ladder step higher; named chains
        // end on a held chord bloom.
        chain(voice, at, params) {
            const count = Math.max(4, Math.floor(finite(params.count, 4)));
            const special = !!params.special;
            const start = Math.min(count - 4, 4);
            const notes = Math.min(3 + (count - 4), 5);
            const spacing = 0.055 + rand() * 0.01;
            const first = at + 0.15;
            for (let index = 0; index < notes; index++) {
                const freq = hz(root + 12 + PICKUP_LADDER[pickupStep(start + index)]) * cents(5);
                const when = first + index * spacing;
                tone(voice, {
                    type: 'triangle',
                    freq,
                    at: when,
                    attack: 0.003,
                    decay: 0.2 + index * 0.03,
                    peak: 0.07 - index * 0.006,
                });
                tone(voice, { freq: freq * 2, at: when, attack: 0.002, decay: 0.08, peak: 0.012 });
            }
            if (special) {
                const bloom = first + notes * spacing;
                for (const interval of [12, 19, 28]) {
                    tone(voice, {
                        freq: hz(root + interval) * cents(6),
                        at: bloom + rand() * 0.02,
                        attack: 0.05,
                        hold: 0.1,
                        decay: 0.9,
                        peak: 0.04,
                    });
                }
                hiss(voice, { at: bloom, attack: 0.1, decay: 0.6, peak: 0.03, type: 'highpass', freq: 5000, q: 0.7 });
            }
        },
        // « AU RAS ! »: the obstacle whooshes past, then a quick relieved lift
        // (fifth to octave).
        closeCall(voice, at) {
            whooshBy(voice, at, 0.11);
            const lift = at + 0.2 + rand() * 0.02;
            tone(voice, { freq: hz(root + 19) * cents(5), at: lift, attack: 0.004, decay: 0.12, peak: 0.045 });
            tone(voice, { freq: hz(root + 24) * cents(5), at: lift + 0.06, attack: 0.004, decay: 0.3, peak: 0.05 });
        },
        // Chasm cleared: the ravine resonates (low tonic and fifth below, a
        // narrow humming band) and the far wall echoes a bell twice.
        gapClear(voice, at, params) {
            const width = clamp(finite(params.width, 6), 2, 16);
            const deep = (width - 2) / 14;
            const low = hz(root - 12) * cents(4);
            tone(voice, { freq: low, at, attack: 0.03, hold: 0.05, decay: 1 + deep * 0.6, peak: 0.08 });
            tone(voice, {
                freq: hz(root - 5) * cents(4),
                at: at + 0.02,
                attack: 0.04,
                decay: 0.9 + deep * 0.5,
                peak: 0.05,
            });
            hiss(voice, { at, attack: 0.06, decay: 0.9, peak: 0.05, freq: low * 4, q: 14, rate: 0.8 });
            const bell = hz(root + 12) * cents(3);
            for (let index = 0; index < 3; index++) {
                tone(voice, {
                    freq: bell,
                    at: at + 0.05 + index * (0.21 + rand() * 0.02),
                    attack: 0.004,
                    decay: 0.35,
                    peak: 0.06 * 0.55 ** index,
                });
            }
            if (params.close === true) whooshBy(voice, at, 0.08);
        },
        // Voyage stumble on a rock (Libre hits are wipeouts with cause).
        rockHit(voice, at, params) {
            rockLayers(voice, at, params.kind);
        },
        // Flow starts: a sand-air riser into a low whomp and an in-key shimmer
        // (a deeper level adds a higher note). The score adds its own sting on the grid.
        flowStart(voice, at, params) {
            const level = clamp(Math.floor(finite(params.level, 1)), 1, 3);
            hiss(voice, { at, attack: 0.42, decay: 0.2, peak: 0.1, freq: 300, to: 4200, q: 1.3 });
            hiss(voice, {
                at: at + 0.2,
                attack: 0.25,
                decay: 0.3,
                peak: 0.035,
                type: 'highpass',
                freq: 3000,
                to: 8000,
                q: 0.7,
            });
            const hit = at + 0.44;
            tone(voice, {
                freq: hz(root - 12) * cents(4),
                to: hz(root - 24),
                glide: 0.3,
                at: hit,
                attack: 0.006,
                decay: 0.35,
                peak: 0.1,
            });
            for (let index = 0; index < 3 + level - 1; index++) {
                tone(voice, {
                    freq: hz(root + FLOW_SHIMMER[index]) * cents(6),
                    at: hit + index * 0.04,
                    attack: 0.02,
                    decay: 0.8,
                    peak: 0.035,
                });
            }
        },
        // Flow runs out: the air settles, a soft falling fifth.
        flowEnd(voice, at) {
            hiss(voice, { at, attack: 0.08, decay: 0.6, peak: 0.05, freq: 2600, to: 500, q: 1 });
            tone(voice, { freq: hz(root + 19) * cents(5), at: at + 0.04, attack: 0.03, decay: 0.3, peak: 0.04 });
            tone(voice, { freq: hz(root + 12) * cents(5), at: at + 0.2, attack: 0.03, decay: 0.55, peak: 0.045 });
        },
        // Storm telegraph. 1: a distant roll of sand thunder; 2: closer and
        // brighter, with a gust; 3 (« dernière chance »): a sand blast and a
        // lub-dub (the score keeps the heartbeat going while it lasts).
        stormWarn(voice, at, params) {
            const level = clamp(Math.floor(finite(params.level, 1)), 1, 3);
            const top = level === 1 ? 520 : 700;
            let when = at;
            for (let index = 0; index < 3; index++) {
                hiss(voice, {
                    at: when,
                    attack: 0.18,
                    decay: 0.7,
                    peak: 0.1 - index * 0.02,
                    type: 'lowpass',
                    freq: top * (1 + spread(0.15)),
                    to: 110,
                    q: 0.9,
                    rate: 0.7,
                });
                when += 0.22 + rand() * 0.16;
            }
            if (level >= 2)
                hiss(voice, { at: at + 0.1, attack: 0.25, decay: 0.5, peak: 0.07, freq: 600, to: 1500, q: 1.1 });
            if (level >= 3) {
                hiss(voice, {
                    at,
                    attack: 0.3,
                    decay: 0.6,
                    peak: 0.05,
                    type: 'highpass',
                    freq: 2500,
                    to: 5000,
                    q: 0.7,
                });
                const beat = at + 0.35;
                tone(voice, {
                    freq: hz(root - 24) * cents(4),
                    to: hz(root - 24) * 0.8,
                    at: beat,
                    attack: 0.006,
                    decay: 0.16,
                    peak: 0.07,
                });
                tone(voice, {
                    freq: hz(root - 24) * cents(4),
                    to: hz(root - 24) * 0.8,
                    at: beat + 0.26,
                    attack: 0.006,
                    decay: 0.2,
                    peak: 0.05,
                });
            }
        },
        // The storm engulfs the rider: a roar that swells open then closes over
        // (the lowpass falls as the sand wall passes), a sand blast, a sub
        // impact and the tonic sinking an octave under a falling fifth.
        stormCaught(voice, at) {
            hiss(voice, {
                at,
                attack: 0.35,
                hold: 0.1,
                decay: 1.4,
                peak: 0.11,
                freq: 220,
                to: 2600,
                q: 0.9,
                rate: 0.8,
            });
            hiss(voice, {
                at: at + 0.3,
                attack: 0.1,
                hold: 0.2,
                decay: 1.5,
                peak: 0.09,
                type: 'lowpass',
                freq: 3000,
                to: 150,
                q: 0.7,
                rate: 0.9,
            });
            hiss(voice, { at: at + 0.15, attack: 0.25, decay: 1.2, peak: 0.05, type: 'highpass', freq: 3500, q: 0.7 });
            const hit = at + 0.36;
            tone(voice, {
                type: 'triangle',
                freq: hz(root - 24) * cents(4),
                to: hz(root - 24) * 0.7,
                at: hit,
                attack: 0.008,
                decay: 0.5,
                peak: 0.1,
            });
            tone(voice, {
                freq: hz(root) * cents(5),
                to: hz(root - 12),
                glide: 1.4,
                at: hit,
                attack: 0.08,
                decay: 1.5,
                peak: 0.05,
            });
            tone(voice, {
                freq: hz(root + 7) * cents(5),
                to: hz(root - 5),
                glide: 1.4,
                at: hit + 0.04,
                attack: 0.1,
                decay: 1.4,
                peak: 0.035,
            });
        },
    };

    let rareTurn = 0;
    const RARE: Record<RareKind, RareFn> = {
        // Sand leviathans: a slow sub swell on the low tonic, the fifth below,
        // a blowhole exhale, then sand pouring off their backs. (R4: the sub
        // was 10 dB above the other rare cues; -7 dB.)
        leviathan(voice, at) {
            tone(voice, { freq: hz(root - 24) * cents(4), at, attack: 1.2, hold: 1.4, decay: 2.4, peak: 0.07 });
            tone(voice, {
                freq: hz(root - 12) * cents(6),
                at: at + 0.3,
                attack: 1.5,
                hold: 0.9,
                decay: 2.2,
                peak: 0.045,
            });
            tone(voice, {
                type: 'triangle',
                freq: hz(root - 5) * cents(6),
                at: at + 0.7,
                attack: 1.1,
                decay: 1.8,
                peak: 0.022,
            });
            const breath = at + 1.6 + rand() * 0.3;
            hiss(voice, {
                at: breath,
                attack: 0.35,
                decay: 1.4,
                peak: 0.07,
                type: 'lowpass',
                freq: 520,
                to: 180,
                q: 0.7,
                rate: 0.7,
            });
            hiss(voice, { at: breath + 0.6, attack: 0.8, decay: 1.8, peak: 0.03, freq: 1800, to: 700, q: 0.9 });
        },
        // Cranes crossing far away: a few faint, slightly falling two-note calls.
        // (R4: +6 dB, they were 9 dB under the other rare cues.)
        cranes(voice, at, turn) {
            let when = at;
            for (let index = 0; index < 4; index++) {
                const high = (index + turn) % 3 !== 1;
                const freq = hz(root + (high ? 24 : 19)) * cents(10);
                tone(voice, {
                    type: 'triangle',
                    freq,
                    to: freq * 0.95,
                    at: when,
                    attack: 0.02,
                    decay: 0.15,
                    peak: 0.064,
                });
                tone(voice, {
                    type: 'triangle',
                    freq: freq * 0.8409,
                    to: freq * 0.81,
                    at: when + 0.11 + rand() * 0.03,
                    attack: 0.02,
                    decay: 0.2,
                    peak: 0.052,
                });
                when += 0.34 + rand() * 0.28;
            }
        },
        // Mirage: a glassy high pedal (tonic and fifth) under a thin air halo.
        mirage(voice, at, turn) {
            const fifth = turn % 2 ? 19 : 31;
            tone(voice, { freq: hz(root + 24) * cents(4), at, attack: 0.45, hold: 0.8, decay: 2.2, peak: 0.05 });
            tone(voice, { freq: hz(root + 36) * cents(4), at, attack: 0.5, hold: 0.5, decay: 1.4, peak: 0.01 });
            tone(voice, {
                freq: hz(root + fifth) * cents(6),
                at: at + 0.3 + rand() * 0.1,
                attack: 0.5,
                hold: 0.6,
                decay: 2,
                peak: 0.032,
            });
            hiss(voice, { at, attack: 0.8, decay: 1.5, peak: 0.014, type: 'highpass', freq: 6000, q: 0.7 });
        },
        // Lantern caravan: small distant bells, softened through a low-pass.
        caravan(voice, at, turn) {
            const far = context.createBiquadFilter();
            far.type = 'lowpass';
            far.frequency.value = 2400;
            far.connect(voice.out);
            voice.nodes.push(far);
            let when = at;
            for (let index = 0; index < 5; index++) {
                const freq = hz(root + CARAVAN_BELLS[(index + turn) % CARAVAN_BELLS.length]) * cents(8);
                tone(voice, { freq, at: when, attack: 0.004, decay: 0.8 + rand() * 0.3, peak: 0.045, into: far });
                tone(voice, { freq: freq * 2.76, at: when, attack: 0.002, decay: 0.2, peak: 0.008, into: far });
                when += 0.26 + rand() * 0.26;
            }
        },
        // Constellation: a harp answers each line as it is drawn, rising.
        constellation(voice, at, turn) {
            const start = turn % 2;
            for (let index = 0; index < 4; index++) {
                const freq = hz(root + 12 + STAR_LINES[start + index]) * cents(5);
                const when = at + index * (0.3 + rand() * 0.06);
                tone(voice, { freq, at: when, attack: 0.005, decay: 1.1, peak: 0.05 - index * 0.006 });
                tone(voice, { freq: freq * 2, at: when, attack: 0.003, decay: 0.3, peak: 0.01 });
            }
        },
        // Moon veil: a slow airy swell with a soft third and fifth.
        moonVeil(voice, at) {
            hiss(voice, { at, attack: 1.4, decay: 2.2, peak: 0.045, freq: 600, to: 2400, q: 1.2, rate: 0.8 });
            tone(voice, {
                type: 'triangle',
                freq: hz(root + 16) * cents(6),
                at: at + 0.3,
                attack: 1.2,
                hold: 0.6,
                decay: 2,
                peak: 0.028,
            });
            tone(voice, {
                type: 'triangle',
                freq: hz(root + 19) * cents(6),
                at: at + 0.6,
                attack: 1.2,
                hold: 0.4,
                decay: 2,
                peak: 0.022,
            });
        },
        // Arch choir: wind whistling through the piers, sounding chord tones.
        archChoir(voice, at, turn) {
            hiss(voice, { at, attack: 0.6, decay: 1.8, peak: 0.03, freq: 900, to: 1300, q: 3 });
            for (let index = 0; index < 3; index++) {
                const interval = CHOIR[(index + turn) % CHOIR.length];
                tone(voice, {
                    type: 'triangle',
                    freq: hz(root + interval) * cents(6),
                    at: at + 0.2 + index * (0.25 + rand() * 0.08),
                    attack: 0.6,
                    hold: 0.4,
                    decay: 1.6,
                    peak: 0.032,
                });
            }
        },
        // Generic shimmer (unknown kinds, fogbow, bloom): a quick high sparkle.
        shimmer(voice, at, turn) {
            for (let index = 0; index < SHIMMER.length; index++) {
                const interval = SHIMMER[(index + turn) % SHIMMER.length];
                tone(voice, {
                    freq: hz(root + interval) * cents(6),
                    at: at + index * (0.07 + rand() * 0.02),
                    attack: 0.02,
                    decay: 0.6,
                    peak: 0.04 - index * 0.006,
                });
            }
            hiss(voice, { at, attack: 0.25, decay: 0.8, peak: 0.028, type: 'highpass', freq: 5000, q: 0.7 });
        },
    };

    function createVoice(name: string, spec: SfxSpec, at: number): Voice {
        const destinationBus = bus;
        if (!destinationBus) throw new Error('Sfx bus unavailable');
        const out = context.createGain();
        out.gain.value = spec.level * (1 + spread(0.08));
        const voice: Voice = {
            name,
            priority: spec.priority,
            start: at,
            end: at,
            out,
            nodes: [out],
            sources: [],
            live: 0,
            done: false,
            stolen: false,
        };
        if (typeof context.createStereoPanner === 'function') {
            const panner = context.createStereoPanner();
            panner.pan.value = spread(0.18);
            out.connect(panner);
            panner.connect(destinationBus);
            voice.nodes.push(panner);
        } else {
            out.connect(destinationBus);
        }
        return voice;
    }

    function release(voice: Voice) {
        if (voice.done) return;
        voice.done = true;
        voices.delete(voice);
        if (voice === glide.voice) clearGlide();
        if (voice === carve.voice) clearCarve();
        for (const node of voice.nodes) {
            try {
                node.disconnect();
            } catch {
                /* Already disconnected. */
            }
        }
        voice.nodes.length = 0;
        voice.sources.length = 0;
    }

    function steal(voice: Voice, now: number) {
        voice.stolen = true;
        counters.stolen++;
        const stopAt = now + 0.05;
        try {
            voice.out.gain.cancelScheduledValues(now);
            voice.out.gain.setTargetAtTime(0, now, 0.012);
        } catch {
            /* The voice may already be silent. */
        }
        for (const source of voice.sources) {
            try {
                source.stop(stopAt);
            } catch {
                /* Already stopped. */
            }
        }
        voice.end = Math.min(voice.end, stopAt);
    }

    const audible = (now: number) => [...voices].filter((voice) => !voice.stolen && voice.end > now);

    // Fallback for voices whose onended never arrived (context suspended mid-tail).
    function prune(now: number) {
        for (const voice of voices) if (voice.end + 0.5 < now) release(voice);
    }

    function admit(name: string, spec: SfxSpec, now: number) {
        const live = audible(now);
        const same = live.filter((voice) => voice.name === name).sort((a, b) => a.start - b.start);
        if (same.length >= spec.max) {
            steal(same[0], now);
            return true;
        }
        if (live.length < maxVoices) return true;
        const victim = live
            .filter((voice) => voice.priority <= spec.priority)
            .sort((a, b) => a.priority - b.priority || a.start - b.start)[0];
        if (!victim) return false;
        steal(victim, now);
        return true;
    }

    function nextChain(params: SfxParams, now: number) {
        const chainIndex = finite(params.chainIndex, NaN);
        const explicit = Number.isFinite(chainIndex);
        chain.index = explicit
            ? Math.max(0, Math.floor(chainIndex))
            : now - chain.time > PICKUP_CHAIN_WINDOW
              ? 0
              : chain.index + 1;
        chain.time = now;
        return pickupStep(chain.index);
    }

    // Joint number (explicit `index` or the next after grindStart) and ladder
    // step (explicit `noteIndex`, else the joint number).
    function nextJoint(params: SfxParams) {
        const index = finite(params.index, NaN);
        grind.index = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : grind.index + 1;
        const noteIndex = finite(params.noteIndex, NaN);
        return pickupStep(Number.isFinite(noteIndex) ? noteIndex : grind.index);
    }

    function play(name: string, params?: SfxInput): boolean {
        if (disposed || !Object.hasOwn(EVENTS, name)) return false;
        const spec = EVENTS[name];
        try {
            // Suspended/interrupted clocks do not advance: never queue a burst
            // that would fire all at once on resume. Closed contexts cannot play.
            if (context.state !== undefined && context.state !== 'running') return false;
            const now = context.currentTime;
            if (!Number.isFinite(now)) return false;
            if (name === 'glideLoop') {
                const renewed = renewGlide(params, now);
                if (renewed >= 0) return renewed === 1;
            } else if (name === 'glideClose') {
                closeGlide(now);
            } else if (name === 'carve') {
                const renewed = renewCarve(params, now);
                if (renewed >= 0) return renewed === 1;
            }
            const input = params && typeof params === 'object' ? params : NO_PARAMS;
            let step = 0;
            if (name === 'pickup') step = nextChain(input, now);
            else if (name === 'grindJoint') step = nextJoint(input);
            else if (name === 'grindStart') grind.index = -1;
            let at = now + 0.004 + rand() * 0.006;
            const previous = lastStart.get(name);
            // Rate limit before anything allocates, so per-frame spam is cheap.
            if (previous !== undefined && at < previous + spec.gap) {
                const deferred = previous + spec.gap;
                if (deferred - now > spec.queue) {
                    counters.dropped++;
                    return false;
                }
                at = deferred;
            }
            prune(now);
            if (!admit(name, spec, now)) {
                counters.dropped++;
                // Do not retry the cap check every frame while the loop cannot fit.
                if (name === 'glideLoop') glide.blockedUntil = now + 0.25;
                else if (name === 'carve') carve.blockedUntil = now + 0.25;
                return false;
            }
            lastStart.set(name, at);
            const values: BuildParams = { ...input, step, index: grind.index, lift: liftOf(params) };
            if (name === 'carve') {
                values.speed = speedOf(params);
                values.pump = pumpOf(params);
            }
            const voice = createVoice(name, spec, at);
            voices.add(voice);
            try {
                BUILD[name](voice, at, values);
            } catch (error) {
                for (const source of voice.sources) {
                    try {
                        source.stop();
                    } catch {
                        /* Not started. */
                    }
                }
                release(voice);
                throw error;
            }
            if (voice.live === 0) release(voice);
            counters.played++;
            // Flow V4: a perfect crest release adds its own cue to the jump.
            if (name === 'jump' && input.perfect === true) play('perfect', input);
            return true;
        } catch {
            counters.dropped++;
            return false;
        }
    }

    function setBiome(id: string) {
        if (Object.hasOwn(BIOME_ROOTS, id)) root = BIOME_ROOTS[id];
    }

    function setKey(midi: number) {
        if (Number.isFinite(midi)) root = clamp(Math.round(midi), 40, 84);
    }

    // Quiet fade of the managed loops without their cues (pause, end of run,
    // menus): no name = every loop; 'carve' or 'glideLoop' = that one only
    // (take-off / rail / wipeout hush the carve). Cheap no-op when none is open.
    function hush(name?: string) {
        if (disposed) return;
        if (name !== 'glideLoop' && carve.voice) {
            let now = 0;
            try {
                now = finite(context.currentTime, 0);
            } catch {
                /* Closed context. */
            }
            hushCarve(now);
        }
        if (name === 'carve' || !glide.voice) return;
        const voice = glide.voice;
        let now = 0;
        try {
            now = finite(context.currentTime, 0);
        } catch {
            /* Closed context. */
        }
        if (!voice.done && !voice.stolen && glide.body && glide.air) {
            try {
                for (const param of [glide.body.gain, glide.air.gain]) {
                    param.cancelScheduledValues(now);
                    param.setTargetAtTime(SILENT, now, 0.08);
                }
                for (const source of voice.sources) source.stop(now + 0.5);
                voice.end = now + 0.5;
            } catch {
                /* Already stopping. */
            }
        }
        clearGlide();
    }

    function stats() {
        const now = finite(context.currentTime, 0);
        return {
            active: disposed ? 0 : audible(now).length,
            pending: voices.size,
            maxVoices,
            root,
            gliding: !disposed && glide.voice !== null,
            carving: !disposed && carve.voice !== null,
            ...counters,
        };
    }

    function dispose() {
        if (disposed) return;
        disposed = true;
        clearGlide();
        clearCarve();
        for (const voice of [...voices]) {
            for (const source of voice.sources) {
                try {
                    source.onended = null;
                    source.stop();
                } catch {
                    /* Already stopped. */
                }
            }
            release(voice);
        }
        lastStart.clear();
        noiseBuffer = null;
        try {
            bus?.disconnect();
        } catch {
            /* Already disconnected. */
        }
        bus = null;
    }

    return { play, hush, setBiome, setKey, stats, dispose };
}
