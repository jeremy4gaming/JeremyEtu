// An adaptive score played by a small Web Audio ensemble. All voices are
// scheduled on the audio clock (not the render clock) to keep the rhythm tight.
import { loadInstrumentSamples, nearestSample } from './InstrumentSamples.ts';

export interface Theme {
    lead: string;
    counter: string;
    tempo: number;
    chords: number[][];
    melody: (number | null)[];
    answer: (number | null)[];
    bass: number[];
    offbeat: number[];
}
export type SwitchHook = (id: string, time: number) => void;
export interface Transition {
    to: Theme | null;
    toId: string | null;
    begin: number;
    switchStep: number;
    thinFrom: number;
    peak: number;
    tempoFrom: number;
    tempoTo: number;
    span: number;
    onSwitch: SwitchHook | null;
}
export interface Sample {
    buffer: AudioBuffer;
    root: number;
}
export interface Continuation {
    note: number;
    length: number;
    timbre: string;
    volume: number;
    pan: number;
    sample: Sample | null;
}
export type HeldVoice = Continuation & { elapsed: number };
export interface Voice {
    sources: (AudioBufferSourceNode | OscillatorNode)[];
    gain: AudioParam;
    at: number;
    end?: number | undefined;
    continuation?: Continuation | undefined;
    coda: boolean;
    silenced?: boolean;
}
export interface PendingStep {
    step: number;
    time: number;
    level: number;
    levelStep: number;
    direction: number;
    urgent: boolean;
    mixPulse: number;
    mixBright: number;
    mixDrums: number;
    mixArp: number;
    mixPad: number;
    mixOstinato: number;
    mixHeart: number;
    theme: Theme;
    biomeId: string;
    origin: number;
    transition: Transition | null;
    sounding: Theme;
    local: number;
}
export interface FlowShape {
    level: number;
    gentle: boolean;
    drums: number;
    thumps: number;
    arp: number;
    pad: number;
}
export interface StormShapeValues {
    danger: number;
    tone: number;
    lead: number;
    ostinato: number;
    heartbeat: number;
}
export interface MoodShape {
    lead: number;
    sparse: number;
    arpeggio: number;
    room: number;
    tone: number;
}

// Original eight-bar themes with syncopated call-and-response. Offsets are
// relative to each bar's root; nulls leave space for the rhythm section.
export const THEMES: Record<string, Theme> = {
    'aube-des-dunes': {
        lead: 'trumpet',
        counter: 'flute',
        tempo: 144,
        // D - G - Bm - A / D - G - Em - A: bright, with a short rising cadence.
        chords: [
            [50, 57, 62, 66, 69],
            [43, 50, 55, 59, 62],
            [47, 54, 59, 62, 66],
            [45, 52, 57, 61, 64],
            [50, 57, 62, 66, 69],
            [43, 50, 55, 59, 62],
            [40, 47, 52, 55, 59],
            [45, 52, 57, 61, 64],
        ],
        melody: [
            12,
            null,
            16,
            19,
            null,
            24,
            19,
            16,
            12,
            16,
            null,
            19,
            21,
            null,
            19,
            16,
            19,
            24,
            null,
            21,
            19,
            null,
            16,
            14,
            16,
            null,
            19,
            16,
            14,
            12,
            null,
            19,
        ],
        answer: [
            24,
            null,
            21,
            19,
            16,
            19,
            null,
            21,
            19,
            21,
            null,
            24,
            26,
            null,
            24,
            21,
            19,
            null,
            16,
            14,
            16,
            19,
            21,
            null,
            24,
            21,
            19,
            null,
            16,
            14,
            12,
            null,
        ],
        bass: [0, 0, 7, 12, 0, 7, 12, 7],
        offbeat: [2, 3, 4, 3],
    },
    'les-falaises-roses': {
        lead: 'horn',
        counter: 'trumpet',
        tempo: 140,
        // Bb - Eb - Gm - F / Bb - Eb - Cm - F.
        chords: [
            [46, 53, 58, 62, 65],
            [39, 46, 51, 55, 58],
            [43, 50, 55, 58, 62],
            [41, 48, 53, 57, 60],
            [46, 53, 58, 62, 65],
            [39, 46, 51, 55, 58],
            [36, 43, 48, 51, 55],
            [41, 48, 53, 57, 60],
        ],
        melody: [
            12,
            19,
            24,
            21,
            19,
            16,
            19,
            null,
            12,
            16,
            19,
            24,
            21,
            19,
            16,
            null,
            19,
            21,
            24,
            21,
            19,
            16,
            14,
            12,
            14,
            16,
            19,
            21,
            19,
            16,
            12,
            null,
        ],
        answer: [
            24,
            21,
            19,
            16,
            19,
            21,
            24,
            null,
            19,
            21,
            24,
            26,
            24,
            21,
            19,
            null,
            16,
            19,
            21,
            24,
            21,
            19,
            16,
            14,
            19,
            16,
            14,
            12,
            14,
            16,
            12,
            null,
        ],
        bass: [0, 0, 7, 10, 0, 7, 12, 7],
        offbeat: [2, 3, 4, 3],
    },
    'jardins-du-ciel': {
        lead: 'flute',
        counter: 'trumpet',
        tempo: 136,
        // E - A - C#m - B / E - A - F#m - B.
        chords: [
            [52, 59, 64, 68, 71],
            [45, 52, 57, 61, 64],
            [49, 56, 61, 64, 68],
            [47, 54, 59, 63, 66],
            [52, 59, 64, 68, 71],
            [45, 52, 57, 61, 64],
            [42, 49, 54, 57, 61],
            [47, 54, 59, 63, 66],
        ],
        melody: [
            19,
            16,
            19,
            24,
            21,
            19,
            16,
            null,
            12,
            16,
            19,
            21,
            24,
            21,
            19,
            null,
            16,
            19,
            21,
            24,
            21,
            19,
            16,
            14,
            12,
            14,
            16,
            19,
            21,
            19,
            16,
            null,
        ],
        answer: [
            24,
            26,
            24,
            21,
            19,
            16,
            19,
            null,
            19,
            21,
            24,
            21,
            19,
            16,
            14,
            null,
            12,
            16,
            19,
            21,
            24,
            21,
            19,
            16,
            19,
            16,
            14,
            12,
            14,
            16,
            12,
            null,
        ],
        bass: [0, 0, 7, 12, 0, 7, 12, 7],
        offbeat: [2, 3, 4, 3],
    },
    'arches-de-lune': {
        lead: 'strings',
        counter: 'flute',
        tempo: 128,
        // Am - F - C - G / Am - F - Dm - E: A minor, with a harmonic-minor
        // E major cadence (G# -> A). Slower, with more space than the other
        // themes. A violin lead sighs down from A4 and rises again. Its range
        // is A3-C5 (57-72), above the violin's G3 floor. It rests on the C bar's
        // downbeat, and the dominant bar ends on a G#-A-G# appoggiatura.
        chords: [
            [45, 52, 57, 60, 64],
            [41, 48, 53, 57, 60],
            [48, 55, 60, 64, 67],
            [43, 50, 55, 59, 62],
            [45, 52, 57, 60, 64],
            [41, 48, 53, 57, 60],
            [38, 45, 50, 53, 57],
            [40, 47, 52, 56, 59],
        ],
        melody: [
            24,
            null,
            19,
            16,
            null,
            12,
            14,
            null,
            16,
            null,
            19,
            24,
            null,
            23,
            19,
            null,
            null,
            19,
            null,
            24,
            23,
            null,
            19,
            null,
            19,
            null,
            16,
            14,
            16,
            null,
            19,
            null,
        ],
        answer: [
            12,
            16,
            19,
            null,
            24,
            19,
            null,
            17,
            24,
            null,
            21,
            19,
            null,
            16,
            19,
            null,
            24,
            null,
            27,
            null,
            26,
            24,
            null,
            21,
            19,
            null,
            24,
            null,
            28,
            29,
            28,
            null,
        ],
        // Root held through the half-bar, then the octave and the fifth.
        bass: [0, 0, 0, 7, 0, 7, 12, 7],
        // Descending harp offbeats (fifth, third, root, third) instead of rising ones.
        offbeat: [4, 3, 2, 3],
    },
    'aube-retrouvee': {
        lead: 'flute',
        counter: 'harp',
        tempo: 132,
        // Voyage finale (R2b). G - Bm - C - G / Em - C - D - G: the dunes'
        // D major reached again as the dominant of G, so the phrase closes on
        // a V-I instead of dunes' open half cadence. Slower, with more
        // space than the dunes. The flute opens on the dunes' rising
        // fifth-root-third, sings from D4 to G5 over a harp counter, and the
        // answer sinks through the F# leading tone back to G.
        chords: [
            [43, 50, 55, 59, 62],
            [47, 54, 59, 62, 66],
            [48, 55, 60, 64, 67],
            [43, 50, 55, 59, 62],
            [40, 47, 52, 55, 59],
            [48, 55, 60, 64, 67],
            [50, 57, 62, 66, 69],
            [43, 50, 55, 59, 62],
        ],
        melody: [
            19,
            null,
            24,
            null,
            28,
            null,
            26,
            28,
            27,
            null,
            24,
            null,
            19,
            null,
            22,
            null,
            19,
            null,
            24,
            null,
            28,
            26,
            24,
            null,
            28,
            null,
            26,
            null,
            24,
            null,
            null,
            null,
        ],
        answer: [
            31,
            null,
            27,
            null,
            36,
            null,
            34,
            null,
            24,
            null,
            28,
            null,
            31,
            null,
            28,
            null,
            28,
            null,
            26,
            24,
            null,
            19,
            null,
            16,
            28,
            26,
            24,
            null,
            null,
            null,
            null,
            null,
        ],
        // Root through the bar, lifting to the fifth and octave, back to the root.
        bass: [0, 0, 0, 7, 12, 7, 7, 0],
        // Harp offbeats hover between the third and the fifth.
        offbeat: [2, 4, 3, 4],
    },
};

