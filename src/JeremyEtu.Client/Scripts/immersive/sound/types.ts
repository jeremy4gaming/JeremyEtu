export interface AudioSettings {
    soundEnabled: boolean;
    musicVolume: number;
    sfxVolume: number;
}

/** Where a sound plays: on the bus of the music, or on the one of the effects. */
export interface Bus {
    context: AudioContext;
    output: AudioNode;
}

/** The next beat to write, and its time on the clock of the context. */
export interface MusicCursor {
    beat: number;
    nextBeatTime: number;
}

export type Percussion = 'kick' | 'deepKick' | 'snare' | 'clap' | 'hat' | 'openHat' | 'impact';
export type Beat = 'soft' | 'sparkle' | 'warm' | 'rolling' | 'drive' | 'neon';

export interface AudioProfile {
    tempo: number;
    waveform: OscillatorType;
    /** Hz; the notes are in semitones above it. */
    bass: number;
    scale: readonly number[];
    melody: readonly number[];
    chord: readonly number[];
    beat: Beat;
}

export interface Groove {
    kick: Percussion;
    snare: Percussion;
    density: number;
    bassGain: number;
    leadGain: number;
    chordGain: number;
    arpGain: number;
    swing: number;
    filter: number;
    spread: number;
    dropLift: number;
}

export interface ToneOptions {
    detune?: number;
    attack?: number;
    filterFrequency?: number;
    filterEndFrequency?: number;
    q?: number;
    pan?: number;
    spread?: number;
}

/** Everything that the parts of the music need for a beat. */
export interface BeatFrame {
    bus: Bus;
    profile: AudioProfile;
    groove: Groove;
    barBeat: number;
    phrase: number;
    sectionBeat: number;
    start: number;
    step: number;
}
