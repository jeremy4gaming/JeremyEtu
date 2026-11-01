import { CHAPTERS, MEMORY_TOTAL, MEMORY_XP, STORY, biomeById, chapterById } from '../Catalog.ts';
import type { Save } from '../Save.ts';
import { addXp, countMemories, epilogueAvailable } from './Core.ts';
import type { Chapter, Effect, Model, Payload, Run } from './Types.ts';
import { required } from '../../../shared/required.ts';

type ChapterState = Save['story']['chapters'][string];

// The progress entry of a chapter; every save holds all chapters.
export function chapterState(story: Save['story'], id: string): ChapterState {
    return required(story.chapters[id], 'story.chapters');
}

export function resolveChapter(
    chapterId: string | number | null | undefined,
    levelId: string | null | undefined
): Chapter | null {
    if (typeof chapterId === 'number') return CHAPTERS[chapterId] ?? null;
    return (
        chapterById(chapterId as string) ??
        (chapterId == null ? (CHAPTERS.find((c) => c.levelId === levelId) ?? null) : null)
    );
}

export function onMemory(model: Model, run: Run, payload: Payload | null | undefined) {
    const chapter = chapterById(payload?.chapterId as string);
    const index = payload?.index;
    if (!chapter || typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= chapter.memories)
        return null;
    const story = model.save.story;
    const state = chapterState(story, chapter.id);
    const first = !state.memories[index];
    state.memories[index] = true;
    model.save.stats.memories = countMemories(model.save);
    const key = `${chapter.id}:m${index}`;
    let xp = 0;
    if (!story.claimed.includes(key)) {
        story.claimed.push(key);
        xp = addXp(model, MEMORY_XP, 'memories');
    }
    run.memories.push(key);
    model.dirty = true;
    return { kind: 'memory', chapterId: chapter.id, index, xp, first };
}

// Segment time: only for the chapter being ridden (entered at its start in this run).
function segmentSeconds(run: Run, data: Payload, current: boolean) {
    const t = Number(data.t);
    const seconds = current && Number.isFinite(t) && t > run.chapterT0 ? t - run.chapterT0 : Number(data.seconds);
    return Number.isFinite(seconds) && seconds > 0 && current ? Math.round(seconds * 10) / 10 : 0;
}

function mergeMemories(model: Model, memories: boolean[], incoming: boolean[]) {
    for (let i = 0; i < memories.length; i++) if (incoming[i] === true) memories[i] = true;
    model.save.stats.memories = countMemories(model.save);
}

// Continuous descent: the next segment starts here.
function advanceVoyage(run: Run, next: Chapter | null, data: Payload, t: number) {
    run.chapter = next?.id ?? null;
    run.chapterT0 = Number.isFinite(t) ? t : run.lastT;
    if (!next) return;
    run.levelId = next.levelId;
    run.segment = {
        levelId: next.levelId,
        startX: typeof data.x === 'number' && Number.isFinite(data.x) ? data.x : run.maxX,
    };
    if (!run.levels.includes(next.levelId)) run.levels.push(next.levelId);
    if (!run.visited.includes(next.id)) run.visited.push(next.id);
}

// Memories from the payload, then done (and the ending flag). Returns whether the chapter was first completed.
function completeChapter(model: Model, run: Run, chapter: Chapter, state: ChapterState, data: Payload) {
    const story = model.save.story;
    if (Array.isArray(data.memories)) mergeMemories(model, state.memories, data.memories);
    const first = !state.done;
    state.done = true;
    if (chapter.ending && !story.endingSeen) {
        story.endingSeen = true;
        run.ending = true;
    }
    return first;
}

function claimFirstXp(model: Model, chapter: Chapter) {
    const story = model.save.story;
    if (story.claimed.includes(chapter.id)) return 0;
    story.claimed.push(chapter.id);
    return addXp(model, chapter.firstXp, 'chapter');
}