// Adaptive intensity (GAME-024). Level 0 is the original arrangement; level 1
// adds a rolling harp arpeggio and a light even-eighth shaker; level 2 adds a
// high violin descant and counter-instrument fills in the melody's rests. All
// layer notes are chord tones of the current bar, so they follow each biome's
// key. Changes are committed on beats (rising) or bars (falling) and then
// crescendo/decrescendo note by note: nothing restarts and nothing is cut.
export const INTENSITY = Object.freeze({ CALM: 0, FLOWING: 1, COMBO: 2 });
// [chord tone, octave shift] on beats 0/2/4/6; with the existing offbeat harp
// this forms one continuous eighth-note line (e.g. A D A F# D' A D F# in D).
const ARPEGGIO = [
    [1, 0],
    [4, 0],
    [2, 12],
    [2, 0],
];
const LAYER_RISE = 0.25; // mix per step: full after half a bar
const LAYER_FALL = 0.125; // one-bar decrescendo
export const MIN_DWELL_STEPS = 8; // one bar between reversals
export const FALL_GRACE_STEPS = 8; // a lower request must hold for a bar

// Recommended mapping from runtime state to a level, with speed hysteresis.
// `previous` is the value this function returned last time.
// Flow V4: retuned for the Horizons 3.0 speed range (Libre floor 5, cap 40,
// Flow up to ~52; passive riders average ~9 u/s, holding ~20, a crest rhythm
// ~26). The flowing layer enters at 21 u/s (about half the cap, like 14.5 was
// for the old 28 cap) and leaves under 17.5, so a steady dive holds it and a
// passive ride never does.
export const INTENSITY_SPEED = Object.freeze({ enter: 21, exit: 17.5 });
export function intensityLevel(speed: number, comboMultiplier = 1, previous = 0) {
    if (comboMultiplier >= 2) return 2;
    return speed >= (previous >= 1 ? INTENSITY_SPEED.exit : INTENSITY_SPEED.enter) ? 1 : 0;
}

// Flow V4: Flow mode layer. Levels I/II/III add, in the key of the running
// theme and on its grid: I a driving kit (sixteenth hats, syncopated low
// thumps), II a sixteenth pluck arpeggio of chord tones, III a high string
// pad. `gentle` (Voyage) softens every tier and drops the thumps. Targets
// only; the scheduler glides each tier in over half a bar and out over a bar.
export const FLOW_LEVELS = 3;
export function flowShape(
    level: number,
    gentle = false,
    out: FlowShape = { level: 0, gentle: false, drums: 0, thumps: 0, arp: 0, pad: 0 }
): FlowShape {
    const depth = Number.isFinite(level) ? Math.max(0, Math.min(FLOW_LEVELS, Math.floor(level))) : 0;
    const scale = gentle ? 0.6 : 1;
    out.level = depth;
    out.gentle = gentle === true;
    out.drums = depth >= 1 ? scale : 0;
    out.thumps = depth >= 1 && !gentle ? 1 : 0;
    out.arp = depth >= 2 ? scale : 0;
    out.pad = depth >= 3 ? scale : 0;
    return out;
}
// Chord indices of the flow pluck per eighth: two sixteenths each, rising
// through the chord and turning at the top (one bar = one arch).
const FLOW_ARP = [
    [1, 2],
    [3, 4],
    [2, 3],
    [4, 3],
    [1, 2],
    [3, 4],
    [4, 3],
    [2, 1],
];
const FLOW_PLUCK_PAN = 0.28;
const FLOW_PAD_PANS = [-0.72, 0.08, 0.72];

// Flow V4: storm pressure (Libre). danger 0..1 (Storm.js) darkens and softens
// the score as the front closes in: from danger STORM_SHAPE.from the tone
// low-pass closes toward STORM_SHAPE.tone at contact (monotonic) and the lead
// and optional voices dip (-3.7 dB at contact). tension 1 (warn 2) adds a
// low cello ostinato (3+3+2 accents), 2 (« dernière chance ») a heartbeat.
export const STORM_SHAPE = Object.freeze({ from: 0.4, tone: 1500, lead: 0.35 });
export function stormShape(
    danger: number,
    tension = 0,
    out: StormShapeValues = { danger: 0, tone: 0, lead: 0, ostinato: 0, heartbeat: 0 }
): StormShapeValues {
    const d = Number.isFinite(danger) ? Math.max(0, Math.min(1, danger)) : 0;
    const s = Math.max(0, (d - STORM_SHAPE.from) / (1 - STORM_SHAPE.from));
    const level = Number.isFinite(tension) ? Math.max(0, Math.min(2, Math.floor(tension))) : 0;
    out.danger = d;
    out.tone = s > 0 ? 20000 * (STORM_SHAPE.tone / 20000) ** s : 20000;
    out.lead = 1 - STORM_SHAPE.lead * s;
    out.ostinato = level >= 1 ? 1 : 0;
    out.heartbeat = level >= 2 ? 1 : 0;
    return out;
}

export function scoreAt(theme: Theme, step: number, speed: number) {
    const bar = Math.floor(step / 8);
    const beat = step % 8;
    const chord = theme.chords[bar % theme.chords.length];
    const phrase = Math.floor(step / 32) % 2;
    const motif = phrase ? theme.answer : theme.melody;
    const offset = motif[step % 32];
    const arpeggio = ARPEGGIO[beat >> 1];
    return {
        chord,
        beat,
        bar,
        note: offset === null ? null : chord[0] + offset - (offset === 16 && chord[3] - chord[2] === 3 ? 1 : 0),
        bassNote: chord[0] - 12 + theme.bass[beat],
        rhythmNote: chord[theme.offbeat[Math.floor(beat / 2)]],
        intensity: Math.min(1, Math.max(0, (speed - 7) / 10)),
        pulse: 60 / (theme.tempo + Math.min(1, Math.max(0, (speed - 7) / 10)) * 22) / 2,
        // Layer 1: even eighths, between the existing offbeat harp notes.
        arpeggio: beat % 2 === 0 ? chord[arpeggio[0]] + arpeggio[1] : null,
        // Layer 2: half-note descant (third, then fifth) above the melody...
        descant: beat === 0 ? chord[3] + 12 : beat === 4 ? chord[4] + 12 : null,
        // ...and short answers in rests, clear of the descant and speed counter (beats 3/7).
        fill:
            offset === null && beat !== 0 && beat !== 3 && beat !== 4 && beat !== 7
                ? chord[beat % 2 ? 3 : 4] + 12
                : null,
    };
}
const midi = (note: number) => 440 * 2 ** ((note - 69) / 12);

