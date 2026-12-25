// The story of the Voyage on the line of the messages: the name of a chapter when it begins, the words that close it, and
// the memories found. Its clock is the one of the run, which stops with the pause.
import type { Chapter } from '../../meta/catalog.ts';

/** How long each one stays, in seconds. */
export const STAY = Object.freeze({ chapter: 3.2, line: 4.8, memory: 2.6 });

export interface StoryItem {
    kind: keyof typeof STAY;
    /** In small, above the text. */
    lead: string;
    text: string;
}

export type Story = ReturnType<typeof createStory>;

export const createStory = () => ({
    /** They wait for one another: they never pile up. */
    queue: [] as StoryItem[],
    active: null as StoryItem | null,
    until: 0,
});

function tell(story: Story, item: StoryItem) {
    if (story.queue.length >= 3) story.queue.shift();
    story.queue.push(item);
}

export function storyEnterChapter(story: Story, { numeral, title, time }: Chapter) {
    tell(story, { kind: 'chapter', lead: `Chapitre ${numeral} · ${time}`, text: title });
}

/** The last chapter says nothing: the ending screen does. */
export function storyChapterEnd(story: Story, { arrival }: Chapter) {
    if (arrival) tell(story, { kind: 'line', lead: '', text: arrival });
}

/** `found`: those of the chapter so far, in this run or in an earlier one. */
export function storyMemory(story: Story, found: number, { memories }: Chapter) {
    tell(story, { kind: 'memory', lead: '', text: `Souvenir retrouvé · ${found} sur ${memories}` });
}

/** Goes to the next one when it is time; returns the one to show. */
export function storyTick(story: Story, seconds: number) {
    if (story.active && seconds >= story.until) story.active = null;
    if (!story.active) {
        story.active = story.queue.shift() ?? null;
        if (story.active) story.until = seconds + STAY[story.active.kind];
    }
    return story.active;
}
