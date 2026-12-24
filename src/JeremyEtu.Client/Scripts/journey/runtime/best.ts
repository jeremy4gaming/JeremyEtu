// The best distance of Libre is also kept while the run goes on, as the tab may close before its end: the save takes it
// back at the next visit (meta/save.ts).
import { bestDistanceKey } from '../meta/save.ts';
import type { JourneyState } from './state.ts';

export function keepDistance({ mode, level, x }: JourneyState) {
    if (mode !== 'libre' || !level) return;
    const key = bestDistanceKey(level.id);
    try {
        if (x > Number(localStorage.getItem(key))) localStorage.setItem(key, String(Math.floor(x)));
    } catch {
        // The storage can be disabled, or full.
    }
}
