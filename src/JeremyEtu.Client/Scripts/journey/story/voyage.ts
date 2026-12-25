import { MEMORIES_PER_CHAPTER } from './constants.ts';
import { deepFreeze } from '../../shared/freeze.ts';
import { placeMemories } from './memories.ts';
import type { Story, StoryChapter, StoryWorld, VoyageEntry } from './types.ts';

/** The whole story, along the segments of a sequence. */
export function buildStory(entries: readonly VoyageEntry[], world: StoryWorld): Story {
    const chapters: StoryChapter[] = [];
    let slots = 0;
    for (const { chapter, start, end } of entries) {
        chapters.push({ id: chapter.id, end, memories: placeMemories(chapter, start, world, slots) });
        slots += MEMORIES_PER_CHAPTER;
    }
    return deepFreeze({ chapters, slots });
}
