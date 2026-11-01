// Shared types of the score model: notation, compiled sections and playback events.
export type LinePart = 'motif' | 'lead' | 'counter';
export type ScoreSection = {
    name: string;
    chords: string;
    bass?: string | string[];
    pluck?: string | string[];
    drums?: string | null;
    fill?: boolean;
    motif?: (string | null)[];
    lead?: (string | null)[];
    counter?: (string | null)[];
};
export type ScorePatterns = {
    bass: Record<string, string>;
    pluck: Record<string, string>;
    drums: Record<string, Record<string, string>>;
};
export interface ScoreData {
    id: string;
    title: string;
    bpm: number;
    grid: number;
    introBars: number;
    tonic: number;
    minor: boolean;
    ambient: string;
    ambientLevel?: number;
    defaultIntensity: number;
    scale: number[];
    extra?: number[];
    arpBase: number;
    swing?: number;
    layers?: Record<string, number>;
    mix?: Record<string, number>;
    instruments: Record<string, string>;
    count?: { chord: string; accent: number };
    patterns: ScorePatterns;
    sections: ScoreSection[];
}
export type LineNote = { step: number; midi: number; dur: number };
export type PatternNote = { step: number; token: string; dur: number };
export type Chord = { symbol: string; root: number; bass: number; intervals: number[]; tones: number[] };
export type CompiledSection = {
    name: string;
    startBar: number;
    bars: number;
    source: ScoreSection;
    lines: Partial<Record<LinePart, (LineNote[] | null)[]>>;
    drums: Record<string, PatternNote[]> | null;
};
export type MusicScore = Omit<ScoreData, 'sections'> & {
    sections: CompiledSection[];
    chords: Chord[];
    sectionOfBar: number[];
    voicings: number[][];
    parsed: { bass: Record<string, PatternNote[]>; pluck: Record<string, PatternNote[]> };
    bars: number;
    layerOf: Record<string, number>;
    stepsPerBeat: number;
    stepSeconds: number;
    introSteps: number;
    loopSteps: number;
};
export type ScoreEventFields = {
    midi?: number;
    dur?: number;
    vel?: number;
    token?: string;
    accent?: boolean;
    notes?: number[];
    count?: boolean;
    resumed?: boolean;
};
export type ScoreEvent = ScoreEventFields & { part: string; layer: number; vel: number; delay: number };

export const LINE_PARTS: LinePart[] = ['motif', 'lead', 'counter'];
