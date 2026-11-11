export type PreviewTrack = {
    id: string;
    theme?: string;
    bpm?: number;
    melody?: readonly number[];
    roots?: readonly number[];
};
export type Mood = 'gallery' | 'level';
export type Voice = {
    sources: AudioScheduledSourceNode[];
    nodes: AudioNode[];
    out: GainNode;
    anchor: AudioScheduledSourceNode;
    end: number;
    priority?: number;
    kind?: string;
};
type PlayOptions = {
    when: number;
    velocity?: number | undefined;
    duration?: number | undefined;
    midi?: number | undefined;
    notes?: number[] | undefined;
    attack?: number | undefined;
    release?: number | undefined;
    bright?: number | undefined;
    tone?: string | undefined;
    destination?: AudioNode | undefined;
};
type SfxOptions = { when: number; root: number; third: number; fifth: number; note?: number; velocity: number };
export interface Kit {
    strips: Record<string, AudioNode>;
    play: (name: string, options: PlayOptions) => Voice | null;
    sfx: (kind: string, options: SfxOptions) => Voice | null;
    ambientBed: (kind: string, options: { when: number; level?: number }) => Voice;
    setTempo: (bpm: number, when: number) => void;
    dispose: () => void;
}
export type BusName = 'master' | 'music' | 'effects' | 'ambient';
export type VoiceSink = (voice: Voice, priority?: number, kind?: string) => void;
export type Stinger = {
    notes: [string, string, number, number, number, number][];
    pad?: { delay: number; duration: number; velocity: number; fifth?: boolean; attack?: number; major?: boolean };
    riser?: number;
};
