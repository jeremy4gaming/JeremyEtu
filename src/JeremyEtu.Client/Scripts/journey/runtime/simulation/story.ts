import { required } from '../../../shared/required.ts';
import { skywayHeight, actLayout } from '../../world-sequence.ts';
import { actFeatures } from '../../features.ts';
import { buildStory, memoryReach } from '../../story.ts';
import { course, terrainHeight } from '../track.ts';
import { announce, pickupFeedback } from '../feedback.ts';
import { playSfx } from '../audio.ts';
import { emit } from './events.ts';
import type { JourneyState } from '../state.ts';

// --- Voyage story (story.ts layout, built once per run) ---
export function tellStory(state: JourneyState) {
    if (!state.sequence) return;
    const world = {
        ground: (x: number) => terrainHeight(state, x),
        deck: (x: number) => skywayHeight(course(state), x, terrainHeight(state, x)),
        features: (act: number) => actFeatures(course(state), act),
        fork: (act: number) => actLayout(course(state), act)?.fork ?? null,
    };
    state.story = buildStory(state.sequence.segments, world);
    state.storyFound = new Uint8Array(state.story.slots);
}

// Memories of the current and next chapter: route-aware proximity like shards.
export function collectMemories(state: JourneyState) {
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
            emit(state, { type: 'memory:found', chapterId: chapter.id, index: memory.index, memoryId: memory.id });
        }
    }
}

// The marks of the way, the ends of chapters, and the arrival.
export function storyEvents(state: JourneyState) {
    const { story } = state;
    if (!story) return;
    const beats = story.beats,
        chapters = story.chapters;
    while (state.storyBeat < beats.length && state.x >= required(beats[state.storyBeat], 'beats[storyBeat]').x) {
        const beat = required(beats[state.storyBeat++], 'beats[storyBeat]');
        emit(state, { type: 'chapter:beat', chapterId: beat.chapterId, beat: beat.beat });
    }
    while (
        !state.voyageArrived &&
        state.storyChapter < chapters.length &&
        state.x >= required(chapters[state.storyChapter], 'chapters[storyChapter]').end
    ) {
        const chapter = required(chapters[state.storyChapter], 'chapters[storyChapter]');
        emit(state, { type: 'chapter:end', chapterId: chapter.id });
        state.storyChapter++;
        if (state.storyChapter >= chapters.length) state.voyageArrived = true;
    }
}