// True when `note` is within transposition reach of a recorded pitch of the
// timbre (the loader's 10-semitone rule), whether or not it has decoded yet.
const PRESENT_BUFFER = {} as AudioBuffer;
class AnySampleBank extends Map<string, AudioBuffer> {
    override get() {
        return PRESENT_BUFFER;
    }
}
const ANY_SAMPLE = new AnySampleBank();
export const inSampleRange = (timbre: string, note: number) => nearestSample(timbre, note, ANY_SAMPLE) !== null;

// The combo-bank sting plays chord tones 1-4 at +12 on the counter instrument.
// On low chords (for example F, Dm and E with a flute counter) part of that
// figure would drop to the synth fallback, mixing two timbres in one gesture.
// In that case the whole figure moves up an octave when it fits there.
export function stingLift(timbre: string, chord: number[]) {
    const figure = chord.slice(1, 5).map((note) => note + 12);
    return !figure.every((note) => inSampleRange(timbre, note)) &&
        figure.every((note) => inSampleRange(timbre, note + 12))
        ? 12
        : 0;
}

// Seamless biome transitions (H2-010). `transitionTo` thins the score to its
// pads, harp offbeats and bass over `bars` bars, switches theme, key and
// phrase on a bar downbeat, then brings the new theme back over the same span
// while the tempo glides from the old to the new value. Nothing is cut: the
// thinning is baked into each note's volume, like the intensity layers.
const TRANSITION_BARS = 2;
const MAX_TRANSITION_BARS = 8;
const MIN_THIN_STEPS = 4; // at least half a bar of thinning before a switch
const biomeOf = (id: string) => (Object.hasOwn(THEMES, id) ? id : 'aube-des-dunes');
const clamp01 = (value: number) => (value > 0 ? (value < 1 ? value : 1) : 0);

// Weather mood (R3). 0.5/0.5 is neutral and leaves the arrangement exactly as
// it was. Darker brightness closes a low-pass on the score (about 3.2 kHz at
// 0.12, the sandstorm) and softens the lead (-6 dB at 0.12); sparser density
// softens the optional voices (counter, shaker, fills) and opens the room
// (0.18 -> 0.28 at 0); fuller density lets a soft harp arpeggio in even at
// calm intensity (drizzle "rain"). Everything is baked into note volumes or
// slow parameter glides, so a mood change never cuts or clicks.
const TONE_OPEN = 20000;
const TONE_DARK = 1800;
function moodShape(
    brightness: number,
    density: number,
    out: MoodShape = { lead: 0, sparse: 0, arpeggio: 0, room: 0, tone: 0 }
): MoodShape {
    out.lead = brightness < 0.5 ? 1 - (0.5 - brightness) * 1.3 : 1;
    out.sparse = density < 0.5 ? 1 - (0.5 - density) * 1.2 : 1;
    out.arpeggio = density > 0.5 ? (density - 0.5) * 1.2 : 0;
    out.room = 0.18 + (density < 0.5 ? (0.5 - density) * 0.2 : 0);
    out.tone = brightness < 0.5 ? TONE_DARK * (TONE_OPEN / TONE_DARK) ** (brightness / 0.5) : TONE_OPEN;
    return out;
}

// Thinness (0 = full arrangement, 1 = pads only) of a transition at `step`.
function thinAt(transition: Transition, step: number) {
    const { begin, switchStep, thinFrom, peak, span } = transition;
    if (step < switchStep) return thinFrom + (1 - thinFrom) * clamp01((step - begin + 1) / (switchStep - begin));
    return peak * clamp01(1 - (step - switchStep) / span);
}
// Base tempo (before the speed bonus): held while thinning, then glides.
function tempoAt(transition: Transition, step: number) {
    const { switchStep, tempoFrom, tempoTo, span } = transition;
    return step < switchStep ? tempoFrom : tempoFrom + (tempoTo - tempoFrom) * clamp01((step - switchStep) / span);
}

// Ducking (R4): a short dip of the whole score under a big SFX moment. Depth
// is clamped to -4...0 dB; the dip settles in about 0.1 s, holds, then
// returns over about 0.75 s (time constant 0.25 s).
const BUS_LEVEL = 0.76;
const DUCK_LIMITS = Object.freeze({ min: -4, hold: 2, attack: 0.035, release: 0.25 });

// R4 level analysis (.opencode/notes/agents/audio.md § R4): the synth bass sat 7 dB
// above the other rhythm voices (-2 dB now) and the level-2 descant 9 dB
// under the other intensity layers (+6 dB now).
const BASS_DOWNBEAT = 0.104;
const BASS_OFFBEAT = 0.067;
const DESCANT_VOLUME = 0.026;

