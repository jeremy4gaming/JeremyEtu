import type { loadInstrumentSamples } from '../instrument-samples.ts';

/** What plays a note. */
export type Timbre = 'trumpet' | 'horn' | 'flute' | 'strings' | 'cello' | 'harp' | 'bass' | 'pluck';
export type Percussion = 'timpani' | 'brush' | 'shaker' | 'hat';
export type StingKind = 'comboBank' | 'wipeout' | 'flow';

export interface Theme {
    lead: Timbre;
    counter: Timbre;
    tempo: number;
    chords: number[][];
    melody: (number | null)[];
    answer: (number | null)[];
    bass: number[];
    offbeat: number[];
}
export type SwitchHook = (id: string, time: number) => void;
export interface TransitionOptions {
    bars?: number;
    onSwitch?: SwitchHook | null | undefined;
}
export interface WantedTransition {
    id: string;
    bars: number;
    onSwitch: SwitchHook | null;
}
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
    timbre: Timbre;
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
export interface MoodOptions {
    brightness?: number;
    density?: number;
}
export type SampleBank = ReturnType<typeof loadInstrumentSamples>;
