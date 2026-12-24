// The story of Voyage: the title of a chapter when it begins, one line when it ends, a soft light at the marks of the
// way, and the memories found. Its clock is the one of the run, which stops with the pause.
import type { Chapter } from '../../meta/catalog.ts';
import { queueLive } from './live.ts';
import type { Hud } from './types.ts';
import { refOf } from './writers.ts';

/** How long each one stays, in seconds. */
export const STAY = Object.freeze({ line: 4.8, card: 2.8, memory: 2.6, beat: 1.8 });
const MEMORIES = 3;

export type StoryItem =
    | { kind: 'card'; numeral: string; title: string; time: string; stay: number; text: string }
    | { kind: 'line'; stay: number; text: string };
export type Story = ReturnType<typeof createStory>;

export const createStory = () => ({
    chapter: null as string | null,
    /** Lines and titles wait for one another: they never pile up. */
    queue: [] as StoryItem[],
    active: null as StoryItem | null,
    until: 0,
    memoryUntil: 0,
    beats: 0,
    beatUntil: 0,
});

function enqueue(story: Story, item: StoryItem) {
    if (story.queue.length >= 3) story.queue.shift();
    story.queue.push(item);
}

export function storyEnterChapter(story: Story, { id, numeral, title, time }: Chapter) {
    story.chapter = id;
    const text = `Chapitre ${numeral} · ${title} · ${time}`;
    enqueue(story, { kind: 'card', numeral, title, time, stay: STAY.card, text });
}

/** The last chapter says nothing: the ending screen does. */
export function storyChapterEnd(story: Story, { arrival }: Chapter) {
    if (arrival) enqueue(story, { kind: 'line', stay: STAY.line, text: arrival });
}

export function storyBeat(story: Story, seconds: number) {
    story.beats++;
    story.beatUntil = seconds + STAY.beat;
}

export function storyMemory(story: Story, seconds: number) {
    story.memoryUntil = seconds + STAY.memory;
}

/** Goes to the next line or title when it is time; returns the one to show. */
export function storyTick(story: Story, seconds: number) {
    if (story.active && seconds >= story.until) story.active = null;
    if (!story.active) {
        story.active = story.queue.shift() ?? null;
        if (story.active) story.until = seconds + story.active.stay;
    }
    return story.active;
}

/** `memories`: those of the chapter that were found, now or in an earlier run. */
export function renderStory(hud: Hud, seconds: number, memories: readonly boolean[]) {
    const { story } = hud;
    renderCaption(hud, storyTick(story, seconds));
    const count = memories.filter(Boolean).length;
    renderMemory(hud, seconds < story.memoryUntil ? `Souvenir ${count}/${MEMORIES}` : '');
    renderMemories(hud, memories);
    renderBeat(hud, seconds);
}

function renderCaption(hud: Hud, active: StoryItem | null) {
    if (hud.storyShown === active) return;
    hud.storyShown = active;
    const kind = active?.kind ?? 'none';
    if (active?.kind === 'card') {
        refOf(hud, 'cardNumeral').textContent = `Chapitre ${active.numeral}`;
        refOf(hud, 'cardTitle').textContent = active.title;
        refOf(hud, 'cardTime').textContent = active.time;
    } else if (active) refOf(hud, 'caption').textContent = active.text;
    refOf(hud, 'card').hidden = kind !== 'card';
    refOf(hud, 'caption').hidden = kind !== 'line';
    hud.root.dataset['story'] = kind;
    if (active) queueLive(hud, active.text, 2);
}

function renderMemory(hud: Hud, memory: string) {
    if (hud.values['memory'] === memory) return;
    hud.values['memory'] = memory;
    const node = refOf(hud, 'memory');
    node.hidden = memory === '';
    if (memory === '') return;
    refOf(hud, 'memoryText').textContent = memory;
    node.className = node.className === 'hz-memory in-a' ? 'hz-memory in-b' : 'hz-memory in-a';
    queueLive(hud, memory, 2);
}

function renderMemories(hud: Hud, memories: readonly boolean[]) {
    for (let index = 0; index < MEMORIES; index++) {
        const key = `s${index}`,
            found = memories[index] === true;
        if (hud.values[key] === found) continue;
        hud.values[key] = found;
        refOf(hud, key).classList.toggle('done', found);
    }
}

// A light goes across the sky, and warms the thread of the chapter when motion is reduced.
function renderBeat(hud: Hud, seconds: number) {
    const { story } = hud;
    if (hud.values['beats'] !== story.beats) {
        hud.values['beats'] = story.beats;
        const beat = refOf(hud, 'beat');
        beat.className = beat.className === 'hz-beat glow-a' ? 'hz-beat glow-b' : 'hz-beat glow-a';
    }
    const glowing = seconds < story.beatUntil;
    if (hud.values['beatOn'] === glowing) return;
    hud.values['beatOn'] = glowing;
    if (glowing) hud.root.dataset['beat'] = 'on';
    else delete hud.root.dataset['beat'];
}

/** A new run: nothing of the last one is left on screen. */
export function clearStory(hud: Hud) {
    hud.story = createStory();
    hud.values['beats'] = 0;
    refOf(hud, 'beat').className = 'hz-beat';
    renderStory(hud, 0, []);
}