export function createMusic(context: AudioContext, destination: AudioNode, biome = 'aube-des-dunes') {
    let biomeId = biomeOf(biome);
    let theme = THEMES[biomeId];
    const samples = loadInstrumentSamples(context);
    const bus = context.createGain();
    bus.gain.value = BUS_LEVEL;
    const compressor = context.createDynamicsCompressor();
    compressor.threshold.value = -19;
    compressor.knee.value = 16;
    compressor.ratio.value = 2.5;
    compressor.attack.value = 0.015;
    compressor.release.value = 0.25;
    bus.connect(compressor).connect(destination);
    // Weather mood tone (setMood brightness): a gentle Butterworth low-pass at
    // the end of the chain. Created (open) the first time a darker mood asks
    // for it, so the neutral graph stays exactly as it was.
    const toneOpen = TONE_OPEN;
    let toneFilter: BiquadFilterNode | null = null;
    function tone() {
        if (toneFilter) return toneFilter;
        toneFilter = context.createBiquadFilter();
        toneFilter.type = 'lowpass';
        toneFilter.frequency.value = toneOpen;
        if (toneFilter.Q) toneFilter.Q.value = -3.01;
        // Same task: the audio thread applies the re-route atomically.
        compressor.disconnect();
        compressor.connect(toneFilter).connect(destination);
        return toneFilter;
    }

    const delay = context.createDelay(0.8);
    delay.delayTime.value = 0.31;
    const feedback = context.createGain();
    feedback.gain.value = 0.17;
    const wet = context.createGain();
    wet.gain.value = 0.1;
    bus.connect(delay);
    delay.connect(feedback).connect(delay);
    delay.connect(wet).connect(compressor);

    // Short stereo room tail gives sustained instruments depth without samples.
    const room = context.createConvolver();
    const roomLength = Math.floor(context.sampleRate * 1.25);
    const impulse = context.createBuffer(2, roomLength, context.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
        const impulseSamples = impulse.getChannelData(channel);
        for (let index = 0; index < roomLength; index++) {
            const fade = (1 - index / roomLength) ** 3;
            impulseSamples[index] = (Math.random() * 2 - 1) * fade * 0.24;
        }
    }
    room.buffer = impulse;
    const roomWet = context.createGain();
    roomWet.gain.value = 0.18;
    bus.connect(room).connect(roomWet).connect(compressor);

    const noiseBuffer = context.createBuffer(1, Math.floor(context.sampleRate * 0.25), context.sampleRate);
    const noiseData = noiseBuffer.getChannelData(0);
    for (let i = 0; i < noiseData.length; i++) noiseData[i] = Math.random() * 2 - 1;

    const voices = new Set<Voice>();
    let nextTime = 0;
    let step = 0;
    let running = false;
    let paused = false;
    let wasMuted = false;
    let remaining = 0;
    const pending: PendingStep[] = [];
    const heldVoices: HeldVoice[] = [];
    // Intensity: `requested` is the caller's wish; `level` is committed by the
    // scheduler on a musical boundary; mixes ramp per step toward the level.
    let requested = 0;
    let requestStep = 0;
    let level = 0;
    let levelStep = -MIN_DWELL_STEPS;
    let direction = 0;
    let urgent = false;
    let mixPulse = 0;
    let mixBright = 0;
    let lastPulse = 60 / theme.tempo / 2;
    let lastSting = -Infinity;
    // Transition. `wanted` is the caller's latest request and is never rolled
    // back. The scheduler state (`transition`, `theme`, `biomeId`, `origin`,
    // the phrase's first step) is snapshotted per pending step, so a pause
    // replays unsounded transition decisions exactly once. Transition objects
    // are immutable: a new request replaces them.
    let wanted: { id: string; bars: number; onSwitch: SwitchHook | null } = {
        id: biomeId,
        bars: TRANSITION_BARS,
        onSwitch: null,
    };
    let transition: Transition | null = null;
    let origin = 0;
    let cueThin = 0;
    let cueTempo = theme.tempo;
    const mood = { brightness: 0.5, density: 0.5 };
    const shape = moodShape(mood.brightness, mood.density);
    // Arrival coda (`resolve`): once played, nothing more is scheduled and its
    // voices (marked while `marking`) may ring through the next stop().
    let coda = false;
    let codaEnd = -Infinity;
    let marking = false;
    // Current duck (dB, 0 = none) and when its hold ends (audio time).
    let duckDepth = 0;
    let duckEnd = -Infinity;
    // Flow V4: Flow layer and storm pressure targets (setFlow / setStorm) and
    // their per-step mixes (snapshotted per pending step like intensity).
    const flowTarget = flowShape(0);
    const stormTarget = stormShape(0);
    let mixDrums = 0;
    let mixArp = 0;
    let mixPad = 0;
    let mixOstinato = 0;
    let mixHeart = 0;

    function resetIntensity() {
        requested = level = direction = 0;
        requestStep = 0;
        levelStep = -MIN_DWELL_STEPS;
        urgent = false;
        mixPulse = mixBright = 0;
        mixDrums = mixArp = mixPad = mixOstinato = mixHeart = 0;
    }

    const approach = (mix: number, target: number) =>
        target > mix ? Math.min(target, mix + LAYER_RISE) : Math.max(target, mix - LAYER_FALL);

    // Runs once per scheduled step, before its notes are written.
    function advanceIntensity() {
        if (requested === level) urgent = false;
        else {
            const rising = requested > level;
            const boundary = rising || urgent ? step % 2 === 0 : step % 8 === 0;
            const settled = urgent || (rising && direction > 0) || step - levelStep >= MIN_DWELL_STEPS;
            const held = rising || urgent || step - requestStep >= FALL_GRACE_STEPS;
            if (boundary && settled && held) {
                direction = rising ? 1 : -1;
                level = requested;
                levelStep = step;
                urgent = false;
            }
        }
        mixPulse = approach(mixPulse, level >= 1 ? 1 : 0);
        mixBright = approach(mixBright, level >= 2 ? 1 : 0);
        // Flow V4 layers: in over half a bar, out over a bar, note by note.
        mixDrums = approach(mixDrums, flowTarget.drums);
        mixArp = approach(mixArp, flowTarget.arp);
        mixPad = approach(mixPad, flowTarget.pad);
        mixOstinato = approach(mixOstinato, stormTarget.ostinato);
        mixHeart = approach(mixHeart, stormTarget.heartbeat);
    }

    // Runs once per scheduled step, before intensity and notes. It turns the
    // latest request into a transition, commits a switch on its downbeat and
    // sets `cueThin` / `cueTempo` for this step.
    function advanceTransition() {
        const current = transition;
        // Still thinning toward a theme that has not sounded yet (the switch
        // step itself can still be retargeted).
        const thinning = current !== null && current.to !== null && step <= current.switchStep;
        const heading = thinning ? current.toId : biomeId;
        if (wanted.id !== heading) {
            const span = wanted.bars * 8;
            if (thinning && wanted.id === biomeId) {
                // Back to the running theme before the switch: no switch, no
                // phrase restart; it blooms back from its current thinness.
                const peak = thinAt(current, step - 1);
                transition = {
                    to: null,
                    toId: null,
                    begin: step,
                    switchStep: step,
                    thinFrom: peak,
                    peak,
                    tempoFrom: tempoAt(current, step),
                    tempoTo: theme.tempo,
                    span,
                    onSwitch: null,
                };
            } else if (thinning) {
                // A newer destination keeps the downbeat already being thinned toward.
                transition = {
                    ...current,
                    to: THEMES[wanted.id],
                    toId: wanted.id,
                    tempoTo: THEMES[wanted.id].tempo,
                    onSwitch: wanted.onSwitch,
                };
            } else {
                // From the full score, or from partway through a bloom.
                const beat = (step - origin) % 8;
                let lead = span - beat;
                if (lead < MIN_THIN_STEPS) lead += 8;
                transition = {
                    to: THEMES[wanted.id],
                    toId: wanted.id,
                    begin: step,
                    switchStep: step + lead,
                    thinFrom: current ? thinAt(current, step - 1) : 0,
                    peak: 1,
                    tempoFrom: current ? tempoAt(current, step) : theme.tempo,
                    tempoTo: THEMES[wanted.id].tempo,
                    span,
                    onSwitch: wanted.onSwitch,
                };
            }
        }
        const active = transition;
        if (active === null || step >= active.switchStep + active.span) {
            transition = null;
            cueThin = 0;
            cueTempo = theme.tempo;
            return;
        }
        if (active.to !== null && step === active.switchStep) {
            // The one downbeat where the theme, key and phrase change. The old
            // theme's step here is never scheduled, so there is no double downbeat.
            theme = active.to;
            biomeId = active.toId as string;
            origin = step;
            try {
                active.onSwitch?.(biomeId, nextTime);
            } catch {
                /* A caller's hook must never stop the score. */
            }
        }
        cueThin = thinAt(active, step);
        cueTempo = tempoAt(active, step);
    }

    function setMix(active: boolean) {
        const now = context.currentTime;
        duckDepth = 0;
        duckEnd = -Infinity;
        const controls: [AudioParam, number][] = [
            [bus.gain, BUS_LEVEL],
            [wet.gain, 0.1],
            [roomWet.gain, shape.room],
        ];
        for (const [control, controlLevel] of controls) {
            control.cancelScheduledValues(now);
            control.setTargetAtTime(active ? controlLevel : 0, now, active ? 0.035 : 0.015);
        }
        // Don't carry an echo of the previous run into the resumed phrase.
        feedback.gain.cancelScheduledValues(now);
        feedback.gain.setTargetAtTime(active ? 0.17 : 0, now, 0.015);
    }

    // Silence *each* scheduled voice, not just the bus: a future attack must
    // not wake up after a quick resume and play on top of the new phrase.
    // `keepCoda` spares the arrival coda (used by stop() right after resolve()).
    function silenceVoices(keepCoda = false) {
        const now = context.currentTime;
        for (const voice of voices) {
            if (keepCoda && voice.coda) continue;
            voice.silenced = true;
            const { gain, sources, at } = voice;
            gain.cancelScheduledValues(now);
            gain.setValueAtTime(at > now ? 0 : gain.value, now);
            if (at <= now) gain.linearRampToValueAtTime(0, now + 0.025);
            for (const source of sources) {
                try {
                    source.stop(Math.max(at + 0.001, now + 0.03));
                } catch {
                    /* Source already ended. */
                }
            }
        }
    }

    function track(
        sources: (AudioBufferSourceNode | OscillatorNode)[],
        gain: AudioParam,
        nodes: AudioNode[],
        at: number,
        end?: number,
        continuation?: Continuation
    ) {
        const voice: Voice = { sources, gain, at, end, continuation, coda: marking };
        voices.add(voice);
        let left = sources.length;
        for (const source of sources) {
            source.onended = () => {
                source.disconnect();
                if (--left === 0) {
                    voices.delete(voice);
                    for (const node of nodes) node.disconnect();
                }
            };
        }
    }

    function play(
        note: number,
        at: number,
        length: number,
        timbre: string,
        volume: number,
        pan = 0,
        resumed: HeldVoice | null = null
    ) {
        if (!Number.isFinite(note)) return;
        // Keep the same arrangement while the recordings load, then switch
        // voices independently to real instrumental attacks and body.
        // A resumed sustain keeps the same instrument even if samples finish
        // decoding during the pause. Its source starts at the elapsed offset,
        // while its envelope fades in at the *current* level, not a new attack.
        const sample = resumed ? resumed.sample : nearestSample(timbre, note, samples.bank);
        const elapsed = resumed?.elapsed || 0;
        const continuation: Continuation = { note, length, timbre, volume, pan, sample };
        if (sample) {
            const source = context.createBufferSource();
            const envelope = context.createGain();
            const stereo = context.createStereoPanner();
            source.buffer = sample.buffer;
            source.playbackRate.value = 2 ** ((note - sample.root) / 12);
            stereo.pan.value = pan;
            const attack = timbre === 'strings' || timbre === 'cello' ? 0.055 : 0.012;
            const release = timbre === 'harp' ? 0.16 : 0.13;
            const naturalLength = sample.buffer.duration / source.playbackRate.value;
            const sustain = Math.min(length, Math.max(0.03, naturalLength - release - 0.04));
            const peakAt = Math.min(attack, sustain * 0.4);
            const end = sustain + release;
            if (resumed) {
                const fade = Math.min(0.025, (end - elapsed) / 2);
                const levelAt = (t: number) =>
                    t < peakAt
                        ? 0.0001 + ((volume * 1.7 - 0.0001) * t) / peakAt
                        : t < sustain
                          ? volume * 1.7
                          : volume * 1.25 * Math.max(0, 1 - (t - sustain) / release);
                envelope.gain.setValueAtTime(0, at);
                envelope.gain.linearRampToValueAtTime(levelAt(elapsed + fade), at + fade);
                if (peakAt > elapsed + fade) envelope.gain.linearRampToValueAtTime(volume * 1.7, at + peakAt - elapsed);
                if (sustain > elapsed + fade) envelope.gain.setValueAtTime(volume * 1.25, at + sustain - elapsed);
                envelope.gain.linearRampToValueAtTime(0, at + end - elapsed);
            } else {
                envelope.gain.setValueAtTime(0.0001, at);
                envelope.gain.linearRampToValueAtTime(volume * 1.7, at + peakAt);
                envelope.gain.setValueAtTime(volume * 1.25, at + sustain);
                envelope.gain.linearRampToValueAtTime(0, at + end);
            }
            source.connect(envelope).connect(stereo).connect(bus);
            track([source], envelope.gain, [envelope, stereo], at, at + end - elapsed, continuation);
            if (resumed) source.start(at, elapsed * source.playbackRate.value);
            else source.start(at);
            source.stop(at + end - elapsed + 0.01);
            return;
        }
        const envelope = context.createGain();
        const filter = context.createBiquadFilter();
        const stereo = context.createStereoPanner();
        filter.type = 'lowpass';
        filter.frequency.value =
            timbre === 'horn'
                ? 1450
                : timbre === 'flute'
                  ? 2600
                  : timbre === 'harp'
                    ? 4200
                    : timbre === 'bass' || timbre === 'cello'
                      ? 650
                      : 1800;
        stereo.pan.value = pan;
        filter.connect(envelope).connect(stereo).connect(bus);
        const attack =
            timbre === 'strings' || timbre === 'cello'
                ? 0.15
                : timbre === 'horn'
                  ? 0.08
                  : timbre === 'flute'
                    ? 0.045
                    : 0.008;
        const release = timbre === 'harp' ? 0.32 : timbre === 'strings' || timbre === 'cello' ? 0.42 : 0.23;
        const peakAt = Math.min(attack, length * 0.4);
        const end = length + release;
        if (resumed) {
            const fade = Math.min(0.025, (end - elapsed) / 2);
            const levelAt = (t: number) =>
                t < peakAt
                    ? 0.0001 + ((volume - 0.0001) * t) / peakAt
                    : t < length
                      ? volume
                      : volume * 0.8 * (0.0001 / (volume * 0.8)) ** ((t - length) / release);
            envelope.gain.setValueAtTime(0, at);
            envelope.gain.linearRampToValueAtTime(levelAt(elapsed + fade), at + fade);
            if (peakAt > elapsed + fade) envelope.gain.linearRampToValueAtTime(volume, at + peakAt - elapsed);
            if (length > elapsed + fade) envelope.gain.setValueAtTime(volume * 0.8, at + length - elapsed);
            envelope.gain.exponentialRampToValueAtTime(0.0001, at + end - elapsed);
        } else {
            envelope.gain.setValueAtTime(0.0001, at);
            envelope.gain.linearRampToValueAtTime(volume, at + peakAt);
            if (timbre !== 'harp') envelope.gain.setValueAtTime(volume * 0.8, at + length);
            envelope.gain.exponentialRampToValueAtTime(0.0001, at + end);
        }
        const harmonics =
            timbre === 'strings' || timbre === 'cello'
                ? [
                      [1, 0.52],
                      [2, 0.24],
                      [3, 0.11],
                  ]
                : timbre === 'horn'
                  ? [
                        [1, 0.48],
                        [2, 0.32],
                        [3, 0.15],
                    ]
                  : timbre === 'flute'
                    ? [
                          [1, 0.83],
                          [2, 0.1],
                          [3, 0.035],
                      ]
                    : timbre === 'bass'
                      ? [
                            [1, 0.8],
                            [2, 0.18],
                        ]
                      : [
                            [1, 0.75],
                            [2, 0.22],
                        ];
        const oscillators: OscillatorNode[] = [];
        const partials: GainNode[] = [];
        for (const [multiple, amount] of harmonics) {
            const oscillator = context.createOscillator();
            const partial = context.createGain();
            oscillator.type = timbre === 'harp' || timbre === 'flute' ? 'sine' : 'triangle';
            oscillator.frequency.setValueAtTime(midi(note) * multiple, at);
            partial.gain.value = amount;
            oscillator.connect(partial).connect(filter);
            oscillators.push(oscillator);
            partials.push(partial);
            oscillator.start(at);
            oscillator.stop(at + end - elapsed + 0.03);
        }
        track(
            oscillators,
            envelope.gain,
            [...partials, filter, envelope, stereo],
            at,
            at + end - elapsed,
            continuation
        );
    }

    function percussion(at: number, kind: string, volume: number) {
        const source = context.createBufferSource();
        source.buffer = noiseBuffer;
        const filter = context.createBiquadFilter();
        filter.type = kind === 'timpani' ? 'lowpass' : 'highpass';
        filter.frequency.value = kind === 'timpani' ? 210 : kind === 'brush' ? 1800 : kind === 'hat' ? 7200 : 5200;
        const gain = context.createGain();
        const duration = kind === 'timpani' ? 0.21 : kind === 'brush' ? 0.12 : kind === 'hat' ? 0.03 : 0.045;
        gain.gain.setValueAtTime(volume, at);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
        source.connect(filter).connect(gain).connect(bus);
        track([source], gain.gain, [filter, gain], at);
        source.start(at);
        source.stop(at + duration + 0.01);
        if (kind === 'timpani') play(33, at, 0.14, 'bass', volume * 0.8);
    }

    // Flow V4: a short low sine thump (kit kick / heartbeat), pitch falling
    // from `from` Hz to about 45 Hz. Below the key register, so never out of key.
    function thump(at: number, volume: number, from = 116) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(from, at);
        oscillator.frequency.exponentialRampToValueAtTime(45, at + 0.13);
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.linearRampToValueAtTime(volume, at + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.2);
        oscillator.connect(gain).connect(bus);
        track([oscillator], gain.gain, [gain], at);
        oscillator.start(at);
        oscillator.stop(at + 0.22);
    }

    function start() {
        coda = false; // a new run cuts a still-ringing coda
        stop();
        running = true;
        step = 0;
        origin = 0;
        resetIntensity();
        flowShape(0, false, flowTarget);
        stormShape(0, 0, stormTarget);
        nextTime = context.currentTime + 0.05;
        wasMuted = false;
        setMix(true);
        applyTone(context.currentTime, 0.3);
    }

    function pause() {
        if (!running || paused) return;
        const now = context.currentTime;
        // The scheduler may have advanced past events which have not sounded.
        // Replay only those events; elapsed events remain part of the phrase.
        while (pending.length && pending[0].time < now) pending.shift();
        if (pending.length) {
            const first = pending[0];
            step = first.step;
            nextTime = first.time;
            // Unsounded steps are replayed, so their intensity decisions are too.
            level = first.level;
            levelStep = first.levelStep;
            direction = first.direction;
            urgent = first.urgent;
            mixPulse = first.mixPulse;
            mixBright = first.mixBright;
            mixDrums = first.mixDrums;
            mixArp = first.mixArp;
            mixPad = first.mixPad;
            mixOstinato = first.mixOstinato;
            mixHeart = first.mixHeart;
            // ...and so are unsounded transition steps, including a queued switch.
            theme = first.theme;
            biomeId = first.biomeId;
            origin = first.origin;
            transition = first.transition;
        }
        requestStep = Math.min(requestStep, step);
        remaining = Math.max(0, nextTime - now);
        pending.length = 0;
        heldVoices.length = 0;
        // Strings/cello notes that have started (pads, the level-2 descant, and
        // a strings lead such as 'arches-de-lune') continue from their elapsed
        // point. A note starting exactly at `now` has not sounded: its step is
        // still pending and will be replayed. It must not also be held, or its
        // downbeat would play twice.
        if (!wasMuted)
            for (const voice of voices) {
                if (
                    !voice.silenced &&
                    (voice.continuation?.timbre === 'strings' || voice.continuation?.timbre === 'cello') &&
                    voice.at < now &&
                    voice.end !== undefined &&
                    voice.end > now
                ) {
                    heldVoices.push({ ...voice.continuation, elapsed: now - voice.at });
                }
            }
        paused = true;
        silenceVoices();
        setMix(false);
    }

    function resume() {
        if (!running || !paused) return;
        paused = false;
        nextTime = context.currentTime + remaining;
        setMix(true);
        marking = coda;
        if (!wasMuted)
            for (const voice of heldVoices) {
                play(voice.note, context.currentTime, voice.length, voice.timbre, voice.volume, voice.pan, voice);
            }
        marking = false;
        heldVoices.length = 0;
    }

    // Immediate switch for level selection before a run (menu): cuts every
    // voice and restarts at bar 1. Also cancels any transition in progress.
    function setBiome(id: string) {
        coda = false; // a resolved score starts over too
        silenceVoices();
        heldVoices.length = 0;
        pending.length = 0;
        biomeId = biomeOf(id);
        theme = THEMES[biomeId];
        wanted = { id: biomeId, bars: TRANSITION_BARS, onSwitch: null };
        transition = null;
        cueThin = 0;
        cueTempo = theme.tempo;
        // A new journey begins its own theme at the first bar. Intensity is
        // kept (layers are re-derived from the new chords); dwell and grace
        // counters keep their elapsed musical time.
        levelStep -= step;
        requestStep -= step;
        step = 0;
        origin = 0;
        nextTime = context.currentTime + 0.05;
        remaining = 0.05;
    }

    // Seamless in-run change of biome. Cheap and idempotent (safe every frame):
    // it only records the destination; the scheduler thins the current theme
    // to pads over `bars` bars (1-8, default 2), switches on a bar downbeat
    // and blooms the new theme with a tempo glide over the same span.
    // Intensity, mute, pause/resume and stop keep their usual meaning. A newer
    // request before the switch retargets the same downbeat; asking for the
    // running theme again cancels the switch and blooms back. `onSwitch(id,
    // audioTime)` runs when the switch downbeat is scheduled (about 0.17 s
    // ahead, for example to call `Sfx.setBiome`); a pause may replay it, so it
    // must be idempotent. When the score is not running, this is `setBiome`.
    function transitionTo(
        id: string,
        { bars = TRANSITION_BARS, onSwitch = null }: { bars?: number; onSwitch?: SwitchHook | null | undefined } = {}
    ) {
        const target = biomeOf(id);
        if (!running) {
            setBiome(target);
            try {
                onSwitch?.(target, context.currentTime);
            } catch {
                /* A caller's hook must never stop the score. */
            }
            return false;
        }
        const span = Math.min(
            MAX_TRANSITION_BARS,
            Math.max(1, Math.round(Number.isFinite(bars) ? bars : TRANSITION_BARS))
        );
        if (target !== wanted.id || span !== wanted.bars || onSwitch !== wanted.onSwitch) {
            wanted = { id: target, bars: span, onSwitch: typeof onSwitch === 'function' ? onSwitch : null };
        }
        return true;
    }

    function update(speed: number, airborne: boolean, muted: boolean) {
        if (!running || paused) return;
        if (muted && !wasMuted) silenceVoices();
        wasMuted = muted;
        if (coda) return; // the score has resolved: no further steps
        if (nextTime < context.currentTime - 0.2) nextTime = context.currentTime + 0.02;
        while (pending.length && pending[0].time < context.currentTime) pending.shift();
        while (nextTime < context.currentTime + 0.17) {
            const entry: PendingStep = {
                step,
                time: nextTime,
                level,
                levelStep,
                direction,
                urgent,
                mixPulse,
                mixBright,
                mixDrums,
                mixArp,
                mixPad,
                mixOstinato,
                mixHeart,
                theme,
                biomeId,
                origin,
                transition,
                sounding: theme,
                local: 0,
            };
            pending.push(entry);
            advanceTransition();
            advanceIntensity();
            const local = step - origin;
            entry.sounding = theme;
            entry.local = local;
            const event = scoreAt(theme, local, speed);
            const { bar, beat, chord, note, bassNote, rhythmNote, intensity, arpeggio, descant, fill } = event;
            const pulse = transition === null ? event.pulse : 60 / (cueTempo + intensity * 22) / 2;
            // Everything but the pads, cello, bass, harp offbeats and brush
            // thins out during a transition.
            const keep = 1 - cueThin;
            const full = keep > 0.999;
            lastPulse = pulse;
            if (!muted) {
                if (beat === 0) {
                    for (const [index, chordNote] of chord.slice(2).entries()) {
                        play(chordNote, nextTime, pulse * 7.2, 'strings', 0.014, (index - 1) * 0.55);
                    }
                    play(chord[0], nextTime, pulse * 5.5, 'cello', 0.018, -0.4);
                }
                if (beat % 2 === 0 || beat === 7) {
                    play(
                        bassNote,
                        nextTime,
                        pulse * 1.55,
                        'bass',
                        beat === 0 || beat === 4 ? BASS_DOWNBEAT : BASS_OFFBEAT,
                        -0.25
                    );
                }
                if (beat % 2 === 1) {
                    play(rhythmNote + (airborne ? 12 : 0), nextTime, pulse * 0.64, 'harp', 0.058, -0.38);
                }
                if (keep > 0.001) {
                    if (note !== null) {
                        play(
                            note,
                            nextTime,
                            pulse * (beat % 2 ? 0.85 : 1.4),
                            theme.lead,
                            (0.053 + intensity * 0.016) * keep * shape.lead * stormTarget.lead,
                            0.2
                        );
                    }
                    if ((beat === 3 || beat === 7) && intensity > 0.24) {
                        play(
                            chord[3] + 12,
                            nextTime,
                            pulse * 0.88,
                            theme.counter,
                            (0.024 + intensity * 0.012) * keep * shape.sparse * stormTarget.lead,
                            -0.35
                        );
                    }
                    if (beat === 0 || beat === 4) {
                        percussion(nextTime, 'timpani', (0.09 + intensity * 0.025) * keep);
                    }
                    if (beat % 2 === 1)
                        percussion(nextTime, 'shaker', (0.012 + intensity * 0.006) * keep * shape.sparse);
                }
                if (beat === 2 || beat === 6) percussion(nextTime, 'brush', 0.043 + intensity * 0.009);
                // The phrase-end flourish only plays in a settled score.
                if (full && bar % 8 === 7 && beat === 6) {
                    for (const [index, chordNote] of chord.slice(2).entries()) {
                        play(chordNote + 12, nextTime + index * 0.045, pulse * 2, 'horn', 0.025, (index - 1) * 0.35);
                    }
                }
                // Intensity layers: volumes carry the crossfade, so each note
                // keeps its own envelope and a change can never click. A full
                // weather mood (drizzle) lets the harp arpeggio in on its own.
                const pulseMix = mixPulse * keep;
                const arpeggioMix = (mixPulse > shape.arpeggio ? mixPulse : shape.arpeggio) * keep;
                const brightMix = mixBright * keep;
                if (arpeggioMix > 0.001 && arpeggio !== null) {
                    play(arpeggio, nextTime, pulse * 0.9, 'harp', 0.036 * arpeggioMix, 0.42);
                    if (pulseMix > 0.001) percussion(nextTime, 'shaker', 0.008 * pulseMix);
                }
                if (brightMix > 0.001) {
                    if (descant !== null)
                        play(descant, nextTime, pulse * 3.6, 'strings', DESCANT_VOLUME * brightMix, -0.5);
                    if (fill !== null)
                        play(
                            fill,
                            nextTime,
                            pulse * 0.8,
                            theme.counter,
                            0.028 * brightMix * shape.sparse * stormTarget.lead,
                            0.62
                        );
                }
                // Flow V4: the Flow layer (thinned by transitions like the
                // other layers) and the storm's tension (never thinned: the
                // threat does not wait for the music).
                const drums = mixDrums * keep;
                const arp = mixArp * keep;
                const pad = mixPad * keep;
                if (drums > 0.001) {
                    percussion(nextTime, 'hat', 0.02 * drums);
                    percussion(nextTime + pulse / 2, 'hat', 0.011 * drums);
                    if (flowTarget.thumps && (beat === 3 || beat === 6)) thump(nextTime, 0.085 * drums);
                }
                if (arp > 0.001) {
                    const [first, second] = FLOW_ARP[beat];
                    play(chord[first] + 12, nextTime, pulse * 0.42, 'pluck', 0.036 * arp, -FLOW_PLUCK_PAN);
                    play(chord[second] + 12, nextTime + pulse / 2, pulse * 0.42, 'pluck', 0.028 * arp, FLOW_PLUCK_PAN);
                }
                if (pad > 0.001 && beat === 0) {
                    for (let index = 0; index < 3; index++) {
                        play(
                            chord[index + 2] + 12,
                            nextTime,
                            pulse * 7.4,
                            'strings',
                            0.0145 * pad,
                            FLOW_PAD_PANS[index]
                        );
                    }
                }
                if (mixOstinato > 0.001) {
                    const accented = beat === 0 || beat === 3 || beat === 6;
                    play(chord[0], nextTime, pulse * 0.5, 'cello', (accented ? 0.026 : 0.014) * mixOstinato, -0.12);
                }
                if (mixHeart > 0.001 && (beat === 0 || beat === 4)) {
                    thump(nextTime, 0.11 * mixHeart, 70);
                    thump(nextTime + pulse * 0.62, 0.07 * mixHeart, 62);
                }
            }
            step++;
            nextTime += pulse;
        }
    }

    function accent() {
        if (!running || paused || wasMuted) return;
        const chord = theme.chords[Math.floor((step - origin) / 8) % theme.chords.length];
        const at = context.currentTime + 0.015;
        for (const [index, note] of chord.slice(2).entries())
            play(note + 12, at + index * 0.06, 0.75, 'horn', 0.035, (index - 1) * 0.3);
    }

    // Cheap and idempotent: safe to call every frame or HUD tick. Only records
    // the wish; the scheduler commits it on the next suitable beat or bar.
    function setIntensity(value: number) {
        const next = value >= 2 ? 2 : value >= 1 ? 1 : 0;
        if (next === requested) return;
        requested = next;
        requestStep = step;
        urgent = false;
    }

    // Short in-key reactions placed on the next scheduled eighth. No ducking:
    // they sit in the free upper register over the running score.
    function sting(kind: string) {
        if (kind !== 'comboBank' && kind !== 'wipeout' && kind !== 'flow') return false;
        if (kind === 'wipeout' && (requested !== 0 || level !== 0)) {
            // A fall calms the score at the next beat instead of after a bar's grace.
            if (requested !== 0) requestStep = step;
            requested = 0;
            urgent = level !== 0;
        }
        if (!running || paused || wasMuted) return false;
        const now = context.currentTime;
        if (now - lastSting < 0.3) return false;
        let at = nextTime;
        // The next unscheduled step: a queued switch there already belongs to the new theme.
        const switchTo =
            transition !== null && transition.to !== null && step === transition.switchStep ? transition.to : null;
        let atTheme = switchTo ?? theme;
        let atStep = switchTo ? 0 : step - origin;
        for (const entry of pending) {
            if (entry.time >= now + 0.012) {
                at = entry.time;
                atTheme = entry.sounding;
                atStep = entry.local;
                break;
            }
        }
        if (at < now + 0.012 || at > now + 0.3) at = now + 0.015;
        lastSting = now;
        const chord = atTheme.chords[Math.floor(atStep / 8) % atTheme.chords.length];
        const pulse = lastPulse;
        if (kind === 'flow') {
            // Flow V4: a rising pluck run through the chord (sixteenths), into
            // a held high string chord on the following beat.
            for (let index = 0; index < 5; index++) {
                play(
                    chord[index] + 12,
                    at + (index * pulse) / 2,
                    pulse * 0.45,
                    'pluck',
                    0.03 + index * 0.002,
                    -0.3 + index * 0.15
                );
            }
            for (let index = 0; index < 3; index++) {
                play(chord[index + 2] + 12, at + pulse * 2.5, pulse * 5, 'strings', 0.016, FLOW_PAD_PANS[index]);
            }
            play(chord[4], at + pulse * 2.5, pulse * 1.6, 'harp', 0.045, -0.15);
        } else if (kind === 'comboBank') {
            // Rising sixteenths through the chord, landing on a held fifth.
            const lift = stingLift(atTheme.counter, chord);
            for (let index = 1; index <= 3; index++) {
                play(
                    chord[index] + 12 + lift,
                    at + ((index - 1) * pulse) / 2,
                    pulse * 0.45,
                    atTheme.counter,
                    0.036,
                    -0.2 + index * 0.1
                );
            }
            play(chord[4] + 12 + lift, at + pulse * 1.5, pulse * 2.4, atTheme.counter, 0.042, 0.25);
            play(chord[4], at + pulse * 1.5, pulse * 1.6, 'harp', 0.045, -0.15);
        } else {
            // A soft descending sigh over the low root; the phrase keeps going.
            play(chord[0], at, pulse * 5, 'cello', 0.016, -0.2);
            for (let index = 0; index < 4; index++) {
                play(
                    chord[4 - index],
                    at + index * pulse,
                    pulse * 0.9,
                    'harp',
                    0.042 - index * 0.006,
                    0.3 - index * 0.15
                );
            }
        }
        return true;
    }

    // Gentle ending cue for the Voyage arrival. On the next free eighth it
    // plays the tonic of the theme heard there: held pads and cello root, a
    // rising harp through the chord and the lead on the upper tonic. Then the
    // scheduler stops (the phrase simply ends there) and a following stop()
    // lets the coda ring out (about 3 s) instead of cutting it. start(),
    // setBiome(), mute and dispose() still cut it. Once per run; false when
    // not running, paused, muted or already resolved.
    function resolve() {
        if (!running || paused || wasMuted || coda) return false;
        const now = context.currentTime;
        while (pending.length && pending[0].time < now) pending.shift();
        const switchTo =
            transition !== null && transition.to !== null && step === transition.switchStep ? transition.to : null;
        const home = switchTo ?? theme;
        const chord = home.chords[0];
        // The first unscheduled step, at most one eighth past the look-ahead.
        const pulse = lastPulse;
        let at = nextTime;
        if (at < now + 0.012 || at > now + 0.18 + pulse) at = now + 0.015;
        coda = true;
        marking = true;
        const hold = pulse * 14;
        for (const [index, note] of chord.slice(2).entries())
            play(note, at, hold, 'strings', 0.016, (index - 1) * 0.55);
        play(chord[0], at, hold, 'cello', 0.02, -0.4);
        play(chord[0] - 12, at, pulse * 4, 'bass', 0.09, -0.25);
        for (let index = 1; index <= 4; index++) {
            play(
                chord[index],
                at + (index - 1) * pulse,
                pulse * 2.4,
                'harp',
                0.046 - index * 0.004,
                -0.3 + index * 0.15
            );
        }
        play(chord[2] + 12, at + pulse * 4, pulse * 8, home.lead, 0.05, 0.2);
        marking = false;
        codaEnd = at + hold + 0.5;
        return true;
    }

    // Short dip of the whole score (R4) so a big SFX moment reads clearly:
    // `db` is clamped to -4...0, `hold` (s) to 0...2. The bus glides down in
    // about 0.1 s, holds, then comes back over about 0.75 s. The room and echo
    // sends sit after the bus, so tails dip with it and nothing is cut. An
    // overlapping duck keeps the deeper depth and the later end. A no-op
    // (false) when stopped, paused, muted or resolved; pause/resume/stop reset
    // the bus as before, so a duck can never stick.
    function duck(db = -3, hold = 0.4) {
        if (!running || paused || wasMuted || coda) return false;
        const depth = Number.isFinite(db) ? Math.max(DUCK_LIMITS.min, Math.min(0, db)) : 0;
        const span = Number.isFinite(hold) ? Math.max(0, Math.min(DUCK_LIMITS.hold, hold)) : 0;
        if (depth === 0) return false;
        const now = context.currentTime;
        const active = now < duckEnd + DUCK_LIMITS.release * 3;
        duckDepth = active ? Math.min(duckDepth, depth) : depth;
        duckEnd = active ? Math.max(duckEnd, now + span) : now + span;
        const param = bus.gain;
        // Hold the current value so a new automation never jumps.
        if (typeof param.cancelAndHoldAtTime === 'function') param.cancelAndHoldAtTime(now);
        else {
            param.cancelScheduledValues(now);
            param.setValueAtTime(param.value, now);
        }
        param.setTargetAtTime(BUS_LEVEL * 10 ** (duckDepth / 20), now, DUCK_LIMITS.attack);
        param.setTargetAtTime(BUS_LEVEL, duckEnd, DUCK_LIMITS.release);
        return true;
    }

    function getIntensity() {
        return level;
    }

    // Scheduler view of a transition (about 0.17 s ahead of what is heard),
    // or null. `phase` is 'thin' until the switch downbeat, then 'bloom'.
    function getTransition() {
        if (transition === null) return null;
        const thinning = transition.to !== null && step <= transition.switchStep;
        return {
            to: thinning ? transition.toId : biomeId,
            phase: thinning ? 'thin' : 'bloom',
            thin: cueThin,
            tempo: cueTempo,
            stepsToSwitch: thinning ? transition.switchStep - step : 0,
        };
    }

    // The theme being scheduled (it changes on the switch downbeat).
    function getBiome() {
        return biomeId;
    }

    // Weather-linked mood (R3, living-world § 2). Values are clamped to 0-1;
    // 0.5/0.5 is neutral (the arrangement is unchanged). Cheap and idempotent:
    // safe every frame. See moodShape for what each axis does. Note volumes
    // follow from the next scheduled step; the tone low-pass and the room
    // glide slowly (about a second), never while paused or stopped.
    function setMood({
        brightness = mood.brightness,
        density = mood.density,
    }: { brightness?: number; density?: number } = {}) {
        const nextBrightness = Number.isFinite(brightness) ? clamp01(brightness) : mood.brightness;
        const nextDensity = Number.isFinite(density) ? clamp01(density) : mood.density;
        if (nextBrightness === mood.brightness && nextDensity === mood.density) return;
        mood.brightness = nextBrightness;
        mood.density = nextDensity;
        moodShape(nextBrightness, nextDensity, shape);
        const now = context.currentTime;
        applyTone(now, 0.9);
        if (running && !paused) roomWet.gain.setTargetAtTime(shape.room, now, 1.2);
    }

    // The tone low-pass follows the darker of the weather mood and the storm.
    function applyTone(now: number, tau: number) {
        const target = Math.min(toneOpen, shape.tone, stormTarget.tone);
        if (toneFilter || target < toneOpen) tone().frequency.setTargetAtTime(target, now, tau);
    }

    // Flow V4: Flow mode layer, 0 (off) or 1..3 (FLOW_LEVELS), gentle for
    // Voyage. Cheap and idempotent (safe every frame): it only sets targets;
    // the scheduler glides each tier in on the grid and out over a bar.
    function setFlow(value: number, gentle = false) {
        const depth = Number.isFinite(value) ? Math.max(0, Math.min(FLOW_LEVELS, Math.floor(value))) : 0;
        if (depth === flowTarget.level && (gentle === true) === flowTarget.gentle) return;
        flowShape(depth, gentle === true, flowTarget);
    }

    // Flow V4: storm pressure (danger 0..1, tension 0..2). Idempotent; the
    // tone glides (0.5 s), note volumes follow from the next scheduled step.
    function setStorm(danger: number, tension = 0) {
        const d = Number.isFinite(danger) ? Math.max(0, Math.min(1, danger)) : 0;
        const tensionLevel = Number.isFinite(tension) ? Math.max(0, Math.min(2, Math.floor(tension))) : 0;
        if (d === stormTarget.danger && tensionLevel === stormTarget.ostinato + stormTarget.heartbeat) return;
        const before = stormTarget.tone;
        stormShape(d, tensionLevel, stormTarget);
        if (stormTarget.tone !== before) applyTone(context.currentTime, 0.5);
    }

    function getFlow() {
        return { level: flowTarget.level, drums: mixDrums, arp: mixArp, pad: mixPad };
    }

    function getStorm() {
        return { danger: stormTarget.danger, tone: stormTarget.tone, ostinato: mixOstinato, heartbeat: mixHeart };
    }

    function getMood() {
        return { ...mood };
    }

    function stop() {
        // Right after resolve(), the coda (and the room/echo tail) rings out.
        const ringing = coda && codaEnd > context.currentTime;
        coda = false;
        running = false;
        paused = false;
        pending.length = 0;
        heldVoices.length = 0;
        silenceVoices(ringing);
        if (!ringing) setMix(false);
        // A transition cut short by the end of a run still arrives: the next
        // start() plays the destination from its first bar.
        biomeId = wanted.id;
        theme = THEMES[biomeId];
        transition = null;
        origin = 0;
        cueThin = 0;
        cueTempo = theme.tempo;
    }

    function dispose() {
        coda = false;
        stop();
        samples.dispose();
        // onended owns disconnection, including shared synth filters and panners.
        bus.disconnect();
        compressor.disconnect();
        toneFilter?.disconnect();
        delay.disconnect();
        feedback.disconnect();
        wet.disconnect();
        room.disconnect();
        roomWet.disconnect();
    }

    return {
        start,
        pause,
        resume,
        setBiome,
        transitionTo,
        update,
        accent,
        setIntensity,
        sting,
        resolve,
        duck,
        getIntensity,
        getTransition,
        getBiome,
        setMood,
        getMood,
        setFlow,
        getFlow,
        setStorm,
        getStorm,
        stop,
        dispose,
    };
}
