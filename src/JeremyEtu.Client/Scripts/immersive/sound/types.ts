import type { AudioSettings } from '../audio-engine.ts';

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

// A planned bar: everything that the parts of the music need for a beat.
export interface BarFrame {
    profile: AudioProfile;
    groove: Groove;
    barBeat: number;
    phrase: number;
    sectionBeat: number;
    start: number;
    step: number;
}
