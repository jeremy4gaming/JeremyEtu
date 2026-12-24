import type { Chapter } from '../meta/catalog.ts';
import type { TrackRoute } from '../run-mode.ts';
import type { Rail as StoryRail, Thermal as StoryThermal } from '../features.ts';

export type GroundFn = (x: number) => number;
export type MemoryKind = 'skyway' | 'cadence' | 'thermal' | 'crest';
interface StoryFork {
    end: number;
}
export interface StoryWorld {
    ground: GroundFn;
    deck: (x: number) => number | null | undefined;
    features: (act: number) => { rails?: readonly StoryRail[]; thermals?: readonly StoryThermal[] } | null | undefined;
    fork?: (act: number) => StoryFork | null | undefined;
}
export interface Memory {
    kind: MemoryKind;
    route: TrackRoute | null;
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
/** A chapter where the Voyage has it, in world x. */
export interface VoyageEntry {
    chapter: Chapter;
    start: number;
    end: number;
}
export interface StoryChapter {
    id: string;
    start: number;
    end: number;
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
