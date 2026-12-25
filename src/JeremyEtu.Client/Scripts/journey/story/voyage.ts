import type { Chapter } from '../meta/catalog.ts';
import { ACT_LENGTH } from '../world-sequence.ts';
import { MEMORIES_PER_CHAPTER } from './constants.ts';
import { deepFreeze } from '../../shared/freeze.ts';
import { placeMemories } from './memories.ts';
import type { BeatPosition, Story, StoryChapter, StoryWorld, VoyageEntry } from './types.ts';

/** The marks of the way, in world x. */
export function beatPositions(chapter: Chapter, start: number): BeatPosition[] {
    return chapter.beats.map((beat) => ({
        chapterId: chapter.id,
        beat: beat.id,
        x: start + beat.act * ACT_LENGTH + beat.local,
    }));
}

/** The whole story, along the segments of a sequence. */
export function buildStory(entries: readonly VoyageEntry[], world: StoryWorld): Story {
    const chapters: StoryChapter[] = [];
    const beats: BeatPosition[] = [];
    let slots = 0;
    for (const { chapter, start, end } of entries) {
        chapters.push({ id: chapter.id, end, memories: placeMemories(chapter, start, world, slots) });
        slots += MEMORIES_PER_CHAPTER;
        beats.push(...beatPositions(chapter, start));
    }
    beats.sort((a, b) => a.x - b.x);
    return deepFreeze({ chapters, beats, slots });
}
