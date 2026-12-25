// Where the rider is in the story of the Voyage, and what the HUD tells of it.
import { clamp01 } from '../../../shared/math.ts';
import { CHAPTERS, chapterById, type Chapter } from '../../meta/catalog.ts';
import { chapterOf } from '../../meta/save.ts';
import type { JourneyState } from '../state.ts';
import { storyChapterEnd, storyEnterChapter, storyMemory, type Story } from './story.ts';

/** The chapter under the rider, and what share of it (0..1) is behind a place. Null out of the Voyage. */
export function voyageChapter({ sequence, x }: JourneyState) {
    if (!sequence) return null;
    const { chapter, start, end } = sequence.segmentAt(x);
    return { chapter, share: (at: number) => clamp01((at - start) / (end - start)) };
}

/** The memories of a chapter found so far, in this run or in an earlier one. */
export const savedMemories = ({ metaBridge }: JourneyState, chapterId: string): readonly boolean[] =>
    metaBridge ? chapterOf(metaBridge.save, chapterId).memories : [];

const chapterAfter = (chapter: Chapter) => CHAPTERS[CHAPTERS.indexOf(chapter) + 1];

/** Listens to the simulation, which tells the story in the Voyage only; returns what stops it. */
export const followStory = (state: JourneyState, hud: { story: Story }) =>
    state.events.listen((event) => {
        if (event.type === 'memory:found') {
            // The save may hear of this one after the HUD.
            const found = new Set([event.index]);
            for (const [index, known] of savedMemories(state, event.chapterId).entries()) if (known) found.add(index);
            storyMemory(hud.story, found.size, chapterById(event.chapterId));
        } else if (event.type === 'chapter:end') {
            const ended = chapterById(event.chapterId);
            const next = chapterAfter(ended);
            storyChapterEnd(hud.story, ended);
            if (next) storyEnterChapter(hud.story, next);
        }
    });
