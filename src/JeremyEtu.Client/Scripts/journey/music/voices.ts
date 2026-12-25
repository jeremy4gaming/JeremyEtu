// The voices of the score. Each note is a recording or, without one, a few oscillators; it ends by itself, and its nodes
// leave the graph with it.
import { hz } from '../../shared/math.ts';
import { PERCUSSION, SYNTH, type Percussion, type Timbre } from './instruments.ts';
import type { MixBus } from './mix-bus.ts';
import { nearestSample, type Sample, type SampleBank } from './samples.ts';

/** Times are in seconds, on the audio clock. */
export interface Note {
    timbre: Timbre;
    note: number;
    at: number;
    length: number;
    volume: number;
    pan: number;
}
/** A long note cut by a pause, to be taken up again from where it was. */
export interface HeldNote extends Note {
    elapsed: number;
    sample: Sample | null;
}

interface Voice {
    readonly sources: readonly AudioScheduledSourceNode[];
    readonly gain: AudioParam;
    readonly at: number;
    readonly end: number;
    /** A bowed note: the others are too short for a pause to hold them. */
    readonly bowed?: HeldNote;
    cut?: boolean;
}

interface Envelope {
    attack: number;
    peak: number;
    /** Where the level is when the release starts. Null for a plucked string, which fades from its peak. */
    settled: number | null;
    length: number;
    release: number;
    fade: 'linear' | 'exponential';
}

/** An exponential ramp never reaches 0. */
const SILENCE = 0.0001;

const isBowed = (timbre: Timbre) => timbre === 'strings' || timbre === 'cello';

/** A recording has its own attack and its own end: these ones only avoid a click. */
function recordedEnvelope({ timbre, length, volume }: Note, duration: number): Envelope {
    const release = timbre === 'harp' ? 0.16 : 0.13;
    const heard = Math.min(length, Math.max(0.03, duration - release - 0.04));
    return {
        attack: Math.min(isBowed(timbre) ? 0.055 : 0.012, heard * 0.4),
        peak: volume * 1.7,
        settled: volume * 1.25,
        length: heard,
        release,
        fade: 'linear',
    };
}

function synthEnvelope({ timbre, length, volume }: Note): Envelope {
    const { attack, release } = SYNTH[timbre];
    return {
        attack: Math.min(attack, length * 0.4),
        peak: volume,
        settled: timbre === 'harp' ? null : volume * 0.8,
        length,
        release,
        fade: 'exponential',
    };
}

function fadeOut(gain: AudioParam, { fade }: Envelope, at: number) {
    if (fade === 'linear') gain.linearRampToValueAtTime(0, at);
    else gain.exponentialRampToValueAtTime(SILENCE, at);
}

function attackNote(gain: AudioParam, envelope: Envelope, at: number) {
    const { attack, peak, settled, length, release } = envelope;
    gain.setValueAtTime(SILENCE, at);
    gain.linearRampToValueAtTime(peak, at + attack);
    if (settled !== null) gain.setValueAtTime(settled, at + length);
    fadeOut(gain, envelope, at + length + release);
}

/** The note fades in at the level where it was, instead of attacking again. */
function pickUpNote(gain: AudioParam, envelope: Envelope, at: number, elapsed: number) {
    const { attack, peak, settled, length, release } = envelope;
    const begun = at - elapsed;
    const back = elapsed + Math.min(0.025, (length + release - elapsed) / 2);
    gain.setValueAtTime(0, at);
    gain.linearRampToValueAtTime(levelAt(envelope, back), begun + back);
    if (back < attack) gain.linearRampToValueAtTime(peak, begun + attack);
    if (back < length && settled !== null) gain.setValueAtTime(settled, begun + length);
    fadeOut(gain, envelope, begun + length + release);
}

function levelAt({ attack, peak, settled, length, release, fade }: Envelope, time: number) {
    if (time < attack) return SILENCE + ((peak - SILENCE) * time) / attack;
    if (time < length) return peak;
    const from = settled ?? peak;
    const released = (time - length) / release;
    return fade === 'linear' ? from * (1 - released) : from * (SILENCE / from) ** released;
}

export type Voices = ReturnType<typeof createVoices>;

