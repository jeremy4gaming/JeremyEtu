import { ACT_LENGTH } from '../world-sequence.ts';
import { LAST_ACT_MAX_LOCAL, MAX_LOCAL } from './constants.ts';
import { deepFreeze } from '../../shared/freeze.ts';
import { placeKind } from './place.ts';
import type { Chapter } from '../meta/catalog.ts';
import type { MemoryKind, PlacedMemory, StoryWorld } from './types.ts';

/** Where a memory is looked for first, echoing what the chapter introduces. */
type Wish = readonly [kind: MemoryKind, act: number];
const MEMORY_PLANS = deepFreeze<Record<Chapter['id'], readonly [Wish, Wish, Wish]>>({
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

function actOrder(preferred: number, acts: number, used: Set<number>) {
    const order: number[] = [];
    for (let a = acts > 1 ? 1 : 0; a < acts; a++) if (!used.has(a)) order.push(a);
    if (!order.length) for (let a = acts > 1 ? 1 : 0; a < acts; a++) order.push(a);
    return order.sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred) || a - b);
}

// Three memories for one chapter segment starting at world x `start` (a multiple of ACT_LENGTH).
export function placeMemories(chapter: Chapter, start: number, world: StoryWorld, slotBase = 0): PlacedMemory[] {
    const { acts } = chapter;
    const firstAct = Math.round(start / ACT_LENGTH);
    const used = new Set<number>();
    const taken = new Set<string>();
    const memories: PlacedMemory[] = [];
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
    for (const [index, [kind, preferred]] of MEMORY_PLANS[chapter.id].entries()) {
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
