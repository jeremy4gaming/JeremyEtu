import type { Rail as StoryRail, Thermal as StoryThermal } from '../Features.ts';

export type GroundFn = (x: number) => number;
export type MemoryKind = 'skyway' | 'cadence' | 'thermal' | 'crest';
export type { StoryRail, StoryThermal };
export interface StoryFork {
    end: number;
}
export interface StoryWorld {
    ground: GroundFn;
    deck: (x: number) => number | null | undefined;
    features: (act: number) => { rails?: readonly StoryRail[]; thermals?: readonly StoryThermal[] } | null | undefined;
    fork?: (act: number) => StoryFork | null | undefined;
}
export interface ChapterBeat {
    id: string;
    kind: string;
    act: number;
    local: number;
}
export interface StoryChapterSpec {
    id: string;
    levelId: string;
    acts: number;
    memories?: number;
    beats?: ChapterBeat[];
}
export interface Memory {
    kind: MemoryKind;
    route: string | null;
    x: number;
    y: number;
    railId?: number;
    thermalId?: number;
}
export interface PlacedMemory extends Memory {
    id: string;
    chapterId: string;
    index: number;
    slot: number;
    act: number;
    local: number;
}
export interface BeatPosition {
    chapterId: string;
    beat: string;
    kind: string;
    x: number;
}
export interface VoyageEntry {
    chapter: StoryChapterSpec;
    start: number;
    end: number;
    acts: number;
    catalogIndex: number;
}
export interface StoryChapter {
    id: string;
    catalogIndex: number;
    start: number;
    end: number;
    acts: number;
    memories: PlacedMemory[];
    beats: BeatPosition[];
}
export interface Story {
    chapters: StoryChapter[];
    beats: BeatPosition[];
    memories: PlacedMemory[];
    slots: number;
    length: number;
}
