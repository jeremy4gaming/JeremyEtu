// From one landscape to the next, without a cut. The score thins to its pads, its harp and its bass until the second bar
// line, changes theme, key and phrase on that downbeat, then fills up again over two bars while the tempo glides. The
// thinning is in the volume of the notes, like the layers.
import { lerp } from '../../shared/math.ts';
import type { Engine } from './engine.ts';
import { STEPS_PER_BAR } from './score.ts';
import type { Theme } from './themes.ts';

const LENGTH = 2 * STEPS_PER_BAR;

export interface Transition {
    readonly from: Theme;
    readonly to: Theme;
    readonly begin: number;
    /** The downbeat on which the new theme takes over. */
    readonly turn: number;
}

/** Once per step, before its notes: how thin the score is, from 0 to 1, and its tempo. */
export function advanceTransition(e: Engine) {
    const { cursor } = e;
    const { step, theme, origin } = cursor;
    if (cursor.transition && step >= cursor.transition.turn + LENGTH) cursor.transition = null;
    // One at a time: a landscape asked for meanwhile waits for the end of the one under way.
    if (!cursor.transition && e.wanted !== theme) {
        const turn = step + LENGTH - ((step - origin) % STEPS_PER_BAR);
        cursor.transition = { from: theme, to: e.wanted, begin: step, turn };
    }
    const { transition } = cursor;
    if (!transition) return { thin: 0, tempo: theme.tempo };
    const { from, to, begin, turn } = transition;
    if (step < turn) return { thin: (step - begin + 1) / (turn - begin), tempo: from.tempo };
    if (step === turn) {
        cursor.theme = to;
        cursor.origin = step;
        e.onSwitch(to.id);
    }
    const share = (step - turn) / LENGTH;
    return { thin: 1 - share, tempo: lerp(from.tempo, to.tempo, share) };
}

/** What the next step will play: on the downbeat of a transition, already the new theme. */
export function stepAhead({ cursor: { step, theme, origin, transition } }: Engine) {
    if (transition?.turn === step) return { theme: transition.to, bar: 0 };
    return { theme, bar: Math.floor((step - origin) / STEPS_PER_BAR) };
}
