import { skywayProfileHeight } from '../world-sequence.ts';
import type { LayoutSource } from '../world-sequence.ts';
import type { HeightFn } from '../terrain.ts';

// Route silhouette: background masses stay under the aqueduct/skyway deck so
// the upper route always reads against the sky, never against rock. The
// clearance covers the deck's face (ruins fascia .55) plus a margin.
export const DECK_CLEARANCE = 1;

// Lowest deck height over [x - halfWidth, x + halfWidth] (3 samples), or null
// outside every skyway. `levelLike`: a level or a Voyage sequence (levelAt).
export function deckFloor(
    levelLike: LayoutSource | null | undefined,
    x: number,
    halfWidth: number,
    heightAt: HeightFn
): number | null {
    let low: number | null = null;
    for (let i = -1; i <= 1; i++) {
        const sample = x + i * halfWidth;
        const deck = skywayProfileHeight(levelLike, sample, heightAt(sample));
        if (deck !== null && (low === null || deck < low)) low = deck;
    }
    return low;
}