export function createVoices(context: AudioContext, bus: MixBus, samples: SampleBank) {
    const live = new Set<Voice>();

    /** The sources of a voice stop together: the first to end takes the others away. */
    function follow(voice: Voice, nodes: readonly AudioNode[]) {
        live.add(voice);
        for (const source of voice.sources)
            source.onended = () => {
                if (!live.delete(voice)) return;
                for (const node of [...voice.sources, ...nodes]) node.disconnect();
            };
    }

    function recording({ note, at }: Note, sample: Sample, elapsed: number, end: number, output: AudioNode) {
        const source = context.createBufferSource();
        source.buffer = sample.buffer;
        source.playbackRate.value = rateOf(note, sample);
        source.connect(output);
        source.start(at, elapsed * source.playbackRate.value);
        source.stop(end + 0.01);
        return { sources: [source], nodes: [] };
    }

    function oscillators({ timbre, note, at }: Note, end: number, output: AudioNode) {
        const { wave, cutoff, partials } = SYNTH[timbre];
        const filter = context.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = cutoff;
        filter.connect(output);
        const nodes: AudioNode[] = [filter];
        const sources = partials.map(([multiple, amount]) => {
            const oscillator = context.createOscillator();
            const partial = context.createGain();
            oscillator.type = wave;
            oscillator.frequency.setValueAtTime(hz(note) * multiple, at);
            partial.gain.value = amount;
            oscillator.connect(partial).connect(filter);
            nodes.push(partial);
            oscillator.start(at);
            oscillator.stop(end + 0.03);
            return oscillator;
        });
        return { sources, nodes };
    }

    function sound(note: Note, sample: Sample | null, elapsed: number) {
        const envelope = sample
            ? recordedEnvelope(note, sample.buffer.duration / rateOf(note.note, sample))
            : synthEnvelope(note);
        const end = note.at - elapsed + envelope.length + envelope.release;
        const gain = context.createGain();
        const stereo = context.createStereoPanner();
        stereo.pan.value = note.pan;
        if (elapsed > 0) pickUpNote(gain.gain, envelope, note.at, elapsed);
        else attackNote(gain.gain, envelope, note.at);
        gain.connect(stereo).connect(bus.input);
        const { sources, nodes } = sample ? recording(note, sample, elapsed, end, gain) : oscillators(note, end, gain);
        const bowed = isBowed(note.timbre) && { bowed: { ...note, elapsed, sample } };
        follow({ sources, gain: gain.gain, at: note.at, end, ...bowed }, [...nodes, gain, stereo]);
    }

    const play = (note: Note) => sound(note, nearestSample(note.timbre, note.note, samples), 0);

    /** With the same instrument, even if its recording has come during the pause. */
    const pickUp = ({ elapsed, sample, ...note }: HeldNote) =>
        sound({ ...note, at: context.currentTime }, sample, elapsed);

    /** The long notes that are heard now. One that starts right now is not: its step is still to be played. */
    function sounding(): HeldNote[] {
        const now = context.currentTime;
        return [...live].flatMap(({ bowed, cut, at, end }) =>
            bowed && !cut && at < now && end > now ? { ...bowed, elapsed: bowed.elapsed + now - at } : []
        );
    }

    /** Cuts the voices themselves, not only their bus: a note to come would be heard after a quick resume. */
    function silence() {
        const now = context.currentTime;
        for (const voice of live) {
            const { sources, gain, at } = voice;
            voice.cut = true;
            gain.cancelScheduledValues(now);
            gain.setValueAtTime(at > now ? 0 : gain.value, now);
            if (at <= now) gain.linearRampToValueAtTime(0, now + 0.025);
            for (const source of sources) source.stop(Math.max(at + 0.001, now + 0.03));
        }
    }

    function percussion(kind: Percussion, at: number, volume: number) {
        const { type, cutoff, length } = PERCUSSION[kind];
        const source = context.createBufferSource();
        source.buffer = bus.noise;
        const filter = context.createBiquadFilter();
        filter.type = type;
        filter.frequency.value = cutoff;
        const gain = context.createGain();
        gain.gain.setValueAtTime(volume, at);
        gain.gain.exponentialRampToValueAtTime(SILENCE, at + length);
        source.connect(filter).connect(gain).connect(bus.input);
        source.start(at);
        source.stop(at + length + 0.01);
        follow({ sources: [source], gain: gain.gain, at, end: at + length }, [filter, gain]);
        if (kind === 'timpani') play({ timbre: 'bass', note: 33, at, length: 0.14, volume: volume * 0.8, pan: 0 });
    }

    /** A low thud, whose pitch falls from `from` hertz: under the notes, so never out of key. */
    function thump(at: number, volume: number, from: number) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(from, at);
        oscillator.frequency.exponentialRampToValueAtTime(45, at + 0.13);
        gain.gain.setValueAtTime(SILENCE, at);
        gain.gain.linearRampToValueAtTime(volume, at + 0.004);
        gain.gain.exponentialRampToValueAtTime(SILENCE, at + 0.2);
        oscillator.connect(gain).connect(bus.input);
        oscillator.start(at);
        oscillator.stop(at + 0.22);
        follow({ sources: [oscillator], gain: gain.gain, at, end: at + 0.2 }, [gain]);
    }

    return { play, pickUp, percussion, thump, sounding, silence };
}

const rateOf = (note: number, { root }: Sample) => 2 ** ((note - root) / 12);
