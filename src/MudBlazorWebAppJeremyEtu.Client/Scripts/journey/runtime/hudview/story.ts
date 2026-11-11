// Couche récit Voyage (côté HUD). Ordonnancement pur et écrivain du récit, testés sous Node.
// Voyage narration (contracts-r2b.md): at most one line per chapter at arrival,
// wordless beats (a soft light, no text, unless a beat carries its own `text`),
// a chapter title card when a chapter begins, and a memory cue with its count.
// Lines and cards share one queue in zone B (caption > reward notice > route
// hint, presentation.md §3.6): they never stack, and a card waits for the
// arrival line before it.
import { queueLive } from './live.ts';
import { refOf } from './writers.ts';
import type { Hud, SavedMemories, Story, StoryBeat, StoryChapter, StoryItem, StoryPayload } from './types.ts';

export const STORY_MS = Object.freeze({ line: 4200, card: 2800, memory: 2600, beat: 1800 });

export function createStory(): Story {
    return {
        queue: [],
        active: null,
        until: 0,
        memory: null,
        memoryUntil: 0,
        beatUntil: 0,
        beats: 0,
        chapter: null,
        found: new Map(),
        mask: 0,
        pausedAt: 0,
    };
}

export function resetStory(story: Story) {
    story.queue.length = 0;
    story.active = null;
    story.until = story.memoryUntil = story.beatUntil = story.pausedAt = 0;
    story.memory = null;
    story.chapter = null;
    story.found.clear();
    story.mask = 0;
}

function enqueue(story: Story, item: StoryItem) {
    // Bounded: a burst of events (debug skips) never builds a backlog of cards.
    if (story.queue.length >= 3) story.queue.shift();
    story.queue.push(item);
}

function chapterCard(chapter: StoryChapter): StoryItem {
    return {
        kind: 'card',
        numeral: chapter.numeral ?? '',
        title: chapter.title ?? '',
        time: chapter.time ?? '',
        ms: STORY_MS.card,
        text: `Chapitre ${chapter.numeral ?? ''} · ${chapter.title ?? ''}${chapter.time ? ` · ${chapter.time}` : ''}`,
    };
}

// Beat payloads may carry the beat object or its id / kind; text is optional.
export function beatText(
    chapter: StoryChapter | null | undefined,
    beat: StoryBeat | string | null | undefined,
    payload?: StoryPayload | null
) {
    const entry =
        beat && typeof beat === 'object'
            ? beat
            : (chapter?.beats?.find((b) => b.id === beat || b.kind === beat) ?? null);
    const beatLine = entry?.text ?? entry?.line ?? payload?.text ?? null;
    return typeof beatLine === 'string' && beatLine.trim() ? beatLine.trim() : null;
}

function memoryMask(
    story: Story,
    chapter: StoryChapter | null | undefined,
    saved: readonly boolean[] | null | undefined
) {
    const total = Math.max(0, Math.min(3, chapter?.memories ?? 3));
    const set = chapter ? story.found.get(chapter.id) : undefined;
    let mask = 0;
    for (let i = 0; i < total; i++) if (saved?.[i] === true || set?.has(i)) mask |= 1 << i;
    return mask;
}

const popcount = (mask: number) => (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1);

// A chapter begins (run start or next segment): title card + memory dots.
// `saved(chapterId)` → the saved memory slots (bool[]) or null.
export function storyEnterChapter(
    story: Story,
    chapter: StoryChapter | null | undefined,
    saved: SavedMemories | null = null,
    card = true
) {
    if (!chapter) return;
    story.chapter = chapter.id;
    story.mask = memoryMask(story, chapter, saved?.(chapter.id));
    if (card) enqueue(story, chapterCard(chapter));
}

// Bus events → story state. Discrete and cheap (no DOM): safe inside step().
export function storyEvent(
    story: Story,
    type: string,
    payload: StoryPayload | null | undefined,
    now: number,
    chapters: readonly StoryChapter[],
    saved: SavedMemories | null = null
) {
    switch (type) {
        case 'chapter:beat':
            return storyBeat(story, payload, now, chapters);
        case 'chapter:end':
            return storyChapterEnd(story, payload, chapters, saved);
        case 'memory:found':
            return storyMemoryFound(story, payload, now, chapters, saved);
        default:
            return false;
    }
}

function findChapter(chapters: readonly StoryChapter[], id: string | null | undefined) {
    return chapters.find((c) => c.id === id) ?? null;
}

function storyBeat(
    story: Story,
    payload: StoryPayload | null | undefined,
    now: number,
    chapters: readonly StoryChapter[]
) {
    const chapter = findChapter(chapters, payload?.chapterId);
    story.beatUntil = now + STORY_MS.beat;
    story.beats++;
    const storyText = beatText(chapter, payload?.beat, payload);
    if (storyText) enqueue(story, { kind: 'line', text: storyText, ms: STORY_MS.line });
    return true;
}

function storyChapterEnd(
    story: Story,
    payload: StoryPayload | null | undefined,
    chapters: readonly StoryChapter[],
    saved: SavedMemories | null
) {
    const index = chapters.findIndex((c) => c.id === payload?.chapterId);
    const chapter = chapters[index];
    if (!chapter) return false;
    const line = typeof payload?.arrival === 'string' ? payload.arrival : chapter.arrival;
    if (line) enqueue(story, { kind: 'line', text: line, ms: STORY_MS.line + 600 });
    const next = chapter.ending ? null : (chapters[index + 1] ?? null);
    if (next) storyEnterChapter(story, next, saved);
    return true;
}

