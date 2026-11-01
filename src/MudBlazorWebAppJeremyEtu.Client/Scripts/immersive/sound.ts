// Son Immersive : graphe Web Audio, effets sonores et planificateur musical.
// Le jeu fournit l'état audio (activation, volumes, battement courant) ; ce module joue les sons.

import { AudioEngine } from './audio-engine.ts';
import type { AudioSettings } from './audio-engine.ts';
import { getChordProgression, noteFrequency } from './util.ts';

export type AudioMix = AudioSettings & { beat: number; nextBeatTime?: number };
export type AudioProfile = {
    tempo: number;
    waveform: string;
    bass: number;
    scale: number[];
    melody: number[];
    chord: number[];
    beat: string;
};
export type Groove = {
    kick: string;
    snare: string;
    density: number;
    bassGain: number;
    leadGain: number;
    chordGain: number;
    arpGain: number;
    swing: number;
    filter: number;
    spread: number;
    dropLift: number;
};
export type ToneOptions = {
    detune?: number;
    attack?: number;
    filterFrequency?: number;
    filterType?: string;
    filterEndFrequency?: number;
    q?: number;
    pan?: number;
    spread?: number;
};

const audioEngine = new AudioEngine();
let mix: AudioMix | null = null;

function requireMix(): AudioMix {
    if (!mix) {
        throw new Error('Audio mix is not bound.');
    }
    return mix;
}

function isOscillatorType(value: unknown): value is OscillatorType {
    return value === 'sine' || value === 'square' || value === 'sawtooth' || value === 'triangle' || value === 'custom';
}

function isFilterType(value: unknown): value is BiquadFilterType {
    return (
        value === 'lowpass' ||
        value === 'highpass' ||
        value === 'bandpass' ||
        value === 'lowshelf' ||
        value === 'highshelf' ||
        value === 'peaking' ||
        value === 'notch' ||
        value === 'allpass'
    );
}

// Seconds on the audio clock; NaN while no context exists (playTone then falls back to its own clock).
function contextTime() {
    return audioEngine.context?.currentTime ?? NaN;
}

export function bindAudioMix(audio: AudioMix) {
    mix = audio;
}

export function prepareAudio(route: 'music' | 'sfx') {
    audioEngine.routingBus = route;
    return ensureAudio();
}

export function applyAudioMix() {
    audioEngine.applyMix(requireMix());
}

export async function closeAudio() {
    await audioEngine.close();
}

function ensureAudio() {
    return audioEngine.ensure(requireMix());
}

function getAudioDestination() {
    return audioEngine.destination();
}

