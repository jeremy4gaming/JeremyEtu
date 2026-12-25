// The board on the sand, and in the air a whirr for each turn.
import { TURN } from '../../../shared/math.ts';
import { playSfx } from './cues.ts';
import type { JourneyState } from '../state.ts';

/** In radians: the whirr starts that much before the end of a turn, to peak as the board comes round. */
const SPIN_LEAD = 0.3;

export function updateRideSfx(state: JourneyState) {
    const { audio, sfx, grounded, rail, wing, speed, pumping } = state;
    if (!audio || !sfx) return;
    if (grounded && !rail && state.wipeout === 0) playSfx(state, 'carve', { speed, pump: pumping });
    else sfx.hushCarve();
    if (grounded || rail || wing) {
        audio.turns = 0;
        return;
    }
    const turns = Math.floor((state.airRotation + SPIN_LEAD) / TURN);
    if (turns <= audio.turns) return;
    audio.turns = turns;
    playSfx(state, 'spin', { turn: turns, back: state.spinDir > 0 });
}
