import { ACT_LENGTH } from '../WorldSequence.ts';
import { MEMORIES_PER_CHAPTER } from './constants.ts';
import { deepFreeze } from './freeze.ts';
import { placeMemories } from './memories.ts';
import type {
    BeatPosition,
    PlacedMemory,
    Story,
    StoryChapter,
    StoryChapterSpec,
    StoryWorld,
    VoyageEntry,
} from './types.ts';

// Beats in world x: { chapterId, beat (id), kind, x }.
export function beatPositions(chapter: StoryChapterSpec, start: number): BeatPosition[] {
    return (chapter.beats ?? []).map((beat) => ({
        chapterId: chapter.id,
        beat: beat.id,
        kind: beat.kind,
        x: start + beat.act * ACT_LENGTH + beat.local,
    }));
}

// Chapter of one Sequence segment: its chapterId, else the start chapter shifted by the segment index,
// else the first unused catalog chapter of the same level. A level mismatch drops it.
function segmentChapter(
    segment: { levelId?: string; chapterId?: string | null },
    catalog: readonly StoryChapterSpec[],
    startIndex: number,
    index: number,
    used: Set<string>
): StoryChapterSpec | null {
    let chapter = segment.chapterId ? catalog.find((entry) => entry.id === segment.chapterId) : null;
    if (!chapter && startIndex >= 0) chapter = catalog[startIndex + index] ?? null;
    if (chapter && segment.levelId && chapter.levelId !== segment.levelId) chapter = null;
    return chapter ?? catalog.find((entry) => entry.levelId === segment.levelId && !used.has(entry.id)) ?? null;
}

// Maps Sequence segments ([{ levelId, acts, start?, end?, chapterId? }]) onto catalog
// chapters. startChapter: chapter id or catalog index of segments[0] (optional).
export function voyageChapters(
    segments:
        | readonly { levelId?: string; acts?: number; start?: number; end?: number; chapterId?: string | null }[]
        | null
        | undefined,
    catalog: readonly StoryChapterSpec[],
    startChapter: string | number | null = null
): VoyageEntry[] {
    let startIndex = -1;
    if (typeof startChapter === 'number') startIndex = startChapter;
    else if (typeof startChapter === 'string') startIndex = catalog.findIndex((chapter) => chapter.id === startChapter);
    const used = new Set<string>();
    const out: VoyageEntry[] = [];
    let cursor = 0;
    (segments ?? []).forEach((segment, i) => {
        const chapter = segmentChapter(segment, catalog, startIndex, i, used);
        const acts = segment.acts ?? chapter?.acts ?? 1;
        const start = typeof segment.start === 'number' && Number.isFinite(segment.start) ? segment.start : cursor;
        const end =
            typeof segment.end === 'number' && Number.isFinite(segment.end) ? segment.end : start + acts * ACT_LENGTH;
        cursor = end;
        if (!chapter) return;
        used.add(chapter.id);
        out.push({ chapter, start, end, acts, catalogIndex: catalog.indexOf(chapter) });
    });
    return out;
}

// Full Voyage layout. entries: voyageChapters(...) output.
export function buildStory(entries: VoyageEntry[], world: StoryWorld): Story {
    const chapters: StoryChapter[] = [];
    const beats: BeatPosition[] = [];
    const memories: PlacedMemory[] = [];
    let slot = 0;
    for (const entry of entries) {
        const placed = placeMemories(entry.chapter, entry.start, world, entry.acts, slot);
        slot += MEMORIES_PER_CHAPTER;
        const chapterBeats = beatPositions(entry.chapter, entry.start);
        chapters.push({
            id: entry.chapter.id,
            catalogIndex: entry.catalogIndex,
            start: entry.start,
            end: entry.end,
            acts: entry.acts,
            memories: placed,
            beats: chapterBeats,
        });
        beats.push(...chapterBeats);
        memories.push(...placed);
    }
    beats.sort((a, b) => a.x - b.x);
    return deepFreeze({ chapters, beats, memories, slots: slot, length: chapters.at(-1)?.end ?? 0 });
}
