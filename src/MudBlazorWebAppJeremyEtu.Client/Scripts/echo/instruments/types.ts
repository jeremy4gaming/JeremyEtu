export type ModalPartial = { ratio: number; amp: number; t60: number };
export type ModalSpec = { seconds: number; refs: number[]; strike: number; partials: ModalPartial[] };
export type Rendered = { data: Float32Array; hz: number };
export type SampleRef = { buffer: AudioBuffer; hz: number; length: number };
export type PitchedRef = SampleRef & { midi: number };
export type Voice = {
    sources: AudioScheduledSourceNode[];
    nodes: AudioNode[];
    out: GainNode;
    anchor: AudioScheduledSourceNode;
    end: number;
};
export type StripSpec = { level: number; pan?: number; verb?: number; delay?: number };
export type PlayParams = {
    when: number;
    velocity?: number | undefined;
    midi?: number | undefined;
    notes?: number[] | undefined;
    duration?: number | undefined;
    hold?: number | undefined;
    attack?: number | undefined;
    release?: number | undefined;
    bright?: number | undefined;
    destination?: AudioNode | undefined;
};
export type SfxParams = {
    when: number;
    root: number;
    third?: number | undefined;
    fifth?: number | undefined;
    velocity?: number | undefined;
    note?: number | undefined;
};

// Everything a voice builder needs from the kit it belongs to.
export type KitContext = {
    context: BaseAudioContext;
    ambient: AudioNode;
    strips: Record<string, GainNode>;
    fxStrip: GainNode;
    banks: Record<string, PitchedRef[]>;
    drums: Record<string, SampleRef>;
    white: AudioBuffer;
    pinkA: AudioBuffer;
    pinkB: AudioBuffer;
    rng: () => number;
    setWave: (oscillator: OscillatorNode, name: string, partials: number[], fallback: OscillatorType) => void;
};