function storyMemoryFound(
    story: Story,
    payload: StoryPayload | null | undefined,
    now: number,
    chapters: readonly StoryChapter[],
    saved: SavedMemories | null
) {
    const chapter = findChapter(chapters, payload?.chapterId);
    const index = payload?.index;
    if (!chapter || typeof index !== 'number' || !Number.isInteger(index)) return false;
    let set = story.found.get(chapter.id);
    if (!set) story.found.set(chapter.id, (set = new Set<number>()));
    set.add(index);
    const mask = memoryMask(story, chapter, saved?.(chapter.id));
    if (chapter.id === story.chapter || story.chapter === null) {
        story.chapter = chapter.id;
        story.mask = mask;
    }
    story.memory = `Souvenir ${popcount(mask)}/${Math.min(3, chapter.memories ?? 3)}`;
    story.memoryUntil = now + STORY_MS.memory;
    return true;
}

// Advances the queue; returns the active line/card (or null).
export function storyTick(story: Story, now: number) {
    if (story.pausedAt) return story.active;
    if (story.active && now >= story.until) story.active = null;
    if (!story.active && story.queue.length) {
        const next = story.queue.shift() ?? null;
        story.active = next;
        if (next) story.until = now + next.ms;
    }
    if (story.memory && now >= story.memoryUntil) story.memory = null;
    return story.active;
}

export function storyPause(story: Story, now: number) {
    if (!story.pausedAt) story.pausedAt = now || 1;
}

export function storyResume(story: Story, now: number) {
    if (!story.pausedAt) return;
    const delta = Math.max(0, now - story.pausedAt);
    story.pausedAt = 0;
    if (story.active) story.until += delta;
    if (story.memory) story.memoryUntil += delta;
    if (story.beatUntil) story.beatUntil += delta;
}

// Story layer writer (Voyage only), at the HUD cadence; writes on change only.
export function renderStory(hud: Hud, now: number) {
    const story = hud.story;
    const active = storyTick(story, now);
    renderCaption(hud, active);
    renderMemory(hud, story.memory ?? '');
    renderMask(hud, story.mask);
    renderBeat(hud, story, now);
}

function renderCaption(hud: Hud, active: StoryItem | null) {
    if (hud.storyShown === active) return;
    hud.storyShown = active;
    const card = active?.kind === 'card',
        line = active?.kind === 'line';
    if (card) {
        refOf(hud, 'cardNumeral').textContent = active.numeral ? `Chapitre ${active.numeral}` : '';
        refOf(hud, 'cardTitle').textContent = active.title;
        refOf(hud, 'cardTime').textContent = active.time;
    }
    if (line) refOf(hud, 'caption').textContent = active.text;
    refOf(hud, 'card').hidden = !card;
    refOf(hud, 'caption').hidden = !line;
    hud.root.dataset['story'] = card ? 'card' : line ? 'line' : 'none';
    if (active) queueLive(hud, active.text, 2);
}

function renderMemory(hud: Hud, memory: string) {
    if (hud.memoryShown === memory) return;
    hud.memoryShown = memory;
    refOf(hud, 'memory').hidden = !memory;
    if (!memory) return;
    refOf(hud, 'memoryText').textContent = memory;
    const node = refOf(hud, 'memory');
    node.className = node.className === 'hz-memory in-a' ? 'hz-memory in-b' : 'hz-memory in-a';
    queueLive(hud, memory, 2);
}

function renderMask(hud: Hud, mask: number) {
    for (let index = 0; index < 3; index++) {
        const key = `s${index}`,
            done = (mask & (1 << index)) !== 0;
        if (hud.values[key] === done) continue;
        hud.values[key] = done;
        refOf(hud, key).classList.toggle('done', done);
    }
}

// Wordless beat: a soft light breathes across the sky (restarted per beat);
// data-beat also warms the chapter thread (the reduced-motion cue).
function renderBeat(hud: Hud, story: Story, now: number) {
    if (hud.storyBeats !== story.beats) {
        hud.storyBeats = story.beats;
        const beat = refOf(hud, 'beat');
        beat.className = beat.className === 'hz-beat glow-a' ? 'hz-beat glow-b' : 'hz-beat glow-a';
    }
    const glowing = !story.pausedAt && now < story.beatUntil;
    if (hud.values['beatOn'] !== glowing) {
        hud.values['beatOn'] = glowing;
        if (glowing) hud.root.dataset['beat'] = 'on';
        else delete hud.root.dataset['beat'];
    }
}

// Clears the rendered story (new run, other modes).
export function clearStory(hud: Hud) {
    resetStory(hud.story);
    hud.storyShown = undefined;
    hud.memoryShown = undefined;
    hud.storyBeats = hud.story.beats;
    refOf(hud, 'card').hidden = refOf(hud, 'caption').hidden = refOf(hud, 'memory').hidden = true;
    refOf(hud, 'beat').className = 'hz-beat';
    hud.root.dataset['story'] = 'none';
    delete hud.root.dataset['beat'];
    for (let index = 0; index < 3; index++) {
        hud.values[`s${index}`] = false;
        refOf(hud, `s${index}`).classList.remove('done');
    }
}
