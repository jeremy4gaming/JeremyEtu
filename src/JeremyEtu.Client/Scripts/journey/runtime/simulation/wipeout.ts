import { wipeoutSpeed, WIPEOUT_DURATION, tumbleSpan, loseCombo, type FallCause } from '../../combo.ts';
import { flowBreak } from '../../flow-mode.ts';
import { travelProfile } from '../../world-sequence.ts';
import { landingFeedback, announce } from '../feedback.ts';
import { musicSting, playSfx } from '../audio.ts';
import { resetInput } from '../input.ts';
import { isZen } from './common.ts';
import { emit } from './events.ts';
import { surge } from './scoring.ts';
import type { JourneyState } from '../state.ts';

// Severe landing: recoverable, never a game over. The chain is lost, speed drops
// (above the travel floor), the rider tumbles to upright in updateRider and jump
// input is refused until the recovery ends. Held input is dropped, so a key or
// finger still down afterwards cannot launch without a fresh press. Zen: the
// tumble stays, nothing is lost.
// The hazards also say how much of the speed is left (never under the floor of the run) and what they are.
export function startWipeout(
    state: JourneyState,
    ground: number,
    keep: number | null = null,
    cause: FallCause | null = null
) {
    const zen = isZen(state);
    const lost = zen ? { points: 0, multiplier: 1, links: 0 } : loseCombo(state.combo);
    landingFeedback(state, 'wipeout', ground);
    if (!zen)
        state.speed =
            keep === null ? wipeoutSpeed(state.speed) : Math.max(travelProfile(state.mode).floor, state.speed * keep);
    const angle = Math.atan2(Math.sin(state.rotation), Math.cos(state.rotation));
    state.wipeout = WIPEOUT_DURATION;
    state.wipeoutAngle = angle;
    state.wipeoutSpan = tumbleSpan(angle);
    resetInput(state);
    state.holdTime = 0;
    const label = cause === 'chasm' ? 'DANS LE RAVIN' : cause ? 'OBSTACLE' : 'CHUTE';
    announce(state, lost.links ? `${label} · COMBO PERDU · ON SE RELÈVE` : `${label} · ON SE RELÈVE`, 2);
    // The wipeout cue already carries the loss; no separate comboLost on this step.
    playSfx(state, 'wipeout', cause ? { cause } : undefined); // Audio: rock / chasm impacts
    musicSting(state, 'wipeout');
    state.fallX = state.x;
    emit(state, { type: 'wipeout', cause });
    if (lost.links) emit(state, { type: 'combo:lost', ...lost, cause: 'wipeout' });
    if (flowBreak(state.flow, 'wipeout')) {
        state.speedCapBonus = 0;
        emit(state, { type: 'flow:end', reason: 'wipeout', seconds: state.flow.seconds });
    }
    surge(state, 'wipeout');
}
