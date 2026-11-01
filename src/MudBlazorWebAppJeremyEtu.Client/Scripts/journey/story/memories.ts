import { ACT_LENGTH } from '../WorldSequence.ts';
import { required } from '../../shared/required.ts';
import { LAST_ACT_MAX_LOCAL, MAX_LOCAL, MEMORIES_PER_CHAPTER } from './constants.ts';
import { deepFreeze } from './freeze.ts';
import { placeKind } from './place.ts';
import type { MemoryKind, PlacedMemory, StoryChapterSpec, StoryWorld } from './types.ts';

// Per chapter: [kind, chapter-local act] × 3, echoing what the chapter introduces.
export const MEMORY_PLANS: Record<string, [MemoryKind, number][]> = deepFreeze({
    ch1: [
        ['crest', 1],
        ['skyway', 2],
        ['cadence', 3],
    ],
    ch2: [
        ['skyway', 1],
        ['thermal', 3],
        ['thermal', 4],
    ],
    ch3: [
        ['crest', 1],
        ['cadence', 3],
        ['thermal', 4],
    ],
    ch4: [
        ['cadence', 2],
        ['skyway', 4],
        ['cadence', 6],
    ],
    ch5: [
        ['skyway', 1],
        ['thermal', 2],
        ['cadence', 3],
    ],
});
const FALLBACK_KINDS: readonly MemoryKind[] = Object.freeze<MemoryKind[]>(['skyway', 'crest']);

function defaultPlan(acts: number): [MemoryKind, number][] {
    const plan: [MemoryKind, number][] = [];
    const kinds: MemoryKind[] = ['skyway', 'cadence', 'crest'];
    for (let i = 0; i < MEMORIES_PER_CHAPTER; i++) {
        plan.push([
            required(kinds[i], 'kinds[i]'),
            Math.max(1, Math.round(((i + 1) * acts) / (MEMORIES_PER_CHAPTER + 1))),
        ]);
    }
    return plan;
}

function actOrder(preferred: number, acts: number, used: Set<number>) {
    const order: number[] = [];
    for (let a = acts > 1 ? 1 : 0; a < acts; a++) if (!used.has(a)) order.push(a);
    if (!order.length) for (let a = acts > 1 ? 1 : 0; a < acts; a++) order.push(a);
    return order.sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred) || a - b);
}

// Three memories for one chapter segment starting at world x `start` (a multiple of ACT_LENGTH).
export function placeMemories(
    chapter: StoryChapterSpec,
    start: number,
    world: StoryWorld,
    acts = chapter.acts,
    slotBase = 0
): PlacedMemory[] {
    const plan = MEMORY_PLANS[chapter.id] ?? defaultPlan(acts);
    const firstAct = Math.round(start / ACT_LENGTH);
    const used = new Set<number>();
    const taken = new Set<string>();
    const memories: PlacedMemory[] = [];
    const count = Math.min(MEMORIES_PER_CHAPTER, chapter.memories ?? MEMORIES_PER_CHAPTER);
    // First act (in preference order) where one of `kinds` fits and is not taken yet.
    const place = (kinds: readonly MemoryKind[], preferred: number) => {
        for (const candidate of kinds) {
            for (const act of actOrder(Math.min(acts - 1, preferred), acts, used)) {
                if (taken.has(`${candidate}:${act}`)) continue;
                const placed = placeKind(
                    candidate,
                    world,
                    start,
                    act,
                    firstAct + act,
                    act === acts - 1 ? LAST_ACT_MAX_LOCAL : MAX_LOCAL
                );
                if (placed) {
                    taken.add(`${candidate}:${act}`);
                    return { memory: placed, act };
                }
            }
        }
        return null;
    };
    for (let index = 0; index < count; index++) {
        const [kind, preferred] = required(plan[index] ?? plan.at(-1), 'memory plan entry');
        const found = place([kind], preferred) ?? place(FALLBACK_KINDS, preferred);
        if (!found) continue;
        const placed = found.memory;
        const placedAct = found.act;
        used.add(placedAct);
        memories.push({
            ...placed,
            id: `${chapter.id}:m${index}`,
            chapterId: chapter.id,
            index,
            slot: slotBase + index,
            act: firstAct + placedAct,
            local: placed.x - start - placedAct * ACT_LENGTH,
        });
    }
    return memories.sort((a, b) => a.x - b.x);
}