function playTone(frequency: number, duration = 0.12, type = 'sine', gain = 0.08, when = 0, options: ToneOptions = {}) {
    const context = ensureAudio();
    const destination = getAudioDestination();
    if (!context || !destination) {
        return;
    }

    const start = when || context.currentTime;
    const oscillator = context.createOscillator();
    const envelope = context.createGain();
    if (isOscillatorType(type)) {
        oscillator.type = type;
    }
    oscillator.frequency.setValueAtTime(frequency, start);
    if (options.detune) {
        oscillator.detune.setValueAtTime(options.detune, start);
    }

    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(gain, start + (options.attack ?? 0.015));
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    let output: AudioNode = envelope;
    if (options.filterFrequency) {
        const filter = context.createBiquadFilter();
        const filterType = options.filterType || 'lowpass';
        if (isFilterType(filterType)) {
            filter.type = filterType;
        }
        filter.frequency.setValueAtTime(options.filterFrequency, start);
        if (options.filterEndFrequency) {
            filter.frequency.exponentialRampToValueAtTime(Math.max(20, options.filterEndFrequency), start + duration);
        }
        filter.Q.value = options.q ?? 0.8;
        envelope.connect(filter);
        output = filter;
    }

    if (typeof options.pan === 'number' && context.createStereoPanner) {
        const panner = context.createStereoPanner();
        panner.pan.setValueAtTime(options.pan, start);
        output.connect(panner);
        output = panner;
    }

    oscillator.connect(envelope);
    output.connect(destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
}

function playLayeredTone(
    frequency: number,
    duration: number,
    type: string,
    gain: number,
    when: number,
    options: ToneOptions = {}
) {
    playTone(frequency, duration, type, gain, when, options);
    if (options.spread) {
        playTone(frequency, duration * 0.94, type, gain * 0.42, when + 0.006, {
            ...options,
            detune: (options.detune || 0) - options.spread,
            pan: -0.18,
        });
        playTone(frequency, duration * 0.98, type, gain * 0.38, when + 0.01, {
            ...options,
            detune: (options.detune || 0) + options.spread,
            pan: 0.18,
        });
    }
}

function playPluck(frequency: number, when: number, gain: number, type = 'sawtooth', pan = 0, filter = 3400) {
    playLayeredTone(frequency, 0.11, type, gain, when, {
        attack: 0.004,
        filterFrequency: filter,
        filterEndFrequency: filter * 0.38,
        q: 1.4,
        spread: 9,
        pan,
    });
}

function playSidechainChord(
    root: number,
    chord: number[],
    transpose: number,
    start: number,
    step: number,
    groove: Groove,
    waveform = 'sawtooth'
) {
    chord.forEach((note, index) => {
        const pan = [-0.24, 0.08, 0.28][index % 3];
        const duck = index === 0 ? 0.18 : 0.12;
        playLayeredTone(
            noteFrequency(root, note + transpose),
            step * 1.15,
            waveform,
            groove.chordGain * 1.35,
            start + step * 0.72 + index * 0.01,
            {
                attack: 0.012,
                filterFrequency: groove.filter * 1.4,
                filterEndFrequency: groove.filter * 0.72,
                q: 0.9,
                spread: groove.spread + 4,
                pan,
            }
        );
        playLayeredTone(
            noteFrequency(root, note + transpose),
            step * 0.9,
            'triangle',
            groove.chordGain * 0.62,
            start + step * 2.55 + duck,
            {
                attack: 0.015,
                filterFrequency: groove.filter,
                filterEndFrequency: groove.filter * 0.52,
                spread: groove.spread,
                pan: -pan * 0.7,
            }
        );
    });
}

function playNoise(duration = 0.08, gain = 0.05, when = 0, filterType: BiquadFilterType = 'highpass', frequency = 900) {
    const context = ensureAudio();
    const destination = getAudioDestination();
    if (!context || !destination) {
        return;
    }

    const start = when || context.currentTime;
    const buffer = context.createBuffer(1, Math.max(1, context.sampleRate * duration), context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < data.length; index += 1) {
        data[index] = Math.random() * 2 - 1;
    }

    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const envelope = context.createGain();
    source.buffer = buffer;
    filter.type = filterType;
    filter.frequency.value = frequency;
    envelope.gain.setValueAtTime(gain, start);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(destination);
    source.start(start);
    source.stop(start + duration);
}

function playPercussion(kind: string, when = 0) {
    const context = ensureAudio();
    const destination = getAudioDestination();
    if (!context || !destination) {
        return;
    }

    const start = when || context.currentTime;
    if (kind === 'kick') {
        const oscillator = context.createOscillator();
        const envelope = context.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(120, start);
        oscillator.frequency.exponentialRampToValueAtTime(44, start + 0.12);
        envelope.gain.setValueAtTime(0.09, start);
        envelope.gain.exponentialRampToValueAtTime(0.0001, start + 0.14);
        oscillator.connect(envelope);
        envelope.connect(destination);
        oscillator.start(start);
        oscillator.stop(start + 0.16);
        return;
    }

    if (kind === 'deepKick') {
        const oscillator = context.createOscillator();
        const envelope = context.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(150, start);
        oscillator.frequency.exponentialRampToValueAtTime(38, start + 0.18);
        envelope.gain.setValueAtTime(0.12, start);
        envelope.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
        oscillator.connect(envelope);
        envelope.connect(destination);
        oscillator.start(start);
        oscillator.stop(start + 0.24);
        playNoise(0.025, 0.018, start, 'lowpass', 180);
        return;
    }

    if (kind === 'hat') {
        playNoise(0.035, 0.018, start, 'highpass', 5200);
        return;
    }

    if (kind === 'openHat') {
        playNoise(0.11, 0.018, start, 'highpass', 4200);
        return;
    }

    if (kind === 'clap') {
        playNoise(0.045, 0.022, start, 'bandpass', 1700);
        playNoise(0.055, 0.018, start + 0.018, 'bandpass', 1900);
        return;
    }

    if (kind === 'impact') {
        playNoise(0.18, 0.036, start, 'lowpass', 520);
        playNoise(0.08, 0.024, start, 'bandpass', 2100);
        playTone(58, 0.22, 'sine', 0.06, start, { attack: 0.003, filterFrequency: 220, filterType: 'lowpass' });
        return;
    }

    playNoise(0.075, 0.034, start, 'bandpass', 1300);
}

export function playSfx(kind: string, profile: AudioProfile) {
    audioEngine.routingBus = 'sfx';
    const root = profile.bass;
    switch (kind) {
        case 'start':
            playTone(noteFrequency(root, 12), 0.12, profile.waveform, 0.1);
            playTone(noteFrequency(root, 19), 0.18, profile.waveform, 0.08, contextTime() + 0.08);
            break;
        case 'jump':
            playTone(noteFrequency(root, 12), 0.11, 'triangle', 0.08);
            playTone(noteFrequency(root, 19), 0.09, 'sine', 0.05, contextTime() + 0.04);
            break;
        case 'pad':
            playTone(noteFrequency(root, 7), 0.16, 'square', 0.09);
            playTone(noteFrequency(root, 19), 0.22, 'sine', 0.07, contextTime() + 0.05);
            break;
        case 'ring':
            playTone(noteFrequency(root, 16), 0.08, 'sine', 0.09);
            playTone(noteFrequency(root, 24), 0.14, 'sine', 0.06, contextTime() + 0.06);
            break;
        case 'coin':
            playTone(noteFrequency(root, 24), 0.07, 'triangle', 0.08);
            playTone(noteFrequency(root, 28), 0.11, 'triangle', 0.05, contextTime() + 0.05);
            break;
        case 'bigCoin':
            playTone(noteFrequency(root, 19), 0.1, 'triangle', 0.1);
            playTone(noteFrequency(root, 24), 0.14, 'sine', 0.08, contextTime() + 0.05);
            playTone(noteFrequency(root, 31), 0.18, 'triangle', 0.06, contextTime() + 0.11);
            break;
        case 'portal':
            playTone(noteFrequency(root, 5), 0.2, 'sawtooth', 0.07);
            playTone(noteFrequency(root, 17), 0.18, 'sine', 0.06, contextTime() + 0.09);
            break;
        case 'death':
            playTone(noteFrequency(root, 5), 0.22, 'sawtooth', 0.1);
            playTone(noteFrequency(root, -5), 0.32, 'square', 0.07, contextTime() + 0.08);
            playNoise(0.18, 0.06);
            break;
        case 'win':
            [12, 16, 19, 24].forEach((note, index) =>
                playTone(
                    noteFrequency(root, note),
                    0.18,
                    'triangle',
                    0.08,
                    (audioEngine.context?.currentTime || 0) + index * 0.09
                )
            );
            playNoise(0.24, 0.035, (audioEngine.context?.currentTime || 0) + 0.18);
            break;
    }
}

export function scheduleMusicBeat(profile: AudioProfile) {
    audioEngine.routingBus = 'music';
    const context = ensureAudio();
    if (!context) {
        return;
    }

    const mixState = requireMix();
    const beat = mixState.beat;
    const beatDuration = 60 / profile.tempo;
    const start = Math.max(context.currentTime + 0.04, mixState.nextBeatTime || 0);
    const step = beatDuration / 4;
    const barBeat = beat % 16;
    const phrase = Math.floor(beat / 16) % 4;
    const sectionBeat = beat % 64;
    const groove = getGrooveSettings(profile.beat);

    scheduleDrums(groove, barBeat, sectionBeat, start, step);
    scheduleBassLine(profile, groove, barBeat, phrase, sectionBeat, start, step);
    scheduleHarmony(profile, groove, barBeat, phrase, sectionBeat, start, step);
    scheduleLead(profile, groove, barBeat, phrase, sectionBeat, start, step);
    scheduleArpeggio(profile, groove, barBeat, phrase, sectionBeat, start, step);
    scheduleEarCandy(profile, groove, barBeat, phrase, sectionBeat, start, step);

    mixState.beat += 1;
    mixState.nextBeatTime = start + beatDuration;
}

function getGrooveSettings(beat: string): Groove {
    switch (beat) {
        case 'soft':
            return {
                kick: 'kick',
                snare: 'clap',
                density: 0.62,
                bassGain: 0.036,
                leadGain: 0.034,
                chordGain: 0.017,
                arpGain: 0.025,
                swing: 0.018,
                filter: 2100,
                spread: 5,
                dropLift: 1.04,
            };
        case 'sparkle':
            return {
                kick: 'kick',
                snare: 'snare',
                density: 0.84,
                bassGain: 0.042,
                leadGain: 0.041,
                chordGain: 0.019,
                arpGain: 0.032,
                swing: 0.012,
                filter: 3000,
                spread: 9,
                dropLift: 1.08,
            };
        case 'warm':
            return {
                kick: 'kick',
                snare: 'clap',
                density: 0.72,
                bassGain: 0.04,
                leadGain: 0.037,
                chordGain: 0.021,
                arpGain: 0.028,
                swing: 0.018,
                filter: 2500,
                spread: 7,
                dropLift: 1.06,
            };
        case 'rolling':
            return {
                kick: 'kick',
                snare: 'snare',
                density: 0.9,
                bassGain: 0.047,
                leadGain: 0.041,
                chordGain: 0.019,
                arpGain: 0.032,
                swing: 0.01,
                filter: 2850,
                spread: 10,
                dropLift: 1.1,
            };
        case 'drive':
            return {
                kick: 'deepKick',
                snare: 'snare',
                density: 1,
                bassGain: 0.058,
                leadGain: 0.048,
                chordGain: 0.019,
                arpGain: 0.037,
                swing: 0.006,
                filter: 3800,
                spread: 12,
                dropLift: 1.18,
            };
        default:
            return {
                kick: 'kick',
                snare: 'snare',
                density: 0.94,
                bassGain: 0.05,
                leadGain: 0.045,
                chordGain: 0.019,
                arpGain: 0.035,
                swing: 0.012,
                filter: 3400,
                spread: 11,
                dropLift: 1.14,
            };
    }
}

function scheduleDrums(groove: Groove, barBeat: number, sectionBeat: number, start: number, step: number) {
    const isDrop = sectionBeat >= 32;
    const isBuild = sectionBeat >= 24 && sectionBeat < 32;
    if (barBeat % 4 === 0 || (groove.density > 0.95 && barBeat % 8 === 6)) {
        playPercussion(groove.kick, start);
    }
    if (isDrop && barBeat % 4 === 2 && groove.density > 0.88) {
        playPercussion(groove.kick, start + step * 1.9);
    }
    if (barBeat % 8 === 4 || (groove.density > 0.9 && barBeat % 16 === 14)) {
        playPercussion(groove.snare, start + step * 0.1);
    }
    if (barBeat % 2 === 1 || groove.density > 0.85) {
        playPercussion('hat', start + step * (barBeat % 2 === 0 ? 2 : 1.45));
    }
    if (isBuild && barBeat >= 8) {
        playPercussion('hat', start + step * 0.9);
        playPercussion('hat', start + step * 2.45);
    }
    if (barBeat % 8 === 7 && groove.density > 0.65) {
        playPercussion('openHat', start + step * 2.6);
    }
    if (sectionBeat === 32 || sectionBeat === 48) {
        playPercussion('impact', start);
    }
}

function scheduleBassLine(
    profile: AudioProfile,
    groove: Groove,
    barBeat: number,
    phrase: number,
    sectionBeat: number,
    start: number,
    step: number
) {
    const isDrop = sectionBeat >= 32;
    const progression = getChordProgression(phrase);
    const transpose = progression[Math.floor(barBeat / 4) % progression.length];
    const pattern = isDrop
        ? [0, 0, 12, 7, 0, 5, 7, 12, 0, 0, 12, 7, 5, 0, 7, phrase % 2 === 0 ? 12 : 10]
        : [0, 0, 7, 0, 5, 0, 7, 10, 0, 12, 7, 5, 0, 5, 7, phrase % 2 === 0 ? 10 : 12];
    const note = pattern[barBeat % pattern.length];
    const octave = barBeat % 4 === 0 ? -12 : -5;
    const gain = groove.bassGain * (isDrop ? groove.dropLift : 1);
    playTone(noteFrequency(profile.bass, note + transpose + octave), step * (isDrop ? 1.9 : 2.4), 'sine', gain, start, {
        attack: 0.006,
        filterFrequency: isDrop ? 540 : 420,
        filterType: 'lowpass',
    });
    if (isDrop && barBeat % 2 === 0) {
        playTone(
            noteFrequency(profile.bass, note + transpose),
            step * 0.9,
            'sawtooth',
            gain * 0.34,
            start + step * 1.75,
            { attack: 0.004, filterFrequency: 760, filterEndFrequency: 360, filterType: 'lowpass' }
        );
    }
    if (barBeat % 4 === 3 && groove.density > 0.7) {
        playTone(
            noteFrequency(profile.bass, pattern[(barBeat + 1) % pattern.length] + transpose - 5),
            step * 0.9,
            'triangle',
            groove.bassGain * 0.52,
            start + step * 2.85,
            { attack: 0.006, filterFrequency: 720, filterType: 'lowpass' }
        );
    }
}

function scheduleHarmony(
    profile: AudioProfile,
    groove: Groove,
    barBeat: number,
    phrase: number,
    sectionBeat: number,
    start: number,
    step: number
) {
    if (barBeat % 4 !== 0) {
        if (sectionBeat >= 32 && barBeat % 4 === 2) {
            const progression = getChordProgression(phrase);
            const transpose = progression[Math.floor(barBeat / 4) % progression.length] + 12;
            playSidechainChord(profile.bass, profile.chord, transpose, start, step, groove, profile.waveform);
        }
        return;
    }

    const progression = getChordProgression(phrase);
    const inversion = progression[Math.floor(barBeat / 4) % progression.length] + (phrase % 2 === 0 ? 12 : 7);
    profile.chord.forEach((note, index) => {
        const pan = index === 0 ? -0.18 : index === 1 ? 0.12 : 0.22;
        playLayeredTone(
            noteFrequency(profile.bass, note + inversion),
            step * 3.4,
            'triangle',
            groove.chordGain,
            start + index * 0.018,
            {
                attack: 0.03,
                filterFrequency: groove.filter,
                filterEndFrequency: groove.filter * 0.55,
                spread: groove.spread,
                pan,
            }
        );
    });
}

function scheduleLead(
    profile: AudioProfile,
    groove: Groove,
    barBeat: number,
    phrase: number,
    sectionBeat: number,
    start: number,
    step: number
) {
    const isDrop = sectionBeat >= 32;
    const melodyOffset = phrase * 2 + (isDrop ? 1 : 0);
    const shouldPlay =
        barBeat % 2 === 0 || (groove.density > 0.8 && barBeat % 4 === 3) || (isDrop && barBeat % 4 === 1);
    if (!shouldPlay) {
        return;
    }

    const melodyIndex = (barBeat + melodyOffset) % profile.melody.length;
    const semitone =
        profile.melody[melodyIndex] + (phrase === 3 && barBeat > 8 ? 12 : 0) + (isDrop && barBeat > 7 ? 12 : 0);
    const when = start + (barBeat % 2 === 0 ? step * 0.45 : step * 2.4 + groove.swing);
    playLayeredTone(
        noteFrequency(profile.bass, semitone),
        step * (isDrop ? 1.08 : 1.35),
        profile.waveform,
        groove.leadGain * (isDrop ? 1.18 : 1),
        when,
        {
            attack: 0.01,
            filterFrequency: groove.filter * (isDrop ? 1.7 : 1.25),
            filterEndFrequency: groove.filter * 0.85,
            spread: groove.spread,
            pan: barBeat % 4 === 0 ? -0.16 : 0.16,
        }
    );

    if (barBeat % 8 === 6 || profile.beat === 'sparkle' || (isDrop && barBeat % 4 === 1)) {
        const scaleNote = profile.scale[(barBeat + phrase) % profile.scale.length];
        playTone(
            noteFrequency(profile.bass, scaleNote + 24),
            step * 0.95,
            'sine',
            groove.leadGain * 0.72,
            start + step * 2.2,
            { attack: 0.004, pan: 0.22 }
        );
    }
}

function scheduleArpeggio(
    profile: AudioProfile,
    groove: Groove,
    barBeat: number,
    phrase: number,
    sectionBeat: number,
    start: number,
    step: number
) {
    const isDrop = sectionBeat >= 32;
    const isBuild = sectionBeat >= 24 && sectionBeat < 32;
    if (!isDrop && !isBuild && profile.beat !== 'sparkle' && profile.beat !== 'neon') {
        return;
    }

    const progression = getChordProgression(phrase);
    const transpose = progression[Math.floor(barBeat / 4) % progression.length];
    const arpeggio = [0, 7, 12, 19, 24, 19, 12, 7];
    const hits = isDrop ? 4 : 2;
    for (let index = 0; index < hits; index += 1) {
        const note = arpeggio[(barBeat + index + phrase) % arpeggio.length] + transpose;
        const pan = index % 2 === 0 ? -0.2 : 0.2;
        playPluck(
            noteFrequency(profile.bass, note),
            start + step * (0.35 + index * 0.75),
            groove.arpGain * (isDrop ? 1.18 : 0.82),
            profile.waveform,
            pan,
            groove.filter * (isDrop ? 1.9 : 1.35)
        );
    }
}

function scheduleEarCandy(
    profile: AudioProfile,
    groove: Groove,
    barBeat: number,
    phrase: number,
    sectionBeat: number,
    start: number,
    step: number
) {
    if (barBeat === 15) {
        for (let index = 0; index < 4; index += 1) {
            const note = profile.scale[(index + phrase) % profile.scale.length] + 24;
            playTone(
                noteFrequency(profile.bass, note),
                step * 0.7,
                'sine',
                groove.leadGain * 0.42,
                start + step * (index * 0.72),
                { attack: 0.004, pan: index % 2 === 0 ? -0.22 : 0.22 }
            );
        }
    }

    if (sectionBeat >= 28 && sectionBeat < 32) {
        const riseIndex = sectionBeat - 28;
        playNoise(
            step * (1.6 + riseIndex * 0.35),
            0.012 + riseIndex * 0.004,
            start + step * 1.2,
            'highpass',
            2600 + riseIndex * 950
        );
        playTone(
            noteFrequency(profile.bass, 24 + riseIndex * 2),
            step * 0.75,
            'sine',
            groove.leadGain * 0.35,
            start + step * 2.4,
            { attack: 0.004, pan: riseIndex % 2 === 0 ? -0.2 : 0.2 }
        );
    }

    if ((profile.beat === 'drive' || profile.beat === 'neon') && barBeat % 8 === 3) {
        playNoise(step * 1.4, 0.014, start + step * 2.1, 'bandpass', 2400);
    }

    if (sectionBeat === 31 || sectionBeat === 63) {
        playNoise(step * 2.2, 0.026, start + step * 1.4, 'highpass', 5200);
    }
}
