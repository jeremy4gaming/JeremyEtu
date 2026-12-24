// The story of the Voyage: the memories found, the chapters finished, and what opens next.
import { CHAPTERS, MEMORY_XP, chapterById } from '../catalog.ts';
import type { EventOf, RunEvent } from '../events.ts';
import { chapterOf, type Save } from '../save/shape.ts';
import { achieved } from './feats.ts';
import { earn, type Effect, type Model, type Run } from './model.ts';

/** The first chapter is always open, and the end of each one opens the next. */
export function isChapterOpen(save: Save, id: string) {
    const before = CHAPTERS[CHAPTERS.indexOf(chapterById(id)) - 1];
    return !before || chapterOf(save, before.id).done;
}

export function followStory(model: Model, run: Run, event: RunEvent): Effect[] {
    if (event.type !== 'memory:found' && event.type !== 'chapter:end') return [];
    const complete = isStoryComplete(model.save);
    const effects = event.type === 'memory:found' ? findMemory(model, run, event) : endChapter(model, run, event);
    if (!complete && isStoryComplete(model.save)) effects.push({ kind: 'epilogue' });
    return effects;
}

/** The end was seen and nothing was left behind: the page then tells the epilogue. */
const isStoryComplete = (save: Save) =>
    achieved(save, { kind: 'chapter', id: 'ch5' }) && achieved(save, { kind: 'memories' });

function findMemory(model: Model, run: Run, { chapterId, index }: EventOf<'memory:found'>): Effect[] {
    const { memories } = chapterOf(model.save, chapterId);
    run.memories++;
    if (memories[index]) return [];
    memories[index] = true;
    earn(model, 'memories', MEMORY_XP);
    return [{ kind: 'memory' }];
}

function endChapter(model: Model, run: Run, { chapterId, t, x }: EventOf<'chapter:end'>): Effect[] {
    const chapter = chapterById(chapterId);
    const progress = chapterOf(model.save, chapterId);
    const seconds = Math.round((t - run.leg.startT) * 10) / 10;
    const newBest = seconds < progress.bestSeconds;
    if (newBest || progress.bestSeconds === 0) progress.bestSeconds = seconds;
    if (!progress.done) earn(model, 'chapter', chapter.firstXp);
    progress.done = true;
    run.chapters.push({
        id: chapterId,
        seconds,
        newBest,
        memoriesFound: progress.memories.filter(Boolean).length,
        memoriesTotal: chapter.memories,
    });
    const next = CHAPTERS[CHAPTERS.indexOf(chapter) + 1];
    if (next) {
        run.leg = { levelId: next.levelId, startT: t, startX: x };
        run.crossed.push(next.levelId);
    }
    return [{ kind: 'chapter' }];
}
