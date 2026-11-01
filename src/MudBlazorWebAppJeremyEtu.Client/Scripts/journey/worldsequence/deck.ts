import { forkAt } from './layout.ts';
import type { Fork, LayoutSource } from './types.ts';

function inDeckGap(fork: Fork, x: number) {
    const gaps = fork.gaps;
    for (let i = 0; i < gaps.length; i++) if (x > gaps[i].x0 && x < gaps[i].x1) return true;
    return false;
}

// Deck over [fork.start, fork.end): ramps, arch (skew < 1 moves the crest early,
// so the longer second half runs downhill = the fast line) and undulation.
// For the historical fork (62–174, skew 1) this is the pre-V2 formula bit for bit.
function deckHeight(fork: Fork, x: number, groundHeight: number) {
    const local = x - fork.start;
    const t = local / (fork.end - fork.start);
    const arch = Math.sin(Math.PI * (fork.skew === 1 ? t : t ** fork.skew)) ** 2;
    const undulation = Math.sin(t * Math.PI * 6) * arch * 0.32;
    const rampIn = Math.min(1, local / fork.ramp);
    const rampOut = Math.min(1, (fork.end - x) / fork.ramp);
    const rise = Math.max(0, Math.min(rampIn, rampOut));
    const easing = rise * rise * (3 - 2 * rise);
    return groundHeight + easing * (2.8 + arch * fork.arch + undulation);
}

// A second traversable route appears in (most) acts. Its height is evaluated from
// the same world coordinates as the terrain, so streaming never changes physics.
// `level` may be a Sequence: the act's own level (and segment offset) sets the fork.
// Flow V2: null inside a deck gap (the upper line's risk).
export function skywayHeight(level: LayoutSource | null | undefined, x: number, groundHeight: number): number | null {
    const fork = forkAt(level, x);
    if (fork === null || x < fork.start || x >= fork.end || inDeckGap(fork, x)) return null;
    return deckHeight(fork, x, groundHeight);
}

// The deck as if unbroken (gaps ignored): rendering over a gap, landing sweeps.
export function skywayProfileHeight(
    level: LayoutSource | null | undefined,
    x: number,
    groundHeight: number
): number | null {
    const fork = forkAt(level, x);
    if (fork === null || x < fork.start || x >= fork.end) return null;
    return deckHeight(fork, x, groundHeight);
}
