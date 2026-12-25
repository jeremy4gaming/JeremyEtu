// What makes the orchestra dance once the rider is fast: a kick on each beat, claps, and a bass that breathes with them.
// They leave the sand with the board and come back with it, so that each landing is a drop.
import { bass, beat, type Part } from './parts.ts';

/** For the themes in 4/4. */
export const DANCE_IN_FOUR: readonly Part[] = [
    beat('kick', -1, 'X.......X.......', { from: 2, to: 2, on: 'ground' }),
    beat('kick', 5, 'X...X...X...X...', { from: 3, on: 'ground' }),
    beat('clap', -1, '....X.......X...', { from: 2, on: 'ground' }),
    beat('hat', -3, '..x...x...x...x.', { from: 3 }),
    bass('sub', 0, 28, 'X.......X.......', '1', { from: 3, on: 'ground' }),
];

/** For those in 12/8. */
export const DANCE_IN_THREES: readonly Part[] = [
    beat('kick', -1, 'X.....X.....', { from: 2, to: 2, on: 'ground' }),
    beat('kick', 5, 'X..X..X..X..', { from: 3, on: 'ground' }),
    beat('clap', -1, '...X.....X..', { from: 2, on: 'ground' }),
    beat('hat', -3, '..x..x..x..x', { from: 3 }),
    bass('sub', 0, 28, 'X.....X.....', '1', { from: 3, on: 'ground' }),
];
