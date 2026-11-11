// Shared types of the score model: notation, compiled sections and playback events.
export type LinePart = 'motif' | 'lead' | 'counter';
type ScoreSection = {
    name: string;
    chords: string;
    bass?: string | string[];
    pluck?: string | string[];
    // Chord stabs: a rhythm pattern that strikes the upper notes of the bar's voicing.
    comp?: string | string[];
    // One pattern for the whole section, or one per bar (cycled).
    drums?: string | (string | null)[] | null;
    // `true` adds the stock fill to the last bar; a name replaces that bar's pattern with a written fill.
    fill?: boolean | string;
    // `false` drops the pad for the section (a breakdown). Default: the pad plays.
    pad?: boolean;
    // Dynamics of the section: scales every velocity but the pad's (default 1).
    gain?: number;
    motif?: (string | null)[];
    lead?: (string | null)[];
    counter?: (string | null)[];
};
type ScorePatterns = {
    bass: Record<string, string>;
    pluck: Record<string, string>;
    comp?: Record<string, string>;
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
    // The drum pattern of each bar of the section (null: no drums on that bar).
    drums: (Record<string, PatternNote[]> | null)[];
    gain: number;
};
export type MusicScore = Omit<ScoreData, 'sections'> & {
    sections: CompiledSection[];
    chords: Chord[];
    sectionOfBar: number[];
    voicings: number[][];
    parsed: Record<'bass' | 'pluck' | 'comp', Record<string, PatternNote[]>>;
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
