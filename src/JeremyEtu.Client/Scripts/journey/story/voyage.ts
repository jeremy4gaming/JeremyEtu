import type { Chapter } from '../meta/catalog.ts';
import { ACT_LENGTH } from '../world-sequence.ts';
import { MEMORIES_PER_CHAPTER } from './constants.ts';
import { deepFreeze } from '../../shared/freeze.ts';
import { placeMemories } from './memories.ts';
import type { BeatPosition, PlacedMemory, Story, StoryChapter, StoryWorld, VoyageEntry } from './types.ts';

// Beats in world x: { chapterId, beat (id), kind, x }.
export function beatPositions(chapter: Chapter, start: number): BeatPosition[] {
    return chapter.beats.map((beat) => ({
        chapterId: chapter.id,
        beat: beat.id,
        kind: beat.kind,
        x: start + beat.act * ACT_LENGTH + beat.local,
    }));
}

/** The whole story, along the segments of a sequence. */
export function buildStory(entries: readonly VoyageEntry[], world: StoryWorld): Story {
    const chapters: StoryChapter[] = [];
    const beats: BeatPosition[] = [];
    const memories: PlacedMemory[] = [];
    let slot = 0;
    for (const { chapter, start, end } of entries) {
        const placed = placeMemories(chapter, start, world, slot);
        slot += MEMORIES_PER_CHAPTER;
        const chapterBeats = beatPositions(chapter, start);
        chapters.push({
            id: chapter.id,
            start,
            end,
            memories: placed,
            beats: chapterBeats,
        });
        beats.push(...chapterBeats);
        memories.push(...placed);
    }
    beats.sort((a, b) => a.x - b.x);
    return deepFreeze({ chapters, beats, memories, slots: slot, length: chapters.at(-1)?.end ?? 0 });
}
