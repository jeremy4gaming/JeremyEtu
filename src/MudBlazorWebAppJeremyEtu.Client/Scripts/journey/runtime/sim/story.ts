import { required } from '../../../shared/required.ts';
import { skywayHeight, actLayout } from '../../WorldSequence.ts';
import { actFeatures } from '../../Features.ts';
import { voyageChapters, buildStory, memoryReach } from '../../Story.ts';
import { CHAPTERS } from '../../meta/Catalog.ts';
import { course, terrainHeight } from '../Track.ts';
import { announce, pickupFeedback } from '../Feedback.ts';
import { playSfx } from '../Audio.ts';
import { emit } from './events.ts';
import type { SimState } from './types.ts';

// --- Voyage story (Story.js layout, built once per run) ---
export function resetStory(state: SimState) {
    state.voyageArrived = false;
    state.storyChapter = 0;
    state.storyBeat = 0;
    state.storyChapterT = 0;
    state.story = null;
    state.storyFound = null;
    if (state.mode !== 'voyage' || !state.sequence) return;
    const voyage = state.voyage;
    const entries = voyageChapters(
        state.sequence.segments,
        CHAPTERS,
        voyage?.startChapter ?? voyage?.chapterIndex ?? state.chapterId ?? null
    );
    const world = {
        ground: (x: number) => terrainHeight(state, x),
        deck: (x: number) => skywayHeight(course(state), x, terrainHeight(state, x)),
        features: (act: number) => actFeatures(course(state), act),
        fork: (act: number) => actLayout(course(state), act)?.fork ?? null,
    };
    state.story = buildStory(entries, world);
    state.storyFound = new Uint8Array(state.story.slots);
}

// Memories of the current and next chapter: route-aware proximity like shards.
export function collectMemories(state: SimState) {
    const story = state.story,
        found = state.storyFound;
    if (!story || !found) return;
    const chapters = story.chapters;
    const last = Math.min(chapters.length - 1, state.storyChapter + 1);
    for (let c = state.storyChapter; c <= last; c++) {
        const chapter = required(chapters[c], 'chapters[c]');
        for (const memory of chapter.memories) {
            if (found[memory.slot] || !memoryReach(memory, state.x, state.y, state.route)) continue;
            found[memory.slot] = 1;
            pickupFeedback(state, memory);
            // Voyage only (quiet): the HUD story layer shows the count itself.
            announce(state, 'SOUVENIR RETROUVÉ', 1);
            playSfx(state, 'milestone');
            emit(state, 'memory:found', {
                chapterId: chapter.id,
                index: memory.index,
                memoryId: memory.id,
                kind: memory.kind,
            });
        }
    }
}

// Beat crossings, chapter ends (memories found, seconds in the chapter), arrival.
export function storyEvents(state: SimState) {
    const story = state.story,
        found = state.storyFound;
    if (!story || !found) return;
    const beats = story.beats,
        chapters = story.chapters;
    while (state.storyBeat < beats.length && state.x >= required(beats[state.storyBeat], 'beats[storyBeat]').x) {
        const beat = required(beats[state.storyBeat++], 'beats[storyBeat]');
        emit(state, 'chapter:beat', { chapterId: beat.chapterId, beat: beat.beat, kind: beat.kind });
    }
    while (
        !state.voyageArrived &&
        state.storyChapter < chapters.length &&
        state.x >= required(chapters[state.storyChapter], 'chapters[storyChapter]').end
    ) {
        const chapter = required(chapters[state.storyChapter], 'chapters[storyChapter]');
        const memories = [false, false, false];
        for (const memory of chapter.memories) memories[memory.index] = found[memory.slot] === 1;
        emit(state, 'chapter:end', {
            chapterId: chapter.id,
            memories,
            seconds: Math.max(0, state.runSeconds - state.storyChapterT),
        });
        state.storyChapterT = state.runSeconds;
        state.storyChapter++;
        if (state.storyChapter >= chapters.length) state.voyageArrived = true;
    }
}
