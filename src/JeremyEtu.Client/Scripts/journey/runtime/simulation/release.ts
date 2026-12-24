import { resetInput, type InputOwner } from '../input.ts';
import type { JourneyState } from '../state.ts';
import { jump } from './launch.ts';
import { releaseInAir } from './press.ts';

/**
 * Letting go is what jumps, on the ground or just after it; in the air, it can be a grab. Only the key or the finger that
 * pressed can do it. A press that is lost (another window, a gesture of the phone) goes through resetInput: no jump.
 */
export function release(state: JourneyState, owner: InputOwner) {
    if (state.inputOwner !== owner) return;
    if (state.playing && !state.paused && state.pressed) {
        if (state.grounded || state.coyote > 0) jump(state);
        else releaseInAir(state);
    }
    resetInput(state);
}
