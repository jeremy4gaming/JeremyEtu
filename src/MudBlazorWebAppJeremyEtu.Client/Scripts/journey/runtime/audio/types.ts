// Types du graphe Web Audio (runtime/Audio.ts et runtime/audio/*). Types seulement.
import type { JourneyState } from '../State.ts';

export type Channel = { param: AudioParam; last: number };
export type StormAudio = { danger: number; roar: number; rumble: number; tone: number; pan: number; tension: number };
export type WeatherMix = {
    breeze: number;
    mist: number;
    drizzle: number;
    sandstorm: number;
    heat: number;
    gust: number;
    front: number;
    visibility: number;
    brightness: number;
    density: number;
};
export type WeatherMoodKind = 'breeze' | 'mist' | 'drizzle' | 'sandstorm' | 'heat';
export type VolumeChannel = 'master' | 'music' | 'sfx' | 'ambient';
export type WeatherInput = {
    intensity?: number;
    blend?: number;
    kind?: string;
    next?: string;
    gust?: number;
    front?: number;
    visibility?: number;
};
export type StormInput = { enabled?: boolean; caught?: boolean; danger?: number; lastChance?: boolean; warn?: number };
export interface WeatherLayers {
    sources: AudioBufferSourceNode[];
    nodes: AudioNode[];
    roar: Channel;
    roarTone: Channel;
    roarPan: Channel | null;
    rumble: Channel;
    chase: StormAudio;
    patter: Channel;
    patterTone: Channel;
    drizzle: Channel;
    storm: Channel;
    stormTone: Channel;
    mist: Channel;
    heat: Channel;
    heatTone: Channel;
    windTone: Channel;
    windLevel: Channel;
    fades: Channel[];
    mix: WeatherMix;
    mood: { brightness: number; density: number };
    stormed: boolean;
}
export type RideState = {
    carving: boolean;
    carve: { speed: number; pump: number };
    turns: number;
    spin: { turn: number; back: boolean };
};
export type BusEvent =
    { level?: number; reason?: string; lastChance?: boolean; close?: boolean; width?: number } | null | undefined;
export interface AudioGraph {
    context: AudioContext;
    master: GainNode;
    limiter: DynamicsCompressorNode | null;
    music: GainNode;
    sfx: GainNode;
    ambient: GainNode;
    wind: AudioBufferSourceNode;
    windFilter: BiquadFilterNode;
    windLevel: GainNode;
    weather: WeatherLayers | null;
    events?: { bus: NonNullable<JourneyState['events']>; off: Array<() => void> } | null;
    ride?: RideState;
}
export type AudioState = Omit<JourneyState, 'audio'> & { audio: AudioGraph | null };
