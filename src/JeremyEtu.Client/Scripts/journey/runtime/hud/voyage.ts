// Where the rider is in the story of the Voyage, and what the HUD tells of it.
import { CHAPTERS, chapterById, type Chapter } from '../../meta/catalog.ts';
import { chapterOf } from '../../meta/save.ts';
import { storyBeat, storyChapterEnd, storyEnterChapter, storyMemory, type Story } from '../hud-view/story.ts';
import type { JourneyState } from '../state.ts';

/** The chapter under the rider, and how much of it is behind (0..1). Null out of the Voyage. */
export function voyageChapter({ sequence, x }: JourneyState) {
    if (!sequence) return null;
    const { chapter, start, end } = sequence.segmentAt(x);
    return { chapter, progress: Math.max(0, Math.min(1, (x - start) / (end - start))) };
}

/** The memories of a chapter found so far, in this run or in an earlier one. */
export const savedMemories = ({ metaBridge }: JourneyState, chapterId: string): readonly boolean[] =>
    metaBridge ? chapterOf(metaBridge.save, chapterId).memories : [];

const chapterAfter = (chapter: Chapter) => CHAPTERS[CHAPTERS.indexOf(chapter) + 1];

/** Listens to the simulation, which tells the story in the Voyage only; returns what stops it. */
export const followStory = (state: JourneyState, hud: { story: Story }) =>
    state.events.listen((event) => {
        switch (event.type) {
            case 'chapter:beat':
                storyBeat(hud.story, event.t);
                break;
            case 'memory:found':
                storyMemory(hud.story, event.t);
                break;
            case 'chapter:end': {
                const ended = chapterById(event.chapterId);
                const next = chapterAfter(ended);
                storyChapterEnd(hud.story, ended);
                if (next) storyEnterChapter(hud.story, next);
                break;
            }
        }
    });
