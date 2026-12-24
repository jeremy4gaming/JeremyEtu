import { nearestSample } from '../instrument-samples.ts';
import type { MixGraph } from './mix-bus.ts';
import { PERCUSSION, SYNTH, midi, sampledAttack, sampledRelease } from './instruments.ts';
import type { Continuation, HeldVoice, Percussion, Sample, SampleBank, Timbre, Voice } from './types.ts';

// Members typed as function properties, so that they can be destructured.
export interface VoiceBank {
    live: Set<Voice>;
    setMarking: (value: boolean) => void;
    track: (
        sources: (AudioBufferSourceNode | OscillatorNode)[],
        gain: AudioParam,
        nodes: AudioNode[],
        at: number,
        end?: number,
        continuation?: Continuation
    ) => void;
    silence: (keepCoda?: boolean) => void;
    play: (
        note: number,
        at: number,
        length: number,
        timbre: Timbre,
        volume: number,
        pan?: number,
        resumed?: HeldVoice | null
    ) => void;
    percussion: (at: number, kind: Percussion, volume: number) => void;
    thump: (at: number, volume: number, from?: number) => void;
}

interface Strike {
    note: number;
    at: number;
    length: number;
    timbre: Timbre;
    volume: number;
    pan: number;
    elapsed: number;
    resumed: boolean;
    continuation: Continuation;
}

export function createVoiceBank(context: AudioContext, graph: MixGraph, samples: SampleBank): VoiceBank {
    const { bus, noiseBuffer } = graph;
    const live = new Set<Voice>();
    let marking = false;

    // Silence *each* scheduled voice, not just the bus: a future attack must
    // not wake up after a quick resume and play on top of the new phrase.
    // `keepCoda` spares the arrival coda (used by stop() right after resolve()).
    function silence(keepCoda = false) {
        const now = context.currentTime;
        for (const voice of live) {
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
        live.add(voice);
        let left = sources.length;
        for (const source of sources) {
            source.onended = () => {
                source.disconnect();
                if (--left === 0) {
                    live.delete(voice);
                    for (const node of nodes) node.disconnect();
                }
            };
        }
    }

    function playSampled(
        { note, at, length, timbre, volume, pan, elapsed, resumed, continuation }: Strike,
        sample: Sample
    ) {
        const source = context.createBufferSource();
        const envelope = context.createGain();
        const stereo = context.createStereoPanner();
        source.buffer = sample.buffer;
        source.playbackRate.value = 2 ** ((note - sample.root) / 12);
        stereo.pan.value = pan;
        const attack = sampledAttack(timbre);
        const release = sampledRelease(timbre);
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
    }

    function playSynth({ note, at, length, timbre, volume, pan, elapsed, resumed, continuation }: Strike) {
        const { wave, cutoff, attack, release, harmonics } = SYNTH[timbre];
        const envelope = context.createGain();
        const filter = context.createBiquadFilter();
        const stereo = context.createStereoPanner();
        filter.type = 'lowpass';
        filter.frequency.value = cutoff;
        stereo.pan.value = pan;
        filter.connect(envelope).connect(stereo).connect(bus);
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
        const oscillators: OscillatorNode[] = [];
        const partials: GainNode[] = [];
        for (const [multiple, amount] of harmonics) {
            const oscillator = context.createOscillator();
            const partial = context.createGain();
            oscillator.type = wave;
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

    function play(
        note: number,
        at: number,
        length: number,
        timbre: Timbre,
        volume: number,
        pan = 0,
        resumed: HeldVoice | null = null
    ) {
        // Keep the same arrangement while the recordings load, then switch
        // voices independently to real instrumental attacks and body.
        // A resumed sustain keeps the same instrument even if samples finish
        // decoding during the pause. Its source starts at the elapsed offset,
        // while its envelope fades in at the *current* level, not a new attack.
        const sample = resumed ? resumed.sample : nearestSample(timbre, note, samples.bank);
        const elapsed = resumed?.elapsed ?? 0;
        const continuation: Continuation = { note, length, timbre, volume, pan, sample };
        const strike: Strike = {
            note,
            at,
            length,
            timbre,
            volume,
            pan,
            elapsed,
            resumed: resumed !== null,
            continuation,
        };
        if (sample) playSampled(strike, sample);
        else playSynth(strike);
    }

    function percussion(at: number, kind: Percussion, volume: number) {
        const { type, cutoff, length } = PERCUSSION[kind];
        const source = context.createBufferSource();
        source.buffer = noiseBuffer;
        const filter = context.createBiquadFilter();
        filter.type = type;
        filter.frequency.value = cutoff;
        const gain = context.createGain();
        gain.gain.setValueAtTime(volume, at);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
        source.connect(filter).connect(gain).connect(bus);
        track([source], gain.gain, [filter, gain], at);
        source.start(at);
        source.stop(at + length + 0.01);
        if (kind === 'timpani') play(33, at, 0.14, 'bass', volume * 0.8);
    }

    // A short low sine thump (kit kick / heartbeat), pitch falling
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

    return {
        live,
        setMarking(value: boolean) {
            marking = value;
        },
        track,
        silence,
        play,
        percussion,
        thump,
    };
}