export function onChapterEnd(model: Model, run: Run, payload: Payload | null | undefined) {
    const chapter = chapterById(payload?.chapterId as string);
    if (!chapter || run.chapters.some((entry) => entry.chapterId === chapter.id)) return null; // once per run
    const data = payload as Payload; // the chapter id was read from it
    const state: ChapterState = chapterState(model.save.story, chapter.id);
    const first = completeChapter(model, run, chapter, state, data);
    const xp = claimFirstXp(model, chapter);
    const t = Number(data.t);
    const current = run.chapter === chapter.id;
    const seconds = segmentSeconds(run, data, current);
    const previous = state.bestSeconds;
    const newBest = seconds > 0 && (previous === 0 || seconds < previous);
    if (newBest) state.bestSeconds = seconds;
    const next = CHAPTERS[CHAPTERS.indexOf(chapter) + 1] ?? null;
    if (current) advanceVoyage(run, next, data, t);
    const entry = {
        chapterId: chapter.id,
        seconds,
        bestSeconds: state.bestSeconds,
        newBest: newBest && previous > 0,
        memoriesFound: state.memories.filter(Boolean).length,
        memoriesTotal: chapter.memories,
        xp,
        first,
    };
    run.chapters.push(entry);
    model.dirty = true;
    return {
        kind: 'chapterComplete',
        ...entry,
        numeral: chapter.numeral,
        title: chapter.title,
        arrival: chapter.arrival,
        ending: chapter.ending === true,
        next: next?.id ?? null,
    };
}

export function epilogueEffect(model: Model, run: Run, before: boolean, effects: Effect[] | null): Effect[] | null {
    if (before || !epilogueAvailable(model)) return effects;
    run.epilogue = true;
    (effects ??= []).push({ kind: 'epilogue' });
    return effects;
}

// Chapter I is always open; each next chapter opens when the previous one is done.
export function isChapterUnlocked(model: Model, chapterId: string) {
    const index = CHAPTERS.findIndex((c) => c.id === chapterId);
    if (index < 0) return false;
    if (index === 0) return true;
    const previous = required(CHAPTERS[index - 1], 'CHAPTERS[index - 1]');
    return chapterState(model.save.story, previous.id).done === true;
}

// Where « Continuer le voyage » starts: the first unlocked chapter not yet done (null when all are done).
export function resumeChapter(model: Model) {
    return (
        CHAPTERS.find((c) => !chapterState(model.save.story, c.id).done && isChapterUnlocked(model, c.id))?.id ?? null
    );
}

export function markEpilogueSeen(model: Model) {
    if (!epilogueAvailable(model) || model.save.story.epilogueSeen) return false;
    model.save.story.epilogueSeen = true;
    model.dirty = true;
    return true;
}

// « Nouveau voyage »: resets story only. XP, cosmetics, achievements, biomes
// and claimed first-time rewards are kept (no double XP on replay).
export function resetStory(model: Model) {
    if (model.run) return false;
    const story = model.save.story;
    for (const chapter of CHAPTERS) {
        // Best times are records (like Libre bests): kept.
        const bestSeconds = story.chapters[chapter.id]?.bestSeconds ?? 0;
        story.chapters[chapter.id] = {
            done: false,
            memories: new Array(chapter.memories).fill(false),
            runs: 0,
            bestSeconds,
        };
    }
    story.endingSeen = false;
    story.epilogueSeen = false;
    model.dirty = true;
    return true;
}

// Chapter select + story texts for the UI (plain JSON, rebuilt on demand).
export function storySnapshot(model: Model) {
    const save = model.save;
    const story = save.story;
    const memories = countMemories(save);
    const available = epilogueAvailable(model);
    return {
        enabled: model.features.voyage,
        heroine: STORY.heroine,
        premise: [...STORY.premise],
        chapters: CHAPTERS.map((c) => {
            const state = chapterState(story, c.id);
            const found = state.memories.filter(Boolean).length;
            return {
                id: c.id,
                numeral: c.numeral,
                title: c.title,
                levelId: c.levelId,
                biomeName: biomeById(c.levelId)?.name ?? null,
                time: c.time,
                acts: c.acts,
                introduces: [...c.introduces],
                arrival: c.arrival,
                ending: c.ending === true,
                unlocked: isChapterUnlocked(model, c.id),
                completed: state.done,
                done: state.done,
                memoriesFound: found,
                memoriesTotal: c.memories,
                memories: found,
                memoryCount: c.memories,
                memorySlots: [...state.memories],
                bestSeconds: state.bestSeconds > 0 ? state.bestSeconds : null,
                runs: state.runs,
                firstXp: story.claimed.includes(c.id) ? 0 : c.firstXp,
            };
        }),
        resume: resumeChapter(model),
        complete: CHAPTERS.every((c) => chapterState(story, c.id).done),
        endingSeen: story.endingSeen,
        ending: STORY.ending,
        epilogue: { available, seen: story.epilogueSeen, text: available ? STORY.epilogue : null },
        memories,
        memoryTotal: MEMORY_TOTAL,
    };
}
