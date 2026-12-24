import type { TrackRoute } from '../run-mode.ts';
import { MEMORY_REACH_X, MEMORY_REACH_Y } from './constants.ts';
import type { Memory } from './types.ts';

// Route-aware proximity (the deck line only counts on the deck).
export function memoryReach(memory: Pick<Memory, 'x' | 'y' | 'route'>, x: number, y: number, route: TrackRoute) {
    return (
        Math.abs(memory.x - x) <= MEMORY_REACH_X &&
        Math.abs(memory.y - y) <= MEMORY_REACH_Y &&
        (!memory.route || memory.route === route)
    );
}
