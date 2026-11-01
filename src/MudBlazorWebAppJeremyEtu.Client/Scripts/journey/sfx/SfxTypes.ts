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

export interface SfxSynth {
    context: BaseAudioContext;
    root: number;
    rand: () => number;
    spread: (amount: number) => number;
    cents: (amount: number) => number;
    noise: () => AudioBuffer;
    release: (voice: Voice) => void;
}
