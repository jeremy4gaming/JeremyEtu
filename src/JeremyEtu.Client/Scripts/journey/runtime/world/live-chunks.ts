// The title and the first metres of a run show the world left of the start: one bare chunk
// continues the ground there (the rider never reaches it, so it carries no scenery or pickup).
const FIRST_CHUNK = -1;

// Chunks kept alive around the rider's chunk.
export function liveChunkRange(current: number) {
    return { first: Math.max(FIRST_CHUNK, current - 2), last: current + 2 };
}
